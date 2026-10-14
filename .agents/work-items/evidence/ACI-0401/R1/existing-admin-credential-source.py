"""Remote-only credential discovery. Never print or persist credential values."""
from pathlib import Path
import json,hashlib,subprocess,shlex,re

BACKEND='clinic-os-production-operations-erpnext-backend-1'
ADMIN_KEYS={'ADMIN_PASSWORD','FRAPPE_ADMIN_PASSWORD','ERPNEXT_ADMIN_PASSWORD','ERPNEXT_SITE_ADMIN_PASSWORD','ERP_SITE_ADMIN_PASSWORD','ERP_ADMIN_PASSWORD','FRAPPE_SITE_ADMIN_PASSWORD','ERPNEXT_LAB_ADMIN_PASSWORD','PROD_ERPNEXT_ADMIN_PASSWORD'}
def find_existing_admin():
    inspected=json.loads(subprocess.check_output(['docker','inspect',BACKEND]))[0]
    labels=inspected['Config'].get('Labels',{})
    directory=Path(labels.get('com.docker.compose.project.working_dir','')).resolve()
    if not directory.is_absolute() or str(directory)=='/' or not directory.is_dir():raise ValueError('CONTROLLED_DEPLOYMENT_DIRECTORY_INVALID')
    def inside(p):
        q=p.resolve()
        if not q.is_relative_to(directory) or not q.is_file():raise ValueError('CONFIG_PATH_OUTSIDE_CONTROLLED_DIRECTORY')
        return q
    files=[];env_candidates=[];compose_candidates=[];structural=[];dedicated=[];external=[];custody_fields=[]
    # Exact secret references documented in docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md.
    secret=Path('/root/aci0163-erp-admin.txt')
    if secret.exists():
        if secret.resolve()!=secret or not secret.is_file() or secret.stat().st_size>8192:raise ValueError('DOCUMENTED_ADMIN_SECRET_REFERENCE_INVALID')
        value=secret.read_text(encoding='utf-8-sig').rstrip('\r\n')
        if not value or '\n' in value or '\r' in value:raise ValueError('DOCUMENTED_ADMIN_SECRET_FORMAT_INVALID')
        stat=secret.stat();locator={'kind':'DOCUMENTED_EXISTING_ADMIN_SECRET_REFERENCE','path':str(secret),'mode':oct(stat.st_mode & 0o777),'uid':stat.st_uid,'mtime_epoch':stat.st_mtime,'secret_hash_not_published':True}
        dedicated.append((value,locator));external.append(locator)
    envpaths=[directory/name for name in ['.env','.env.production','.env.production-operations','.env.lab']]+[Path('/opt/clinic-erp/.env.erpnext-lab'),Path('/etc/clinic-os/operations.env'),Path('/etc/clinic-os/erpnext-admin.env')]
    for candidate in envpaths:
        if not candidate.exists():continue
        if candidate in [Path('/opt/clinic-erp/.env.erpnext-lab'),Path('/etc/clinic-os/operations.env'),Path('/etc/clinic-os/erpnext-admin.env')]:
            if candidate.resolve()!=candidate or not candidate.is_file():raise ValueError('DOCUMENTED_ENV_REFERENCE_INVALID')
            path=candidate;name='CONTROLLED_ERP_ADMIN_ENV' if path.name=='erpnext-admin.env' else 'DOCUMENTED_ERP_LAB_ENV' if 'clinic-erp' in str(candidate) else 'DOCUMENTED_OPERATIONS_ENV';external.append({'kind':name,'path':str(path),'mode':oct(path.stat().st_mode & 0o777)})
        else:path=inside(candidate);name=str(path.relative_to(directory))
        raw=path.read_bytes();files.append({'relative_path':name,'raw_sha256':hashlib.sha256(raw).hexdigest(),'private_secret_source':name=='CONTROLLED_ERP_ADMIN_ENV'})
        for line in raw.decode('utf-8-sig').splitlines():
            match=re.fullmatch(r'\s*(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*?)\s*',line)
            if match and name=='CONTROLLED_ERP_ADMIN_ENV':custody_fields.append(match[1])
            if not match or match[1] not in ADMIN_KEYS:continue
            value=match[2]
            if len(value)>=2 and value[0]==value[-1] and value[0] in ['"',"'"]:value=value[1:-1]
            else:value=re.split(r'\s+#',value,1)[0]
            if value and '$' not in value and not value.lower().startswith(('change_me','your_','placeholder')):env_candidates.append((value,{'kind':'DECLARED_ADMIN_ENV_KEY','file':name,'key':match[1]}))
    config_files=[inside(Path(s)) for s in labels.get('com.docker.compose.project.config_files','').split(',') if s]
    for p in config_files:
        raw=p.read_bytes()
        if not any(f['relative_path']==str(p.relative_to(directory)) for f in files):files.append({'relative_path':str(p.relative_to(directory)),'raw_sha256':hashlib.sha256(raw).hexdigest()})
        structural.append({'file':str(p.relative_to(directory)),'admin_argument_occurrences':raw.count(b'--admin-password'),'administrator_env_key_occurrences':sorted(k for k in ADMIN_KEYS if k.encode() in raw)})
    compose_status='NO_DECLARED_CONFIG_FILES'
    if config_files:
        cmd=['docker','compose']
        for p in config_files:cmd+=['-f',str(p)]
        if Path('/etc/clinic-os/operations.env').is_file():cmd+=['--env-file','/etc/clinic-os/operations.env']
        cmd+=['config','--format','json']
        proc=subprocess.run(cmd,cwd=directory,capture_output=True,timeout=25)
        compose_status='CONFIG_RESOLVED' if proc.returncode==0 else 'COMPOSE_PLUGIN_UNAVAILABLE' if b'is not a docker command' in proc.stderr else 'FORMAT_UNSUPPORTED' if b'unknown flag' in proc.stderr else 'INTERPOLATION_UNRESOLVED' if b'interpolation' in proc.stderr else 'CONFIG_RESOLVE_FAILED_NO_VALUES_LOGGED'
        config=None
        if proc.returncode==0:config=json.loads(proc.stdout)
        else:
            # Existing safe YAML parser only; no dependency install or shell evaluation.
            try:
                import yaml
                config={}
                for p in config_files:
                    item=yaml.safe_load(p.read_bytes()) or {}
                    if isinstance(item,dict):config.update(item)
                compose_status+=';EXISTING_SAFE_YAML_PARSED'
            except ImportError:compose_status+=';NO_HOST_YAML_PARSER'
        if config:
            for name,service in config.get('services',{}).items():
                if not any(s in name.lower().replace('_','-') for s in ['create-site','new-site']):continue
                environment=service.get('environment',{})
                if isinstance(environment,list):environment=dict(s.split('=',1) for s in environment if isinstance(s,str) and '=' in s)
                if isinstance(environment,dict):
                    for key,value in environment.items():
                        if key in ADMIN_KEYS and isinstance(value,str) and value and '$' not in value:env_candidates.append((value,{'kind':'DECLARED_CREATE_SITE_ADMIN_ENV','service':name,'key':key}))
                command=service.get('command',[]);strings=[command] if isinstance(command,str) else command
                for string in strings:
                    if not isinstance(string,str) or '--admin-password' not in string:continue
                    try:tokens=shlex.split(string)
                    except ValueError:continue
                    for i,token in enumerate(tokens):
                        value=tokens[i+1] if token=='--admin-password' and i+1<len(tokens) else token.split('=',1)[1] if token.startswith('--admin-password=') else None
                        if value and not any(c in value for c in ['$','`']) and value not in [';','&&']:compose_candidates.append((value,{'kind':'RESOLVED_EXISTING_CREATE_SITE_ADMIN_ARGUMENT','service':name,'config_files':[str(p.relative_to(directory)) for p in config_files]}))
    # Bounded metadata inventory of the documented controlled config directory,
    # not a recursive search of /root or system/user files.
    custody=Path('/etc/clinic-os');custody_names=[]
    if custody.is_dir():
        custody_names=[p.name for p in custody.iterdir() if p.is_file() and re.search(r'(erp|frappe).*(admin|credential|bootstrap)|(admin).*(erp|frappe)',p.name,re.I)]
    candidates=dedicated or compose_candidates or env_candidates
    unique={v for v,s in candidates}
    metadata={'operation':'EXISTING_ERP_ADMIN_CREDENTIAL_DECLARATION_CHECK','controlled_directory':str(directory),'source_files':files,'documented_external_secret_refs_checked':external,'controlled_custody_ERP_admin_related_file_names':custody_names,'admin_custody_field_names':custody_fields,'config_structural_metadata':structural,'compose_status':compose_status,'admin_env_declarations':len(env_candidates),'resolved_create_site_admin_declarations':len(compose_candidates),'unique_selected_candidate_count':len(unique),'selection_basis':'EXACT_DOCUMENTED_ADMIN_SECRET_FIRST;THEN_CREATE_SITE;THEN_WHITELIST_ENV','candidate_verified_by_authentication':False,'values_logged_or_persisted':False,'other_secrets_or_home_dirs_searched':False}
    if len(unique)!=1:return None,metadata
    value=next(iter(unique));metadata['selected_source_locators']=[s for v,s in candidates if v==value]
    return value,metadata

if __name__=='__main__':
    value,metadata=find_existing_admin()
    print(json.dumps(metadata))
