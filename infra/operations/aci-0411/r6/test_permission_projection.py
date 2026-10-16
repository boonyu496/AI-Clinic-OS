"""R6-R2 regressions. Synthetic archives only; no database or network."""
import gzip
import tempfile
import unittest
from pathlib import Path
from job_contract import TABLES, source_hash
from archive_projection import project_archive
from permission_projection import CONTRACT_DOCTYPES, project_permission_evidence
from test_native_job import fixture_sql, SCOPE, ITEMS

def evidence_sql(rows):
    body = ''
    for table, columns, data in rows:
        body += 'CREATE TABLE `' + table + '` (\n' + ',\n'.join(' `' + c + '` text' for c in columns) + '\n) ENGINE=InnoDB;\n'
        for row in data:
            literal = ','.join('NULL' if v is None else "'" + v + "'" for v in row)
            body += 'INSERT INTO `' + table + '` VALUES (' + literal + ');\n'
    return fixture_sql().replace('-- Dump completed', body + '-- Dump completed')

DOCPERM_COLS = ('parent', 'role', 'permlevel', 'read', 'if_owner')
SHARE_COLS = ('share_doctype', 'user', 'read')
SCRIPT_COLS = ('name', 'script_type', 'reference_doctype', 'disabled', 'script')
BASE_ROWS = [
    ('tabDocPerm', DOCPERM_COLS, [('Item', 'Stock User', '0', '1', '0')]),
    ('tabCustom DocPerm', DOCPERM_COLS, []),
    ('tabDocShare', SHARE_COLS, []),
    ('tabServer Script', SCRIPT_COLS, []),
]

class PermissionProjectionTests(unittest.TestCase):
    def project(self, rows=None):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'synthetic.sql.gz'
            path.write_bytes(gzip.compress(evidence_sql(rows if rows is not None else BASE_ROWS).encode(), mtime=0))
            path.chmod(0o600)
            return project_permission_evidence(path, source_hash(path), SCOPE, ITEMS)

    def test_contract_doctypes_cover_all_ten_parents(self):
        self.assertEqual(len(CONTRACT_DOCTYPES), 10)
        self.assertIn('Stock Reservation Entry', CONTRACT_DOCTYPES)
        for child in ('Sales Order Item', 'Purchase Order Item', 'Material Request Item'):
            self.assertNotIn(child, CONTRACT_DOCTYPES)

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
        self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 0)
        self.assertEqual(evidence['user_permissions_for_scope_user'], 0)
        self.assertEqual(evidence['absence_scope'], 'CONTRACT_DOCTYPES_ONLY_NOT_GLOBAL')
        self.assertNotIn('Stock User', str(evidence))

    def test_stock_reservation_entry_script_and_share_are_counted(self):
        rows = list(BASE_ROWS)
        rows[2] = ('tabDocShare', SHARE_COLS, [('Stock Reservation Entry', 'other@example.invalid', '1')])
        rows[3] = ('tabServer Script', SCRIPT_COLS,
                   [('s1', 'Permission Query', 'Stock Reservation Entry', '0', 'SECRET-BODY')])
        evidence = self.project(rows)['permission_evidence']
        self.assertEqual(evidence['docshares_for_contract_doctypes'], 1)
        self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 1)
        self.assertNotIn('SECRET-BODY', str(evidence))
        self.assertNotIn('other@example.invalid', str(evidence))

    def test_disabled_or_other_doctype_script_does_not_apply(self):
        rows = list(BASE_ROWS)
        rows[3] = ('tabServer Script', SCRIPT_COLS,
                   [('s1', 'Permission Query', 'Item', '1', 'x'), ('s2', 'Permission Query', 'Customer', '0', 'y')])
        evidence = self.project(rows)['permission_evidence']
        self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 0)
        self.assertEqual(evidence['permission_query_scripts_enabled_total'], 1)
        self.assertEqual(evidence['tables']['tabServer Script']['rows'], 2)

    def test_null_or_illegal_disabled_fails_closed(self):
        for bad in (None, '2', 'x'):
            rows = list(BASE_ROWS)
            rows[3] = ('tabServer Script', SCRIPT_COLS, [('s1', 'Permission Query', 'Item', bad, 'z')])
            with self.subTest(bad=bad), self.assertRaises(ValueError):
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

    def test_missing_evidence_table_fails(self):
        with self.assertRaises(ValueError):
            self.project(BASE_ROWS[:-1])

if __name__ == '__main__':
    unittest.main(verbosity=2)
