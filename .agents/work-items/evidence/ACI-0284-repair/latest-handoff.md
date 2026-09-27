## codex@host — 2026-09-27T12:36:30.934740+00:00 — ACI-0284 / G1-01-B VR-028401根因返修候选

- 状态/目标：PARTIAL / REQUEST_CHANGES（真实证据未完成），工单AWAITING_VALIDATION；实施身份codex@host，后续非实施AI独立复核待执行。
- 完成：F01受控输入/Schema/self-hash和原件归档；F02删除第二套授权模型，门禁直跑生产适配器/HTTP；F03新增同scope管理员邀请撤销原子审计和竞争409，生产JWT/身份/会话/Bearer/Cookie链正常与负例测试。矩阵B-00～B-07见 .agents/work-items/evidence/ACI-0284-repair/implementation-matrix.md。
- 文件：候选分支codex/g101b-iam-repair，提交后candidate-freeze.json绑定完整路径；本轮改动API/仓储/权限目录/测试/相关合同及治理材料，无新表、迁移或依赖。原VR-028401及历史审批不改。
- 实测：IAM141通过/0失败/0跳过；全仓类型/新测试类型/Integration构建/切片lint格式通过；默认并发全量1501通过/2失败/46跳过保留原件，相关41项复跑及maxWorkers=2全量1503通过/0失败/46跳过。严格三Schema/self-hash/引用/28原件核对通过；治理四检另存原始结果。
- 数据归属/权限/审计/临床安全：身份归Integration，临床/经营仍归Medplum/ERPNext；管理员仅撤销待接受邀请、同scope审计原子提交，不放宽临床确认、SOLO、匹配、隔离或门禁。
- 风险/下一步：真实PG10项、外部OIDC、浏览器E2E NOT_RUN；其他AI按固定矩阵独立复核，再进行受控真实取证。GO_LIVE_WITHHELD/GL-OBS-5DAY保留，不merge/push/deploy。不得把本地候选或准备好的实机测试称全闭环。建议技能：按需handoff。
