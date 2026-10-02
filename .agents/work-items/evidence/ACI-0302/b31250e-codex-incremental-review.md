# ACI-0302｜b31250e 增量复核记录

- 复核主体：`codex@host`；时间：2026-10-02 20:50 +08:00。
- 范围：仅独立复核 `cursor@host` 的增量 `b31250e0844f9818ff012aa0b36b1e5f1adfc0e5`（父提交 `12c200fc656d93babe9d7bd42d8a4abe87818b09`）。父提交由 `codex@host` 实施，因此本记录**不是** ACI-0302 整单独立 ValidationReport，也不替代非实施者对累计候选的审查。
- 增量结论：**FAIL / REQUEST_CHANGES**。工单保持 `AWAITING_VALIDATION`；原 `VR-030207 BLOCKED` 保留，`GO_LIVE_WITHHELD` 和 `GL-OBS-5DAY` 不解除。

## 固定对象与证据

在干净隔离工作树 `C:\Temp\clinic-aci0302-review-b31250e` 检出 detached HEAD；`git rev-parse HEAD` 与候选 SHA 一致，`git log -1 --pretty=format:%P` 与父 SHA 一致。增量为 12 个文件，均在工单允许路径内；`git diff --check 12c200fc..HEAD` PASS。共享工作树已有的其他任务未提交内容未参与本次测试。

## F01｜阻断候选被标为已纳入正式处方（高风险）

- **定位：** `apps/doctor-web/src/workspace/MedicationCandidatesPanel.tsx:308-310` 用 Encounter 级 `formalPrescriptionSigned` 将候选列表的**每一项**改为「已纳入正式处方」；该标志来自 `apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx:1854-1859` 的签方状态，没有逐项比对正式处方行。`output/playwright/dimension1-success.cjs:30-40` 又要求候选区出现「已由医生签署为正式处方」，使错误文案成为走查通过条件。
- **触发与复现：** 在候选区先请求到一条 `selectable:false`、`l4Overall:BLOCKED` 且从未点选的阿莫西林候选，再把同次接诊的正式签方标志设为 true。将保存的独立探针 `.agents/work-items/evidence/ACI-0302/b31250e-codex-incremental-probe.tsx` 复制到隔离树 `apps/doctor-web/src/workspace/MedicationCandidatesPanel.independent-review.test.tsx`，运行 `corepack pnpm exec vitest run src/workspace/MedicationCandidatesPanel.independent-review.test.tsx --maxWorkers=1 --reporter=dot`，1/1 **FAIL**；实际卡片同时写「已阻断，不可点选」和「已纳入正式处方」。探针先取得候选再切换签方状态，不依赖签方后能否再次请求候选。
- **后果：** 医生可能把未点选、甚至被安全规则阻断的药物误认作正式处方内容。该画面不能作为 VR-030207 正式签方的可靠证据。
- **最小修复：** Encounter 级签方状态只用于标记正式处方本身；候选卡片继续明确是未生效建议。仅在有服务端正式处方行与候选逐项可验证绑定时，才可给具体候选显示「已纳入」。同步修改走查谓词，核对服务端 `SIGNED`、可见正式处方表和具体处方行，不要求候选区作泛化签方声称。
- **必补负例与复验：** 候选列表在签方前已含未点选/`BLOCKED` 项，签方后这些项不得显示「已纳入」；新请求的候选亦不得自动继承正式处方身份；真实已纳入项须和正式处方行身份匹配。上述探针改为 PASS，并保留草稿不能被误判为签方的现有断言。

## 既有阻断与质量门禁

1. `VR-030207` 要求的当前候选云端截图、Medplum/ERP 对账仍未生成。`git ls-tree -r --name-only HEAD` 对 `output/playwright/evidence/dimension1-20261002/`、原维度 1 回执和新维度 3 监听回执均无结果；工单引用的 `ACI-0302-VR-030207.json` 也未在 exact SHA 树中。原始旧截图不能证明本候选。这是既有证据阻断，不因本次本地测试解除；需生成绑定候选 SHA 与受控物料的**新**实机证据，不改写历史报告。
2. 增量切片 Prettier 检查失败于 `MedicationCandidatesPanel.tsx`（本提交引入的 `&&` 换行）和 `DoctorWorkspacePanel.tsx`（父提交同文件 Prettier 检查也失败）。因此不能声称格式门禁全绿；先做局部格式修复，并单列父提交继承的问题。

## 实际运行与证据等级

- `corepack pnpm install --frozen-lockfile --offline --filter @ai-clinic/doctor-web...` PASS，固定锁文件，缓存复用 205 包。
- 候选自带维度 1 谓词：8/8 PASS；Doctor Web 三个受影响测试文件：22/22 PASS；Doctor Web `tsc --noEmit` PASS；切片 ESLint PASS。
- `check-governance`、`check-work-items`、`check-handoffs`、`check-sensitive-logs` 在 exact SHA 隔离树 PASS；其中 handoffs 报 `tasks=164`，与共享工作树的 175 不同，不能混用。
- 独立对抗探针：1/1 FAIL，复现 F01。Prettier 切片检查 FAIL，如上。
- 未运行全套 Doctor Web、Integration、真实 PostgreSQL/Medplum/ERP、浏览器云端 E2E、维度 2/4/5；维度 3 沿用已观察到的 wildcard 80/443 `FAIL`，未在本轮登录云机。已发现阻断项，故未扩大到可误称整单通过的验证。

本次不改候选业务代码、云端服务、Git 远程或生产门禁。下一轮由 `cursor@host` 返修 F01 与格式增量；完成后由既非 `codex@host` 亦非 `cursor@host` 的 AI 按独立复核规范审查累计候选，随后才可安排受控合成环境重跑。
