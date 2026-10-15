"""Linux-only standard-library regressions. All data/processes are synthetic.

No ERP, DB, Redis, Docker mutation, native dump, or permission grant is exercised.
"""
import ast
import copy
import gzip
import hashlib
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest
from unittest.mock import patch
from job_contract import (TABLES, LIMIT, FLAGS, FROZEN_R2, SOURCE_FILES, PROTOCOL, Journal,
                          canonical, digest, private_read, strict_json, validate_gate, validate_plan,
                          execution_context, verify_journal, source_hash, write_new, PROOF_BOUNDARY)
from native_job import native_argv, password_option, stream_native
from archive_projection import project_archive
from reconcile import verify_job
import launch_job

SCOPE = {'tenant': 'fixture-tenant', 'clinic': 'fixture-clinic', 'user': 'fixture-inspector@example.invalid'}
ITEMS = [{'item_code': 'FIXTURE-' + str(n), 'stock_uom': 'Box'} for n in range(3)]

def approval_manifest():
    now = int(time.time())
    layout = {'uid': 1000, 'gid': 1000, 'site_host': 'erp.internal', 'database_identity_sha256': 'd' * 64,
              'native_binary_path': '/usr/bin/mariadb-dump', 'native_binary_sha256': 'e' * 64,
              'native_binary_version': 'SYNTHETIC', 'r4_manifest_sha256': 'f' * 64, 'r4_capture_sha256': 'a' * 64}
    m = {**layout, 'protocol': PROTOCOL, 'source_sha': 'b' * 40, 'run_id': 'aci0411_r5_' + 'c' * 24,
         'key_hex': 'd' * 64, 'scope': SCOPE, 'max_seconds': 30, 'max_bytes': LIMIT,
         'created_at': now, 'expires_at': now + 900, 'required_tables': sorted(TABLES),
         'frozen_r2_sources': FROZEN_R2, 'sources': {n: 'e' * 64 for n in SOURCE_FILES},
         'native_sources': {'frappe/config.py': 'a' * 64}, 'original_items_sha256': '1' * 64,
         'r4_configuration_sha256': '2' * 64, 'owner_approval_sha256': '3' * 64, 'review_sha256': '4' * 64}
    m['execution_context'] = {'consistency_protocol': PROTOCOL, 'layout': layout, 'native_sources': m['native_sources'], 'scope': SCOPE,
          'expected_services': {}, 'expected_image': 'SYNTHETIC',
          'input_hashes': {'original-items.json': '1' * 64, 'r4-configuration.json': '2' * 64}}
    a = {'kind': 'ACI0411_R6_INNODB_SNAPSHOT_EXECUTION_APPROVAL', 'decision': 'APPROVED',
         'principal': 'project_owner@ai-clinic-os', 'source_sha': m['source_sha'], 'run_id': m['run_id'],
         'review_sha256': m['review_sha256'], 'scope': SCOPE, 'max_seconds': 30, 'expires_at': now + 900,
         'decision_evidence': 'SYNTHETIC_UNIT_FIXTURE_ONLY', 'native_backup_connection_acknowledged': True,
         'transaction_snapshot_limitations_acknowledged': True, 'permission_expansion_authorized': False,
         'global_read_lock_authorized': False, 'no_global_lock_fallback': True, 'existing_site_identity_only': True,
         'no_grant_or_root_fallback': True, 'execution_context_sha256': digest(m['execution_context']),
         'bundle_sha256': digest({**{'r5/' + k: v for k, v in m['sources'].items()}, **FROZEN_R2})}
    return m, a

