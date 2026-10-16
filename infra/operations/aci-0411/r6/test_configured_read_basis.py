"""Controlled synthetic archive regressions; no real platform or network."""
import gzip
import hashlib
import tempfile
import unittest
from pathlib import Path
from job_contract import canonical, source_hash
from configured_read_basis import project_configured_read_basis
from test_native_job import SCOPE, ITEMS
from test_permission_projection import BASE_ROWS, DOCPERM_COLS, CONTRACT, evidence_sql

SCOPE_HASH = hashlib.sha256(canonical(SCOPE)).hexdigest()

class ConfiguredReadBasisTests(unittest.TestCase):
    def project(self, docperm=(), custom=(), sql_change=None, contract=CONTRACT, scope=SCOPE, scope_hash=SCOPE_HASH):
        rows = list(BASE_ROWS)
        rows[0] = ('tabDocPerm', DOCPERM_COLS, docperm)
        rows[1] = ('tabCustom DocPerm', DOCPERM_COLS, custom)
        sql = evidence_sql(rows)
        if sql_change:
            sql = sql_change(sql)
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)/'fixture.sql.gz';p.write_bytes(gzip.compress(sql.encode(), mtime=0));p.chmod(0o600)
            return project_configured_read_basis(p, source_hash(p), scope, ITEMS, contract, scope_hash)

    def test_role_level_read_and_owner_counts_stay_separate(self):
        rules = [('Item','Fixture Role','0','1','0'), ('Item','Fixture Role','0','1','1'),
                 ('Item','Fixture Role','2','1','0'), ('Item','Other Role','0','1','0'),
                 ('Item','Fixture Role','0','0','1')]
        r = self.project(rules, [('Item','Other Role','0','1','0')])
        self.assertEqual(r['tables']['tabDocPerm']['by_doctype']['Item'], {
            'rows':5,'subject_role_level0_rows':3,'read_rows_without_if_owner':1,'read_rows_with_if_owner':1})
        self.assertEqual(r['tables']['tabCustom DocPerm']['by_doctype']['Item']['rows'],1)
        self.assertEqual(r['tables']['tabCustom DocPerm']['by_doctype']['Item']['subject_role_level0_rows'],0)
        self.assertFalse(r['native_meta_selection_evaluated'])
        self.assertEqual(r['authorization_decision'],'NOT_PERFORMED')

    def test_all_ten_targets_and_outside_scope(self):
        rules=[(d,'Fixture Role','0','1','0') for d in CONTRACT['target_doctypes']]+[('Outside','Fixture Role','0','1','0')]
        r=self.project(rules)
        self.assertEqual(set(r['tables']['tabDocPerm']['by_doctype']),set(CONTRACT['target_doctypes']))
        self.assertTrue(all(v['read_rows_without_if_owner']==1 for v in r['tables']['tabDocPerm']['by_doctype'].values()))

    def test_automatic_roles_are_only_archive_candidates(self):
        rules=[('Item',role,'0','1','0') for role in ('All','Guest','Desk User')]
        r=self.project(rules)
        self.assertEqual(r['derived_role_count'],4)
        self.assertEqual(r['tables']['tabDocPerm']['by_doctype']['Item']['read_rows_without_if_owner'],3)
        r=self.project(rules,sql_change=lambda s:s.replace("'System User'","'Website User'"))
        self.assertEqual(r['derived_role_count'],3)
        self.assertEqual(r['tables']['tabDocPerm']['by_doctype']['Item']['read_rows_without_if_owner'],2)
        self.assertFalse(r['effective_role_set_proven'])

    def test_other_user_and_role_profile_roles_do_not_leak_into_candidates(self):
        def append(s):
            return s.replace('-- Dump completed',"INSERT INTO `tabHas Role` VALUES ('User','other@example.invalid','Other Role'),('Role Profile','Fixture Role','Other Role');\n-- Dump completed")
        r=self.project([('Item','Other Role','0','1','0')],sql_change=append)
        self.assertEqual(r['tables']['tabDocPerm']['by_doctype']['Item']['subject_role_level0_rows'],0)

    def test_unknown_fields_fail_closed_even_outside_targets(self):
        for index,bad in [(0,None),(1,''),(2,None),(2,'-1'),(2,'0 '),(3,None),(3,'2'),(4,None),(4,'x')]:
            row=['Outside','Fixture Role','0','1','0'];row[index]=bad
            with self.subTest(index=index,bad=bad),self.assertRaises(ValueError):self.project([tuple(row)])

    def test_empty_permission_table_missing_schema_rejected(self):
        for table in ('tabDocPerm','tabCustom DocPerm'):
            with self.subTest(table=table),self.assertRaises(ValueError):
                self.project(sql_change=lambda s:s.replace('CREATE TABLE `'+table+'` (\n `parent` text,','CREATE TABLE `'+table+'` (\n `wrong` text,'))

    def test_original_scope_binding_and_contract_required(self):
        for scope,digest in [(SCOPE,'0'*64),({**SCOPE,'clinic':'other'},SCOPE_HASH),({**SCOPE,'extra':'x'},SCOPE_HASH)]:
            with self.subTest(scope=scope),self.assertRaises(ValueError):self.project(scope=scope,scope_hash=digest)
        with self.assertRaises(ValueError):self.project(contract={**CONTRACT,'target_doctypes':CONTRACT['target_doctypes'][:-1]})

    def test_inactive_or_unknown_user_rejected(self):
        for old,new in [("'1','System User'","'0','System User'"),("'System User'","'Unknown User'")]:
            with self.subTest(new=new),self.assertRaises(ValueError):self.project(sql_change=lambda s:s.replace(old,new))

    def test_has_role_missing_schema_and_duplicate_rejected(self):
        with self.assertRaises(ValueError):self.project(sql_change=lambda s:s.replace(' `parenttype` text,',' `wrong` text,'))
        def duplicate(s):
            return s.replace('-- Dump completed',"INSERT INTO `tabHas Role` VALUES ('User','"+SCOPE['user']+"','Fixture Role');\n-- Dump completed")
        with self.assertRaises(ValueError):self.project(sql_change=duplicate)

    def test_profile_and_user_permissions_never_become_full_permission_proof(self):
        def modify(s):
            s=s.replace("'2026-10-15 00:00:00',NULL","'2026-10-15 00:00:00','Private Profile'")
            return s.replace('-- Dump completed',"INSERT INTO `tabUser Permission` VALUES ('"+SCOPE['user']+"','Company','Private Company',NULL,'0','0','2026-10-15');\n-- Dump completed")
        r=self.project([('Item','Fixture Role','0','1','0')],sql_change=modify)
        self.assertTrue(r['role_profile_name_present'])
        for field in ('profile_information_complete','user_permission_expansion_evaluated','controller_hooks_cache_evaluated','all400requirements_proven','history_read_authorized','whole411_closed'):
            self.assertIs(r[field],False)

    def test_empty_and_unmatched_are_counts_not_denials(self):
        for rules in [[],[('Item','Other Role','0','1','0')]]:
            r=self.project(rules)
            self.assertEqual(r['authorization_decision'],'NOT_PERFORMED')
            self.assertFalse(r['ownership_evaluated'])
            self.assertFalse(r['proof_boundary']['schema_stability_proven'])
            self.assertFalse(r['proof_boundary']['concurrent_ddl_absence_proven'])

    def test_no_private_subject_role_profile_or_business_values_returned(self):
        r=self.project([('Item','Fixture Role','0','1','0')]);text=str(r)
        for private in ('Fixture Role',SCOPE['user'],SCOPE['tenant'],SCOPE['clinic'],ITEMS[0]['item_code']):
            self.assertNotIn(private,text)
        self.assertEqual(r['business_rows_exported'],0)

if __name__=='__main__':unittest.main(verbosity=2)
