# ACI-0286 / VR-028601 根因返修

执行身份：`codex@host`（先出具首轮独立 FAIL，随后按所有者本次“失败后修复”的指令转为返修作者；不签返修候选的独立 PASS）。固定矩阵与发现编号见 `../../validation-reports/ACI-0286-VR-028601.md`。

| 要求与根因 | 受影响生产链路 | 最小修复与位置 | 正常、原反例、变体 | 关闭证据与未验证 |
| --- | --- | --- | --- | --- |
| CC-00、CC-07 / R1-F01：原交付仅在共享脏树，缺 exact Candidate/Parent/changed_paths | 工单、AgentOutput、报告与代码来源绑定 | 将 ACI-0286 原件、首轮 FAIL 报告、返修代码与本轮原始日志一起固定在隔离分支；提交后在另一干净 detached checkout 核对完整变更与 raw-byte 引用。 | 原件哈希、自哈希、引用路径及独立检出。 | 提交前为 PARTIAL；完成后须记录 Candidate SHA / Parent / changed_paths。不得碰共享其他改动。 |
| CC-01～CC-07 / R1-F02：38 项模型自测与生产路由无连接 | `test:clin-dx` → 路由/授权/仓储/审计 | `package.json` 默认运行 `--local-http-contract`；原模型独立命名 `test:clin-dx:model`，分类 `SYNTHETIC_MODEL_ONLY`。 | 三组真实 HTTP route 注入式测试 85/85；模型 38/38 单列；7/7 模型单元测试。 | `route-gate.log`、`model-only.log`、`model-unit.log`。真实外部服务和浏览器 E2E 未测。 |
| CC-06 / R1-F03：终态审计在病历事务/FHIR 后，失败时错误暗示无状态变更 | note-confirm / note-corrections → 本地 revision → Medplum → 终态审计 → Doctor Web | `clinical-notes.ts` 将所有写后异常映射到 `CLINICAL_WRITE_OUTCOME_UNKNOWN`，写前审计失败仍阻断；新增同 actor/scope/HMAC 的只读核对与访问审计；Doctor Web 保留原键、锁闭新写、只读查询成功才解除，未知时仅可显式同键恢复。 | 注入第二次审计故障、FHIR 超时、确定写前失败、原键读回、404/审计读失败、护士拒绝、浏览器刷新后原键保留及同键重放。 | `integration-full.log`、`doctor-web-full.log`。本地事务中 `clinical_audit_event` 原有原子性合同保留；物理 PostgreSQL、真实 Medplum/FHIR 未测，不能声称真实跨系统原子性。 |

前置决策：服务端验证可信主体、同诊所范围、Encounter/Patient；临床事实仍由 Medplum 负责，Integration 仅持有病历工作层修订及审计。终态审计失败发生于本地/FHIR 写后时无法撤销已提交状态，必须依据既有 `docs/05-INTEGRATION-CONTRACT.md` 写后结果不明合同保留原键、只读对账，不虚报“回滚”。读取审计也 fail closed。无迁移、无新依赖；新增一个只读 API，前端仅保存会话内不含患者正文的 opaque 操作键。`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 保持。
