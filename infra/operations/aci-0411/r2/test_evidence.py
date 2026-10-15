import copy
from collections import defaultdict
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.parse import urlencode

sys.path.insert(0, str(Path(__file__).parent))
import request_evidence as request
import snapshot_evidence as backup
from verify_evidence import verify, compare_snapshot


def manifest(root):
    now = int(time.time())
    return {"run_id": "fixture_run_0411_r2", "generation": "fixture_generation_0411_r2",
            "created_at": now - 2, "expires_at": now + 600,
            "scope": {"tenant": "fixture-tenant", "clinic": "fixture-clinic", "user": "fixture-user"},
            "contract_sha256": "0" * 64, "cache_prefix": "fixture|", "site_host": "fixture.localhost",
            "doctypes": ["Item", "Company", "Warehouse"], "methods": list(request.FIXED_METHODS),
            "items": ["fixture-item-1", "fixture-item-2", "fixture-item-3"],
            "original_items_sha256": "0" * 64,
            "native_source_sha256": dict.fromkeys(("app", "local", "caching", "redis_wrapper"), "0" * 64),
            "key_hex": "1" * 64, "export_dir": str(root), "max_records": 32}


def environment(m, path=request.INSPECTOR, item=None):
    query = ""
    if path == request.INSPECTOR:
        doc = {"doctype": "Permission Inspector", "name": "Permission Inspector", "modified": None,
               "ref_doctype": "Item", "docname": item or m["items"][0], "user": m["scope"]["user"], "permission_type": "read"}
        query = urlencode({"method": "debug", "docs": json.dumps(doc)})
    return {"REQUEST_METHOD": "GET", "PATH_INFO": path, "HTTP_HOST": m["site_host"], "QUERY_STRING": query}


def native(m):
    def original(*a, **k):
        raise AssertionError("REQUEST_CACHE_GETTER_MUST_NOT_RUN")
    def wrapped(*a, **k):
        raise AssertionError("FRAMEWORK_GETTER_MUST_NOT_RUN")
    wrapped.__wrapped__ = original
    sentinel = object()
    local = SimpleNamespace(session={"user": "Administrator"}, site=m["site_host"], conf={"db_name": "fixture"},
        cache={b"fixture|roles": {m["scope"]["user"]: ["fixture-role", "All", "Guest", "Desk User"]},
               b"fixture|user_permissions": {m["scope"]["user"]: {}}},
        doc_events_hooks={"*": {"validate": ["fixture.unchanged"]}},
        request_cache={original: {((), sentinel, frozenset({("_ensure_on_bench", True)})): ["frappe", "erpnext"]}})
    hooks = {"doc_events": {"*": {"validate": ["fixture.unchanged"]}}}
    client_cache = SimpleNamespace(healthy=True, lock=threading.RLock(), cache={b"fixture|app_hooks": SimpleNamespace(value=hooks, expiry=time.monotonic() + 100)})
    return SimpleNamespace(local=local, get_installed_apps=wrapped, client_cache=client_cache), SimpleNamespace(_KWD_MARK=sentinel)


def packet(root):
    m = manifest(root)
    n, caching = native(m)
    transcript = []
    for worker in ("101-1000", "102-1000"):
        with patch.object(request, "process_identity", return_value=worker):
            observer = request.Observer(m)
            for index, path in enumerate([request.INSPECTOR] * 3 + [request.APPS]):
                nonce = f"{len(transcript):032x}"
                env = environment(m, path, m["items"][index] if index < 3 else None)
                stamp = int(time.time())
                env[request.HEADER] = request.proof(m, env, nonce, stamp)
                started = time.time()
                observer.record(nonce, env, "200 OK", n, caching)
                row = {"nonce": nonce, "method": "GET", "host": m["site_host"], "path": path,
                       "query": env["QUERY_STRING"], "status": 200, "verified_native_actor": "Administrator",
                       "started_at": started, "finished_at": time.time()}
                if index < 3:
                    row.update(verified_native_subject=m["scope"]["user"], verified_native_item=m["items"][index])
                else:
                    row["verified_native_app_order"] = ["frappe", "erpnext"]
                transcript.append(row)
    rows = [json.loads(p.read_bytes()) for p in sorted(root.glob("request-*.json"))]
    inventory = {"generation": m["generation"], "workers": ["101-1000", "102-1000"],
                 "before": ["101-1000", "102-1000"], "after": ["101-1000", "102-1000"]}
    return m, rows, transcript, inventory


