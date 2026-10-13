"""Read-only observations for owner-requested V1 reuse audit; grants no authority."""
from pathlib import Path
import collections,hashlib,json,re,subprocess,zipfile
ROOT=Path(__file__).resolve().parents[4]
SHARED=Path('D:/chengxu/Clinic Management System')
E='.agents/work-items/evidence/ACI-0386/'
SOURCE='69498838ce242741110779161b48ed84f40ce255'
def h(b):return hashlib.sha256(b).hexdigest()
def canonical(v):return h(json.dumps({k:x for k,x in v.items() if k!='integrity_sha256'},sort_keys=True,ensure_ascii=False,separators=(',',':')).encode())
def save(p,v):
    v['integrity_sha256']=canonical(v)
    (ROOT/(E+p)).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8',newline='\n')
def git(*a):return subprocess.check_output(['git',*a],cwd=ROOT)
def read(p,root=ROOT):return json.loads((root/p).read_bytes())
capture={}
def custody(p,root=SHARED):
    b=(root/p).read_bytes();digest=h(b);key=digest+'.json';capture[key]=b
    return {'observed_path':p,'raw_sha256':digest,'archive_member':key}
def linked(ref):
    if not isinstance(ref,dict) or not isinstance(ref.get('uri'),str) or not ref['uri'].startswith('repo://'):return None
    p=ref['uri'][7:]
    if not p.startswith('.agents/work-items/') or not p.endswith('.json') or '..' in p.split('/'):return None
    root=SHARED if (SHARED/p).exists() else ROOT
    if not (root/p).is_file():return {'observed_path':p,'present':False}
    v=read(p,root);r=custody(p,root);r.update(present=True,declared_reference_hash=ref.get('integrity_sha256'),raw_reference_matches=h((root/p).read_bytes())==ref.get('integrity_sha256'),canonical_self_hash_ok=canonical(v)==v.get('integrity_sha256'))
    return r,v

