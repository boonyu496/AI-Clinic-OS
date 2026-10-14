"""Native ERP authentication and configuration reads; no database or write business calls."""
import json,hashlib,urllib.request,urllib.parse,urllib.error,http.cookiejar
from datetime import datetime,timezone

DOC_TYPES=['Item','Stock Ledger Entry','Bin','Stock Reservation Entry','Sales Order','Purchase Order','Material Request','Company','Warehouse','Server Script']
ALLOWED_METHODS={'/api/method/frappe.auth.get_logged_user','/api/method/frappe.desk.form.load.getdoctype','/api/method/frappe.client.get_count','/api/method/frappe.utils.change_log.get_versions','/api/method/frappe.core.page.permission_manager.permission_manager.get_permissions'}
ALLOWED_RESOURCES={'Item','User','Role Profile','User Permission','DocShare','Server Script'}
def sha(value):return hashlib.sha256(value.encode('utf-8')).hexdigest()

class NativeReader:
    def __init__(self,base,site,correlation):
        self.base=base;self.site=site;self.correlation=correlation;self.requests=[]
        self.opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def read(self,path,params=None,operation='METADATA_GET',login_body=None):
        method='POST' if login_body is not None else 'GET'
        if method=='POST' and path!='/api/method/login':raise ValueError('BUSINESS_OR_UNAPPROVED_POST_FORBIDDEN')
        if method=='GET':
            resource=urllib.parse.unquote(path.removeprefix('/api/resource/').split('/')[0]) if path.startswith('/api/resource/') else None
            if path not in ALLOWED_METHODS and resource not in ALLOWED_RESOURCES:raise ValueError('UNAPPROVED_GET')
            if set(params or {}) & {'run_method','cmd','ignore_permissions','user','expand_links'}:raise ValueError('UNAPPROVED_PRIVILEGED_PARAMETER')
        url=self.base+path+('?' + urllib.parse.urlencode({k:json.dumps(v,separators=(',',':')) if isinstance(v,(dict,list)) else v for k,v in (params or {}).items()}) if params else '')
        headers={'Host':self.site,'X-Correlation-Id':self.correlation,'Accept':'application/json'}
        data=None
        if login_body is not None:data=urllib.parse.urlencode(login_body).encode();headers['Content-Type']='application/x-www-form-urlencoded'
        record={'operation':operation,'method':method,'status':0};self.requests.append(record)
        try:
            with self.opener.open(urllib.request.Request(url,data=data,headers=headers,method=method),timeout=12) as response:
                record['status']=response.status
                return {'status':response.status,'body':json.loads(response.read())}
        except urllib.error.HTTPError as exc:record['status']=exc.code;return {'status':exc.code,'error':'NATIVE_HTTP_REFUSAL'}
        except Exception:return {'status':record['status'],'error':'NATIVE_TRANSPORT_OR_PARSE_FAILURE'}
    def doc(self,doctype,name,operation):
        result=self.read('/api/resource/'+urllib.parse.quote(doctype,safe='')+'/'+urllib.parse.quote(name,safe=''),operation=operation)
        doc=result.get('body',{}).get('data')
        if result.get('error') or not isinstance(doc,dict) or doc.get('name')!=name or doc.get('doctype')!=doctype:return {'status':result['status'],'error':result.get('error','DOCUMENT_ID_OR_ENVELOPE_INVALID')}
        return {'status':result['status'],'doc':doc}
    def rows(self,doctype,filters,fields,key):
        count=self.read('/api/method/frappe.client.get_count',{'doctype':doctype,'filters':filters},key+'_COUNT')
        total=count.get('body',{}).get('message');output={'doctype':doctype,'filters':filters,'count_status':count['status'],'count':total,'rows':[],'page_statuses':[],'global_absence_proven':False}
        if count.get('error') or type(total) is not int or total<0:output['error']=count.get('error','COUNT_INVALID');return output
        names=set()
        for page in range(10):
            r=self.read('/api/resource/'+urllib.parse.quote(doctype,safe=''),{'filters':filters,'fields':fields,'order_by':'name asc','limit_start':page*100,'limit_page_length':100},key+'_LIST')
            output['page_statuses'].append(r['status']);rows=r.get('body',{}).get('data')
            if r.get('error') or not isinstance(rows,list) or len(rows)>100:output['error']=r.get('error','LIST_INVALID');break
            if any(not isinstance(x,dict) or not isinstance(x.get('name'),str) or x['name'] in names for x in rows) or len({x['name'] for x in rows})!=len(rows):output['error']='DUPLICATE_OR_INVALID_ROW';break
            for x in rows:names.add(x['name']);output['rows'].append({k:x.get(k) for k in fields})
            if len(rows)<100:break
            if page==9:output['error']='PAGE_CAP_NOT_COMPLETE'
        if not output.get('error') and len(output['rows'])!=total:output['error']='COUNT_LIST_MISMATCH_NON_ATOMIC'
        return output