def snapshot_files(root, omit=None, extra=""):
    schemas = {t: ["name"] for t in backup.CONFIG_TABLES | backup.HISTORY_TABLES}
    schemas.update({"tabUser": ["name", "enabled", "user_type", "modified", "role_profile_name", "private_secret"],
                    "tabHas Role": ["parent", "parenttype", "role"],
                    "tabItem": ["name", "item_code", "stock_uom", "disabled", "custom_ai_clinic_tenant_id", "custom_ai_clinic_clinic_id", "modified"],
                    "tabUser Permission": ["user", "allow", "for_value", "applicable_for", "is_default", "hide_descendants", "modified"],
                    "tabDefaultValue": ["parent", "defkey", "defvalue"]})
    text = "-- Native fixture; NOT ERP; semicolon ; in comment\nSET NAMES utf8mb4;\n"
    for table, columns in sorted(schemas.items()):
        if table == omit:
            continue
        text += "CREATE TABLE `" + table + "` (\n" + ",\n".join(" `" + c + "` text" for c in columns) + "\n) ENGINE=InnoDB;\n"
        if table == "tabUser":
            text += "INSERT INTO `tabUser` VALUES ('fixture-user',1,'System User','fixture-version',NULL,'MUST_NOT_EXPORT_SECRET');\n"
        elif table == "tabHas Role":
            text += "INSERT INTO `tabHas Role` VALUES ('fixture-user','User','fixture-role'),('other-user','User','OTHER_ROLE_MUST_NOT_EXPORT');\n"
        elif table == "tabDefaultValue":
            text += "INSERT INTO `tabDefaultValue` VALUES ('__global','installed_apps','[\"frappe\",\"erpnext\"]');\n"
        elif table == "tabStock Ledger Entry":
            text += "INSERT INTO `tabStock Ledger Entry` VALUES ('HISTORY_TEXT_MUST_NOT_EXPORT');\n"
        elif table == "tabItem":
            for item in manifest(root)["items"]:
                text += f"INSERT INTO `tabItem` VALUES ('{item}','{item}','fixture-uom',0,'fixture-tenant','fixture-clinic','fixture-version');\n"
    text += extra
    archive = root / "fixture.sql.gz"
    with gzip.open(archive, "wb") as out:
        out.write(text.encode())
    archive.chmod(0o600)
    sha = hashlib.sha256(archive.read_bytes()).hexdigest()
    scope = manifest(root)["scope"]
    bases = [{"item_code": item, "stock_uom": "fixture-uom"} for item in manifest(root)["items"]]
    job = {"kind": "NATIVE_BACKUP_JOB_AUDIT", "scope": scope, "items": manifest(root)["items"], "item_bases": bases, "archive_sha256": sha, "status": "COMPLETED",
           "engine": "MARIADB_INNODB", "single_transaction": True, "ddl_excluded": True, "nontransactional_tables": [],
           "all_tables_complete": True, "producer_source_sha256": "0" * 64, "snapshot_id": "FIXTURE_ONLY",
           "started_at_epoch": time.time() - 10, "finished_at_epoch": time.time() - 1}
    receipt = root / "job.json"
    receipt.write_bytes(request.canonical(job))
    receipt.chmod(0o600)
    return archive, receipt, sha, hashlib.sha256(receipt.read_bytes()).hexdigest(), scope, bases