def fixture_sql():
    columns = {
      'tabUser': ['name', 'enabled', 'user_type', 'modified', 'role_profile_name'],
      'tabHas Role': ['parenttype', 'parent', 'role'],
      'tabUser Permission': ['user', 'allow', 'for_value', 'applicable_for', 'is_default', 'hide_descendants', 'modified'],
      'tabDefaultValue': ['parent', 'defkey', 'defvalue'],
      'tabItem': ['name', 'item_code', 'stock_uom', 'disabled', 'custom_ai_clinic_tenant_id', 'custom_ai_clinic_clinic_id', 'modified']}
    rows = {'tabUser': [[SCOPE['user'], '1', 'System User', '2026-10-15 00:00:00', None]],
            'tabHas Role': [['User', SCOPE['user'], 'Fixture Role']],
            'tabDefaultValue': [['__global', 'installed_apps', '["frappe","erpnext"]']],
            'tabItem': [[v['item_code'], v['item_code'], 'Box', '0', SCOPE['tenant'], SCOPE['clinic'], '2026-10-15 00:00:00'] for v in ITEMS]}
    def literal(v):
        return 'NULL' if v is None else "'" + v.replace('\\', '\\\\').replace("'", "\\'") + "'"
    result = '-- SYNTHETIC: never an ERP backup\n'
    for table in sorted(TABLES):
        names = columns.get(table, ['name'])
        result += 'CREATE TABLE `' + table + '` (\n' + ',\n'.join(' `' + n + '` text' for n in names) + '\n) ENGINE=InnoDB;\n'
        for row in rows.get(table, [['SYNTHETIC-HISTORY']] if table not in columns else []):
            result += 'INSERT INTO `' + table + '` VALUES (' + ','.join(map(literal, row)) + ');\n'
    return result + '-- Dump completed on 2026-10-15 00:00:01\n'

class ProtocolTests(unittest.TestCase):
    def test_owner_exact_layout_gate(self):
        m, a = approval_manifest()
        validate_gate(m, a, '3' * 64, '4' * 64)
        for key, value in [('decision', 'PENDING'), ('source_sha', '0' * 40), ('run_id', 'wrong'),
                           ('scope', {}), ('expires_at', 0), ('transaction_snapshot_limitations_acknowledged', False),
                           ('native_backup_connection_acknowledged', False), ('bundle_sha256', '0' * 64),
                           ('execution_context_sha256', '0' * 64), ('principal', 'codex@host')]:
            with self.subTest(field=key), self.assertRaises(ValueError):
                altered = {**a, key: value}
                validate_gate(m, altered, '3' * 64, '4' * 64)
        for field, value in [('site_host', '..'), ('uid', 0), ('max_seconds', 31), ('required_tables', []),
                             ('native_binary_path', '/usr/bin/mysql'), ('original_items_sha256', '0' * 64)]:
            with self.subTest(manifest=field), self.assertRaises(ValueError):
                validate_gate({**m, field: value}, a, '3' * 64, '4' * 64)

    def test_strict_json(self):
        for raw in ['{"x":1,"x":2}', '{"x":NaN}', '{"x":Infinity}', '{"x":-Infinity}', '{"x":1e999}']:
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                strict_json(raw)
        self.assertEqual(strict_json('{"x":1}'), {'x': 1})

    def test_closed_plan_refuses_before_stage(self):
        with self.assertRaises(ValueError):
            validate_plan({'kind': 'ACI0411_R5_REVIEWED_NATIVE_JOB_PLAN', 'bundle_files': {'r5/evil.py': {}}}, '', '')

    def test_native_argv_and_password_not_in_argv(self):
        db = {'db_name': 'fixture_db', 'db_user': 'fixture_user', 'db_host': 'db', 'db_port': 3306, 'db_socket': None}
        argv = native_argv('/usr/bin/mariadb-dump', '/tmp/fixture/native-client.cnf', db)
        self.assertEqual(argv[-len(FLAGS)-1:-1], FLAGS)
        self.assertEqual(argv[1], '--defaults-file=/tmp/fixture/native-client.cnf')
        self.assertFalse(any('--force' in v or '--password' in v for v in argv))
        self.assertEqual(password_option('a"\\\n'), b'[client]\npassword="a\\"\\\\\\n"\n')
        with self.assertRaises(ValueError):
            native_argv('x', 'y', {**db, 'db_name': '--all-databases'})
        with self.assertRaises(ValueError):
            password_option('bad\0value')

    def test_audit_mutation_and_failure_never_complete(self):
        m, _ = approval_manifest()
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'audit.jsonl'
            j = Journal(p, m)
            for event in ['JOB_STARTED', 'CONFIG_BOUND', 'NATIVE_STARTED', 'NATIVE_EXITED', 'ARCHIVE_VALIDATED', 'JOB_COMPLETED']:
                j.emit(event, synthetic=True)
            j.close()
            raw = p.read_bytes()
            self.assertEqual(len(verify_journal(raw, m)), 6)
            for bad in [raw.replace(b'true', b'false', 1), b'\n'.join(raw.splitlines()[:-1]), raw + raw.splitlines()[0] + b'\n']:
                with self.assertRaises(ValueError):
                    verify_journal(bad, m)
            p2 = Path(d) / 'failed.jsonl'; j = Journal(p2, m); j.emit('JOB_FAILED'); j.close()
            with self.assertRaises(ValueError):
                verify_journal(p2.read_bytes(), m)

    def test_generated_stage_execute_probe_and_postcheck_compile(self):
        tree = ast.parse(Path(__file__).with_name('launch_job.py').read_text())
        names = {'stage', 'execute', 'probe', 'code'}; seen = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name) and node.targets[0].id in names:
                constants = [n.value for n in ast.walk(node.value) if isinstance(n, ast.Constant) and isinstance(n.value, str) and '\n' in n.value]
                if not constants: continue
                source = max(constants, key=len)
                for key, value in [('EXPECTED_EXE', repr('e' * 64)), ('EXPECTED', repr('e' * 64)), ('TARGET', repr('fixture')), ('PLAN', repr({})), ('BUNDLE', repr('/tmp/fixture')), ('PREPARED', repr({})), ('RUN', repr('/tmp/fixture'))]:
                    source = source.replace(key, value)
                generated = textwrap.dedent(source).lstrip()
                compile(generated, '<generated-' + node.targets[0].id + '>', 'exec')
                values = [n.value for n in ast.walk(ast.parse(generated)) if isinstance(n, ast.Constant) and isinstance(n.value, bytes)]
                if node.targets[0].id in ('probe', 'code'): self.assertIn(b'\0', values)
                if node.targets[0].id == 'execute': self.assertIn(b'\n', values)
                seen.add(node.targets[0].id)
        self.assertEqual(seen, names)

