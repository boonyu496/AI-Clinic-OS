"""R6-R2 regressions. Synthetic archives only; no database or network."""
import gzip
import tempfile
import unittest
from pathlib import Path
from job_contract import TABLES, source_hash
from archive_projection import project_archive
from permission_projection import CONTRACT_DOCTYPES, CONTRACT_RAW_SHA256, KNOWN_SCRIPT_TYPES, project_permission_evidence
from test_native_job import fixture_sql, SCOPE, ITEMS

def evidence_sql(rows):
    body = ''
    for table, columns, data in rows:
        body += 'CREATE TABLE `' + table + '` (\n' + ',\n'.join(' `' + c + '` text' for c in columns) + '\n) ENGINE=InnoDB;\n'
        for row in data:
            literal = ','.join('NULL' if v is None else "'" + v + "'" for v in row)
            body += 'INSERT INTO `' + table + '` VALUES (' + literal + ');\n'
    return fixture_sql().replace('-- Dump completed', body + '-- Dump completed')

# Independent copy of the original permission contract, not read from the module.
ORIGINAL_CONTRACT_SHA256 = '3dd3c58d17c3dbd50d4ac713ef6285bae6a6221b2da24c9667c0515d0d06d52b'
ORIGINAL_TARGETS = ['Item', 'Stock Ledger Entry', 'Bin', 'Stock Reservation Entry', 'Sales Order',
                    'Purchase Order', 'Material Request', 'Company', 'Warehouse', 'Server Script']
CONTRACT = {'contract_raw_sha256': ORIGINAL_CONTRACT_SHA256, 'target_doctypes': ORIGINAL_TARGETS}

DOCPERM_COLS = ('parent', 'role', 'permlevel', 'read', 'if_owner')
SHARE_COLS = ('share_doctype', 'user', 'read')
SCRIPT_COLS = ('name', 'script_type', 'reference_doctype', 'disabled', 'script')
BASE_ROWS = [
    ('tabDocPerm', DOCPERM_COLS, [('Item', 'Stock User', '0', '1', '0')]),
    ('tabCustom DocPerm', DOCPERM_COLS, []),
    ('tabDocShare', SHARE_COLS, []),
    ('tabServer Script', SCRIPT_COLS, []),
]

def with_rows(shares=None, scripts=None):
    rows = list(BASE_ROWS)
    if shares is not None:
        rows[2] = ('tabDocShare', SHARE_COLS, shares)
    if scripts is not None:
        rows[3] = ('tabServer Script', SCRIPT_COLS, scripts)
    return rows

