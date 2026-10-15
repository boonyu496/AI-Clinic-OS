import copy
import hashlib
import hmac
import importlib.util
import json
from pathlib import Path
import sys
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import worker_snapshot as module
import gunicorn_observer as adapter
from verify_receipts import verify


def manifest():
    now = int(time.time())
    return {"run_id": "fixture_run_0411", "generation": "fixture_generation_0411", "created_at": now - 1,
            "expires_at": now + 600, "scope": {"tenant": "fixture-tenant", "clinic": "fixture-clinic", "user": "fixture-user"},
            "contract_sha256": "0" * 64, "cache_prefix": "fixture|", "site_host": "fixture.localhost", "doctypes": ["Item"],
            "methods": ["frappe.auth.get_logged_user"], "key_hex": "1" * 64,
            "export_dir": str(Path.cwd().resolve()), "max_records": 32}


class ResidentCache:
    def __init__(self):
        self.lock = threading.RLock()
        self.healthy = True
        self.cache = {
            b"fixture|app_hooks": SimpleNamespace(expiry=time.monotonic() + 100, value={
                "has_permission": {"Item": ["fixture.item_permission"], "Other": ["must-not-export"]},
                "doc_events": {"*": {"debug": ["fixture.event"]}},
                "private_unrelated_key": "must-not-export"}),
            b"fixture|server_script_map": SimpleNamespace(expiry=time.monotonic() + 100, value={
                "permission_query": {"Item": "fixture-permission-script", "Other": "must-not-export"},
                "_api": {"unrelated.method": "must-not-export"}})}

    def get_value(self, *args, **kwargs):
        raise AssertionError("CACHE_GETTER_MUST_NOT_RUN")


def signed(value, m):
    value = {"protocol": "ACI0411_RESIDENT_V1", "run_id": m["run_id"], "generation": m["generation"],
             "worker": "100-1000", "scope": m["scope"],
             "manifest_sha256": module.digest({k: v for k, v in m.items() if k != "key_hex"}),
             "recorded_at_epoch": time.time(), **value}
    value["receipt_hmac_sha256"] = hmac.new(bytes.fromhex(m["key_hex"]), b"receipt\0" + module.canonical(value), hashlib.sha256).hexdigest()
    return value


def packet():
    m = manifest()
    nonce = "a" * 32
    registration = signed({"event": "WORKER_REGISTERED", "observer_source_sha256": "2" * 64}, m)
    sample = signed({"event": "RESIDENT_CACHE_OBSERVATION", "nonce": nonce, "native_path": module.IDENTITY_PATH,
                     "native_status": 200, "snapshot": module.resident_snapshot(ResidentCache(), m), "history_read_authorized": False}, m)
    transcript = [{"nonce": nonce, "method": "GET", "path": module.IDENTITY_PATH, "status": 200,
                   "actor": m["scope"]["user"], "started_at": time.time() - 1, "finished_at": time.time() + 1}]
    inventory = {"generation": m["generation"], "workers": ["100-1000"], "before": ["100-1000"],
                 "after": ["100-1000"], "observer_source_sha256": "2" * 64}
    return m, [registration], [sample], transcript, inventory