class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.addCleanup(self.temp.cleanup)
        self.p = Path(self.temp.name) / 'archive.sql.gz'

    def project(self, sql=None):
        self.p.write_bytes(gzip.compress((sql if sql is not None else fixture_sql()).encode(), mtime=0)); self.p.chmod(0o600)
        return project_archive(self.p, source_hash(self.p), SCOPE, ITEMS)

    def test_complete_contract_has_no_history_rows_or_old_freshness(self):
        value = self.project()
        self.assertEqual(len(value['table_inventory']), 13)
        self.assertEqual(value['table_inventory']['tabStock Ledger Entry']['rows'], 1)
        self.assertEqual(value['history_rows_exported'], 0)
        self.assertTrue(value['single_transaction'])
        self.assertEqual(value['proof_boundary'], PROOF_BOUNDARY)
        for key in ['history_read_authorized', 'historical_cache_freshness_proven', 'entire_database_catalog_visibility_proven']:
            self.assertIs(value[key], False)
        self.assertNotIn('SYNTHETIC-HISTORY', json.dumps(value))

    def test_bad_schema_scope_sql_or_missing_footer_rejected(self):
        sql = fixture_sql()
        variants = [sql.replace('ENGINE=InnoDB', 'ENGINE=MyISAM', 1), sql.replace('CREATE TABLE `tabUser`', 'CREATE TABLE `otherUser`'),
                    sql.replace('ENGINE=InnoDB', "ENGINE=MyISAM COMMENT='ENGINE=InnoDB'", 1),
                    sql.replace('`parent` text', "`parent` text COMMENT 'ENGINE=InnoDB'").replace('ENGINE=InnoDB;', 'ENGINE=MyISAM;', 1),
                    sql.replace('ENGINE=InnoDB', 'ENGINE=InnoDB ENGINE=MyISAM', 1),
                    sql.replace('ENGINE=InnoDB', 'DEFAULT CHARSET=utf8mb4', 1),
                    sql[:sql.index('-- Dump completed')], sql.replace(SCOPE['tenant'], 'wrong-tenant'),
                    sql.replace('ENGINE=InnoDB', 'ENGINE=InnoDB;\nCREATE TABLE `tabUser` (\n `name` text\n) ENGINE=InnoDB', 1),
                    sql.replace('-- Dump completed', 'SELECT 1;\n-- Dump completed'),
                    sql.replace('-- Dump completed', '/*!50000 DELETE FROM `tabUser` */;\n-- Dump completed'),
                    sql.replace('INSERT INTO `tabUser` VALUES', 'INSERT INTO `tabUser` (`name`) VALUES'),
                    sql.replace('INSERT INTO `tabUser` VALUES', 'INSERT INTO `tabUser` VALUES (NOW());\nINSERT INTO `tabUser` VALUES')]
        for i, variant in enumerate(variants):
            with self.subTest(case=i), self.assertRaises(ValueError):
                self.project(variant)
        self.project(sql.replace('ENGINE=InnoDB', "ENGINE=InnoDB COMMENT='ENGINE=MyISAM, a ) fake close'", 1))

    def test_crc_hash_size_symlink_and_mode_rejected(self):
        self.project()
        with self.assertRaises(ValueError):
            project_archive(self.p, '0' * 64, SCOPE, ITEMS)
        self.p.chmod(0o644)
        with self.assertRaises(ValueError):
            project_archive(self.p, source_hash(self.p), SCOPE, ITEMS)
        self.p.chmod(0o600)
        with patch('archive_projection.LIMIT', 20), self.assertRaises(ValueError):
            project_archive(self.p, source_hash(self.p), SCOPE, ITEMS)
        raw = self.p.read_bytes(); self.p.write_bytes(raw[:-4])
        with self.assertRaises((EOFError, OSError, ValueError)):
            project_archive(self.p, source_hash(self.p), SCOPE, ITEMS)
        alias = self.p.with_name('link.gz'); alias.symlink_to(self.p)
        with self.assertRaises(OSError):
            project_archive(alias, '', SCOPE, ITEMS)

    def test_private_fifo_rejected_without_blocking(self):
        fifo = self.p.with_name('fifo'); os.mkfifo(fifo, 0o600)
        with self.assertRaises(ValueError):
            private_read(fifo)

    def test_nonempty_up_requires_native_expansion(self):
        from verify_evidence import compare_snapshot
        value = self.project(); selected = value['selected_configuration']; u = selected['user'][0]
        before = {'user': {**u, 'role_profiles': [], 'explicit_roles': selected['roles']}, 'items': selected['items'],
                  'native_installed_app_order': selected['installed_apps'][0], 'all_user_permissions': {'count': 0, 'rows': []}}
        selected['user_permissions'] = [{'allow': 'Warehouse', 'for_value': 'FIXTURE'}]
        with self.assertRaisesRegex(ValueError, 'NONEMPTY_USER_PERMISSION'):
            compare_snapshot(value, [], {'scope': SCOPE, 'before': before, 'after': before, 'selected_configuration_equal': True})

    def test_complete_replay_and_independent_witness_mismatch(self):
        # Synthetic root witness is explicitly substituted; this tests protocol
        # replay, never claims an actual root/native MariaDB observation.
        snapshot = self.project(); run = self.p.parent
        m, approval = approval_manifest()
        db = {'site': 'erp.internal', 'db_name': 'fixture_db', 'db_user': 'fixture_user', 'db_host': 'db', 'db_port': 3306, 'db_socket': None}
        m['database_identity_sha256'] = digest(db)
        m['execution_context']['layout']['database_identity_sha256'] = digest(db)
        original = {'scope': {k: v for k, v in SCOPE.items() if k != 'user'}, 'items': ITEMS}
        write_new(run / 'original.json', canonical(original))
        m['original_items_file'] = str(run / 'original.json'); m['original_items_sha256'] = source_hash(run / 'original.json')
        m['execution_context']['input_hashes']['original-items.json'] = m['original_items_sha256']
        approval['execution_context_sha256'] = digest(m['execution_context'])
        write_new(run / 'approval.json', canonical(approval)); m['owner_approval_file'] = str(run / 'approval.json')
        m['owner_approval_sha256'] = source_hash(run / 'approval.json')
        write_new(run / 'snapshot.json', canonical(snapshot)); write_new(run / 'native.stderr', b'')
        guard = {'reason': 'NATIVE_EXITED', 'native_identity': '123-fixture'}
        write_new(run / 'guard.json', canonical(guard))
        argv = native_argv(m['native_binary_path'], run / 'native-client.cnf', db)
        witness = {'observation': {'native_identity': '123-fixture', 'native_exe_sha256': m['native_binary_sha256'],
                    'native_argv_sha256': digest(argv), 'manifest_sha256': '5' * 64, 'run_id': m['run_id']}}
        journal = Journal(run / 'audit.jsonl', m)
        journal.emit('JOB_STARTED', manifest_sha256='5' * 64, source_sha=m['source_sha'], scope=SCOPE)
        journal.emit('CONFIG_BOUND', database_identity=db, database_identity_sha256=digest(db), native_sources=m['native_sources'])
        journal.emit('NATIVE_STARTED', effective_argv=argv, identity='123-fixture', exe_sha256=m['native_binary_sha256'], uid=1000,
                     deadline_monotonic_ns=time.monotonic_ns() + 30_000_000_000)
        journal.emit('NATIVE_EXITED', exit_code=0, gzip_close_and_fsync_completed=True, guard=guard,
                     stderr_sha256=source_hash(run / 'native.stderr'), archive_sha256=source_hash(self.p), host_witness_sha256='6' * 64)
        journal.emit('ARCHIVE_VALIDATED', archive_sha256=source_hash(self.p), snapshot_sha256=source_hash(run / 'snapshot.json'),
                     table_inventory_sha256=digest(snapshot['table_inventory']), required_tables=sorted(TABLES),
                     non_snapshot_objects_sha256=digest(snapshot['non_snapshot_objects']))
        journal.emit('JOB_COMPLETED', archive_sha256=source_hash(self.p), method='NATIVE_INNODB_SINGLE_TRANSACTION', single_transaction=True, proof_boundary=dict(PROOF_BOUNDARY),
                     history_read_authorized=False, historical_cache_freshness_proven=False); journal.close()
        with patch('reconcile.root_witness', return_value=(witness, '6' * 64)):
            replayed = verify_job(m, '5' * 64, run)
            self.assertEqual(replayed['table_inventory'], snapshot['table_inventory'])
            self.assertFalse(replayed['history_read_authorized'])
            original_audit = (run / 'audit.jsonl').read_bytes()
            events = [json.loads(line) for line in original_audit.splitlines()]
            for field, value in [('method', 'NATIVE_LOCK_ALL_TABLES'), ('single_transaction', False),
                                 ('proof_boundary', {**PROOF_BOUNDARY, 'global_read_lock': True}),
                                 ('proof_boundary', {**PROOF_BOUNDARY, 'schema_stability_proven': True}),
                                 ('proof_boundary', {**PROOF_BOUNDARY, 'non_snapshot_tables_consistent': True}),
                                 ('proof_boundary', {**PROOF_BOUNDARY, 'sequence_values_consistent': True})]:
                # Re-sign a synthetically false completion: the consumer must
                # reject its meaning, not only detect a broken signature.
                (run / 'audit.jsonl').unlink(); changed = Journal(run / 'audit.jsonl', m)
                for row in events:
                    data = {**row['data'], field: value} if row['event'] == 'JOB_COMPLETED' else row['data']
                    changed.emit(row['event'], **data)
                changed.close()
                with self.subTest(false_completion=field), self.assertRaisesRegex(ValueError, 'PROVENANCE'):
                    verify_job(m, '5' * 64, run)
            (run / 'audit.jsonl').unlink(); changed = Journal(run / 'audit.jsonl', m)
            for row in events:
                data = {**row['data'], 'non_snapshot_objects_sha256': '0' * 64} if row['event'] == 'ARCHIVE_VALIDATED' else row['data']
                changed.emit(row['event'], **data)
            changed.close()
            with self.assertRaisesRegex(ValueError, 'TABLE_COMMITMENTS_CHANGED'):
                verify_job(m, '5' * 64, run)
            (run / 'audit.jsonl').write_bytes(original_audit)
            witness['observation']['manifest_sha256'] = '0' * 64
            with self.assertRaisesRegex(ValueError, 'PROVENANCE'):
                verify_job(m, '5' * 64, run)