class RequestTests(unittest.TestCase):
    def test_private_manifest_and_frozen_input_preparation(self):
        from prepare_run import prepare
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); m = manifest(root)
            scope = {k: v for k, v in m["scope"].items() if k != "user"}
            values = [{"scope": scope, "target_doctypes": m["doctypes"]}, {"scope": scope, "subject_user": m["scope"]["user"]},
                      {"scope": scope, "items": [{"item_code": item, "stock_uom": "fixture-uom"} for item in m["items"]]},
                      {"files": [{"path": path, "raw_sha256": "0" * 64} for path in ("frappe/app.py", "frappe/utils/local.py", "frappe/utils/caching.py", "frappe/utils/redis_wrapper.py")]}]
            paths = []
            for index, value in enumerate(values):
                p = root / f"input-{index}.json"; p.write_bytes(request.canonical(value)); paths.append(p)
            hashes = [hashlib.sha256(p.read_bytes()).hexdigest() for p in paths]
            result = prepare(*paths, hashes, root / "run", m["generation"], m["cache_prefix"], m["site_host"])
            self.assertFalse(result["deployment_performed"])
            self.assertEqual(request.load(root / "run/manifest.json")["items"], m["items"])
            self.assertEqual((root / "run/manifest.json").stat().st_mode & 0o777, 0o600)
            self.assertEqual((root / "run/receipts").stat().st_mode & 0o777, 0o700)
            with self.assertRaises(FileExistsError): prepare(*paths, hashes, root / "run", m["generation"], m["cache_prefix"], m["site_host"])
            with self.assertRaises(ValueError): prepare(*paths, ["f" * 64] + hashes[1:], root / "wrong", m["generation"], m["cache_prefix"], m["site_host"])
            self.assertFalse((root / "wrong").exists())

    def test_request_local_values_without_calling_getters(self):
        m = manifest(Path.cwd()); n, caching = native(m)
        before = copy.deepcopy(n.local.cache)
        value = request.local_snapshot(m, n, caching)
        self.assertEqual(value["roles"]["projection"], ["fixture-role", "All", "Guest", "Desk User"])
        self.assertEqual(value["user_permissions"]["projection"], {})
        self.assertEqual(value["installed_apps"]["projection"][0]["ordered_apps"], ["frappe", "erpnext"])
        self.assertEqual(before, n.local.cache)
        self.assertFalse(value["database_freshness_proven"])

    def test_missing_local_values_do_not_populate_defaultdict(self):
        m = manifest(Path.cwd()); n, caching = native(m)
        n.local.cache = defaultdict(lambda: self.fail("NO_CACHE_FILL"))
        n.local.request_cache = defaultdict(lambda: self.fail("NO_REQUEST_CACHE_FILL"))
        del n.local.doc_events_hooks
        value = request.local_snapshot(m, n, caching)
        self.assertTrue(all(value[k]["state"] == "MISS" for k in ("roles", "user_permissions", "doc_events", "installed_apps")))
        self.assertEqual(len(n.local.cache), 0)
        self.assertEqual(len(n.local.request_cache), 0)

    def test_cross_site_and_unknown_installed_cache_key_rejected(self):
        m = manifest(Path.cwd()); n, caching = native(m)
        n.local.site = "other.localhost"
        with self.assertRaisesRegex(ValueError, "SCOPE"):
            request.local_snapshot(m, n, caching)
        n.local.site = m["site_host"]
        n.local.request_cache[n.get_installed_apps.__wrapped__] = {("unexpected",): ["frappe"]}
        with self.assertRaisesRegex(ValueError, "CACHE_KEY"):
            request.local_snapshot(m, n, caching)

    def test_only_target_user_and_safe_permission_projection(self):
        m = manifest(Path.cwd()); n, caching = native(m)
        n.local.cache[b"fixture|roles"]["other-user"] = ["UNRELATED_ROLE"]
        n.local.cache[b"fixture|user_permissions"][m["scope"]["user"]] = {"Patient": [{"doc": "PRIVATE_PATIENT"}], "Item": []}
        value = request.local_snapshot(m, n, caching)
        text = request.canonical(value).decode()
        self.assertNotIn("PRIVATE_PATIENT", text)
        self.assertNotIn("UNRELATED_ROLE", text)
        self.assertEqual(value["user_permissions"]["projection"], {"Item": []})

    def test_hmac_is_bound_to_exact_native_path_query_and_actor(self):
        m = manifest(Path.cwd()); env = environment(m); now = time.time()
        env[request.HEADER] = request.proof(m, env, "a" * 32, int(now))
        self.assertEqual(request.authorize(m, env, now), "a" * 32)
        for mutation in [{"HTTP_HOST": "other.localhost"}, {"REQUEST_METHOD": "POST"}, {"QUERY_STRING": env["QUERY_STRING"] + "&method=debug"}, {"PATH_INFO": request.IDENTITY}]:
            with self.subTest(mutation=list(mutation)):
                with self.assertRaises(ValueError):
                    request.authorize(m, {**env, **mutation}, now)
        with self.assertRaisesRegex(ValueError, "EXPIRED"):
            request.authorize(m, env, now + 40)

    def test_capture_occurs_before_native_close_and_body_is_unchanged(self):
        events = []
        class Body:
            def __iter__(self): return iter([b"manual response"])
            def close(self): events.append("native_context_destroyed")
        stream = request.ResponseIterator(Body(), lambda: events.append("captured"))
        self.assertEqual(b"".join(stream), b"manual response")
        stream.close(); stream.close()
        self.assertEqual(events, ["captured", "native_context_destroyed"])

    def test_capture_failure_still_closes_native_response(self):
        events = []
        class Body:
            def __iter__(self): return iter([b"manual response"])
            def close(self): events.append("closed")
        stream = request.ResponseIterator(Body(), lambda: (_ for _ in ()).throw(OSError("fixture_disk_full")))
        list(stream)
        with self.assertRaises(OSError): stream.close()
        self.assertEqual(events, ["closed"])

    def test_middleware_keeps_manual_response_when_private_audit_fails(self):
        from unittest.mock import Mock
        m = manifest(Path.cwd()); env = environment(m); env[request.HEADER] = request.proof(m, env, "b" * 32, int(time.time()))
        events = []
        class Body:
            def __iter__(self): return iter([b"manual response"])
            def close(self): events.append("closed")
        def app(env, start):
            start("200 OK", [("Content-Type", "text/plain")])
            return Body()
        observer = SimpleNamespace(manifest=m, record=Mock(side_effect=OSError("fixture_disk_full")))
        middleware = request.Middleware(app, observer, lambda: events.append("static_diagnostic_failure"))
        response = middleware(env, lambda *args: None)
        self.assertEqual(b"".join(response), b"manual response"); response.close()
        self.assertEqual(events, ["static_diagnostic_failure", "closed"])

    def test_partial_body_has_no_success_receipt_but_native_close_runs(self):
        events = []
        class Body:
            def __iter__(self): return iter([b"one", b"two"])
            def close(self): events.append("closed")
        stream = request.ResponseIterator(Body(), lambda: events.append("captured"))
        self.assertEqual(next(stream), b"one")
        stream.close()
        self.assertEqual(events, ["closed"])

    def test_real_private_receipts_replay_and_full_worker_operation_coverage(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); root.chmod(0o700)
            m, rows, transcript, inventory = packet(root)
            source = hashlib.sha256(Path(request.__file__).read_bytes()).hexdigest()
            result = verify(m, rows, transcript, inventory, source)
            self.assertEqual((result["workers"], result["receipts"]), (2, 8))
            self.assertTrue(all(p.stat().st_mode & 0o777 == 0o600 for p in root.glob("request-*")))
            self.assertFalse(result["history_read_authorized"])
            bad_cases = {
                "missing_worker": (rows[:4], transcript, inventory, source),
                "missing_operation": (rows[:-1], transcript[:-1], inventory, source),
                "replay": (rows + [rows[0]], transcript, inventory, source),
                "wrong_source": (rows, transcript, inventory, "f" * 64),
                "wrong_actor": (rows, [{**x, "verified_native_actor": "Guest"} for x in transcript], inventory, source),
                "worker_changed": (rows, transcript, {**inventory, "after": ["103-1000"]}, source),
                "signature": ([{**rows[0], "receipt_hmac_sha256": "0" * 64}] + rows[1:], transcript, inventory, source),
                "unsigned_other_nonce": (rows, [{**transcript[0], "nonce": "f" * 32}] + transcript[1:], inventory, source),
                "wrong_app_response": (rows, [{**x, "verified_native_app_order": []} if x["path"] == request.APPS else x for x in transcript], inventory, source),
                "wrong_native_subject": (rows, [{**x, "verified_native_subject": "other-user"} for x in transcript], inventory, source)}
            for name, args in bad_cases.items():
                with self.subTest(name=name), self.assertRaises(ValueError):
                    verify(m, *args)

    def test_preloaded_master_identity_is_replaced_after_fork(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); root.chmod(0o700); m = manifest(root)
            with patch.object(request, "process_identity", return_value="10-1000"):
                observer = request.Observer(m)
            env = environment(m); env[request.HEADER] = request.proof(m, env, "e" * 32, int(time.time()))
            n, caching = native(m)
            with patch.object(request, "process_identity", return_value="11-1000"):
                observer.record("e" * 32, env, "200 OK", n, caching)
            self.assertEqual(observer.worker, "11-1000")
            self.assertEqual(len(list(root.glob("request-11-1000-*.json"))), 1)

    def test_signed_nonce_cannot_be_substituted_by_caller(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); root.chmod(0o700); m = manifest(root); observer = request.Observer(m)
            env = environment(m); env[request.HEADER] = request.proof(m, env, "a" * 32, int(time.time()))
            n, caching = native(m)
            with self.assertRaisesRegex(ValueError, "NONCE"):
                observer.record("b" * 32, env, "200 OK", n, caching)
            self.assertEqual(list(root.glob("request-*")), [])

    def test_expanded_local_hook_mismatch_is_rejected(self):
        from verify_evidence import check_expanded_hooks
        m = manifest(Path.cwd()); n, caching = native(m)
        value = request.local_snapshot(m, n, caching)
        value["doc_events"]["projection"][0]["value"]["validate"].append("unexpected.local_only")
        with self.assertRaisesRegex(ValueError, "HOOKS_DIFFER"):
            check_expanded_hooks(m, value)

    def test_actual_tuple_and_wildcard_expansion_order_is_checked(self):
        from verify_evidence import check_expanded_hooks
        m = manifest(Path.cwd()); n, caching = native(m)
        n.client_cache.cache[b"fixture|app_hooks"].value = {"doc_events": {("Item", "Company"): {"validate": ["one"]}, "*": {"validate": ["wildcard"]}, "Item": {"validate": ["two"]}}}
        n.local.doc_events_hooks = {"Item": {"validate": ["one", "two"]}, "Company": {"validate": ["one"]}, "*": {"validate": ["wildcard"]}}
        check_expanded_hooks(m, request.local_snapshot(m, n, caching))


