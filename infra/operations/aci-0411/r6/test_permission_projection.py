"""R6-R2 regressions. Synthetic archives only; no database or network."""
import gzip
import hashlib
import tempfile
import unittest
from pathlib import Path
from job_contract import TABLES, source_hash
from archive_projection import project_archive
from permission_projection import EVIDENCE_TABLES, project_permission_evidence
from test_native_job import fixture_sql, SCOPE, ITEMS

def evidence_sql(rows):
    body = ''
    for table, columns, data in rows:
        body += 'CREATE TABLE `' + table + '` (\n' + ',\n'.join(' `' + c + '` text' for c in columns) + '\n) ENGINE=InnoDB;\n'
        for row in data:
            literal = ','.join('NULL' if v is None else "'" + v + "'" for v in row)
            body += 'INSERT INTO `' + table + '` VALUES (' + literal + ');\n'
    return fixture_sql().replace('-- Dump completed', body + '-- Dump completed')

BASE_ROWS = [
    ('tabDocPerm', ('parent', 'role', 'permlevel', 'read', 'if_owner'), [('Item', 'Stock User', '0', '1', '0')]),
    ('tabCustom DocPerm', ('parent', 'role', 'permlevel', 'read', 'if_owner'), []),
    ('tabDocShare', ('share_doctype', 'user', 'read'), []),
    ('tabServer Script', ('name', 'script_type', 'reference_doctype', 'disabled', 'script'), []),
]

class PermissionProjectionTests(unittest.TestCase):
    def project(self, rows=None):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'synthetic.sql.gz'
            path.write_bytes(gzip.compress(evidence_sql(rows if rows is not None else BASE_ROWS).encode(), mtime=0))
            path.chmod(0o600)
            return project_permission_evidence(path, source_hash(path), SCOPE, ITEMS)

    def test_default_snapshot_unchanged_when_not_collecting(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'synthetic.sql.gz'
            path.write_bytes(gzip.compress(fixture_sql().encode(), mtime=0)); path.chmod(0o600)
            result = project_archive(path, source_hash(path), SCOPE, ITEMS)
        self.assertNotIn('collected_rows', result)
        self.assertEqual(set(result['table_inventory']), set(TABLES))

    def test_empty_share_and_script_means_applicability_absent(self):
        result = self.project()
        evidence = result['permission_evidence']
        self.assertEqual(evidence['tables']['tabDocPerm']['rows'], 1)
        self.assertEqual(evidence['docshares_for_contract_doctypes'], 0)
        self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 0)
        self.assertEqual(evidence['user_permissions_for_scope_user'], 0)
        self.assertEqual(evidence['absence_scope'], 'CONTRACT_DOCTYPES_ONLY_NOT_GLOBAL')
        self.assertNotIn('Stock User', str(evidence))

    def test_contract_doctype_script_and_share_block_absence(self):
        rows = list(BASE_ROWS)
        rows[2] = ('tabDocShare', ('share_doctype', 'user', 'read'), [('Item', 'other@example.invalid', '1')])
        rows[3] = ('tabServer Script', ('name', 'script_type', 'reference_doctype', 'disabled', 'script'),
                   [('s1', 'Permission Query', 'Item', '0', 'SECRET-BODY')])
        evidence = self.project(rows)['permission_evidence']
        self.assertEqual(evidence['docshares_for_contract_doctypes'], 1)
        self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 1)
        self.assertNotIn('SECRET-BODY', str(evidence))
        self.assertNotIn('other@example.invalid', str(evidence))

    def test_disabled_or_other_doctype_script_does_not_apply(self):
        rows = list(BASE_ROWS)
        rows[3] = ('tabServer Script', ('name', 'script_type', 'reference_doctype', 'disabled', 'script'),
                   [('s1', 'Permission Query', 'Item', '1', 'x'), ('s2', 'Permission Query', 'Customer', '0', 'y')])
        evidence = self.project(rows)['permission_evidence']
        self.assertEqual(evidence['permission_query_scripts_for_contract_doctypes'], 0)
        self.assertEqual(evidence['permission_query_scripts_enabled_total'], 1)
        self.assertEqual(evidence['tables']['tabServer Script']['rows'], 2)

    def test_missing_evidence_table_fails(self):
        with self.assertRaises(ValueError):
            self.project(BASE_ROWS[:-1])

if __name__ == '__main__':
    unittest.main(verbosity=2)