class ProcessTests(unittest.TestCase):
    def test_missing_witness_preserves_early_native_error(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):
                stream_native([sys.executable, '-B', '-c', "import sys,time;time.sleep(.05);sys.stderr.write('SYNTHETIC_RELOAD_DENIED');sys.exit(2)"],
                              d, max_seconds=.5, require_root_witness=True)
            self.assertEqual((Path(d) / 'native.stderr').read_bytes(), b'SYNTHETIC_RELOAD_DENIED')
            self.assertTrue((Path(d) / 'archive.partial.sql.gz').exists())

    def native(self, code, **options):
        with tempfile.TemporaryDirectory() as d:
            result = stream_native([sys.executable, '-B', '-c', 'import time;time.sleep(.05);' + code], d, **options)
            raw = gzip.decompress((Path(d) / 'archive.partial.sql.gz').read_bytes())
            self.assertEqual(result['guard']['reason'], 'NATIVE_EXITED')
            return raw, result

    def test_real_linux_pipe_compress_exit_guard(self):
        raw, result = self.native("import sys;sys.stdout.write('synthetic\\n'*1000)")
        self.assertEqual(raw, b'synthetic\n' * 1000)
        self.assertEqual(result['exit_code'], 0)

    def test_nonzero_bound_and_deadline_fail(self):
        for code, opts in [("raise SystemExit(3)", {}), ("print('x'*4096)", {'max_bytes': 100}),
                           ("time.sleep(5)", {'max_seconds': .2}), ("import sys;sys.stderr.write('x'*1048577)", {})]:
            with self.subTest(code=code), self.assertRaises(ValueError):
                self.native(code, **opts)

    def test_kernel_parent_death_before_guard_spawn(self):
        # Deliberately never create process_guard: kernel binding must cover it.
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / 'pid'
            code = ('import os,sys,time,subprocess;sys.path.insert(0,' + repr(str(Path(__file__).parent)) + ');'
                    'from process_guard import bind_parent_death;parent=os.getpid();'
                    'p=subprocess.Popen([sys.executable,"-c","import time;time.sleep(20)"],preexec_fn=lambda:bind_parent_death(parent),start_new_session=True);'
                    'open(' + repr(str(out)) + ',"w").write(str(p.pid));time.sleep(20)')
            parent = subprocess.Popen([sys.executable, '-B', '-c', code])
            try:
                deadline = time.monotonic() + 3
                while not out.exists() and time.monotonic() < deadline: time.sleep(.01)
                self.assertTrue(out.exists()); pid = int(out.read_text())
                parent.kill(); parent.wait()
                deadline = time.monotonic() + 3
                while time.monotonic() < deadline:
                    path = Path(f'/proc/{pid}/stat')
                    if not path.exists() or path.read_text().rsplit(')', 1)[1].split()[0] == 'Z': break
                    time.sleep(.01)
                else: self.fail('Native child survived producer death before watchdog startup')
            finally:
                if parent.poll() is None: parent.kill(); parent.wait()

