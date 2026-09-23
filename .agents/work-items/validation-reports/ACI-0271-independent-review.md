# ACI-0271 N3 试点前门禁独立复核

- 报告编号：`VR-027101`；裁决：**`FAIL / REQUEST_CHANGES`**。
- 实施主体：`antigravity@host`；独立复核：`codex@host`；审批主体：`project_owner@ai-clinic-os`。
- 复核对象：`49d4ef72d9c192448e9eaa4fac5aab6315815034`；父提交：`b5b31d436e3126aaf5a361184df993b8e566903c`。
- 复核环境：`C:\Temp\clinic-aci0271-review-49d4ef72`，clean detached worktree；`git diff --check` 无输出。候选脚本 SHA-256：`5cc2820985ac26efe4b077028ef2d2c90e4d45dc7eb7f3a227321c7839f00b51`。
- 范围：仅本地合成门禁、文档、治理和静态工程检查；未接入生产、真实患者或现场设备。

## 裁决依据与必须返修项

1. **[P0] N3 “全量聚合审计”未实际聚合，负例仍返回成功。** 工单要求运行并聚合 ops 告警、现场走查、纸质监控、桌面彩排和上线决策策略。候选脚本仅检查文档中是否存在标识符及两个静态 policy JSON，然后无条件返回 `ok: true`、六个 `PASS_SYNTHETIC` 和 `N3_PRE_PILOT_GATES_AUDITED`（`run-n3-pre-pilot-gates-audit.mjs:67-192`）。它未执行或读取 `test:alert-ops`、`test:field-walkthrough`、`test:pilot-monitor`、`test:p0-rehearsal`、`test:go-live-decision` 的结果，也未实际验证 T-01、T-05、T-06。传入不存在的 `root` 路径仍返回 `ok: true`，因所有文件路径绑定模块加载时的 `process.cwd()`，`root` 形参未使用。普通 CLI 调用退出 0 且无任何输出，只有 `--self-test` 才调用函数（`:195-198`）。应让待审根目录和各项真实机检结果进入聚合逻辑，失败项 fail closed；给出缺文件、缺证据、失败门禁的独立负例测试，不以标识符存在代表门禁通过。
2. **[P1] 必需工程门禁失败。** `corepack pnpm lint` 退出 1，候选脚本有 4 个 ESLint 错误：未使用的 `mkdirSync`、`writeFileSync`、`sha256` 和 `root`（`:2,38,67`）。首轮全仓测试 Doctor Web 256 项中 2 项失败（一项 5 秒超时、一项 pending-write 断言），两文件单独复跑 34/34 PASS、无并行构建的全仓再跑亦 PASS；该首轮失败保留为时序波动记录，不归因于本候选回归。`lint` 仍为确定性失败，工单要求工程门禁 100% PASS，因此不能验收。
3. **[P1] 第 13.1 节准入表把缺现场/真实平台证据的事项标为 `PASS`，且未覆盖原清单。** `docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md:194-207` 将 N1、N2、T-05、D-03 等八行列为 PASS；同一行仍要求人类确认/签字，现有 ACI-0270 验收也明确不等于生产持续 RPO、真实患者或生产就绪。交付计划 §13.1 还要求生产 IAM/MFA 与越权 E2E、真实 Medplum/ERP 认证与对账、临床固定回归、Provider 数据/保留政策书面批准等，候选表未逐项列出未完成状态。`§13.1-12` 又把至少五日观察列为试点前项目，而该观察属于 §13.2 试点后转正式生产。应按原文逐项映射证据、责任人与状态，未验证项保持 `PENDING/NOT_VERIFIED`，并将观察期移回 §13.2。
4. **[P1] 纸质收费/恢复对账表缺少基线最低字段。** `docs/18-PAPER-CONTINUITY.md:22-35` 要求 `PAPER-CHARGE` 记录已收/欠款且按 ERP 价目补录，`PAPER-RECONCILE` 逐单关联纸质单号与电子记录 ID、差异和批准人，纸质处方补录不能绕过 Safety Engine 与医生显式签方。候选收费表 `docs/26...:60-76` 仅列应收、实收和支付方式，没有欠款字段；恢复台账 `:98-117` 仅给一个 ERP 凭证号，没有逐张纸单与临床/经营电子记录 ID 的映射，也未列处方 Safety Engine 复验。应补齐字段和 fail-closed 的差异状态，而非仅靠“共几份、金额一致”销账。
5. **[P2] 新文件自称 BASELINE，却未进入权威文档索引；新增保留期无决策来源。** `docs/26...:3` 标记 BASELINE，但 `docs/README.md` 没有该条目；`docs/26...:125` 增加“原件留存不少于 2 年”，在其列出的纸质连续性/ADR-026 依据中找不到这一定量保留政策。应补文档索引，并把保留期改为已批准的政策引用或单独提交人类/合规确认，不要在执行表单里临时制定期限。

## 独立实测

| 检查 | 结果 |
| --- | --- |
| exact SHA、父提交、clean detached、`git diff --check`；人类授权/请求/产出/收据引用 SHA-256 | PASS |
| `corepack pnpm install --frozen-lockfile` | PASS |
| `corepack pnpm test:pre-pilot-gates` | 退出 0，但仅静态标识符/政策检查；不构成全量 N3 聚合通过 |
| `node infra/operations/pre-pilot-gates/run-n3-pre-pilot-gates-audit.mjs` | 退出 0、无输出、未执行审计 |
| 不存在根目录负例：`verifyN3PrePilotGates('C:/Temp/aci0271-definitely-missing-root')` | 错误地返回 `ok: true` / `N3_PRE_PILOT_GATES_AUDITED` |
| `test:alert-ops` / `test:field-walkthrough` / `test:pilot-monitor` / `test:p0-rehearsal` / `test:go-live-decision` | 分别 PASS；系复核者单独运行，不是候选审计聚合结果 |
| `format:check` / `typecheck` / `build` | PASS；构建有现存大 chunk 警告，不影响本裁决 |
| `lint` | **FAIL：4 errors** |
| `validate:agent-governance` / `validate:work-items` / `validate:handoffs` / `scan:sensitive-logs` / `validate:deployment-security` | PASS；deployment-security 仅 development/test 范围 |
| `corepack pnpm test` | **FAIL**：Integration 1442 passed / 36 skipped；Doctor Web 254 passed / 2 failed（另有 design-tokens 4 passed） |
| 单独复跑 Doctor Web 两个失败文件 | PASS：2 files / 34 tests；提示可能受全仓并发/时序影响，不消除首次全仓失败 |
| 无并行构建再次运行 `corepack pnpm test` | PASS：Integration 1442 passed / 36 skipped；Doctor Web 256 passed；design-tokens 4 passed |

## 边界与下一步

候选代码未被复核者修改，工单仍为 `AWAITING_VALIDATION`。本报告不授权最终验收、merge、push、部署、生产 DNS/端口变更、第 13.1/13.2 节签字或真实试点；`GO_LIVE_WITHHELD` 不变。实施者需针对以上问题出新候选和负例测试，再由非实施主体在新的 clean detached exact-SHA 工作树复核。真实告警送达、生产 IAM/FHIR/ERP、纸质实物、打印扫码、医生现场走查与人类签字本轮均未验证。
