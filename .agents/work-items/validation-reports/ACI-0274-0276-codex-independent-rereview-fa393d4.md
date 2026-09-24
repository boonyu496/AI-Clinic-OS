# ACI-0274 / ACI-0275 / ACI-0276 exact-SHA 独立 ValidationReport

- 报告：`VR-027604`；复核者：`codex@host`；实施者：`antigravity@host`；预留人类验收主体：`project_owner@ai-clinic-os`。
- 风险：`HIGH`（本候选修改 `.agents/**` 治理证据）；复核日期：2026-09-24（UTC+8）。
- Candidate：`fa393d4bc2b82906250188d99f9c90ac8e4ce2d3`；Parent：`d715c8aff65bbc7f83c7e22adc20276916c99694`。
- 隔离环境：新建 `C:\Temp\clinic-aci0274-0276-review-fa393d4` detached worktree；检出时 `git status --short` 为空，HEAD 与 Parent 精确匹配，`git diff --check Parent..HEAD` 通过。固定依赖通过 `corepack pnpm install --frozen-lockfile` 安装。
- **结论：`CONDITIONAL_PASS / AWAITING_HUMAN_GATE`。** 三阶段软件和候选治理链的本地独立复核通过；项目所有者须亲自核认 ACI-0275 裁定记录所述原始授权，并完成单独的人类接受门禁。本报告不授权 merge、push、deploy 或真实临床启用；`GO_LIVE_WITHHELD` 保持。

## 本轮实际执行

| 核查 | 结果 |
| --- | --- |
| Candidate / Parent / changed paths | detached exact-SHA、父提交、`git diff --check` PASS；14/14 个变更路径均在三工单 `allowed_paths` 联集中。候选中 `apps/doctor-web/src`、`packages/design-tokens`、已提交 `output/visual-audit` 相对 Parent 无变化。 |
| 治理内容完整性 | 候选脚本 `node .agents/work-items/scripts/verify-candidate-integrity.mjs` PASS：9/9 WorkItem、TaskRequest、AgentOutput 根内容自哈希；46/46 外部文件原始字节引用。另用独立 Python 实现复算，仍为 9/9 与 46/46，消除只信实施者校验脚本的风险。脚本尚未接入 `pnpm verify`；本轮已手动执行。 |
| `corepack pnpm --filter @ai-clinic/doctor-web test` | 本轮显式重跑 PASS：51 个文件、267 个测试。 |
| `corepack pnpm verify` | PASS，退出码 0；治理校验、敏感日志扫描、开发/演练安全门禁、依赖生产审计、格式、lint、类型、全仓测试与构建通过。Integration：205 文件通过、14 文件跳过；1442 测试通过、36 测试跳过。Doctor Web：51 文件 / 267 测试通过；Doctor Web build：90 modules，507.09 kB chunk warning。`test:go-live-decision` 仍报告 `blockedCount=12`、`SYNTHETIC_TEST_ONLY`。 |
| 浏览器截图 | 核对候选 `output/visual-audit/` 已提交的 15 张 PNG。在隔离 worktree 以 Vite 5174 和候选 `run-audit.cjs` 的仅输出目录/URL 改写探针独立重拍 15/15；脚本退出码 0，每张大于 10 KB，mtime 为本轮，未以旧图补数。独立查看新截图 05、14、15：右侧模态 Quick Visit 抽屉有两名合成候选、患者安全态与手动/降级说明可见、预约为独立居中弹窗。新图仅存于隔离探针目录，未改候选跟踪文件。 |
| 继承的视觉和交互修复 | `fa393d4` 与 Parent 的 Doctor Web 代码和已提交截图完全相同。Parent 的 VR-027603 曾在真实浏览器复验 Tab/Shift+Tab/Escape 焦点和截图缺步非零退出；本轮重新执行截图正向流程，未重新执行焦点/缺步负例，因此这两项交互负例是 Parent 的继承证据，不称作本轮重跑。 |

## 前轮 G1/G2 复核

- **G2 已关闭：** ACI-0274 原两处根自哈希已按当前对象内容修复；三工单九件 9/9 和外部 46/46 由独立程序复算匹配。候选新增 `verify-candidate-integrity.mjs`，可复用，但尚未纳入常规 `pnpm verify`；后续宜接入治理门禁，防止再次漏检。
- **G1 有正式记录，待 owner 核认来源：** 候选新增 `.agents/work-items/human-gates/ACI-0275-owner-modal-drawer-contract-ruling.json`，包含审批 ID、`project_owner@ai-clinic-os`、时间、所述对话来源、右侧模态抽屉的精确交互范围和 `antigravity@host` 记录员。ACI-0275 TaskRequest / AgentOutput 引用该文件且原始字节哈希匹配，模态实现契约与记录一致。本轮能够验证记录的存在、结构、内容引用与代码一致性；没有取得记录所指的原始 owner 对话或可独立核验的外部消息标识，故不能证明该人确实作过这次裁定。最终人类门禁须由项目所有者核认该记录与其原始决定一致；如不一致，重新进入候选返修与独立复核。

## 验证级别与后续

- 本轮未连接真实 OIDC、Medplum、ERPNext、PostgreSQL 或生产主机；没有真实患者读写、处方签署、收费、发药或库存过账。截图、mock 和合成自测支持局部软件 `TESTED` 与本地浏览器渲染，不构成真实系统 `INTEGRATION-VERIFIED`、完整临床 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
- 数据归属、租户权限、临床审计、安全引擎、迁移/API：本候选只修治理元数据和证明引用，未改这些业务边界；本轮未做真实跨系统行为验证。
- 候选的三个 WorkItem 当前仍标记 `AWAITING_VALIDATION`；本报告单独记录独立复核结果，不擅改候选或代替项目所有者审批。项目所有者先核认 G1 来源并决定正式接受，再按治理流程更新状态。merge、push、deploy 分别授权。
- 隔离 worktree 已从 Git 登记移除。精确核验目标 `C:\Temp\clinic-aci0274-0276-review-fa393d4` 后，残余依赖/探针目录的递归删除被自动审批策略拒绝；未绕行删除，临时目录仍存在。
