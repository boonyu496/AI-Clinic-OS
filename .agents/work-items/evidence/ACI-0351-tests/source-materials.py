exec(open('C:/Temp/aci0341-start.py',encoding='utf-8').read().split("assert '- 状态：FREE'")[0])
base='0eec72752d06df103b157b75fe4eabb4ea4f893f';offline=Path('C:/Temp/clinic-aci0351-offline-materials');assert not offline.exists();offline.mkdir()
refs={r:oid for oid,r in[line.decode().split(' ',1)for line in git('show-ref','--tags').splitlines()]if r.startswith('refs/tags/freeze/')}
assert refs['refs/tags/freeze/aci-0350-complete-scope-activation-20261009']==base;git('bundle','create',str(offline/'source.bundle'),*refs)
pending=[ref(wt,wp+'approvals/ACI-0350-owner-final-acceptance.json')];seen={}
def refs_of(v):
 if isinstance(v,dict)and 'uri' in v and 'integrity_sha256' in v:pending.append({'uri':v['uri'],'integrity_sha256':v['integrity_sha256']})
 elif isinstance(v,(dict,list)):
  for x in(v.values()if isinstance(v,dict)else v):refs_of(x)
while pending:
 rr=pending.pop();p=rr['uri'][7:];assert rr['uri'].startswith('repo://') and not any(x in['','..','.']for x in p.split('/')) and ':'not in p;b=(wt/p).read_bytes();assert H(b)==rr['integrity_sha256'],p
 if p in seen:assert seen[p]==H(b);continue
 seen[p]=H(b);write(offline,'custody/'+p,b)
 if p.endswith('.json'):
  d=json.loads(b);assert not d.get('integrity_sha256') or d==seal(d);refs_of(d)
source={'commit_sha':base,'tree_sha':git('rev-parse',base+'^{tree}').decode().strip()};ci=seal({'schema_version':'1.0.0','source':source,'acceptance_ref':ref(wt,wp+'approvals/ACI-0350-owner-final-acceptance.json'),'files':dict(sorted(seen.items()))});write(offline,'custody/custody-index.json',ci)
write(Path('C:/Temp'),'aci0351-source-materials.json',seal({'work_item_id':'ACI-0351','source':source,'source_acceptance':'AP-035001','bundle':{'file':'source.bundle','sha256':H((offline/'source.bundle').read_bytes()),'bytes':(offline/'source.bundle').stat().st_size},'freeze_refs':refs,'custody_files':{str(p.relative_to(offline)).replace('\\','/'):H(p.read_bytes())for p in(offline/'custody').rglob('*')if p.is_file()},'source_AP_originals':len(seen),'source_tree_has_post_acceptance_AP':False,'production_db_backup':False,'deployment_approval':False}));print('Exact accepted source offline bundle and real AP350 originals prepared',flush=True)