queue=read('docs/governance/ACI-0313-EXECUTION-QUEUE.json')
ledger=read('docs/governance/REQUEST-FULFILLMENT-LEDGER.json')
shared_ledger=read('docs/governance/REQUEST-FULFILLMENT-LEDGER.json',SHARED)
tasks=queue['tasks'];assert len(tasks)==30 and len(queue['findings'])==55 and len(queue['original_scope_crosswalk'])==57 and len(queue['release_batches'])==8
records=[]
for p in sorted((SHARED/'.agents/work-items').glob('ACI-*.json')):
    if not re.fullmatch(r'ACI-\d+\.json',p.name):continue
    rel=p.relative_to(SHARED).as_posix();w=read(rel,SHARED);ident=w.get('work_item_id',p.stem)
    row={'work_item_id':ident,'declared_status':w.get('status','UNKNOWN'),'work_item_custody':custody(rel),'canonical_self_hash_ok':canonical(w)==w.get('integrity_sha256'),'candidate_pass_claim':False,'issues':[]}
    if row['declared_status']!='ACCEPTED':row['issues'].append('STATE_NOT_ACCEPTED: reconcile existing review/owner/successor before new implementation')
    if not row['canonical_self_hash_ok']:row['issues'].append('WORK_ITEM_CANONICAL_MISMATCH: append raw-bound correction; never rewrite original')
    vr=linked(w.get('validation_report_ref'))
    apref=w.get('final_acceptance_ref') or w.get('human_gate_record')
    ap=linked(apref)
    # A TaskRequest/implementation authorization is not a final owner receipt.
    if not isinstance(ap,tuple) or ('/approvals/' not in ap[0]['observed_path'] and not ap[1].get('acceptance_id')):
        if isinstance(ap,tuple):row['authorization_hint_not_final_acceptance']=ap[0]
        ap=None
        candidate='.agents/work-items/approvals/'+ident+'-owner-final-acceptance.json'
        if (SHARED/candidate).exists() or (ROOT/candidate).exists():
            base=SHARED if (SHARED/candidate).exists() else ROOT
            ap=linked({'uri':'repo://'+candidate,'integrity_sha256':h((base/candidate).read_bytes())})
    row['other_owner_record_locators']=[custody(p.relative_to(SHARED).as_posix()) for p in sorted((SHARED/'.agents/work-items/approvals').glob(ident+'-*.json'))]
    if isinstance(vr,tuple):
        proof,v=vr;row['validation']=proof;row['validation'].update(report_id=v.get('report_id'),conclusion=v.get('conclusion'),candidate=v.get('commit_or_tree_ref'),implementation_principal=v.get('implementation_principal'),validation_principal=v.get('validation_principal'),retained_nonpass_results=[{'command':x.get('command'),'status':x.get('status')} for x in v.get('results',[]) if x.get('status')!='PASS'])
        if not proof['raw_reference_matches']:row['issues'].append('VR_RAW_REFERENCE_MISMATCH: locate exact original/custody; do not rehash citation')
        if not proof['canonical_self_hash_ok']:row['issues'].append('VR_CANONICAL_MISMATCH: independent appended reconciliation required')
        if v.get('conclusion')!='PASS':row['issues'].append('VR_NOT_PASS: repair exact findings or bind an accepted equivalent successor')
        if v.get('implementation_principal') and v.get('implementation_principal')==v.get('validation_principal'):row['issues'].append('REVIEW_PRINCIPALS_NOT_SEPARATED')
        elif not v.get('implementation_principal') or not v.get('validation_principal'):row['issues'].append('LEGACY_REVIEW_PRINCIPAL_FIELDS_NEED_MAPPING')
    else:row['issues'].append('VR_NOT_LINKED_OR_PRESENT: locate original accepted evidence before any retest')
    if isinstance(ap,tuple):
        proof,a=ap;row['acceptance']=proof;row['acceptance'].update(acceptance_id=a.get('acceptance_id'),acceptance_granted=a.get('acceptance_granted'),candidate=a.get('accepted_candidate'),scope=a.get('acceptance_scope','LEGACY_SCOPE_REQUIRES_REVIEW'))
        if a.get('acceptance_granted') is False:row['issues'].append('OWNER_ACCEPTANCE_NOT_GRANTED: obtain actual applicable receipt')
        elif a.get('acceptance_granted') is not True:row['issues'].append('LEGACY_OWNER_RECEIPT_NEEDS_SCOPE_MAPPING: inspect decision/approved_by/reviewed_commit and original contract; not a rejection verdict')
        if not proof['raw_reference_matches']:row['issues'].append('AP_RAW_REFERENCE_MISMATCH: preserve raw/custody and append scoped correction')
        if not proof['canonical_self_hash_ok']:row['issues'].append('AP_CANONICAL_MISMATCH: independent reconciliation and specific owner correction')
        ac=a.get('accepted_candidate')
        if isinstance(vr,tuple) and isinstance(ac,dict) and ac.get('commit_sha') and vr[1].get('commit_or_tree_ref') and ac['commit_sha']!=vr[1]['commit_or_tree_ref']:row['issues'].append('AP_VR_CANDIDATE_NOT_ALIGNED')
        if isinstance(vr,tuple) and a.get('implementation_principal') and vr[1].get('implementation_principal') and a['implementation_principal']!=vr[1]['implementation_principal']:row['issues'].append('AP_VR_IMPLEMENTATION_PRINCIPAL_REQUIRES_SCOPE_RECONCILIATION')
    else:row['issues'].append('AP_NOT_LINKED_OR_PRESENT: preserve old acceptance claims; find actual owner receipt')
    if ident=='ACI-0385':
        row['this_turn_owner_decision']={'receipt':'AP-038501','accepted_source':'2287ff85410cda5a4f36f075658904f6f38e92dd','scope':'FORMAL_RELEASE_ENTRY_OWN_ACCEPTANCE_REPAIR_ONLY','effective_status':'ACCEPTED'}
    row['effective_status_after_this_turn_acceptance']='ACCEPTED' if ident=='ACI-0385' else row['declared_status']
    row['disposition']='REUSE_EXISTING_IMPLEMENTATION_AND_RECONCILE_RECORDS' if row['issues'] else 'RECORDS_PRESENT_REQUIRES_SCOPE_AND_RELEASE_VERIFICATION'
    # Presence/hash diagnostics are never a substitute for independent scope review.
    records.append(row)
