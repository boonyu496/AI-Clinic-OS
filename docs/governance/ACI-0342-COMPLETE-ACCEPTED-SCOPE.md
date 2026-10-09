# ACI-0342 完整接受范围清单与激活前置验证

状态：DRAFT / REGISTRY_CANDIDATE / AWAITING_VALIDATION。2026-10-09；实施者codex@host。映射最终实施方案V1 W02/W24、REL-01/REL-03、B0；本地来源门禁，不构建或生产部署。

## 原签收与本轮范围

按直接所有者“复核通过，签收并执行下一项”登记AP-034101/freeze，精确绑定原ACI-0341 `ef1dfe5b2a3a37c3db131ff37d74e2f7377890a1`、独立VR-034101/antigravity@host PASS、Parent457a12309d3b8d1f2a0be3e9c771c40d0d771c74、review_base c37fdf8a78093b121a34709ef151243783037fa7、tree7fcd1f08ceb3bc998bf84ab8e7f7b85ebee11f5f及56路径/raw/self/tag。独立复核报告列出81项合同（45+25+11）；此前161整套Linux合同为实施证据，分开保留，不编造独立执行。该签收接受inventory，不接受本次新registry或扩展到上线。

新`.agents/work-items/evidence/ACI-0342-accepted-scope-v2.json`按既有accepted-scope-successor.schema.json@2.0.0生成，source候选为已接受0341，inventory_ref绑定该exact候选内的原inclusion-result。predecessor_ref仍指0316不可变基线；原0329 registry、原selector2及原件根不覆盖，旧selector在prior-active-selector.json逐字节保管。24个真实接受版本分别绑定AP/独立VR/freeze/tag/pin/原审核WorkItem及支持工单；保留旧9项基线、20业务/23控制/30完整义务，增加已接受0341盘点和本0342清单义务到32项。全部875业务路径未删，163控制字节与接受inventory一致。

新custody原件根保管145个原始引用目标及24份原审核WorkItem（另有已授权支持工单）；每个URI与raw SHA256不改，Git EOL属性禁止转换原件字节。来源来自已接受0341原件图或实际接受Git blob；冻结原工单不使用接受后被更新的状态文本充作review scope。仅保管scope合同要求的接受/验证/冻结/pin/工单及支持授权；不冒称所有历史Output/Task任意递归引用已修复。

## 实际门禁与拒绝验证

隔离候选selector注册新registry：schema_version为既有1.0.0，activation_acceptance_ref为null。它是新的完整来源清单的注册状态；旧selector2控制链的所有已接受控制项进入完整registry的24版本/32义务，原selector2及AP/VR/tag均保留。未来由本新registry自身AP绑定全量163控制及其原件根；不借旧控制AP或盘点AP批准新清单，也不删除旧链义务，不改门禁实现/schema。

真实`node .agents/scripts/accepted-scope-successor-check.mjs`返回PASS：875 source_paths/32 required_items，activation=SEPARATE_GATE。真实发布入口`node .agents/scripts/check-release-gate.mjs`返回exit1、RELEASE_SCOPE_AWAITING_ACCEPTANCE，符合尚无AP-034201的状态。共享脏树selector不改，注册仅发生在隔离候选。

使用任务专属local shared clone，实际AP/VR/source/Git字节执行现有门禁正负例；负例只在该测试clone创建本地提交，不伪造新接受或签名，不修改主候选。漏接受版本、漏必交、漏业务路径、伪造registry字节、原件篡改、错source AP、未知业务路径、尝试用AP-034101激活0342以及未提交selector必须拒绝。最终实测结果见tests/registry-probe-result.json；探针代码保留为tests/registry-probe.mjs。可fresh clone本候选到名称clinic-aci0342-real-negative-fixture的任务专属目录，执行该探针；不要在源/共享工作树执行负例。此clone为本地验证对象，不是恢复备份。

Linux/root/Node24.20.0的既有161合同全PASS/0skip，仍属显式合成AP/VR/签名/工件合同；和本真实接受来源探针分开记录。schema/治理/格式/source-lint/精确ledger、1038业务控制字节和旧registry/接受/标签/共享保全结果见final-check。未重复应用测试/typecheck/build，原因是本轮生产/控制/schema字节无变化；原2328/77未执行真实DB及本地build证据属于0340，不提升本轮证据等级。

## 尚未完成与下一步

新registry AWAITING_VALIDATION：由不同AI fresh exact以`ef1dfe5b2a3a37c3db131ff37d74e2f7377890a1`为累计review_base复核24/32/875/163、原件字节/URI、原授权范围、scope预检与拒绝矩阵、旧控制义务完整纳入及selector注册未激活。PASS交所有者，签收本registry后才开metadata后继以其真实AP-034201填activation_acceptance_ref，实跑来源入口及缺/旧/错AP拒绝；不得提前填盘点AP。若回滚，仅按受控metadata恢复本前驱完整selector/源并保留新旧版本，不改tag、删原件或回退DB。

source-only预检通过不是正式构建源接受/remoteCI/真实临床或生产通过。实际newsource远端CI与分支保护、真实原件/许可/临床纳入、配置/知识规则、批次/签名/操作、生产DB备份恢复/值守及API/浏览器/FHIR/ERP/审计运行验证仍开放。完整W04/W12 PARTIAL、W06/W13/W16不越依赖、GO_LIVE_WITHHELD。

仅治理metadata和原件保管：没有业务/控制/schema/API/迁移/依赖变化，Medplum/FHIR临床事实、ERP运营事实、知识归属、医师确认/tenant/权限/审计不变。无build/remoteCI触发/远端修改/push/merge/deploy/SSH/Provider/Patient/生产DB或Clinic服务操作。共享HEAD/index/原业务控制/旧AP-VR/tag保全；共享既有ledger历史引用缺口独立记录，未用隔离ledger覆盖它。