class SnapshotTests(unittest.TestCase):
    def test_observer_initialization_failure_preserves_native_worker(self):
        from unittest.mock import Mock
        worker = SimpleNamespace(log=Mock())
        with patch.dict(adapter.os.environ, {"ACI0411_MANIFEST": "fixture-not-opened"}), patch.object(adapter, "load_manifest", side_effect=OSError("private path unavailable")):
            adapter.post_worker_init(worker)
        self.assertIsNone(adapter._observer)
        worker.log.warning.assert_called_once_with("ACI0411_DIAGNOSTIC_INIT_FAILED")
        adapter.post_request(worker, None, {}, SimpleNamespace(status="200 OK"))

    def test_only_fixed_resident_projection_no_getter_no_mutation(self):
        m = manifest()
        cache = ResidentCache()
        before = copy.deepcopy(cache.cache)
        result = module.resident_snapshot(cache, m)
        self.assertNotIn("must-not-export", json.dumps(result))
        self.assertEqual(cache.cache.keys(), before.keys())
        self.assertEqual(cache.cache[b"fixture|app_hooks"].value, before[b"fixture|app_hooks"].value)
        self.assertEqual(result["entries"]["app_hooks"]["state"], "RESIDENT_UNEXPIRED")

    def test_miss_expiry_placeholder_unhealthy_are_not_freshness(self):
        m = manifest()
        cache = ResidentCache()
        cache.cache.pop(b"fixture|app_hooks")
        cache.cache[b"fixture|server_script_map"].expiry = -1
        cache.healthy = False
        result = module.resident_snapshot(cache, m)
        self.assertFalse(result["healthy"])
        self.assertEqual(result["entries"]["app_hooks"]["state"], "CACHE_MISS_UNAVAILABLE")
        self.assertEqual(result["entries"]["server_script_map"]["state"], "EXPIRED_OR_PLACEHOLDER_UNAVAILABLE")
        self.assertEqual(module.resident_snapshot(None, m)["state"], "CLIENT_CACHE_NOT_INITIALIZED")

    def test_doc_event_tuple_keys_and_order_are_retained(self):
        m = manifest()
        result = module.project("app_hooks", {"doc_events": {
            ("Item", "Other"): {"onload": ["fixture.tuple_hook"]}, "*": {"debug": ["fixture.wildcard"]}}}, m)
        self.assertEqual(result["doc_events"][0]["key_kind"], "tuple")
        self.assertEqual(result["doc_events"][0]["keys"], ["Item", "Other"])
        self.assertEqual(result["doc_events"][1]["keys"], ["*"])

    def test_signed_fixed_request_rejects_scope_nonce_time_and_site_drift(self):
        m = manifest()
        now = int(time.time())
        token = module.proof(m, "a" * 32, now)
        self.assertEqual(module.verify_proof(m, token, now), "a" * 32)
        for mutation in (lambda x: x.update(generation="other_generation"),
                         lambda x: x["scope"].update(tenant="other"),
                         lambda x: x.update(site_host="other.localhost")):
            wrong = copy.deepcopy(m)
            mutation(wrong)
            self.assertIsNone(module.verify_proof(wrong, token, now))
        self.assertIsNone(module.verify_proof(m, token[:-1] + ("0" if token[-1] != "0" else "1"), now))
        self.assertIsNone(module.verify_proof(m, token, now + 31))

    def test_non_target_requests_do_not_write_or_observe(self):
        m = manifest()
        observer = module.Observer(m, "100-1000")
        env = {"REQUEST_METHOD": "GET", "PATH_INFO": module.IDENTITY_PATH, "HTTP_HOST": m["site_host"],
               module.HEADER: module.proof(m, "a" * 32, int(time.time()))}
        for key, value in [("REQUEST_METHOD", "POST"), ("PATH_INFO", "/api/method/frappe.sessions.clear"),
                           ("HTTP_HOST", "other.localhost"), ("QUERY_STRING", "method=arbitrary"), (module.HEADER, "bad")]:
            with self.subTest(key=key), patch.object(observer, "_record") as write:
                self.assertFalse(observer.observe({**env, key: value}, "200 OK", ResidentCache()))
                write.assert_not_called()
        with patch.object(observer, "_record") as write:
            self.assertFalse(observer.observe(env, "403 FORBIDDEN", ResidentCache()))
            write.assert_not_called()

    def test_receipt_failure_never_counts_as_success_and_limit_is_bounded(self):
        m = manifest()
        observer = module.Observer(m, "100-1000")
        env = {"REQUEST_METHOD": "GET", "PATH_INFO": module.IDENTITY_PATH, "HTTP_HOST": m["site_host"],
               module.HEADER: module.proof(m, "a" * 32, int(time.time()))}
        with patch.object(observer, "_record", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                observer.observe(env, 200, ResidentCache())
        self.assertEqual(observer.count, 0)
        observer.count = m["max_records"]
        with patch.object(observer, "_record") as write:
            self.assertFalse(observer.observe(env, 200, ResidentCache()))
            write.assert_not_called()

    def test_manifest_bounds_and_projection_types(self):
        m = manifest()
        for change in [{"expires_at": m["created_at"] + 1801}, {"cache_prefix": "../bad|"},
                       {"key_hex": "short"}, {"max_records": 10000}, {"doctypes": ["Item", "Item"]}]:
            with self.subTest(change=list(change)):
                with self.assertRaises(ValueError):
                    module.validate_manifest({**m, **change})
        for data in [{"has_permission": []}, {"has_permission": {"Item": object()}}]:
            with self.assertRaises(ValueError):
                module.project("app_hooks", data, m)

    def test_offline_correlated_samples_never_clear_history(self):
        result = verify(*packet())
        self.assertEqual(result["status"], "CORRELATED_RESIDENT_SAMPLES_VERIFIED")
        self.assertFalse(result["history_read_authorized"])
        self.assertFalse(result["all5_400_requirements_proven"])
        self.assertFalse(result["atomic_snapshot_proven"])

    def test_verifier_fail_closed_adversarial_receipts(self):
        mutations = {
            "forged-signature": lambda p: p[2][0].update(receipt_hmac_sha256="0" * 64),
            "wrong-native-actor": lambda p: p[3][0].update(actor="other"),
            "missing-native-request": lambda p: p[3].clear(),
            "missing-worker-registration": lambda p: p[1].clear(),
            "missing-worker-sample": lambda p: p[2].clear(),
            "changed-worker-inventory": lambda p: p[4].update(after=["101-1001"]),
            "generation-drift": lambda p: p[4].update(generation="other_generation"),
            "duplicate-sample": lambda p: p[2].append(copy.deepcopy(p[2][0])),
            "wrong-observer-source": lambda p: p[4].update(observer_source_sha256="9" * 64),
            "native-denial": lambda p: p[3][0].update(status=403),
            "orphan-native-request": lambda p: p[3].append({**p[3][0], "nonce": "b" * 32}),
        }
        for name, mutate in mutations.items():
            data = list(packet())
            mutate(data)
            with self.subTest(name=name), self.assertRaises(ValueError):
                verify(*data)
        for state in ("CACHE_MISS_UNAVAILABLE", "EXPIRED_OR_PLACEHOLDER_UNAVAILABLE"):
            data = list(packet())
            value = {k: v for k, v in data[2][0].items() if k != "receipt_hmac_sha256"}
            value["snapshot"]["entries"]["app_hooks"]["state"] = state
            data[2][0] = signed(value, data[0])
            with self.subTest(state=state), self.assertRaises(ValueError):
                verify(*data)

    def test_divergent_signed_worker_projections_are_rejected(self):
        data = list(packet())
        m, registrations, samples, transcript, inventory = data
        second = copy.deepcopy(samples[0])
        second.update(worker="101-1001", nonce="b" * 32)
        entry = second["snapshot"]["entries"]["app_hooks"]
        entry["projection"]["has_permission"].append({"key_kind": "string", "keys": ["Item"], "value": ["fixture.changed"]})
        entry["projection_sha256"] = module.digest(entry["projection"])
        second.pop("receipt_hmac_sha256")
        samples.append(signed(second, m))
        registration = {k: v for k, v in registrations[0].items() if k != "receipt_hmac_sha256"}
        registration["worker"] = "101-1001"
        registrations.append(signed(registration, m))
        transcript.append({**transcript[0], "nonce": "b" * 32})
        for key in ("workers", "before", "after"):
            inventory[key] = ["100-1000", "101-1001"]
        with self.assertRaisesRegex(ValueError, "WORKER_PROJECTIONS_DIVERGENT"):
            verify(*data)


if __name__ == "__main__":
    unittest.main()
