# ACI-0339 已定位十文件精确版式返修

状态：DRAFT / IMPLEMENTED_AND_LOCALLY_TESTED / AWAITING_VALIDATION。实施者codex@host，2026-10-09；W02/W24 REL-01/REL-03。用户直接授权“复核通过，请执行签收，并且开始执行精确版式返修”。先核独立VR-033801/37路径/raw/self/Parent/tree，签收诊断224957d0d9c537396a280a3ffdf0b03415977110为AP-033801并冻结旧版本。返修在其新分支codex/aci0339-precise-format-remediation，仅下列10文件；原e5/source/AP/VR/tag/证据保留，提议后继见format-successor.json，未激活接受registry/selector、未合入共享或远端。

## 修复与语义证明

- `docs/20-GO-LIVE-ROLLBACK.md`
- `docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md`
- `docs/adr/ADR-019-VOID-REFUND-REVERSAL-AND-DAILY-CLOSE.md`
- `docs/adr/ADR-039-FULL-SYSTEM-REHEARSAL-AND-EVIDENCE-GO-LIVE-GATES.md`
- `docs/adr/ADR-040-OFFICIAL-REFERENCE-CANDIDATE-CURATION.md`
- `docs/governance/FULL-SYSTEM-G1-WORK-ITEM-QUEUE.json`
- `docs/governance/FULL-SYSTEM-G1-WORK-ITEM-QUEUE.md`
- `docs/governance/FULL-SYSTEM-PRODUCTION-SCOPE-LEDGER.json`
- `docs/governance/FULL-SYSTEM-PRODUCTION-SCOPE-LEDGER.md`
- `services/integration/src/domain/clinical-records.test.ts`

既有Prettier3.9.6（与诊断及旧main声明一致）确定性格式化，不增加依赖。每个目标起始字节绑定Parent Git blob，与ACI-0338已定位文件一致；输出raw SHA256、幂等性及检查见format-result.json。两个JSON解析结构深比较一致；七份Markdown比较语法树，仅忽略源位置和段落软换行空白，链接、标题、列表、表格、代码内容保持等价；TS比较TypeScript语义AST及完整comment文本一致，保留全部literal、运算符、测试结构与断言。Prettier添加允许的尾逗号/换行，故不把整份TS lexical token序列宣称字节相同。

全10文件target check exit0，重格式化输出不变；clinical-records.test.ts原24用例全部PASS，不改测试期望/数量。没有生产实现、临床/权限/tenant/确认/审计政策变化。格式化的JSON文件不是AP/VR/hash原件，没有调整其字段值或原证据引用。两个JSON原数据等价，原冻结版本依然保存在e5和Parent中，不把后继自行签收。

## 全库检查与剩余阻断

在本隔离父候选、签收元数据准备后首次完整prettier --check .实际exit1/30警告。仅格式化10目标后再次完整check实际exit1/20警告；消失的10路径恰好是目标集合，无新警告，非目标集合完全保留。它们是这份累积本地候选的遗留问题，不与旧remote main仅10格式警告混为一谈；本轮没有触发或读取新的GitHub CI。

剩余20路径：

- `apps/doctor-web/src/pages/DrugShelfLocationDialog.tsx`
- `docs/05-CLINICAL-SCRIBE-ROAMING-SYNC-R2.md`
- `docs/05-INTEGRATION-CONTRACT.md`
- `docs/06-KNOWLEDGE-ARCHITECTURE.md`
- `docs/09-RBAC-PERMISSIONS.md`
- `docs/10-AUDIT-SPEC.md`
- `docs/15-DEPLOYMENT.md`
- `docs/16-TEST-STRATEGY.md`
- `docs/governance/ACI-0318-ALLERGY-DENIAL-REPAIR.md`
- `docs/governance/ACI-0327-KNOWLEDGE-PROVENANCE-REPAIR.md`
- `docs/governance/ACI-0329-VERSIONED-ACCEPTED-SCOPE.md`
- `docs/governance/ACI-0330-ACCEPTED-SCOPE-ACTIVATION.md`
- `docs/governance/ACI-0331-RELEASE-READINESS-PREFLIGHT.md`
- `docs/governance/ACI-0337-REMOTE-CI-READONLY-RECONCILIATION.md`
- `docs/governance/CLINIC-R0-EVIDENCE-RECONCILIATION-2026-10-06.md`
- `docs/governance/CLINIC-REMEDIATION-EXECUTION-PLAN-2026-10-05.md`
- `docs/governance/NEXT-TASK-ROADMAP.md`
- `docs/governance/REQUEST-FULFILLMENT-LEDGER.json`
- `docs/README.md`
- `infra/operations/release/README.md`