assert len(records)==255
archive=ROOT/(E+'observed-governance-records.zip')
with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_DEFLATED) as z:
    for key,b in sorted(capture.items()):
        info=zipfile.ZipInfo(key,date_time=(2026,10,13,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;z.writestr(info,b)
save('work-item-audit.json',{'schema_version':'1.0.0','work_item_id':'ACI-0386','observation_scope':'255 pre-existing shared WorkItems, plus linked governance JSON only; new ACI0386 is outside this pre-task snapshot','shared_head':git('-C',str(SHARED),'rev-parse','HEAD').decode().strip(),'declared_status_counts':dict(collections.Counter(x['declared_status'] for x in records)),'effective_status_counts_after_AP038501':dict(collections.Counter(x['effective_status_after_this_turn_acceptance'] for x in records)),'observed_record_count':len(records),'raw_archive_sha256':h(archive.read_bytes()),'raw_archive_members':len(capture),'records':records,'overall_pass':False,'boundary':'All records retained. Issues are static evidence gaps, not independent verdicts or proof that the corresponding feature never existed. No status is promoted from code presence. No production readiness granted.'})

# Small, domain-specific reuse anchors; a shared primitive is not a completed feature.
anchors={
'W00':['.agents/scripts/request-fulfillment.mjs','.agents/scripts/request-fulfillment.test.mjs'],
'W01':['.agents/scripts/accepted-scope-successor.mjs','.agents/scripts/scope-freeze-binding.test.mjs'],
'W02':['.agents/scripts/release-gate.mjs','.agents/scripts/formal-release-entry.mjs'],
'W03':['infra/docker/production/provision-platform-admin.sh','services/integration/src/routes/staff-identity.ts'],
'W04':['services/integration/src/domain/diagnosis-code-catalog.ts','apps/doctor-web/src/workspace/EncounterDiagnosisPanel.tsx'],
'W05':['services/integration/src/domain/safety-fact-snapshot.ts','services/integration/src/domain/clinical-safety-regression.suite.test.ts'],
'W06':['apps/doctor-web/src/api/encounter-draft-write-gate.ts','apps/doctor-web/src/api/encounter-draft-write-gate.test.ts','services/integration/src/database/prescription-draft-repository.ts'],
'W07':['services/integration/src/routes/staff-identity.ts','apps/doctor-web/src/workspace/today-board-visit-headers.ts'],
'W08':['apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx','apps/doctor-web/src/styles.css'],
'W09':['apps/doctor-web/src/AppBillingPanel.tsx','services/integration/src/domain/billing.ts'],
'W10':['services/integration/src/domain/dispensing.ts','services/integration/src/routes/stock-posting.ts'],
'W11':['apps/doctor-web/src/RemoteClinicalScribeCard.tsx','services/integration/src/application/clinical-scribe-capture-coordinator.ts'],
'W12':['services/integration/src/domain/knowledge-drug-instruction.ts','services/integration/src/database/knowledge-drug-instruction-postgres.test.ts'],
'W13':['services/integration/src/adapters/medication-candidates/knowledge-based-medication-candidate-proposer.ts','services/integration/src/adapters/medication-candidates/knowledge-based-medication-candidate-proposer.test.ts'],
'W14':['services/integration/src/domain/tcm-prescription-safety.ts','services/integration/src/domain/tcm-formula-expansion.ts'],
'W15':['services/integration/src/domain/cross-formulary.ts','services/integration/src/domain/tcm-rule-pack-cosign.ts'],
'W16':['apps/doctor-web/src/workspace/MedicationCandidatesPanel.tsx','apps/doctor-web/src/workspace/KnowledgeRetrievalPanel.tsx'],
'W17':['services/integration/src/domain/clinical-history.ts','apps/doctor-web/src/workspace/VisitHistoryCompanionCard.tsx'],
'W18':['services/integration/src/domain/clinical-history.ts','apps/doctor-web/src/workspace/EncounterDiagnosisPanel.tsx'],
'W19A':['services/integration/src/domain/knowledge-profile.ts','services/integration/src/routes/knowledge-retrieval.ts'],
'W19B':['services/integration/src/routes/clinical-records.ts','apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx'],
'W20':['services/integration/src/domain/knowledge-profile.ts','tools/knowledge-ingestion/sources.json'],
'W21A':['apps/doctor-web/src/pages/DrugStockMovesWorkbench.tsx','services/integration/src/routes/stock-posting.ts'],
'W21B':['services/integration/src/routes/inventory-batches.ts','services/integration/src/domain/inventory-reminders.ts'],
'W22A':['services/integration/src/routes/billing.ts','services/integration/src/domain/billing.ts'],
'W22B':['services/integration/src/testing/live/aci0148-erpnext-refund.live.test.ts','services/integration/src/routes/billing.ts'],
'W22C':['services/integration/src/routes/billing.ts','apps/doctor-web/src/AppTodayBoardPanel.tsx'],
'W23A':['services/integration/src/routes/staff-identity.test.ts','services/integration/src/domain/dispensing.test.ts'],
'W23B':['apps/doctor-web/src/workspace/PaperContinuityPanel.tsx','services/integration/src/routes/stop-write.ts'],
'W24':['.agents/scripts/check-release-gate.mjs','infra/operations/release/release-production.mjs']}
gaps={
'W00':'沿用已接受总账门禁，仅更新真实需求/版本链接；整卡结案须实际发布入口与回执。',
'W01':'沿用干净候选/原接受切片，不从共享脏树重建；补新版本受控纳入与真实发布包含。',
'W02':'沿用manifest/入口/检查；0305责任校正、控制链/selector兼容与实际发布回读未闭合，不再造registry准备。',
'W03':'沿用已接受身份装配与权限代码；实际账户/OIDC/TOTP/吊销/审计复验按原合同。',
'W04':'沿用0365完整2022目录、0370角色返修及0371/0373选择UI与草稿；真实合法用途/本人资格会签/同版FHIR回读仍按门禁补齐，不重新下载或重写目录。',
'W05':'沿用0318否认过敏与结构化事实，必要增量才跑固定安全套件；不重写关键词策略。',
'W06':'已有原operationKey门禁与草稿持久层；补真实超时成功/结果回查/刷新多标签/CAS差异，先满足W04/W05适用前置，不清存储/换键解锁。',
'W07':'沿用身份/姓名降级；只复验实际会话/FHIR资格、百条/部分失败，不造新今日板。',
'W08':'沿用已接受工作台UI；仅对当前可复现的点击/键盘/字号/320px缺口做最小修复。',
'W09':'沿用收费组件/金额域；补可信Patient绑定与真实元/分显示回归，不新建收费系统。',
'W10':'已有发药/扫码/FEFO/stock-posting；补已签处方到真实ERP事务/回读与错误恢复，不重复加按钮。',
'W11':'沿用0362已签收采音版本和受控测试站回执；正式包含/适用现场与生产门禁核对，不能把原0320待复核当作录音全未写。',
'W12':'已有来源/说明书/审核/发布与真实PG；缺诊所实际产品完整原件/许可/有资格医师纳入，不能用通用模板代替。',
'W13':'已有KnowledgeBasedMedicationCandidateProposer与测试；补真实同版合法产品资料/本地药品映射/完整链，不新造LLM推荐器，不自动签方。',
'W14':'已有中药安全/方剂展开；真实方剂/中成药数据与知识会签未闭合，不重复写安全引擎。',
'W15':'已有cross-formulary/会签模型；补真实成分覆盖/合法规则数据及同版会签，不因资料不足放宽拦截。',
'W16':'已有候选/检索UI；完整版本化Evidence Card/来源冲突/安全结果只补字段差异，不重造卡片框架。',
'W17':'已有FHIR历史与历史面板；摘要/缺失信息助手增量尚须核证，不将面板存在当完整助手，也不持久化第二套病历。',
'W18':'复用Condition/目录和历史事实；尚未证实有完整有证据L4诊断路径候选，依赖满足后最小新增。',
'W19A':'仅证实共享知识检索primitive，未证实穴位/经络专用内容与浏览闭环；资料/许可和W12/W16先满足。',
'W19B':'仅复用医生确认/临床记录primitive，未证实针灸/艾灸专用治疗流程；按W19A/W15后新增最小切片。',
'W20':'复用来源区分/检索流程；流派内容许可、独立显示和证据仍缺，不能把检索primitive当流派功能。',
'W21A':'已有库存移动UI/ERP过账边界；盘点/调整实际ERP事务回读待原合同复验，不直接改余额。',
'W21B':'已有批次/效期提醒；隔离/召回全链实际ERP闭环待核，不重造批次模型。',
'W22A':'已有billing域；应收/期初AR真实契约和ERP回读须补，不以付款按钮当完成。',
'W22B':'已有ERP退款live测试入口；退款/退药补偿实际状态机与原operation回查须补，旧测试存在不等于本次通过。',
'W22C':'已有收费/今日板；日结/支出/跨日纠正按0293/0294原失败标准拆最小journal结果，不重新搭运营系统。',
'W23A':'复用身份/权限/发药测试；四角色SOLO/MICRO真实账号与范围/审计失败验证仍要执行。',
'W23B':'已有纸质连续性/stop-write及运维入口；按ADR039原合同做真实隔离恢复/RPO-RTO/值守，不把源码恢复当生产DB恢复。',
'W24':'复用前述发布门禁；30卡全必交版本/8批次实际manifest/运行回读/回滚/整体复核须齐，不能只发布最新切片。'}
all_paths=sorted(set(p for values in anchors.values() for p in values))
available=git('ls-tree','-r','--name-only','-z',SOURCE).decode().strip('\0').split('\0');available=set(available)
present=[p for p in all_paths if p in available]
raw=subprocess.check_output(['git','cat-file','--batch'],cwd=ROOT,input=''.join(SOURCE+':'+p+'\n' for p in present).encode());at=0;proofs={}
for p in present:
    end=raw.index(b'\n',at);parts=raw[at:end].split();size=int(parts[2]);b=raw[end+1:end+1+size];at=end+2+size
    assert b==(ROOT/p).read_bytes(),p
    proofs[p]={'path':p,'source_sha':SOURCE,'git_blob_oid':parts[0].decode(),'raw_sha256':h(b),'claim':'SOURCE_PRESENT_ONLY_TESTS_NOT_EXECUTED'}
cards=[]
for t in tasks:
    req=next(x for x in ledger['requirements'] if x['requirement_id']=='REQ-'+t['id']);shared=next(x for x in shared_ledger['requirements'] if x['requirement_id']==req['requirement_id'])
    cards.append({'task_id':t['id'],'title':t['title'],'depends_on':t['depends_on'],'work_package':t['work_package'],'frozen_scope':t['scope'],'frozen_exit_contract':t['acceptance_contract'],'candidate_ledger_status':req['implementation_status'],'shared_ledger_status':shared['implementation_status'],'production_status':req['production_status'],'lifecycle':req['lifecycle'],'release_batch_id':req['release_batch_id'],'mapped_work_items':sorted(set(req['work_item_ids']+shared['work_item_ids'])),'reuse_anchors':[proofs[p] for p in anchors[t['id']] if p in proofs],'anchor_absent_at_exact_source':[p for p in anchors[t['id']] if p not in proofs],'minimum_remaining_action':gaps[t['id']],'overall_closed':False})
save('v1-reuse-matrix.json',{'schema_version':'1.0.0','work_item_id':'ACI-0386','exact_source_observed':SOURCE,'source_tree':git('rev-parse',SOURCE+'^{tree}').decode().strip(),'card_count':30,'finding_count':55,'original_scope_count':57,'release_batch_count':8,'input_hashes':{p:h((ROOT/p).read_bytes()) for p in ['docs/governance/ACI-0313-FINAL-IMPLEMENTATION-PLAN.md','docs/governance/ACI-0313-EXECUTION-QUEUE.json']},'ledger_before_audit_hash':h((ROOT/'docs/governance/REQUEST-FULFILLMENT-LEDGER.json').read_bytes()),'shared_ledger_observed_hash':h((SHARED/'docs/governance/REQUEST-FULFILLMENT-LEDGER.json').read_bytes()),'source_presence_anchors':len(proofs),'cards':cards,'all_requirements_closed':False,'release_authorized':False,'go_live':'WITHHELD','boundary':'NOT_STARTED is V1 remediation state, not absence of historical code. Shared primitives do not prove completed domain features. No old unit/runtime/clinical result rerun or promoted.'})
print('V1 30/55/57/8; workitems',len(records),'raw governance originals',len(capture),'source anchors',len(proofs),'absent',len(all_paths)-len(proofs))
