# ACI-0294 / VR-029403 第三轮返修交付

- 实施主体：`codex@host`；此前作为复核者作出的 `VR-029403 FAIL` 保持原样。本轮为实施者自检，不能签署本候选的独立复核结论。
- 原候选 `8099073459f413b77640fe7d553627b4f770e2a7`，原父 `b4280569080a8dec511009a1391697658ae46bcd`；返修分支 `codex/aci-0294-r3-repair` 从原候选出发，并以第二父提交合入已获 `AP-029301` 验收的 ACI-0293 `2a380265bd4e7293c951535e69a4a35fc6e5e1b5`。最终确切候选 SHA 以提交后的交接记录为准。
- 采用原固定矩阵 `OPS-294-00`～`OPS-294-05`；本报告只陈述修复与自检，不覆盖历史报告或升级生产门禁。

| 原发现 | 根因与修复 | 复验与边界 |
| --- | --- | --- |
| F01 / 日结双口径缺失 | 原候选只有日结 v1，却强转读取 v2 钱箱字段并在缺失时填零。合入已验收 ACI-0293 的实际 ERP 日结 reader、Provider 与费用来源；将 ERP 双口径版本声明为 `aci0293-daily-close-v2`。看板网关验证合同版本、日期、整数与 `cashReceived - cashRefund - cashExpense = netCashDrawer`，不完整数据抛错并转 `UNAVAILABLE`。权责发生差额仍从原始收费、实收、应收分金额复算。 | ERP writer 的跨业务日现金收支、支出和 timeout 模拟测试；正式 Durable Provider 到网关的跨日收款、退款、支出及缺字段测试；网关 v1/错日期/金额不一致/超时负例。均为模拟或适配器级别，真实 ERPNext 未运行。 |
| F02 / 一般看板财务审计和金额泄露 | 医生、管理员的一般看板财务读取现在另记 `BILLING_DAILY_SUMMARY_READ` 的 ATTEMPTED 与 SUCCEEDED/FAILED；先写尝试审计，失败即 503，不读财务。财务来源不可用时记录 FAILED，一般工作看板保留可用但仅显示 `UNAVAILABLE` 状态。一般响应删去 `varianceMinor`、`netCashDrawerMinor`、金额及收费数；详情只由专用对账端点返回。护士跳过财务读取。 | 双端点的角色、跨诊所、财务调用次数、响应脱敏、FAILED 审计和 503 用例通过。并未修改现行 BASELINE API 允许的金额边界。 |
| F03 / 业务 API 投影缺少证明 | 为病历、处方、收费、发药、Encounter 完成分别加入正式 HTTP API → GET 看板的路由模拟。由此发现病历实体 `status=draft`、`formalState=confirmed` 以及处方 `status=SIGNED` 与原投影关闭条件不一致，已修正；覆盖同键重放、跨日关闭、退款重开、作废关闭和投影失败时手工病历保存。原直接调用投影函数的测试改名，明确其证据等级。 | 9 个定向文件 195/195 通过（随后另增一般看板财务审计失败负例 1/1）。路由测试使用内存/假外部依赖，不能冒充真实数据库、FHIR 或浏览器 E2E。 |

## 实际自检

- `corepack pnpm typecheck`：退出 0，Integration、Doctor Web、UI 全部通过。
- `corepack pnpm --filter @ai-clinic/integration exec vitest run --maxWorkers=2`：208 文件通过、14 文件跳过；1538 用例通过、36 用例跳过。该次全量运行后只新增一般看板财务审计失败负例，单文件 11/11 通过。
- `corepack pnpm --filter @ai-clinic/doctor-web exec vitest run --maxWorkers=2`：53 文件、281 用例通过。
- 变更的 `services/`、`apps/`、`packages/` TS/TSX：ESLint 与 Prettier 均通过；`git diff --cached --check` 通过。
- 治理四检：agent-governance、work-items、handoffs（158 tasks）、sensitive-logs 均通过。
- 额外执行 `corepack pnpm lint`，全仓退出 1：38 个错误均落在随 ACI-0293 历史链进入的 `.agents/work-items/evidence/ACI-0283-*/*.cjs` 与 `ACI-0292-VR-029201/original-code/AppPrescriptionPanel.tsx`；未改写归档原件来取得绿色结果。该全仓 lint 限制须由独立复核者知悉。

## 未验证与下一步

未连接真实 PostgreSQL、ERPNext、Medplum/OIDC、物理浏览器或生产环境。`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 保持有效；无迁移新建，无真实患者数据，无部署/推送/合并。请由与本轮实施不同的主体在干净隔离工作树按固定矩阵复核最终确切 SHA、两个父提交及代码/证据，不能把上述模拟通过当作正式外部集成或最终验收。