class ConfigurationTests(unittest.TestCase):
    def test_native_configuration_rejects_drift_and_cross_tenant_item(self):
        from native_configuration import collect
        m = manifest(Path.cwd()); scope = {k: v for k, v in m["scope"].items() if k != "user"}
        inputs = {"scope": scope, "subject_user": m["scope"]["user"], "items": [{"item_code": x, "stock_uom": "unit"} for x in m["items"]]}
        class Reader:
            phase, drift, tenant_bad = 0, False, False
            def read(self, path, params=None, operation=None):
                if path.endswith("get_logged_user"):
                    self.phase += 1
                    return {"status": 200, "body": {"message": "Administrator"}}
                return {"status": 200, "body": {"message": ["frappe", "erpnext"]}}
            def doc(self, doctype, name, operation):
                if doctype == "Item":
                    return {"status": 200, "doc": {"name": name, "item_code": name, "stock_uom": "unit", "disabled": 0,
                        "custom_ai_clinic_tenant_id": "other" if self.tenant_bad else scope["tenant"], "custom_ai_clinic_clinic_id": scope["clinic"], "modified": "fixture-version"}}
                return {"status": 200, "doc": {"name": name, "enabled": 1, "modified": str(self.phase) if self.drift else "fixture-version", "roles": [{"role": "fixture-role"}], "user_type": "System User"}}
            def rows(self, *args): return {"count_status": 200, "count": 0, "rows": []}
        self.assertFalse(collect(inputs, Reader())["database_cache_freshness_proven"])
        reader = Reader(); reader.drift = True
        with self.assertRaisesRegex(ValueError, "DRIFT"): collect(inputs, reader)
        reader = Reader(); reader.tenant_bad = True
        with self.assertRaisesRegex(ValueError, "SCOPE"): collect(inputs, reader)


