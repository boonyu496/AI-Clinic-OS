# ACI-0384 发布入口前置接线与线上用药候选状态

状态：IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION。W02/W24。实施者 codex@host。GO_LIVE_WITHHELD。

AP038301 按本轮所有者直接要求签收 Cursor VR038301 覆盖的 ACI0383 source `b45f2af6997f3701ec5ce9ce6314f844ec82dd1c` / parent/review_base `b3036050985d75b5648c773d9cfd88dec1362ae5` / tree `4eba5c71b5036bd9a3536adcabe1ae0310626cf9`。只接受正式 registry 构造/合同候选；原 Release FAIL、ACI0305 主体 DISPUTED 与未签校正保持。新 freeze 仅指向原 source，旧 AP/VR/tag 不改。

## 实际下一项

新增 `.agents/scripts/formal-release-entry.mjs`，把 AP038301 / VR038301、正式 registry 的原接受 Git blob / tree / freeze、前驱活动 selector 原件、新自身接受及历史门禁接入统一前置检查。

`.github/workflows/immutable-release.yml` 已追加真实源入口合同测试与 `--preflight` 步骤。原不可变发布测试、真实 POSIX 保管测试、successor source preflight、accepted inclusion/entry gate 的原命令全部保留，没有删除、skip、换假断言或改旧 guard。

当前入口明确阻断：

- HISTORICAL_IMPLEMENTATION_PRINCIPAL_DISPUTED
- HISTORICAL_OWNER_CORRECTIVE_SIGNATURE_REQUIRED
- ENTRY_OWN_INDEPENDENT_REVIEW_AND_OWNER_ACCEPTANCE_REQUIRED
- FORMAL_REGISTRY_NOT_IN_CONTROLLED_ACTIVE_SELECTOR

`--validate-contract` 仅核合同，并输出 `release_authorized=false`；实际 `--preflight` 返回失败。当前版本没有发布或临床授权路径，也没有写入活动 selector。历史主体/校正、入口自身独立接受、受控激活及旧 guard 对新版本的兼容后继仍须按原链满足；本前置接线不是已部署或已启用的发布入口。

## 用户询问的自动用药推荐

本轮只读观察 `https://clinic.boonai.cn/`：公开根页 HTTP 200；Codex IAB 当前是员工安全登录页，没有认证医生会话。未读患者资料，未点击请求候选，未调用 Provider 或创建/采纳/签署处方。

当前公开前端文件 `index-DOAu08mM.js` 的 decoded UTF8 SHA256 为 `bdd19b59afb574332725f01bfd11b370825dbe23bb025eb5f4501d3236d0e300`，包含“用药方案候选”“请求用药候选”“尚未请求。系统不会自动推荐用药。”“写入处方草稿”。这证明入口代码在当前前端包中，不能证明认证账号下实际显示或推荐能成功生成。

仓库组件在医生工作台当前接诊 ready 时挂载候选面板，由医生主动请求，结果仍是处方草稿，不能自动签方。存在既有软件不等于新 V1 真实推荐闭环已经完成：当前受控账本的 W12 真实来源/产品特定说明书/使用与医师纳入仍 PARTIAL；W13 真实西药提出器与本地药品映射、W14/15、W16 完整 Evidence Card 尚 NOT_STARTED/NOT_RELEASED，W06 等前置也未齐。这些是当前补齐义务，不把历史功能说成从未实施。

回答边界：可以确认线上候选入口代码存在；当前未证实用户登录后的按钮可见及真实推荐结果，不能称成熟自动推荐已上线。记录见 `site-medication-readonly.json`；没有编造后端配置、部署 source SHA、runtime image digest 或真实临床验收。本轮签收/入口接线不会自动改变网站。

## 验证与下一步

新入口测试使用真实接受源/原件，未来自身接受声明分支的四项负例仅为合成契约验证、不构成真实签收。实际计数/raw 日志与严格 schema/self/raw、治理/范围/格式检查见本项 checks/implementation-tests。

未跑真实患者、ASR/LLM、PG/FHIR/ERP、浏览器医生会话、云端部署、新远端 CI 或全仓 verify。原 guard 与业务未改，新前置由独立负例验证；旧 Release 拒绝保留。

下一非实施者绑定 candidate.json 复核新增真实 CI 前置接线、AP038301 适用签收范围和全部拒绝条件。ACI0305 须原报告责任方 copilot@host 或其他非实施者按原候选/工单/执行日志补新的 raw-bound reconciliation，随后所有者另纸校正；不能借本任务或用药问题裁决历史主体、越 W12/W13 依赖启用推荐。临床、经营、租户、权限、审计、医师确认与数据归属均不变；不合并、不部署。
