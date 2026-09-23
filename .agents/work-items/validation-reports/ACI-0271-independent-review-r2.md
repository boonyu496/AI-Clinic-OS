# ACI-0271 N3 试点前门禁第二轮独立复核

- 报告编号：`VR-027102`；裁决：**`FAIL / REQUEST_CHANGES`**。
- 实施主体：`antigravity@host`；独立复核：`codex@host`；审批主体：`project_owner@ai-clinic-os`。
- Candidate Commit：`563a3e148990789a366ccb1e23df47610ae20871`；Parent Commit：`31e16d22495cd7bf90b073a124f42a099c42981f`。
- 复核环境：`C:\Temp\clinic-aci0271-review-563a3e14`，clean detached exact-SHA 工作树；独立负例环境：`C:\Temp\clinic-aci0271-probe-no-deps-563a`，同一 SHA、未安装依赖。两者检出后均无被审源代码改动；`git diff --check` 无输出。
- 被审脚本 SHA-256：`e16f468268d0878206582db5cb13d5ca368b9d6c56b480f4ccafa5d1e41c3930`。

## 已关闭的上轮问题

`VR-027101` 的缺失根目录假阳性已关闭：不存在的 root 会抛出拒绝；传入上一版工作树也会因纸质收费字段缺失而拒绝。普通 CLI 现在实际输出审计结果。`lint` 0 errors；`docs/26` 的收费、逐单对账、§13.1 九项、§13.2 观察期及 `docs/README.md` 的 DRAFT 索引均已补齐。以上只代表对应软件/文档缺口关闭，不代表 N3 聚合门禁整体通过。

## 本轮阻断项与一次性返修要求

1. **[P0] 核心子测试缺失时仍签发 N3 通过。** `run-n3-pre-pilot-gates-audit.mjs:349-375` 仅在 `services/integration/node_modules/vitest/vitest.mjs` 存在时运行告警与现场走查领域测试；不存在时直接跳过。之后 `:376-409` 仍无条件给 `opsAlertsPolicy`、`fieldWalkthroughPolicy`、`prePilotGateAudit` 标记 `PASS_SYNTHETIC`，返回 `ok: true / N3_PRE_PILOT_GATES_AUDITED`。独立负例：在同 SHA、没有 `node_modules` 的干净工作树中，`Test-Path services\integration\node_modules\vitest\vitest.mjs` 为 `False`；直接运行 `node infra/operations/pre-pilot-gates/run-n3-pre-pilot-gates-audit.mjs` 退出 0，仍输出上述通过状态，只有 `domainPoliciesVitest` 字段消失。导出的 `verifyN3PrePilotGates(root, { runSubprocesses: false })` 同样在未运行任何子测试时返回 `ok: true` 及八个静态 `PASS_SYNTHETIC`。这是工单“全量聚合并通过 ops 告警、现场走查等策略”要求的可复现假阳性。最小修复：明确区分“仅静态预检”和“全量 N3 审计”；全量模式必须要求测试运行器及每项必需子测试实际执行且有成功结果，缺依赖、禁跑子进程或缺结果时 fail closed，不能输出 N3 已审计。补充无 Vitest 与 `runSubprocesses:false` 两条负例，要求不得出现 `ok:true` 或 `N3_PRE_PILOT_GATES_AUDITED`。
2. **[P1] T-05 被合成旧自测代称，未聚合已验收的隔离恢复证据。** 脚本 `:299-341` 调用的是 `infra/operations/recovery-lab/run-recovery-drill.mjs --self-test`，并标记 `recoveryLabDrill: PASS_SYNTHETIC`。该文件 `:121-139,320-325` 的 `--self-test` 只验证内存加密往返与预设 RPO/RTO 阈值算术，不执行数据库备份、隔离恢复或 ACI-0270 的 T-05 锁定验证；`executeDrill()` 未被调用。实施收据与交接却声称已聚合 T-05。最小修复：将这项如实命名为 ACI-0134 合成算法自测；若 N3 要求 T-05 前置门禁，则读取并核验被授权的 ACI-0270 exact-SHA/`VR-027007`/`AP-027001` 引用及证据范围，或将 T-05 标为 `NOT_VERIFIED`，不得以该旧自测代替。补充缺失、错 SHA、错误裁决的 T-05 收据负例。此要求不授权重新连接生产或重跑生产演练。
3. **[P2] 现场包的证据等级文字仍偏高。** `docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md:209,214` 将跨机隧道 ping-pong/合成 P0 走查称为 `INTEGRATION_TESTED`，又称“T-01～T-10 软件切片与审计通过”；但 §13.1 原合同要求真实认证、contract、幂等/失败/对账及现场演练，31 计划 Phase 6 要求真实 FHIR/ERP、生产身份与医生现场验收。虽然表格最终状态为 `WITHHELD`，中间证据列仍易被误当作已满足前置条件。应将合成/静态/真机证据分别标注，并仅列出有 exact-SHA 报告的具体 T 项；其余保持 `NOT_VERIFIED/WITHHELD`。
4. **[P2] 新版工单与 AgentOutput 的自哈希不可复核。** `.agents/work-items/ACI-0271.json:69` 与 `.agents/work-items/agent-outputs/ACI-0271.json:63` 的 `integrity_sha256` 是 `0271aa02...0271` / `0271b002...0271` 形状；按移除自引用字段后 JSON 规范序列化求 SHA-256，实算分别为 `7a414e99727952c4bce8f20449261e32500e8e652620ef3e5bdd82b2cdacfda9`、`5f5cf4e2658376ed53e938b7b85551df4ad8ee5730f7b48dfab1e4618ef0467b`。外部引用的文件字节哈希均匹配，但自哈希字段本身并非可验证摘要，现有 `validate:work-items` 只检验格式。应采用仓库确定的自引用排除算法或明确标记不可自哈希，不填写伪摘要。`AgentOutput` 仍没有 `changed_paths` 字段，实际 11 条 changed paths 只能与两项 deliverables 及治理文件人工对照，不能完成协议所述逐项机器比对。

