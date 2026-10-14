"""Controlled negative/contract checks. These do not prove deployed ERP integration."""
import unittest,json,copy,importlib.util,pathlib,urllib.error
spec=importlib.util.spec_from_file_location('reader',pathlib.Path(__file__).with_name('admin-native-reader.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
INPUT={'scope':{'tenant':'test-tenant','clinic':'test-clinic'},'subject_user':'test-inventory','correlation_id':'test-correlation','items':[{'item_code':'test-item-'+str(i),'stock_uom':'test-base'} for i in range(3)]}
class Fake(m.NativeReader):
    def __init__(self,mode=None):self.requests=[];self.mode=mode
    def read(self,path,params=None,operation='METADATA_GET',login_body=None):
        self.requests.append({'operation':operation,'method':'POST' if login_body else 'GET','status':200})
        if self.mode=='login403' and login_body:return {'status':403,'error':'NATIVE_HTTP_REFUSAL'}
        if path.endswith('login'):return {'status':200,'body':{'message':'Logged In','api_secret':'sensitive-fixture'}}
        if path.endswith('get_logged_user'):return {'status':200,'body':{'message':'Guest' if self.mode=='wrong_actor' else 'Administrator'}}
        if path.startswith('/api/resource/Item/'):
            code=path.split('/')[-1];d={'name':code,'doctype':'Item','item_code':code,'stock_uom':'test-base','disabled':0,'custom_ai_clinic_tenant_id':'test-tenant','custom_ai_clinic_clinic_id':'other' if self.mode=='wrong_scope' else 'test-clinic','item_name':'sensitive-fixture'}
            return {'status':200,'body':{'data':d}}
        if path.startswith('/api/resource/User/'):
            return {'status':200,'body':{'data':{'name':'test-inventory','doctype':'User','enabled':1,'user_type':'System User','roles':[{'role':'Test Read'}],'api_secret':'sensitive-fixture','full_name':'sensitive-fixture'}}}
        if path.endswith('getdoctype'):return {'status':200,'body':{'docs':[{'doctype':'DocType','name':params['doctype'],'permissions':[{'role':'Test Read','read':1}]}]}}
        if path.endswith('get_permissions'):return {'status':200,'body':{'message':[{'parent':params['doctype'],'role':'Test Read','read':0 if self.mode=='mismatch' else 1}]}}
        if path.endswith('get_count'):return {'status':200,'body':{'message':1 if self.mode=='script' and params['doctype']=='Server Script' else 0}}
        if path.startswith('/api/resource/Server%20Script') and self.mode=='script':return {'status':200,'body':{'data':[{'name':'test-script','script':'sensitive-fixture','script_type':'Permission Query','disabled':0,'reference_doctype':'Item'}]}}
        if path.startswith('/api/resource/'):return {'status':200,'body':{'data':[]}}
        if path.endswith('get_versions'):return {'status':200,'body':{'message':{'frappe':{'version':'test-version','private_field':'sensitive-fixture'}}}}
        raise AssertionError('UNEXPECTED_CALL')
class Queue(m.NativeReader):
    def __init__(self,responses):self.responses=iter(responses);self.requests=[]
    def read(self,*a,**k):return next(self.responses)
def ok(body):return {'status':200,'body':body}
class Tests(unittest.TestCase):
    def collect(self,mode=None,password='fixture-only'):
        f=Fake(mode);return m.collect_admin_metadata(copy.deepcopy(INPUT),password,{},f),f
    def test_happy_minimal_config_not_complete_visibility(self):
        r,f=self.collect();self.assertTrue(r['configuration_reads_completed']);self.assertEqual(r['native_meta_matches_live_config_doctypes'],10);self.assertEqual(len(f.requests),35)
        self.assertFalse(r['Inventory_complete_visibility_proven']);self.assertFalse(r['merged_hook_cache_exactness_verified']);self.assertFalse(r['atomic_snapshot']);self.assertEqual(sum(x['method']=='POST' for x in f.requests),1);self.assertNotIn('sensitive-fixture',json.dumps(r))
    def test_no_password_does_not_login(self):r,f=self.collect(password='');self.assertEqual(f.requests,[]);self.assertFalse(r['configuration_reads_completed'])
    def test_login_refusal_stops(self):r,f=self.collect('login403');self.assertEqual(len(f.requests),1);self.assertFalse(r['configuration_reads_completed'])
    def test_wrong_actor_stops(self):r,f=self.collect('wrong_actor');self.assertEqual(len(f.requests),2);self.assertFalse(r['configuration_reads_completed'])
    def test_wrong_item_scope_stops(self):r,f=self.collect('wrong_scope');self.assertEqual(len(f.requests),3);self.assertFalse(r['configuration_reads_completed'])
    def test_meta_config_mismatch_recorded_not_clearance(self):r,f=self.collect('mismatch');self.assertEqual(r['native_meta_matches_live_config_doctypes'],0);self.assertFalse(r['Inventory_complete_visibility_proven'])
    def test_script_content_only_hash(self):r,f=self.collect('script');self.assertNotIn('sensitive-fixture',json.dumps(r));self.assertEqual(r['permission_scripts']['rows'][0]['script_content_sha256'],m.sha('sensitive-fixture'));self.assertFalse(r['permission_scripts']['global_absence_proven'])
    def test_invalid_inputs_before_login(self):
        for field,value in [('scope',{'tenant':'x'}),('items',INPUT['items'][:2]),('items',[INPUT['items'][0]]*3),('subject_user','Administrator'),('subject_user','Guest'),('correlation_id','')]:
            with self.subTest(field=field,value=value):
                i=copy.deepcopy(INPUT);i[field]=value;f=Fake()
                with self.assertRaises(ValueError):m.collect_admin_metadata(i,'fixture-only',{},f)
                self.assertEqual(f.requests,[])
    def test_forbidden_requests_before_network(self):
        f=m.NativeReader('http://127.0.0.1:1','test.invalid','test');f.opener=None
        for path,kwargs in [('/api/resource/Patient',{}),('/api/method/frappe.client.set_value',{}),('/api/resource/Item',{'login_body':{'pwd':'fixture-only'}}),('/api/method/frappe.client.get_count',{'params':{'ignore_permissions':1}}),('/api/resource/Item',{'params':{'run_method':'save'}})]:
            with self.subTest(path=path,kwargs=kwargs):
                with self.assertRaises(ValueError):f.read(path,**kwargs)
        self.assertEqual(f.requests,[])
    def test_doc_identity_mismatch(self):self.assertEqual(Queue([ok({'data':{'doctype':'User','name':'other'}})]).doc('User','test-inventory','test')['error'],'DOCUMENT_ID_OR_ENVELOPE_INVALID')
    def test_invalid_counts(self):
        for count in ['0',True,-1,None]:
            with self.subTest(count=count):self.assertEqual(Queue([ok({'message':count})]).rows('DocShare',[],['name'],'test')['error'],'COUNT_INVALID')
    def test_count_refusal(self):self.assertEqual(Queue([{'status':403,'error':'NATIVE_HTTP_REFUSAL'}]).rows('DocShare',[],['name'],'test')['error'],'NATIVE_HTTP_REFUSAL')
    def test_duplicate_rows(self):self.assertEqual(Queue([ok({'message':2}),ok({'data':[{'name':'same'},{'name':'same'}]})]).rows('DocShare',[],['name'],'test')['error'],'DUPLICATE_OR_INVALID_ROW')
    def test_count_list_race(self):self.assertEqual(Queue([ok({'message':1}),ok({'data':[]})]).rows('DocShare',[],['name'],'test')['error'],'COUNT_LIST_MISMATCH_NON_ATOMIC')
    def test_invalid_list(self):self.assertEqual(Queue([ok({'message':0}),ok({'data':{}})]).rows('DocShare',[],['name'],'test')['error'],'LIST_INVALID')
    def test_page_cap(self):
        q=Queue([ok({'message':1000})]+[ok({'data':[{'name':str(i*100+j)} for j in range(100)]}) for i in range(10)])
        self.assertEqual(q.rows('DocShare',[],['name'],'test')['error'],'PAGE_CAP_NOT_COMPLETE')
    def test_http_refusal_redacts_exception(self):
        class Fail:
            def open(self,*a,**k):raise urllib.error.HTTPError('sensitive-fixture',403,'sensitive-fixture',{},None)
        f=m.NativeReader('http://127.0.0.1:1','test.invalid','test');f.opener=Fail();r=f.read('/api/method/frappe.auth.get_logged_user');self.assertEqual(r,{'status':403,'error':'NATIVE_HTTP_REFUSAL'});self.assertNotIn('sensitive-fixture',json.dumps(f.requests))
    def test_transport_refusal_redacts_exception(self):
        class Fail:
            def open(self,*a,**k):raise RuntimeError('sensitive-fixture')
        f=m.NativeReader('http://127.0.0.1:1','test.invalid','test');f.opener=Fail();self.assertNotIn('sensitive-fixture',json.dumps(f.read('/api/method/frappe.auth.get_logged_user')))
if __name__=='__main__':unittest.main()