class HostFailureTests(unittest.TestCase):
    @unittest.skipUnless(os.geteuid() == 0, 'Requires disposable Linux root-owned fixture, no ERP')
    def test_host_only_hmac_and_artifact_tampering(self):
        import hmac
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            state = {launch_job.BACKEND: {'ID': 'fixture-ID', 'image': 'fixture-image'}}
            plan = {'source_sha': 'a' * 40, 'run_id': 'SYNTHETIC', 'layout': {'native_binary_sha256': 'b' * 64},
                    'inputs': {'owner-approval.json': {'sha256': 'c' * 64}, 'independent-review.md': {'sha256': 'd' * 64}}}
            write_new(root / 'launch-plan.json', canonical(plan)); write_new(root / 'manifest.json', b'SYNTHETIC')
            observed = {'run_id': 'SYNTHETIC', 'native_exe_sha256': 'b' * 64, 'container_ID': 'fixture-ID', 'image_ID': 'fixture-image',
                        'manifest_sha256': source_hash(root / 'manifest.json')}
            key = b'k' * 32; write_new(root / 'host-witness-key.hex', key.hex().encode())
            witness = {'observation': observed, 'host_hmac_sha256': hmac.new(key, canonical(observed), hashlib.sha256).hexdigest()}
            write_new(root / 'host-native-process-witness.json', canonical(witness))
            write_new(root / 'host-witness-ack.json', canonical(witness))
            for name in ['audit.jsonl', 'native.stderr', 'guard.json', 'archive.sql.gz', 'snapshot.json', 'reconciliation.json']:
                write_new(root / name, b'SYNTHETIC')
            artifacts = [{'name': p.name, 'sha256': source_hash(p)} for p in root.iterdir()
                         if p.name in {'manifest.json', 'audit.jsonl', 'native.stderr', 'guard.json', 'host-witness-ack.json', 'archive.sql.gz', 'snapshot.json', 'reconciliation.json'}]
            record = {'source_sha': 'a' * 40, 'plan_sha256': source_hash(root / 'launch-plan.json'), 'owner_approval_sha256': 'c' * 64,
                      'review_sha256': 'd' * 64, 'before': state, 'after': state, 'all_ten_services_unchanged': True,
                      'native_job_exit': 0, 'failure': None, 'native_termination_postcheck': {'native_processes_remaining': 0}, 'private_artifacts': artifacts}
            write_new(root / 'host-witness.json', canonical(record))
            self.assertTrue(launch_job.verify_host(root)['host_signature_and_artifact_bindings_verified'])
            (root / 'archive.sql.gz').write_bytes(b'TAMPERED')
            with self.assertRaisesRegex(ValueError, 'ARTIFACT_CHANGED'): launch_job.verify_host(root)
            (root / 'archive.sql.gz').write_bytes(b'SYNTHETIC')
            witness['observation']['native_exe_sha256'] = '0' * 64
            (root / 'host-native-process-witness.json').write_bytes(canonical(witness))
            (root / 'host-witness-ack.json').write_bytes(canonical(witness))
            with self.assertRaisesRegex(ValueError, 'HOST_SIGNATURE'): launch_job.verify_host(root)

    def test_timeout_retains_failure_record_and_postcheck(self):
        # Substituted Docker boundary: validates host failure finalization only.
        import types
        with tempfile.TemporaryDirectory() as d:
            temp = Path(d); planfile = temp / 'plan.json'; runid = 'aci0411_r5_' + 'a' * 24
            state = {launch_job.BACKEND: {'ID': 'fixture', 'image': 'fixture-image', 'started': 'fixture-time',
                      'restarts': 0, 'state': 'running', 'health': 'healthy'}}
            plan = {'kind': 'ACI0411_R5_REVIEWED_NATIVE_JOB_PLAN', 'source_sha': 'b' * 40, 'run_id': runid,
                    'inputs': {'owner-approval.json': {'sha256': 'c' * 64}, 'independent-review.md': {'sha256': 'd' * 64}},
                    'expected_image': 'fixture-image', 'layout': {'native_binary_sha256': 'e' * 64},
                    'expected_services': {launch_job.BACKEND: {'ID': 'fixture', 'ImageID': 'fixture-image', 'StartedAt': 'fixture-time', 'RestartCount': 0}}}
            write_new(planfile, canonical(plan))
            real_path = Path
            def mapped(value):
                return temp if str(value) == '/var/lib/clinic-os/aci0411' else real_path(value)
            with patch('launch_job.Path', side_effect=mapped), patch('launch_job.private_read', return_value=canonical(plan)), \
                 patch('launch_job.validate_plan'), patch('launch_job.os.geteuid', return_value=0), \
                 patch('launch_job.service_state', return_value=state) as services, patch('launch_job.time.sleep'), \
                 patch('launch_job.execute_job', side_effect=subprocess.TimeoutExpired('SYNTHETIC', 1)), \
                 patch('launch_job.confirm_native_exit', return_value={'native_processes_remaining': 0}) as check, \
                 patch('launch_job.subprocess.run', return_value=types.SimpleNamespace(returncode=1)) as copies:
                with self.assertRaises(ValueError):
                    launch_job.launch(planfile, source_hash(planfile), 'c' * 64, 'd' * 64)
            record = strict_json((temp / ('r5-' + runid) / 'host-witness.json').read_bytes())
            self.assertEqual(record['failure'], 'NATIVE_EXECUTION_OR_WITNESS_FAILED')
            self.assertEqual(record['native_termination_postcheck'], {'native_processes_remaining': 0})
            self.assertEqual(services.call_count, 2); check.assert_called_once(); self.assertEqual(copies.call_count, 9)

    def test_container_symlink_and_hardlink_never_followed_or_chmod(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); target = root / 'HOST-PROTECTED'; target.write_bytes(b'unchanged'); target.chmod(0o644)
            link = root / 'container-artifact'; link.symlink_to(target)
            with self.assertRaises(ValueError): launch_job.retain_hash(link, normalize_mode=True)
            self.assertEqual(target.stat().st_mode & 0o777, 0o644); self.assertEqual(target.read_bytes(), b'unchanged')
            link.unlink(); os.link(target, link)
            with self.assertRaises(ValueError): launch_job.retain_hash(link, normalize_mode=True)
            self.assertEqual(target.stat().st_mode & 0o777, 0o644)
            link.unlink(); target.unlink(); link.write_bytes(b'private')
            self.assertEqual(launch_job.retain_hash(link, normalize_mode=True), hashlib.sha256(b'private').hexdigest())
            self.assertEqual(link.stat().st_mode & 0o777, 0o600)

if __name__ == '__main__':
    unittest.main(verbosity=2)
