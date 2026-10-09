exec(open('C:/Temp/aci0328-run.py',encoding='utf-8').read().split("assert git('rev-parse','HEAD')")[0])
base='e5cb365b06b023575423f1d8db0e6f2723d63f7d';ep=wp+'evidence/ACI-0335-';folder=ep+'custody';ap=wp+'approvals/ACI-0334-owner-final-acceptance.json';apref=ref(wt,ap)
pending=[apref];seen={}
def refs(v):
 if isinstance(v,dict)and 'uri'in v and 'integrity_sha256'in v:pending.append({'uri':v['uri'],'integrity_sha256':v['integrity_sha256']})
 elif isinstance(v,(dict,list)):
  for x in v.values()if isinstance(v,dict)else v:refs(x)
while pending:
 rr=pending.pop();assert rr['uri'].startswith('repo://');p=rr['uri'][7:];assert not p.startswith('/')and not any(x in ('','..','.')for x in p.split('/'))and ':'not in p
 b=(wt/p).read_bytes();assert H(b)==rr['integrity_sha256'],p
 if p in seen:assert seen[p]==H(b);continue
 seen[p]=H(b);write(wt,folder+'/'+p,b)
 if p.endswith('.json'):
  d=json.loads(b);assert not d.get('integrity_sha256')or d['integrity_sha256']==selfhash(d),p;refs(d)
index=seal({'schema_version':'1.0.0','source':{'commit_sha':base,'tree_sha':git('rev-parse',base+'^{tree}').decode().strip()},'acceptance_ref':apref,'files':dict(sorted(seen.items()))});write(wt,folder+'/custody-index.json',index)
descriptor={'schema_version':'1.0.0','root':'/var/tmp/clinic-aci0335-e5cb365b/custody','index_ref':{'uri':'repo://custody-index.json','integrity_sha256':H((wt/(folder+'/custody-index.json')).read_bytes())}}
write(wt,ep+'custody-descriptor.json',descriptor);write(Path('C:/Temp'),'aci0335-custody-export.json',{'source':base,'files':len(seen),'index_sha256':descriptor['index_ref']['integrity_sha256'],'native_root':descriptor['root'],'scope':'REAL_AP_VR_CUSTODY_PREPARATION_NO_DEPLOY_APPROVAL'})
print('Exported complete real AP-033401/VR graph:',len(seen),'raw originals, no signature generated',flush=True)