class PermissionProjectionTests(unittest.TestCase):
    def project(self, rows=None, contract=CONTRACT):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'synthetic.sql.gz'
            path.write_bytes(gzip.compress(evidence_sql(rows if rows is not None else BASE_ROWS).encode(), mtime=0))
            path.chmod(0o600)
            return project_permission_evidence(path, source_hash(path), SCOPE, ITEMS, contract)

    def test_contract_doctypes_equal_original_contract(self):
        self.assertEqual(CONTRACT_RAW_SHA256, ORIGINAL_CONTRACT_SHA256)
        self.assertEqual(len(CONTRACT_DOCTYPES), len(set(CONTRACT_DOCTYPES)))
        self.assertEqual(set(CONTRACT_DOCTYPES), set(ORIGINAL_TARGETS))
        binding = self.project()['permission_evidence']['contract_binding']
        self.assertEqual(binding['contract_raw_sha256'], ORIGINAL_CONTRACT_SHA256)
        self.assertEqual(set(binding['target_doctypes']), set(ORIGINAL_TARGETS))

    def test_contract_binding_drift_fails_closed(self):
        targets = ORIGINAL_TARGETS
        drifted = {
            'missing': targets[:-1],
            'extra': targets + ['User'],
            'replaced': targets[:-1] + ['User Permission'],
            'duplicate': targets + ['Item'],
            'duplicate_in_place_of_target': targets[:-1] + ['Item'],
            'non_text_target': targets[:-1] + [None],
            'unhashable_target': targets[:-1] + [['Server Script']],
            'not_a_list': ','.join(targets),
        }
        for label, value in drifted.items():
            with self.subTest(label=label), self.assertRaises(ValueError):
                self.project(contract={'contract_raw_sha256': ORIGINAL_CONTRACT_SHA256, 'target_doctypes': value})
        for label, contract in {
                'wrong_hash': {'contract_raw_sha256': '0' * 64, 'target_doctypes': targets},
                'missing_hash': {'target_doctypes': targets},
                'extra_key': {**CONTRACT, 'scope': 'x'},
                'not_a_mapping': targets,
                'none': None}.items():
            with self.subTest(label=label), self.assertRaises(ValueError):
                self.project(contract=contract)

    def test_target_order_does_not_matter(self):
        evidence = self.project(contract={**CONTRACT, 'target_doctypes': list(reversed(ORIGINAL_TARGETS))})
        self.assertEqual(evidence['permission_evidence']['contract_binding']['target_doctypes'], list(CONTRACT_DOCTYPES))

    def test_known_script_types_match_pinned_native_schema(self):
        # ACI-0400 source-binding: server_script.json raw SHA-256
        # 3379a8fe6b56636a3542714ad4f7617cf54fd1d7d1ddcfd825071507c903e718.
        self.assertEqual(KNOWN_SCRIPT_TYPES, {
            'DocType Event', 'Scheduler Event', 'Permission Query', 'API', 'Workflow Task'})

    def test_workflow_task_is_valid_non_permission_query(self):
        for disabled in ('0', '1'):
            rows = with_rows(scripts=[('workflow', 'Workflow Task', None, disabled, 'x')])
            with self.subTest(disabled=disabled):
                evidence = self.project(rows)['permission_evidence']
                self.assertEqual(evidence['permission_query_scripts_enabled_total'], 0)
                self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 0)
                self.assertEqual(evidence['tables']['tabServer Script']['rows'], 1)

    def test_every_contract_target_counts_script_and_share(self):
        for target in ORIGINAL_TARGETS:
            rows = with_rows(shares=[(target, 'other@example.invalid', '1')],
                             scripts=[('s1', 'Permission Query', target, '0', 'SECRET-BODY')])
            with self.subTest(target=target):
                evidence = self.project(rows)['permission_evidence']
                self.assertEqual(evidence['permission_query_scripts_enabled_total'], 1)
                self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 1)
                self.assertEqual(evidence['docshares_for_contract_doctypes'], 1)
                self.assertNotIn('SECRET-BODY', str(evidence))
                self.assertNotIn('other@example.invalid', str(evidence))

    def test_out_of_contract_targets_stay_out(self):
        for target in ('Customer', 'User', 'Has Role', 'User Permission', 'DefaultValue', 'Sales Order Item'):
            rows = with_rows(shares=[(target, 'other@example.invalid', '1')],
                             scripts=[('s1', 'Permission Query', target, '0', 'x')])
            with self.subTest(target=target):
                evidence = self.project(rows)['permission_evidence']
                self.assertEqual(evidence['permission_query_scripts_enabled_total'], 1)
                self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 0)
                self.assertEqual(evidence['docshares_total'], 1)
                self.assertEqual(evidence['docshares_for_contract_doctypes'], 0)

    def test_default_snapshot_unchanged_when_not_collecting(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'synthetic.sql.gz'
            path.write_bytes(gzip.compress(fixture_sql().encode(), mtime=0)); path.chmod(0o600)
            result = project_archive(path, source_hash(path), SCOPE, ITEMS)
        self.assertNotIn('collected_rows', result)
        self.assertEqual(set(result['table_inventory']), set(TABLES))

    def test_empty_share_and_script_means_contract_scoped_absence(self):
        evidence = self.project()['permission_evidence']
        self.assertEqual(evidence['tables']['tabDocPerm']['rows'], 1)
        self.assertEqual(evidence['docshares_for_contract_doctypes'], 0)
        self.assertEqual(evidence['permission_query_scripts_enabled_total'], 0)
        self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 0)
        self.assertEqual(evidence['user_permissions_for_scope_user'], 0)
        self.assertEqual(evidence['absence_scope'], 'CONTRACT_DOCTYPES_ONLY_NOT_GLOBAL')
        self.assertNotIn('Stock User', str(evidence))

    def test_permission_query_total_counts_only_enabled_permission_queries(self):
        rows = with_rows(scripts=[
            ('pq_in', 'Permission Query', 'Item', '0', 'a'),
            ('pq_out', 'Permission Query', 'Customer', '0', 'b'),
            ('pq_disabled', 'Permission Query', 'Bin', '1', 'c'),
            ('pq_disabled_unset', 'Permission Query', None, '1', 'c'),
            ('event', 'DocType Event', 'Item', '0', 'd'),
            ('api', 'API', None, '0', 'e'),
            ('workflow', 'Workflow Task', None, '0', 'g'),
            ('workflow_disabled', 'Workflow Task', None, '1', 'h'),
            ('scheduler', 'Scheduler Event', '', '0', 'f')])
        evidence = self.project(rows)['permission_evidence']
        self.assertEqual(evidence['permission_query_scripts_enabled_total'], 2)
        self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 1)
        self.assertEqual(evidence['tables']['tabServer Script']['rows'], 9)

    def test_non_permission_query_scripts_never_count(self):
        for script_type in ('DocType Event', 'API', 'Scheduler Event', 'Workflow Task'):
            rows = with_rows(scripts=[('s1', script_type, 'Item', '0', 'x')])
            with self.subTest(script_type=script_type):
                evidence = self.project(rows)['permission_evidence']
                self.assertEqual(evidence['permission_query_scripts_enabled_total'], 0)
                self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 0)

    def test_disabled_or_other_doctype_script_does_not_apply(self):
        rows = with_rows(scripts=[('s1', 'Permission Query', 'Item', '1', 'x'), ('s2', 'Permission Query', 'Customer', '0', 'y')])
        evidence = self.project(rows)['permission_evidence']
        self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 0)
        self.assertEqual(evidence['permission_query_scripts_enabled_total'], 1)
        self.assertEqual(evidence['tables']['tabServer Script']['rows'], 2)

    def test_unknown_or_blank_applicability_values_fail_closed(self):
        cases = {}
        for bad in (None, '', 'Permission  Query', 'Unknown Type'):
            cases['script_type:' + repr(bad)] = with_rows(scripts=[('s1', bad, 'Item', '0', 'z')])
        for bad in (None, '', ' Item'):
            cases['reference_doctype:' + repr(bad)] = with_rows(scripts=[('s1', 'Permission Query', bad, '0', 'z')])
            cases['share_doctype:' + repr(bad)] = with_rows(shares=[(bad, 'other@example.invalid', '1')])
        for label, rows in cases.items():
            with self.subTest(case=label), self.assertRaises(ValueError):
                self.project(rows)

    def test_null_or_illegal_disabled_fails_closed(self):
        for bad in (None, '2', 'x'):
            rows = with_rows(scripts=[('s1', 'Permission Query', 'Item', bad, 'z')])
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.project(rows)
        rows = with_rows(scripts=[('s1', 'API', None, None, 'z')])
        with self.assertRaises(ValueError):
            self.project(rows)

        for bad in (None, '2', 'x'):
            rows = with_rows(scripts=[('workflow', 'Workflow Task', None, bad, 'z')])
            with self.subTest(workflow_disabled=bad), self.assertRaises(ValueError):
                self.project(rows)

    def test_missing_required_column_fails_closed(self):
        rows = list(BASE_ROWS)
        rows[3] = ('tabServer Script', ('name', 'script_type', 'reference_doctype', 'script'),
                   [('s1', 'Permission Query', 'Item', 'z')])  # no `disabled`
        with self.assertRaises(ValueError):
            self.project(rows)
        rows = list(BASE_ROWS)
        rows[0] = ('tabDocPerm', ('parent', 'role', 'permlevel', 'if_owner'), [('Item', 'Stock User', '0', '0')])  # no `read`
        with self.assertRaises(ValueError):
            self.project(rows)
        for index in range(4):
            rows = list(BASE_ROWS)
            rows[index] = (rows[index][0], ('unexpected',), [])
            with self.subTest(empty_table=rows[index][0]), self.assertRaises(ValueError):
                self.project(rows)

    def test_missing_evidence_table_fails(self):
        with self.assertRaises(ValueError):
            self.project(BASE_ROWS[:-1])

if __name__ == '__main__':
    unittest.main(verbosity=2)
