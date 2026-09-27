const fs=require('node:fs'),cp=require('node:child_process'),crypto=require('node:crypto');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const ev='.agents/work-items/evidence/ACI-0285-VR-028503/',rp='.agents/work-items/validation-reports/ACI-0285-VR-028503';
const checks=JSON.parse(fs.readFileSync(ev+'checks.json'));
const summary=f=>{const x=JSON.parse(fs.readFileSync(ev+f+'.json'));return {passed:x.numPassedTests,failed:x.numFailedTests,skipped:x.numPendingTests,files:x.testResults.length};};
const totals={target:summary('production-target'),frontend_target:summary('frontend-target'),integration:summary('integration-full'),frontend:summary('frontend-full')};
const matrices=[
 ['CC-00','FAIL','R1-F01: active hashes/missing evidence/schema; direct parent differs from binding baseline; codex authored production repair.'],
 ['CC-01','UNVERIFIED','Adapter and route regression observed passing; actual external Medplum NOT_RUN.'],
 ['CC-02','UNVERIFIED','Receipt/actor/scope and audit fault-injection regression observed passing; real PostgreSQL NOT_RUN.'],
 ['CC-03','FAIL','R1-F07: recorded Option A resolves policy, but candidate TaskRequest still prohibits registration roles. Production role tests observed passing.'],
 ['CC-04','UNVERIFIED','Cross-scope route/adapter negatives observed passing; no new production delta.'],
 ['CC-05','UNVERIFIED','Audit rollback/outcome-unknown simulated tests observed passing; real transaction proof NOT_RUN.'],
 ['CC-06','UNVERIFIED','Recovery component tests observed passing; browser E2E NOT_RUN.'],
 ['CC-07','FAIL','Contract drift and integrity/schema block closure despite green regressions; repaired output awaits non-author review.'],
];
fs.writeFileSync(ev+'matrix-results.json',JSON.stringify({candidate:'95a897f6cce3b8521d800037d0b7d87f9f5ec047',matrix_version:'CC-00..CC-07; Option A alters CC-03 role contract only',review_actor:'codex@host',author_conflict:true,rows:matrices.map(([id,status,reason])=>({requirement_id:id,status,reason})),observed_test_totals:totals},null,2)+'\n');
const sourceLines={};
for(const p of ['.agents/work-items/ACI-0285.json','.agents/work-items/task-requests/ACI-0285.json','.agents/work-items/agent-outputs/ACI-0285.json','.agents/work-items/evidence/ACI-0285-repair/implementation-matrix.md']){
 const content=cp.execFileSync('git',['show','95a897f6:'+p],{encoding:'utf8'});
 sourceLines[p]=content.split('\n').flatMap((line,i)=>/agent_output_ref|implementation-matrix|route-contract\.log|PHYSICIAN.*直接创建|VERIFIED_SEPARATE_ACTORS|safe_default|PARTIAL \/ REQUEST_CHANGES|"status": "PRODUCED"/.test(line)?[{line:i+1,text:line}]:[]);
}
fs.writeFileSync(ev+'candidate-locations.json',JSON.stringify(sourceLines,null,2)+'\n');
const md=`# ACI-0285 / VR-028503 第三轮关闭取证与根因返修

执行者：codex@host。原候选：\`95a897f6cce3b8521d800037d0b7d87f9f5ec047\`。直接父提交：\`39f137e0138b4e582265d41d30e9b431c1c177ad\`；交付比较基线：\`45828169b04fa9385bdab56e090d48eff6169843\`。

结论：**FAIL / REQUEST_CHANGES**，不关闭原候选，不升级工单。本次已执行用户授权的合同/证据根因返修，返修候选的自检通过，仍为 **AWAITING_VALIDATION**。

主体分离：候选 WorkItem implementation_principal 与实现矩阵明确生产修复由 codex@host 编写。故本次对其他主体的政策增量可核查，但整个候选的代码测试是作者验证，不能签为独立最终验收。保持历史 R2 报告原件，不以本轮自检替代非作者签署。待复核主体建议 copilot@host（未派发）；不得为 codex/cursor/antigravity 这些已记录作者。

## 固定矩阵

沿用 R1/R2 CC-00～CC-07；仅按已记录 Option A 裁决更新 CC-03 的角色定义，其余不变。

| 要求 | 原候选本轮状态 | 实际证据与变化 |
| --- | --- | --- |
${matrices.map(x=>'| '+x.join(' | ')+' |').join('\n')}

UNVERIFIED 表示本轮不能签非作者独立关闭，且真实边界未测；不将缺环境视为新的代码缺陷，也不否认测试观察结果。

## 一次性发现、修复及关闭标准

### R1-F01 / CC-00、CC-07 — active 证据链不可完整复算

- 定位：候选 WorkItem agent_output_ref；AgentOutput artifacts 的 implementation-matrix 引用、evidence 的 route-contract.log；TaskRequest/AgentOutput 的 Schema 字段。精确行号在 candidate-locations.json。
- 触发与后果：干净检出后递归计算原始 SHA：AgentOutput 声明 e7d126a3…、原件实际 38d1c35e…；矩阵声明 ef832bcb…、原件实际 f5e52f46…；route-contract.log 缺失，且 frozen-inputs.zip 无该原件。完整 Schema 校验发现 AgentOutput 4 项、TaskRequest 3 项错误。普通治理脚本仅做有限检查，绿灯不能替代完整 Schema/原件哈希验证。
- 最小修复：同步最终 LF 字节，从叶到根封存引用与自哈希；active 证据指向本轮真实可还原 .txt/JSON，保留所有历史报告；修正 required 字段和有效枚举；用独立身份清单消除 WorkItem/AgentOutput 哈希循环。binding 区分 immediate_parent 与 comparison_baseline。
- 必补验证：本次原失败 candidate-audit.json 与 candidate-schema.json 保留；repair-audit.json 25/25 PASS、repair-schema.json 0 错误；提交后再做干净检出验证。历史日志缺失不伪造、不用重跑冒充旧时间原件。
- 关闭标准：非作者在最终 exact SHA 重算 active 全部引用及 Schema，无缺失/错哈希；直接父提交、基线、changed_paths 和归档原件均可还原。

### R1-F07 / CC-03、CC-07 — 已裁决政策尚未同步完整合同

- 定位：候选 TaskRequest forbidden_actions[2] 仍“禁止绕过 DOCTOR 角色或 PHYSICIAN 资格直接创建接诊”，与 WorkItem、裁决凭单及生产动作目录冲突；矩阵摘要仍写政策未决；权限文档索引 BASELINE、正文 DRAFT 不一致。
- 触发与后果：按不同受控入口开展下一轮验证，会继续得出互相矛盾的登记角色结论；原候选的 R1-F07 不能仅凭 WorkItem 一处修改关闭。
- 最小修复：同步 TaskRequest forbidden_actions/acceptance_criteria/allowed_paths；修正矩阵摘要和从原 JSON 可复算的文件数；权限正文与索引统一为合同 BASELINE，明确不代表真实运行通过；增加就诊登记不授予正式诊疗权限的说明。
- 必补验证：合同一致性断言通过；现行 production-chain 的护士、管理员、无医师资格医生创建断言通过；authorization/encounters/全量 Integration 保留病历确认、签方和完成的 DOCTOR+PHYSICIAN 拒绝边界。未改变生产权限实现。
- 关闭标准：非作者验证受控合同一致、登记允许/医生专属/错范围/平台管理员矩阵通过，并签署正式关闭。

## 实际执行与证据等级

- 干净 managed detached 工作树检出原候选；固定锁依赖安装成功（--frozen-lockfile --ignore-scripts；267 包）；Git diff --check 无错误；政策增量仅 4 个治理文件，业务代码相对 39f137e0 未变。
- 原候选模型自测 36/36、Node 单测 6/6；生产定向 ${totals.target.passed} pass / ${totals.target.skipped} skip（8 文件）；恢复组件 ${totals.frontend_target.passed} pass；全量 Integration ${totals.integration.passed} pass / ${totals.integration.failed} fail / ${totals.integration.skipped} skip（${totals.integration.files} 文件）；doctor-web ${totals.frontend.passed} pass / ${totals.frontend.failed} fail（${totals.frontend.files} 文件）。命令/耗时/原始输出见 checks.json 与各 .txt/JSON；全量退出码见 .exit。
- typecheck、clin-core types、治理四检通过；修复文件使用空 ignore 文件显式 Prettier check 通过，避免 .agents 被忽略产生假绿灯。无生产代码变化，未重复与此增量无关的完整 lint/build。
- route/adapter/SQL-fake/组件属于模拟合同验证；真实 PostgreSQL 的 6 项跳过，另 46 项为既有环境依赖跳过。真实外部 Medplum、Dex、浏览器 E2E **NOT_RUN / UNVERIFIED**。无 INTEGRATION-VERIFIED / E2E-VERIFIED / PRODUCTION-READY 声明。

## 返修交付与下一步

根因计划见 root-cause-plan.md；返修只改 WorkItem、TaskRequest、AgentOutput、实现矩阵、RBAC 合同说明及本轮证据。不改临床/经营数据归属、API、迁移、处方确认、患者人工消歧、审计、scope 或生产代码。保留共享脏树。

最终修复 Candidate/immediate Parent/comparison baseline/changed_paths 使用提交外 repair-candidate-binding.json，避免 SHA 循环。第二个干净检出结果单独保存，不将作者自检称为独立验收。下一步由非作者沿相同矩阵复核修复 exact SHA，再交所有者；GO_LIVE_WITHHELD 与 GL-OBS-5DAY 保留，未 merge/push/deploy/SSH 或接触真实患者。
`;
fs.mkdirSync('.agents/work-items/validation-reports',{recursive:true});fs.writeFileSync(rp+'.md',md);
const ref=p=>({uri:'repo://'+p,integrity_sha256:sha(fs.readFileSync(p))});
const results=checks.map(x=>({command:x.command,status:x.exit_code===0?'PASS':'FAIL',evidence_ref:ref(x.evidence)}));
results.push({command:'repair governance four checks after final contract sealing',status:'PASS',evidence_ref:ref(ev+'repair-governance-exits.json')});
for(const f of ['integration-full','frontend-full'])results.push({command:'corepack pnpm --filter '+(f==='integration-full'?'@ai-clinic/integration':'@ai-clinic/doctor-web')+' exec vitest run --maxWorkers=2 --reporter=json --outputFile=<evidence/'+f+'.json>',status:fs.readFileSync(ev+f+'.exit','utf8').trim()==='0'?'PASS':'FAIL',evidence_ref:ref(ev+f+'.json')});
results.push({command:'original exact-SHA recursive raw-byte references and full Draft202012 Schema',status:'FAIL',evidence_ref:ref(ev+'candidate-audit.json')});
results.push({command:'repair active recursive hashes, full Draft202012 Schema, synchronized contract and explicit format check',status:'PASS',evidence_ref:ref(ev+'repair-audit.json')});
const evidence=[rp+'.md',...['candidate-audit.json','candidate-schema.json','candidate-locations.json','matrix-results.json','root-cause-plan.md','repair-audit.json','repair-schema.json','repair-contract.txt','repair-format-check.txt','reviewer-separation.json','environment.json','checks.json','production-target.json','frontend-target.json','integration-full.json','frontend-full.json','previous-round.json','previous-round.md'].map(x=>ev+x)].map(ref);
evidence.push(ref(ev+'original-path-verification.json'),ref(ev+'original-candidate-binding.json'),ref(ev+'repair-governance-exits.json'));
const report={schema_version:'2.1.0',report_id:'VR-028503',work_item_id:'ACI-0285',risk_level:'HIGH',scope:{scope_type:'PROJECT',tenant_id:'GLOBAL',clinic_id:'GLOBAL'},implementation_principal:'codex@host',validation_principal:'codex@host',approval_principal:'project_owner@ai-clinic-os',validation_mode:'MIXED',commit_or_tree_ref:'95a897f6cce3b8521d800037d0b7d87f9f5ec047; immediate_parent=39f137e0138b4e582265d41d30e9b431c1c177ad; comparison_baseline=45828169b04fa9385bdab56e090d48eff6169843; AUTHOR_VERIFICATION_NOT_FINAL_INDEPENDENT_ACCEPTANCE',commands:results.map(x=>x.command),results,coverage:matrices.map(x=>x.join(': ')),unverified_items:['Independent final acceptance blocked: current actor codex@host is recorded production repair author; non-author review required','Physical PostgreSQL, external Medplum/Dex and browser E2E NOT_RUN','52 Integration skipped tests are not passed','Repair candidate self-check does not close original candidate; repair binding and clean checkout supplied separately','GO_LIVE_WITHHELD and GL-OBS-5DAY retained'],conclusion:'FAIL',evidence};
report.integrity_sha256=sha(JSON.stringify(report));fs.writeFileSync(rp+'.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({report:rp,conclusion:'FAIL',totals}));
