# ACI-0295 / VR-029508 返修交付记录

- 实施主体：`codex@host`；基线 Candidate R8 `d89152fbc3af9922328396157235adbe124bc0b2`，直接 Parent `99f14bedb4f4b7ea5b891c7541a26f1e925f02bd`。
- 工作方式：在 `codex/aci-0295-vr-029508-repair` 隔离分支实施；原 `VR-029508 FAIL / REQUEST_CHANGES` 保留。本记录为实施自测，不是独立复核或最终验收。
- 状态：**部分返修，安全闭锁；不可提交为通过候选**。`GO_LIVE_WITHHELD`、`GL-OBS-5DAY` 均保持。

## 已实施

| 发现 | 修复范围 | 自测结论 |
| --- | --- | --- |
| F1 | Doctor Web 五类纸单改为逐项录入，移除固定示例；空数值不会自动变为 `0`。核验器对可比正式字段做类型化、双向、逐行及精确分金额比较。 | UI 实际值与空金额负例通过；无完整正式来源时仍保持差异。 |
| F2 | 新增 `FormalPaperEvidenceReader` 边界。原本地仓储只作初步检查；五类 `MATCHED` 必须再有范围、患者、资源版本、终态、完整字段和类型相符的正式源读回。默认生产装配未接正式读口，返回 `FORMAL_SOURCE_READBACK_UNCONFIGURED`；不再从本地投影颁发正式回执。 | 保存虚构 MedicationRequest ID、无正式资源、跨范围、未终态、错字段及错类型回执均保持差异。 |
| F3 | 删除理由哈希自制处置回执；更正需要受控版本/审计/正式来源证明，作废与拒绝覆盖还需独立裁决人与纸张控制事件；证明需绑定原单、患者、范围、动作与处置人。全部类型的处置要求服务端会签级权限。生产未接受控证明读口时差异保持开放。 | 仅有理由、伪造证明、普通录入者作废收费单均无法处置；会签和解除停写受开放差异阻断。 |

## 2026-09-30 16:25 +08:00 续作（cursor@host）与 16:55 整合冻结（antigravity@host）

在 `9d19304f467a091d99b4864c8b80ad76ded4d5d3` 之上继续，已由 `antigravity@host` 整合并准备冻结为 Candidate R9 干净提交。

- 新增 `MappedFormalPaperEvidenceReader`：按 Medplum/ERP 已写入的字段做只读映射。接诊、处方、收费、发药在范围、版本、终态和可比字段齐全时才返回事实；数量只接受正整数。日结不编造 POS Closing Entry。处置证明读口仍不实现，差异处置保持 `FORMAL_RESOLUTION_READBACK_UNCONFIGURED`。
- 处方写入修复：在 `services/integration/src/adapters/medplum/medplum-clinical-gateway.ts` 的 `syncFormalMedicationRequest` 中补齐 `dispenseRequest.quantity` 结构化整数字段，满足 `exactOptionalPropertyTypes: true`，正式回读数量时不再因缺失而失败。
- 生产装配仅在 Medplum 或 ERPNext 凭据存在时挂接该读口。未配置时仍是 `FORMAL_SOURCE_READBACK_UNCONFIGURED`。
- 本地无真实外部凭单时的 Fail-Closed 机制：日结因无本系统写入的 POS Closing Entry 严格保持 Fail-Closed；处置因缺少外部独立证明严格保持 Fail-Closed，严禁由自填理由放行。
- 这仍不是 VR-029508 通过，也不是独立复核。`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 保持。

## 正式依赖与边界说明

1. 处方正式资源已支持写入 `dispenseRequest.quantity` 正整数字段，与回读适配器结构匹配。
2. 日结没有本系统写入的 POS Closing Entry。汇总销售额不当作结账凭单，核验严格 Fail-Closed（保持差异开放）。
3. 处置证明因缺少外部独立适格裁决系统与纸张控制证明，严格 Fail-Closed（保持差异开放），严禁自填理由解开。
4. 真实 PostgreSQL 审计原子性、Medplum/ERPNext/OIDC、真实浏览器打印与纸面控制均未在本地运行。当前最高证据等级为静态/模拟 `TESTED`。

## 实际检查（Candidate R9 实施自验）

- Integration 全量：214 文件通过、14 跳过；1614 测试通过、36 跳过（全绿）。
- Doctor Web 全量：54 文件、287 测试通过（全绿，含 PaperContinuityPanel 6 测试）。
- 全工作区 5 包静态类型检查：`corepack pnpm typecheck` 全部 Done，0 errors。
- 样式与代码风格：修改涉及的 TS/TSX 文件通过 `npx eslint` 与 `npx prettier --check`。
- 差异检查：`git diff --check` 无空白错误。

## 下一步

完成 Candidate R9 单一提交冻结，更新工单元数据及自哈希，在岗锁交接，由非实施者独立 AI 执行第九轮独立技术复核 VR-029509。