最终候选补齐新文档/工单/总账后的完整formatter复查结果另见full-format-final.json。新本轮文档在证据绑定前单独格式化，已有非目标文件不增ignore或扩范围。整个format:check仍FAIL时如实BLOCKED，不宣称完整CI已修复；下一授权后继治理工单应先逐路径核语义、接受版本与实际归属，再处理这些遗留文件。

## 验证与影响

150合同测试在当前隔离工作树通过WSL native Node22.14运行，四套现有控制合同覆盖release-gate/request ledger/scope-successor/source-custody，PASS/0skip；24原临床记录域测试由本地Vitest4.1.10运行PASS。都不是实际Medplum/ERP/Provider/E2E/生产验收。静态release-gate只证明既有23项LOCAL_SOURCE_ONLY/no_deploy源合同，不批准0339后继或消除实际署名/生产门禁。schema/selfhash、治理、敏感日志、精确request ledger、真实Git blob/raw pin与共享保全见final-check。

无新增数据库迁移、API或生产实现/控制/Schema/selector/registry/依赖变化。Medplum临床、ERP运营、知识归属与医师确认/权限/租户/审计规则保持。共享HEAD/index/原业务/10目标文件与旧tag保全；只在隔离候选改这10文件，共享目标不覆盖。不跑build/完整verify，不push/PR/merge/部署/保护改动/CI触发/SSH，未访问Provider/Patient/生产DB，不动Clinic服务。

## 独立复核与下一步

其他AI fresh exact以224957d0d9c537396a280a3ffdf0b03415977110为直接Parent/review_base，核AP-033801/VR、目标10 raw blob/确定性formatter/JSON deep equality/MD AST/TS semantic AST-comment/24测试/150合同，核非目标30到20及最终完整检查如实FAIL。验证脚本提供--verify-only；不要执行默认写入模式或在冻结源码/共享脏树上格式化。新候选PASS后由所有者决定后继接受；只有明确后继批准才纳入受控集成/新source真实CI，不能借本地局测认定远端CI绿色。

非目标20遗留版式、lint/typecheck/test/build完整链、远端额外变更归属/受控干净集成/immutable-release实际job/保护生效仍未完成。实际配置/知识许可/临床资料/签名/生产DB恢复/批次/操作/runtime与B1七项继续分别满足，W04/W12 PARTIAL、W06/W13/W16不越过、GO_LIVE_WITHHELD。

## 返修后发布门禁实际结果

封存首稿abcaf256f710d11923a43e017c16c13c8ccce570后，运行既有
`node .agents/scripts/check-release-gate.mjs` 实际exit1：
`RELEASE_GATE=FAIL SCOPE_SOURCE_BYTES`。原接受scope仍绑定旧业务原字节；
这次clinical-records.test.ts已因格式化产生新字节，语义等价与24测试通过
不能替代后继接受。保留原registry/selector，不重签旧证据、不弱化门禁。
这是当前新后继尚未纳入接受scope的真实阻断；不是本轮临床行为失败证据。
下一须先独立复核/所有者接受本后继，再由受控scope后继工单登记批准的新版本
纳入并验证；完整formatter20遗留和真实新SHA CI/生产门禁仍分别保持。
首稿在Git历史与共享first-draft-candidate.json保留；最终候选在其后追加
本段及实际门禁回执，review_base仍是已签收224957d0，复核须看累积范围。
