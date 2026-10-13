# ACI-0384 独立增量复核请求（未自动发送）

请由非 codex@host 的主体按 candidate.json 中完整 source/parent/review_base/tree，复核干净目录 C:/Users/陈雨/.codex/worktrees/aci0384-release-entry/Clinic Management System。证据后继不是源候选；共享混合树不是验证源。

范围：AP038301 对原 b45 / VR038301 的适用签收、新正式 registry CI 前置与拒绝合同、站点推荐只读状态。不要重做383/382/373/九refs/379/381原接受，也不要借本复核解除ACI0305/临床/来源许可/本人资格会签/部署门禁。

1. 核新AP、原VR/self/raw、b45原registry Git blob/tree/freeze/tag；只接受构造合同，不接受历史Release或主体争议。
2. 逐文件核新entry descriptor/checker/test与真实immutable-release.yml追加：所有原发布命令和断言保留。缺历史校正、自身独立/owner、活动selector时失败；校验另外AP冒用、改registry、假selector、主体改RESOLVED、代签、activation/override、自验收/借别候选/失败报告等负例。
3. 重跑 node --test .agents/scripts/formal-release-entry.test.mjs 和原25需求合同。四项未来own-declaration测试为显式合成契约，只证明拒绝逻辑；其他新入口检查对真实接受源，不把合成材料当项目接受。
4. --validate-contract 应 PASS且release_authorized=false；--preflight 应失败并列缺项；原 successor check 继续 SCOPE_UNKNOWN_BEHAVIOR_PATH 拒绝。新CI仅本地接线，未新跑远端，不能声称GitHub/网站发生发布。
5. 旧guard/selector/registry/业务/API/迁移/依赖没有修改；CI前置不是实际激活。后续兼容接线/控制链/actualRelease须满足自身门禁与历史校正。
6. 站点证据仅公开HTTP/已观测assethash和未认证登录页。前端有候选入口文案不证明真实推荐可用；W13等是当前V1补齐义务，不能反说历史软件不存在。没有触发患者候选请求/Provider/医疗财务操作，PHI不入文件。

请输出正式ValidationReport/raw证据、完整SHA、覆盖范围与未验证项；按当前权责给有界结论、保留原失败与ACI0305 DISPUTED。通过后交owner适用范围接受；未满足条件不激活/merge/deploy，GO_LIVE_WITHHELD。
