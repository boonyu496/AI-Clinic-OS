"""Evidence drift/refusal contracts; fixtures do not prove deployment provenance."""
import unittest,json,copy,importlib.util,pathlib,ast
spec=importlib.util.spec_from_file_location('proof',pathlib.Path(__file__).with_name('runtime-evidence-proof.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
names=['frappe','erpnext','healthcare'];expected={'apps/frappe/frappe/__init__.py':'a'*64,**{'test-file-'+str(i):'a'*64 for i in range(16)}}
container={'container_id':'b'*64,'image_id':'sha256:'+'c'*64,'status':'running','started_at':'test-time','restart_count':0,'configured_image_reference':'test-tag','working_dir':'test-dir'}
rows=[{'path':p,'raw_sha256':s} for p,s in expected.items()];apps=[{'app':n,'git_identity_status':'NO_REPOSITORY_METADATA_IN_CONTAINER'} for n in names]
r={'operation':'ERP_RUNTIME_SOURCE_READONLY_BINDING','ERP_HTTP_requests':0,'business_methods_database_redis_or_credentials_accessed':False,'container_before':container,'container_after':container,'image':{'image_id':container['image_id'],'repo_digests':[]},'source':{'files_before':rows,'files_after':rows,'apps_before':apps,'apps_after':apps}}
v={'operation':'SELECTED_IMAGE_LABEL_AND_STATIC_APP_VERSION_READ','expected_image_id':container['image_id'],'container_at_version_read':{k:container[k] for k in ['container_id','image_id','status','started_at','restart_count']},'static_app_metadata':{'apps':[{'app':n,'declared_version':'test-version','raw_sha256':'a'*64} for n in names],'bench_apps_catalog':{'present':True,'apps':{n:{'version':'test-version','resolution':{'commit_hash':None}} for n in names}}},'selected_image_labels':{k:None for k in ['org.opencontainers.image.revision','org.opencontainers.image.version','org.opencontainers.image.source']}}
def check(a=r,b=v):
 rb=json.dumps(a).encode();vb=json.dumps(b).encode();return m.classify(rb,m.hash_bytes(rb),vb,m.hash_bytes(vb),expected)
class Tests(unittest.TestCase):
 def test_executed_version_reader_nested_program_compiles(self):
  script=pathlib.Path(__file__).with_name('version-reader-executed.py').read_text(encoding='utf-8');tree=ast.parse(script);inner=next(n.value.value for n in ast.walk(tree) if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='inner' for t in n.targets));compile(inner,'version-metadata-reader','exec');self.assertNotIn('import frappe',inner);self.assertIn('ast.parse',inner)
 def test_observation_keeps_all_clearance_false(self):
  o=check();self.assertEqual(o['selected_prior_source_matches'],17);self.assertEqual(o['git_metadata_observed_apps'],0)
  for k in ['registry_independently_verified','atomic_snapshot','image_label_is_build_provenance_proof','clean_git_commits_or_complete_source_tree_verified','runtime_role_or_merged_hook_cache_verified','Inventory_complete_visibility_proven','inventory_or_clinical_or_release_authorized']:self.assertFalse(o[k])
 def test_hash_mismatch(self):
  with self.assertRaisesRegex(ValueError,'HASH_MISMATCH'):m.classify(b'{}','wrong',b'{}','wrong',expected)
 def test_scope_or_runtime_error(self):
  for key,value in [('operation','OTHER'),('ERP_HTTP_requests',1),('business_methods_database_redis_or_credentials_accessed',True),('source_error','REFUSED')]:
   a=copy.deepcopy(r);a[key]=value
   with self.subTest(key=key),self.assertRaises(ValueError):check(a)
 def test_container_restart(self):
  a=copy.deepcopy(r);a['container_after']=dict(a['container_after'],restart_count=1)
  with self.assertRaisesRegex(ValueError,'CONTAINER_CHANGED'):check(a)
 def test_wrong_image(self):
  a=copy.deepcopy(r);a['image']['image_id']='sha256:'+'d'*64
  with self.assertRaisesRegex(ValueError,'IMAGE_OR_VERSION'):check(a)
 def test_supplement_from_other_container(self):
  b=copy.deepcopy(v);b['container_at_version_read']['container_id']='d'*64
  with self.assertRaises(ValueError):check(b=b)
 def test_source_hash_drift(self):
  a=copy.deepcopy(r);a['source']['files_before'][0]['raw_sha256']='d'*64
  with self.assertRaisesRegex(ValueError,'SOURCE_DRIFT'):check(a)
 def test_missing_or_duplicate_source(self):
  for rows in [r['source']['files_before'][:16],r['source']['files_before'][:16]+[r['source']['files_before'][0]]]:
   a=copy.deepcopy(r);a['source']['files_before']=rows
   with self.subTest(rows=len(rows)),self.assertRaises(ValueError):check(a)
 def test_app_metadata_drift(self):
  a=copy.deepcopy(r);a['source']['apps_after']=[{'app':'other'}]
  with self.assertRaises(ValueError):check(a)
 def test_declared_version_mismatch(self):
  b=copy.deepcopy(v);b['static_app_metadata']['bench_apps_catalog']['apps']['frappe']['version']='other'
  with self.assertRaisesRegex(ValueError,'VERSION_DECLARATION'):check(b=b)
 def test_declared_frappe_source_mismatch(self):
  b=copy.deepcopy(v);b['static_app_metadata']['apps'][0]['raw_sha256']='d'*64
  with self.assertRaises(ValueError):check(b=b)
 def test_extra_label_refused(self):
  b=copy.deepcopy(v);b['selected_image_labels']['unapproved']='fixture'
  with self.assertRaisesRegex(ValueError,'UNAPPROVED_IMAGE_LABELS'):check(b=b)
if __name__=='__main__':unittest.main()
