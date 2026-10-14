"""Classify read-only evidence, never an Inventory or release authorization."""
import json,hashlib,re
def hash_bytes(b):return hashlib.sha256(b).hexdigest()
def classify(receipt_bytes,receipt_hash,version_bytes,version_hash,expected):
    if hash_bytes(receipt_bytes)!=receipt_hash or hash_bytes(version_bytes)!=version_hash:raise ValueError('RECEIPT_HASH_MISMATCH')
    r=json.loads(receipt_bytes);v=json.loads(version_bytes)
    if r.get('operation')!='ERP_RUNTIME_SOURCE_READONLY_BINDING' or v.get('operation')!='SELECTED_IMAGE_LABEL_AND_STATIC_APP_VERSION_READ' or r.get('ERP_HTTP_requests')!=0 or r.get('business_methods_database_redis_or_credentials_accessed') is not False or r.get('error') or r.get('source_error'):raise ValueError('RUNTIME_RECEIPT_SCOPE_OR_ERROR')
    before=r.get('container_before',{});after=r.get('container_after',{})
    if before!=after or before.get('status')!='running' or not re.fullmatch(r'sha256:[0-9a-f]{64}',before.get('image_id','')) or not re.fullmatch(r'[0-9a-f]{64}',before.get('container_id','')):raise ValueError('CONTAINER_CHANGED_OR_INVALID')
    image=r.get('image',{})
    if image.get('error') or image.get('image_id')!=before['image_id'] or v.get('expected_image_id')!=before['image_id'] or any(before.get(k)!=value for k,value in v.get('container_at_version_read',{}).items()) or set(v.get('container_at_version_read',{}))!={'container_id','image_id','started_at','restart_count','status'}:raise ValueError('IMAGE_OR_VERSION_CONTAINER_MISMATCH')
    source=r.get('source',{});rows=source.get('files_before')
    if len(expected)!=17 or not isinstance(rows,list) or len(rows)!=17 or len({x.get('path') for x in rows})!=17 or {x.get('path') for x in rows}!=set(expected) or rows!=source.get('files_after') or any(x.get('error') or x.get('raw_sha256')!=expected[x['path']] for x in rows):raise ValueError('SELECTED_SOURCE_DRIFT_OR_SET_MISMATCH')
    apps=source.get('apps_before');names={'frappe','erpnext','healthcare'}
    if not isinstance(apps,list) or len(apps)!=3 or {x.get('app') for x in apps}!=names or apps!=source.get('apps_after'):raise ValueError('APP_METADATA_DRIFT_OR_SET_MISMATCH')
    metadata=v.get('static_app_metadata',{});versions=metadata.get('apps');catalog=metadata.get('bench_apps_catalog',{})
    if not isinstance(versions,list) or len(versions)!=3 or {x.get('app') for x in versions}!=names or metadata.get('error') or not catalog.get('present') or set(catalog.get('apps',{}))!=names:raise ValueError('VERSION_METADATA_INVALID')
    for a in versions:
        if a.get('error') or not isinstance(a.get('declared_version'),str) or not a['declared_version'] or catalog['apps'][a['app']].get('version')!=a['declared_version'] or not re.fullmatch('[0-9a-f]{64}',a.get('raw_sha256','')):raise ValueError('VERSION_DECLARATION_MISMATCH')
    if next(x for x in versions if x['app']=='frappe')['raw_sha256']!=expected['apps/frappe/frappe/__init__.py']:raise ValueError('FRAPPE_VERSION_SOURCE_HASH_MISMATCH')
    labels=v.get('selected_image_labels',{})
    if set(labels)!={'org.opencontainers.image.revision','org.opencontainers.image.version','org.opencontainers.image.source'}:raise ValueError('UNAPPROVED_IMAGE_LABELS')
    return {'level':'CURRENT_CONTAINER_SELECTED_SOURCE_AND_DECLARED_VERSIONS_OBSERVED','image_id':before['image_id'],'docker_reported_repo_digests':image.get('repo_digests'),'registry_independently_verified':False,'selected_prior_source_matches':17,'container_stable_at_recorded_reads':True,'atomic_snapshot':False,'app_static_versions':{a['app']:a['declared_version'] for a in versions},'git_metadata_observed_apps':sum(a.get('git_identity_status')=='OBSERVED' for a in apps),'git_identity_status_by_app':{a['app']:a.get('git_identity_status') for a in apps},'image_label_revision_declaration':labels['org.opencontainers.image.revision'],'image_label_is_build_provenance_proof':False,'bench_catalog_commit_declarations':{name:a.get('resolution',{}).get('commit_hash') for name,a in catalog['apps'].items()},'clean_git_commits_or_complete_source_tree_verified':False,'runtime_role_or_merged_hook_cache_verified':False,'Inventory_complete_visibility_proven':False,'inventory_or_clinical_or_release_authorized':False}