## 独立实测与证据等级

| 检查 | 本轮结果 |
| --- | --- |
| exact SHA、父提交、clean detached、`git diff --check`、人类授权/任务请求/AgentOutput/收据的外部引用 SHA-256 | PASS |
| `corepack pnpm install --frozen-lockfile` | PASS；pnpm 11.16.0，锁文件未改 |
| 正常 CLI、`test:pre-pilot-gates`；缺失 root 与旧版 root 负例 | 正常路径 PASS；两负例正确拒绝；但无依赖/禁子测试负例错误放行 |
| `test:alert-ops`、`test:field-walkthrough`、`test:pilot-monitor`、`test:p0-rehearsal`、`test:go-live-decision` | 分别 PASS；复核者单独运行，不能抵消审计脚本可跳过子测试的假阳性 |
| `lint`、`format:check`、`typecheck`、`build` | PASS；构建仅有大 chunk 警告 |
| `validate:agent-governance`、`validate:work-items`、`validate:handoffs`、`scan:sensitive-logs`、`validate:deployment-security` | PASS；deployment-security 明确为 development/test 范围 |
| `corepack pnpm test` 两次 | 均未全绿：首轮 Doctor Web 4/256 失败；第二轮 Integration 1/1478 超时；失败文件定向复跑分别 66/66、24/24 PASS。分包顺序运行 Integration 1442 passed / 36 skipped、Doctor Web 256 passed。未归因于本候选代码，但不把两次全仓失败涂改为 PASS |

证据等级限于静态与合成/单元测试。没有在本轮执行真实 PostgreSQL/Medplum/ERPNext、生产 IAM、告警送达、物理设备、纸质实物或医生现场走查。`GO_LIVE_WITHHELD`、第 13.1/13.2 节人类签字与所有生产启用边界保持不变。工单继续 `AWAITING_VALIDATION`；不得据本报告最终验收、merge、push 或 deploy。实施者应提交新 exact SHA，交由非实施者复核上述负例。
