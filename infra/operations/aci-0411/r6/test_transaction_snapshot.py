"""R6 candidate-only regressions; no MariaDB, Docker, SSH or ERP calls."""
import base64
import copy
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch

from job_contract import (PROTOCOL, PROOF_BOUNDARY, FLAGS, FROZEN_R2, SOURCE_FILES, TABLES,
                          canonical, digest, validate_gate, validate_plan, source_hash, execution_context)
from native_job import native_argv
from archive_projection import project_archive
from prepare_job import build_plan
from test_native_job import approval_manifest, fixture_sql, SCOPE, ITEMS


class TransactionSnapshotTests(unittest.TestCase):
    def test_only_single_transaction_flags_no_global_lock_or_flush(self):
        argv = native_argv('/usr/bin/mariadb-dump', '/tmp/fixed/native-client.cnf',
                           {'db_name': 'fixed_db', 'db_user': 'fixed_user', 'db_host': 'db', 'db_port': 3306, 'db_socket': None})
        self.assertEqual(argv[1], '--defaults-file=/tmp/fixed/native-client.cnf')
        self.assertEqual(argv[-len(FLAGS)-1:-1], FLAGS)
        self.assertIn('--single-transaction', argv)
        self.assertIn('--no-tablespaces', argv)
        for flag in ['--lock-all-tables', '--lock-tables', '--skip-single-transaction', '--flush-logs',
                     '--master-data', '--dump-slave', '--force', '--password']:
            self.assertNotIn(flag, argv)

    def test_approval_rejects_old_global_lock_or_expanded_permission(self):
        m, a = approval_manifest(); validate_gate(m, a, '3' * 64, '4' * 64)
        changes = [('kind', 'ACI0411_R5_NATIVE_JOB_EXECUTION_APPROVAL'),
                   ('transaction_snapshot_limitations_acknowledged', False),
                   ('permission_expansion_authorized', True), ('global_read_lock_authorized', True),
                   ('no_global_lock_fallback', False), ('no_grant_or_root_fallback', False)]
        for key, value in changes:
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate_gate(m, {**a, key: value}, '3' * 64, '4' * 64)
        for key, value in [('protocol', 'ACI0411_NATIVE_GLOBAL_LOCK_V1'), ('max_seconds', 31), ('max_bytes', 2**30)]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate_gate({**m, key: value}, a, '3' * 64, '4' * 64)

    def test_non_innodb_anywhere_in_archive_and_lock_statements_fail_closed(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'synthetic.sql.gz'
            variants = [fixture_sql().replace('ENGINE=InnoDB', 'ENGINE=' + engine, 1)
                        for engine in ['MyISAM', 'MEMORY', 'Aria', 'TokuDB', 'UNKNOWN']]
            extra = 'CREATE TABLE `outside_contract` (\n `name` text\n) ENGINE=MyISAM;\n'
            variants.append(fixture_sql().replace('-- Dump completed', extra + '-- Dump completed'))
            for operation in ['LOCK TABLES `tabUser` READ;', 'UNLOCK TABLES;', 'FLUSH TABLES WITH READ LOCK;']:
                variants.append(fixture_sql().replace('-- Dump completed', operation + '\n-- Dump completed'))
            for i, text in enumerate(variants):
                path.write_bytes(gzip.compress(text.encode(), mtime=0)); path.chmod(0o600)
                with self.subTest(case=i), self.assertRaises(ValueError):
                    project_archive(path, source_hash(path), SCOPE, ITEMS)

    def test_snapshot_label_never_claims_global_lock_or_ddl_exclusion(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'synthetic.sql.gz';path.write_bytes(gzip.compress(fixture_sql().encode(), mtime=0));path.chmod(0o600)
            result = project_archive(path, source_hash(path), SCOPE, ITEMS)
        self.assertTrue(result['single_transaction'])
        self.assertEqual(result['consistency_method'], 'NATIVE_INNODB_SINGLE_TRANSACTION')
        self.assertTrue(result['snapshot_id'].startswith('native-innodb-transaction:'))
        self.assertEqual(result['proof_boundary'], PROOF_BOUNDARY)
        self.assertFalse(result['proof_boundary']['global_read_lock'])
        self.assertFalse(result['proof_boundary']['concurrent_ddl_absence_proven'])
        self.assertFalse(result['proof_boundary']['schema_stability_proven'])
        self.assertFalse(result['history_read_authorized'])
        self.assertFalse(result['entire_database_catalog_visibility_proven'])

    def project_text(self, text):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'synthetic.sql.gz'
            path.write_bytes(gzip.compress(text.encode(), mtime=0)); path.chmod(0o600)
            return project_archive(path, source_hash(path), SCOPE, ITEMS)

    def test_allowlisted_myisam_and_sequences_reported_outside_snapshot(self):
        extra = ('DROP TABLE IF EXISTS `tabError Log`;\nCREATE TABLE `tabError Log` (\n `name` text\n) ENGINE=MyISAM DEFAULT CHARSET=utf8mb4;\n'
                 "INSERT INTO `tabError Log` VALUES ('SYNTHETIC-ERROR');\n"
                 'CREATE TABLE `__global_search` (\n `name` text\n) ENGINE=MyISAM;\n'
                 'DROP SEQUENCE IF EXISTS `fixture_id_seq`;\n'
                 'CREATE SEQUENCE `fixture_id_seq` start with 1 minvalue 1 maxvalue 9223372036854775806 increment by 1 nocache nocycle ENGINE=InnoDB;\n'
                 'DO SETVAL(`fixture_id_seq`, 1, 0);\n')
        result = self.project_text(fixture_sql().replace('-- Dump completed', extra + '-- Dump completed'))
        self.assertEqual(set(result['table_inventory']), set(TABLES))
        tables = result['non_snapshot_objects']['tables']
        self.assertEqual(set(tables), {'tabError Log', '__global_search'})
        self.assertEqual((tables['tabError Log']['engine'], tables['tabError Log']['rows']), ('MyISAM', 1))
        self.assertTrue(all(v['in_transaction_snapshot'] is False for v in tables.values()))
        sequence = result['non_snapshot_objects']['sequences']['fixture_id_seq']
        self.assertEqual(sequence['engine'], 'InnoDB')
        self.assertIs(sequence['value_in_transaction_snapshot'], False)
        self.assertFalse(result['proof_boundary']['non_snapshot_tables_consistent'])
        self.assertFalse(result['proof_boundary']['sequence_values_consistent'])
        self.assertNotIn('SYNTHETIC-ERROR', json.dumps(result))

    def test_non_allowlisted_engine_and_malformed_sequences_fail_closed(self):
        create = 'CREATE SEQUENCE `s` start with 1 minvalue 1 maxvalue 9 increment by 1 nocache nocycle ENGINE=InnoDB;\n'
        cases = ['CREATE TABLE `tabError Log` (\n `name` text\n) ENGINE=Aria;\n',
                 'CREATE TABLE `tabError Logs` (\n `name` text\n) ENGINE=MyISAM;\n',
                 create.replace('ENGINE=InnoDB', 'ENGINE=MyISAM') + 'DO SETVAL(`s`, 1, 0);\n',
                 create,
                 'DO SETVAL(`s`, 1, 0);\n',
                 create + 'DO SETVAL(`s`, 1, 0);\nDO SETVAL(`s`, 2, 0);\n',
                 create + 'DO SETVAL(`s`, 1, 2);\n',
                 create + 'DO SETVAL(`s`, (SELECT 1), 0);\n',
                 create + create + 'DO SETVAL(`s`, 1, 0);\n',
                 create.replace('`s`', '`tabItem`') + 'DO SETVAL(`tabItem`, 1, 0);\n',
                 create.replace('nocycle', 'nocycle COMMENT \'x\'') + 'DO SETVAL(`s`, 1, 0);\n',
                 create + 'DO SETVAL(`s`, 1, 0);\nCREATE TABLE `s` (\n `name` text\n) ENGINE=InnoDB;\n',
                 'DROP SEQUENCE `s`;\n']
        for i, extra in enumerate(cases):
            with self.subTest(case=i), self.assertRaises(ValueError):
                self.project_text(fixture_sql().replace('-- Dump completed', extra + '-- Dump completed'))
        for table in sorted(TABLES):
            sql = re.sub(r'(CREATE TABLE `' + re.escape(table) + r'` \([^;]*\) )ENGINE=InnoDB', r'\1ENGINE=MyISAM', fixture_sql(), count=1)
            self.assertNotEqual(sql, fixture_sql())
            with self.subTest(table=table), self.assertRaises(ValueError):
                self.project_text(sql)

    def test_frozen_launcher_guard_and_r2_bytes_preserved(self):
        root = Path(__file__).parent
        for name in ['launch_job.py', 'process_guard.py']:
            self.assertEqual((root / name).read_bytes(), (root.parent / 'r5' / name).read_bytes())
        for name, expected in FROZEN_R2.items():
            self.assertEqual(source_hash(root.parent / name), expected)

    def test_actual_plan_builder_selects_r6_source_but_frozen_transport_layout(self):
        # Exercise the real preparer. Only Git object retrieval is substituted;
        # every source, input, approval and plan hash is validated normally.
        root = Path(__file__).parent
        files = {**{'r5/' + n: (root / n).read_bytes() for n in SOURCE_FILES},
                 **{n: (root.parent / n).read_bytes() for n in FROZEN_R2}}
        m, approval = approval_manifest();layout = m['execution_context']['layout']
        native_layout = {**layout, 'native_sources': [{'path': 'frappe/config.py', 'raw_sha256': 'a' * 64}]}
        original = canonical({'scope': {k: v for k, v in SCOPE.items() if k != 'user'}, 'items': ITEMS})
        config = canonical({'scope': SCOPE});review = b'SYNTHETIC_INDEPENDENT_REVIEW_ONLY'
        context = {'consistency_protocol': PROTOCOL, 'layout': layout, 'native_sources': {'frappe/config.py': 'a' * 64},
                   'scope': SCOPE, 'expected_services': {}, 'expected_image': 'SYNTHETIC',
                   'input_hashes': {'original-items.json': hashlib.sha256(original).hexdigest(),
                                   'r4-configuration.json': hashlib.sha256(config).hexdigest()}}
        approval.update(bundle_sha256=digest({n: hashlib.sha256(raw).hexdigest() for n, raw in files.items()}),
                        execution_context_sha256=digest(context), review_sha256=hashlib.sha256(review).hexdigest())
        inputs = {'native-layout.json': canonical(native_layout),
                  'config-loader-source.json': canonical({'path': 'frappe/config.py', 'raw_sha256': 'a' * 64}),
                  'r4-deployment.json': canonical({'after_services': {}, 'image_ID': 'SYNTHETIC'}),
                  'owner-approval.json': canonical(approval), 'independent-review.md': review,
                  'original-items.json': original, 'r4-configuration.json': config}
        calls = []
        def fixed_git(args):
            calls.append(args[-1]);relative = args[-1].split(':infra/operations/aci-0411/')[1]
            key = 'r5/' + relative[3:] if relative.startswith('r6/') else relative
            return files[key]
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d);index = {}
            for name, raw in inputs.items():
                path = folder / name;path.write_bytes(raw);path.chmod(0o600)
                index[name] = {'path': str(path), 'sha256': source_hash(path)}
            path = folder / 'index.json';path.write_bytes(canonical(index));path.chmod(0o600)
            with patch('prepare_job.subprocess.check_output', side_effect=fixed_git):
                result = build_plan(folder, 'b' * 40, path, source_hash(path), folder / 'plan.json')
            plan = json.loads((folder / 'plan.json').read_bytes())
        self.assertEqual(plan['consistency_protocol'], PROTOCOL)
        self.assertEqual(execution_context(plan), context)
        self.assertEqual(result['bundle_sha256'], approval['bundle_sha256'])
        self.assertEqual(len(calls), 11)
        self.assertEqual(sum(':infra/operations/aci-0411/r6/' in p for p in calls), 7)
        for changed in [dict(plan, consistency_protocol='ACI0411_NATIVE_GLOBAL_LOCK_V1'),
                        {k: v for k, v in plan.items() if k != 'consistency_protocol'}]:
            with self.assertRaises(ValueError):
                validate_plan(changed, plan['inputs']['owner-approval.json']['sha256'], plan['inputs']['independent-review.md']['sha256'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