class BackupTests(unittest.TestCase):
    def test_native_backup_projection_is_reproducible_without_business_or_secret_export(self):
        with tempfile.TemporaryDirectory() as d:
            args = snapshot_files(Path(d)); first = backup.read_snapshot(*args); second = backup.read_snapshot(*args)
            self.assertEqual(first, second)
            self.assertEqual(first["selected_configuration"]["roles"], ["fixture-role"])
            text = request.canonical(first).decode()
            for forbidden in ("MUST_NOT_EXPORT_SECRET", "OTHER_ROLE_MUST_NOT_EXPORT", "HISTORY_TEXT_MUST_NOT_EXPORT"):
                self.assertNotIn(forbidden, text)
            self.assertEqual(first["history_rows_exported"], 0)
            self.assertFalse(first["live_database_freshness_proven"])

    def test_pinned_raw_archive_and_approved_job_receipt_are_required(self):
        with tempfile.TemporaryDirectory() as d:
            args = list(snapshot_files(Path(d)))
            for index in (2, 3):
                bad = args.copy(); bad[index] = "f" * 64
                with self.subTest(index=index), self.assertRaises(ValueError): backup.read_snapshot(*bad)

    def test_nontransactional_or_unattested_jobs_are_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            args = list(snapshot_files(Path(d))); original = json.loads(args[1].read_bytes())
            for key, value in {"single_transaction": False, "ddl_excluded": False, "nontransactional_tables": ["unsafe"], "all_tables_complete": False, "status": "FAILED"}.items():
                args[1].write_bytes(request.canonical({**original, key: value})); args[3] = hashlib.sha256(args[1].read_bytes()).hexdigest()
                with self.subTest(key=key), self.assertRaises(ValueError): backup.read_snapshot(*args)

    def test_partial_snapshot_and_executable_sql_are_rejected(self):
        for omit, extra in [("tabUser Permission", ""), (None, "CALL arbitrary();"), (None, "DROP DATABASE clinic;"), (None, "INSERT INTO `tabUser Permission` VALUES (sleep(1));"), (None, "/*!40000 INSERT INTO `tabUser Permission` VALUES (1) */;"), (None, "SET SQL_MODE='NO_BACKSLASH_ESCAPES';")]:
            with self.subTest(omit=omit, extra=bool(extra)), tempfile.TemporaryDirectory() as d:
                with self.assertRaises(ValueError): backup.read_snapshot(*snapshot_files(Path(d), omit, extra))

    def test_world_readable_archive_and_symlink_are_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); args = list(snapshot_files(root)); args[0].chmod(0o644)
            with self.assertRaises(ValueError): backup.read_snapshot(*args)
            args[0].chmod(0o600); link = root / "link.sql.gz"; link.symlink_to(args[0]); args[0] = link
            with self.assertRaises(OSError): backup.read_snapshot(*args)

    def test_native_concatenated_gzip_members_are_supported(self):
        with tempfile.TemporaryDirectory() as d:
            args = list(snapshot_files(Path(d))); old = backup.read_snapshot(*args)
            args[0].write_bytes(gzip.compress(b"-- native metadata member\n") + args[0].read_bytes())
            args[2] = hashlib.sha256(args[0].read_bytes()).hexdigest()
            job = json.loads(args[1].read_bytes()); job["archive_sha256"] = args[2]; args[1].write_bytes(request.canonical(job)); args[3] = hashlib.sha256(args[1].read_bytes()).hexdigest()
            current = backup.read_snapshot(*args)
            self.assertEqual(old["selected_configuration"], current["selected_configuration"])
            self.assertEqual(old["table_commitments"], current["table_commitments"])

    def test_nontransactional_table_and_partial_native_header_are_rejected(self):
        for extra in ("CREATE TABLE `unsafe` (\n `name` text\n) ENGINE=MyISAM;", "-- Partial Backup of Frappe Site fixture\n"):
            with self.subTest(extra=extra), tempfile.TemporaryDirectory() as d:
                with self.assertRaises(ValueError): backup.read_snapshot(*snapshot_files(Path(d), extra=extra))

    def test_sql_literals_comments_unicode_and_truncation(self):
        values = list(backup.tuples("('one;two','it''s','line\\nnext','\\\\',NULL,12.25,'中文')"))
        self.assertEqual(values, [["one;two", "it's", "line\nnext", "\\", None, "12.25", "中文"]])
        self.assertEqual(list(backup.statements(io.StringIO("-- ;\nSET x=';'; /* ; */ SET y=1;"))), ["SET x=';'", "SET y=1"])
        for bad in ("('unterminated)", "(now())", "(1),", "(0xCAFE)"):
            with self.subTest(bad=bad), self.assertRaises(ValueError): list(backup.tuples(bad))
        with self.assertRaises(ValueError): list(backup.statements(io.StringIO("SET x='truncated")))
        with patch.object(backup, "STATEMENT_LIMIT", 16):
            with self.assertRaisesRegex(ValueError, "LINE_LIMIT"):
                list(backup.statements(io.StringIO("a" * 17)))

    def test_compare_requires_native_cache_values_and_exact_persisted_version(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); root.chmod(0o700); m, rows, _, _ = packet(root)
            snapshot = backup.read_snapshot(*snapshot_files(root))
            config = {"items": [{"item_code": item, "modified": "fixture-version"} for item in m["items"]], "user": {"name": "fixture-user", "modified": "fixture-version", "user_type": "System User", "enabled": 1,
                                "explicit_roles": ["fixture-role"]}, "all_user_permissions": {"count": 0, "rows": []}, "native_installed_app_order": ["frappe", "erpnext"]}
            live = {"scope": m["scope"], "before": config, "after": copy.deepcopy(config), "selected_configuration_equal": True}
            result = compare_snapshot(snapshot, rows, live)
            self.assertTrue(result["cache_snapshot_value_equivalence_proven"])
            self.assertFalse(result["live_database_freshness_proven"])
            bad = copy.deepcopy(live); bad["before"]["user"]["modified"] = "other-version"; bad["after"] = copy.deepcopy(bad["before"])
            with self.assertRaises(ValueError): compare_snapshot(snapshot, rows, bad)
            stale = copy.deepcopy(snapshot); stale["selected_configuration"]["items"][0]["modified"] = "old-item-version"
            with self.assertRaisesRegex(ValueError, "ITEM_VERSIONS"): compare_snapshot(stale, rows, live)
            bad_snapshot = copy.deepcopy(snapshot); bad_snapshot["selected_configuration"]["user_permissions"] = [{"allow": "Item"}]
            with self.assertRaisesRegex(ValueError, "NATIVE_EXPANSION"): compare_snapshot(bad_snapshot, rows, live)


if __name__ == "__main__":
    unittest.main()