def collect_admin_metadata(inputs,password,credential_metadata,reader):
    if not isinstance(inputs,dict) or set(inputs.get('scope',{}))!={'tenant','clinic'} or not all(isinstance(v,str) and v for v in inputs['scope'].values()) or not isinstance(inputs.get('items'),list) or len(inputs['items'])!=3 or any(not isinstance(x,dict) or not all(isinstance(x.get(k),str) and x[k] for k in ['item_code','stock_uom']) for x in inputs['items']) or len({x['item_code'] for x in inputs['items']})!=3 or not inputs.get('subject_user') or inputs['subject_user'] in ['Administrator','Guest'] or not inputs.get('correlation_id'):raise ValueError('SUBJECT_SCOPE_OR_ITEMS_INVALID')
    result={'operation':'AUTHORIZED_EXISTING_ADMIN_NATIVE_CONFIGURATION_READ','recorded_at_utc':datetime.now(timezone.utc).isoformat(),'scope':inputs['scope'],'correlation_id':inputs['correlation_id'],'credential_source':credential_metadata,'subject_user':inputs['subject_user'],'configuration_reads_completed':False,'Inventory_complete_visibility_proven':False,'merged_hook_cache_exactness_verified':False,'atomic_snapshot':False,'business_stock_permission_mutations_requested':0,'credentials_cookies_full_user_errors_or_patients_persisted':False}
    if not password:result['error']='NO_UNAMBIGUOUS_EXISTING_ADMIN_CREDENTIAL';result['requests']=[];return result
    login=reader.read('/api/method/login',operation='EXISTING_ADMIN_AUTHENTICATION',login_body={'usr':'Administrator','pwd':password})
    result['login_status']=login['status']
    if login.get('error'):result['error']=login['error'];result['requests']=reader.requests;return result
    identity=reader.read('/api/method/frappe.auth.get_logged_user',operation='VERIFY_NATIVE_CURRENT_ADMIN')
    if identity.get('error') or identity.get('body',{}).get('message')!='Administrator':result['error']='ADMIN_SESSION_IDENTITY_NOT_VERIFIED';result['requests']=reader.requests;return result
    result['verified_actor']='Administrator';result['credential_source']['candidate_verified_by_authentication']=True
    items=[]
    for target in inputs['items']:
        r=reader.doc('Item',target['item_code'],'ADMIN_EXACT_SCOPED_ITEM');x=r.get('doc',{})
        if r.get('error') or x.get('item_code')!=target['item_code'] or x.get('stock_uom')!=target['stock_uom'] or x.get('disabled')!=0 or x.get('custom_ai_clinic_tenant_id')!=inputs['scope']['tenant'] or x.get('custom_ai_clinic_clinic_id')!=inputs['scope']['clinic']:result['error']='ADMIN_ITEM_SCOPE_OR_BASIS_INVALID';result['requests']=reader.requests;return result
        items.append({'item_code':x['item_code'],'stock_uom':x['stock_uom'],'scope_verified':True})
    result['items']=items
    subject=reader.doc('User',inputs['subject_user'],'ADMIN_READ_ORIGINAL_INVENTORY_USER');x=subject.get('doc',{})
    if subject.get('error') or x.get('enabled')!=1 or not isinstance(x.get('roles'),list) or any(not isinstance(v.get('role'),str) for v in x['roles']):result['error']='SUBJECT_USER_STATE_OR_ROLES_INVALID';result['requests']=reader.requests;return result
    result['subject']={'name':x['name'],'enabled':x['enabled'],'user_type':x.get('user_type'),'explicit_roles':[v['role'] for v in x['roles']],'role_profile_name':x.get('role_profile_name'),'role_profiles':[v.get('role_profile') for v in x.get('role_profiles',[])],'native_role_cache_not_exported':True}
    profiles=[]
    for name in set([p for p in result['subject']['role_profiles']+[result['subject']['role_profile_name']] if p]):
        r=reader.doc('Role Profile',name,'ADMIN_ROLE_PROFILE_READ');p=r.get('doc',{});profiles.append({'name':name,'status':r['status'],'error':r.get('error'),'roles':[v.get('role') for v in p.get('roles',[])]})
    result['role_profiles']=profiles
    metadata=[]
    for doctype in DOC_TYPES:
        r=reader.read('/api/method/frappe.desk.form.load.getdoctype',{'doctype':doctype},'ADMIN_EFFECTIVE_META_'+doctype);docs=r.get('body',{}).get('docs',[]);found=[x for x in docs if x.get('doctype')=='DocType' and x.get('name')==doctype]
        if r.get('error') or len(found)!=1 or not isinstance(found[0].get('permissions'),list):metadata.append({'doctype':doctype,'status':r['status'],'error':r.get('error','META_INVALID')});continue
        metadata.append({'doctype':doctype,'status':r['status'],'permissions':[{k:p.get(k) for k in ['role','permlevel','read','select','if_owner','report']} for p in found[0]['permissions']],'native_meta_cache_freshness_not_proven':True})
    result['metadata']=metadata
    live_permissions=[]
    for doctype in DOC_TYPES:
        r=reader.read('/api/method/frappe.core.page.permission_manager.permission_manager.get_permissions',{'doctype':doctype},'ADMIN_LIVE_PERMISSION_CONFIG_'+doctype);rows=r.get('body',{}).get('message')
        record={'doctype':doctype,'status':r['status']}
        if r.get('error') or not isinstance(rows,list) or any(not isinstance(p,dict) or p.get('parent')!=doctype for p in rows):record['error']=r.get('error','LIVE_PERMISSION_CONFIG_INVALID')
        else:
            keys=['role','permlevel','read','select','if_owner','report'];record['permissions']=[{k:p.get(k) for k in keys} for p in rows]
            old=next(x for x in metadata if x['doctype']==doctype)
            normalize=lambda ps: sorted(json.dumps({k:(p.get(k) if p.get(k) is not None else 0) for k in keys},sort_keys=True) for p in ps)
            record['native_meta_matches_live_permission_config']=not old.get('error') and normalize(old['permissions'])==normalize(record['permissions'])
        live_permissions.append(record)
    result['live_permission_configuration']=live_permissions
    result['user_permissions']=reader.rows('User Permission',[['user','=',inputs['subject_user']],['allow','in',DOC_TYPES]],['name','user','allow','for_value','applicable_for','is_default','hide_descendants'],'ADMIN_SCOPED_USER_PERMISSIONS')
    result['shares']=reader.rows('DocShare',[['user','=',inputs['subject_user']],['share_doctype','in',DOC_TYPES]],['name','user','share_doctype','share_name','read'],'ADMIN_SCOPED_SHARES')
    scripts=reader.rows('Server Script',[['script_type','=','Permission Query'],['disabled','=',0],['reference_doctype','in',DOC_TYPES]],['name','reference_doctype','script_type','disabled','script'],'ADMIN_ACTIVE_PERMISSION_SCRIPTS')
    for row in scripts['rows']:
        script=row.pop('script',None);row['script_content_sha256']=sha(script) if isinstance(script,str) else None;row['script_semantics_reviewed']=False
    result['permission_scripts']=scripts
    result['server_scripts']=reader.rows('Server Script',[['disabled','=',0]],['name','script_type','reference_doctype','api_method','disabled'],'ADMIN_ALL_ACTIVE_SERVER_SCRIPT_METADATA')
    versions=reader.read('/api/method/frappe.utils.change_log.get_versions',operation='ADMIN_SITE_APPS_ON_BENCH');v=versions.get('body',{}).get('message')
    result['site_apps_on_bench']={name:{'version':obj.get('version')} for name,obj in v.items()} if isinstance(v,dict) else {'error':versions.get('error','APPS_INVALID')}
    result['configuration_reads_completed']=not any(x.get('error') for x in metadata+live_permissions) and not any(result[k].get('error') for k in ['user_permissions','shares','permission_scripts','server_scripts']) and not any(x.get('error') for x in profiles)
    result['native_meta_matches_live_config_doctypes']=sum(x.get('native_meta_matches_live_permission_config',False) for x in live_permissions)
    result['finished_at_utc']=datetime.now(timezone.utc).isoformat()
    result['requests']=reader.requests
    return result
