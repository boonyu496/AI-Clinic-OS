# ACI-0302｜79d91fd F01 增量复核（cursor@host 接管复验）

- 复核主体：`cursor@host`；2026-10-02 21:48 +08:00。
- 接管：项目所有者授权接管仍在岗的 `codex@host`。本次只复验增量，不签累计候选的整单 ValidationReport，因为祖先 `b31250e0` 由 `cursor@host` 实施，祖先 `12c200fc` 由 `codex@host` 实施。
- 固定对象：`79d91fd67cff45ab9dd370e137dc7777c6a5e3d5`。父提交 `1ee8786df409e790f51bc74fc9bc29be4abb4928`。干净 detached worktree `C:\Temp\clinic-aci0302-review-79d91fd-cursor` 的 HEAD 与父提交核对通过。`git diff --check 1ee8786d..HEAD` 无输出。增量 3 个文件：`MedicationCandidatesPanel.tsx`、`MedicationCandidatesPanel.test.tsx`、`DoctorWorkspacePanel.tsx`。
- 结论：`FAIL / REQUEST_CHANGES`。逐卡「已纳入正式处方」误标已关闭。面板在没有用药候选时仍声称候选已签成正式处方。原 `VR-030207 BLOCKED` 不改写。工单保持 `AWAITING_VALIDATION`。

## 已关闭：阻断卡片不再写「已纳入正式处方」

独立探针只断言阻断且未点选的「阿莫西林」卡片不含「已纳入正式处方」。`vitest` 1/1 PASS。候选自带回归 15/15 PASS。`DoctorWorkspacePanel.tsx` 相对父提交只有换行，安全事实提交条件和签方条件没有改写。

## 未关闭：无候选时仍声称候选已签署

- 定位：`apps/doctor-web/src/workspace/medication-candidate-copy.ts` 的 `signedNote` 为「用药候选已由医生签署为正式处方。」`MedicationCandidatesPanel.tsx` 只要 `formalPrescriptionSigned` 为真就渲染 `#medication-candidate-formal-note`。`output/playwright/dimension1-success.cjs` 把同一句当作正式签方的通过条件。
- 独立复现：隔离树探针 `MedicationCandidatesPanel.independent-review-79d91fd.test.tsx`。未请求任何候选、只传入正式签方时，页面同时出现「尚未请求。系统不会自动推荐用药。」和上述签署声称。阻断且未点选的候选区域也带这句。`vitest` 2/2 FAIL。
- 后果：手工签署、从未请求候选，或候选被阻断且未写入时，界面把候选写成正式处方来源。维度 1 走查谓词还会把这句当成签方证据。
- 最小修复：候选区不再用这句话证明签方。可改为「本次接诊已有正式签署处方；下方仍是未生效用药候选」，或签方后不在候选区作签方声称。正式签方只认服务端 `SIGNED` 和可见正式处方表。`dimension1-success.cjs` 删除对「已由医生签署为正式处方」的强制命中。
- 关闭标准：无候选请求但处方已签、有未点选候选、有 `BLOCKED` 候选，这三种都不得声称该候选已签入处方。卡片误标探针、残余面板探针、正式签方与草稿负例全部通过后，F01 才算关闭。

## 检查与未验证边界

- 固定依赖：`corepack pnpm install --frozen-lockfile` PASS。
- 卡片探针 1/1 PASS。残余面板探针 2/2 FAIL。`MedicationCandidatesPanel.test.tsx` 15/15 PASS。`dimension1-success.test.cjs` 8/8 PASS。三个增量文件 `prettier --check` PASS。
- 未跑 Doctor Web 全套、Integration、真 PostgreSQL/Medplum/ERP、云端浏览器。候选 SHA 没有新的维度 1 截图或本次对账。维度 3 沿用 80/443 wildcard FAIL。维度 2、4、5 为 NOT_RUN。
- 没有修改候选业务代码，没有登录云机，没有 push 或部署。`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 保持。
- 下一步：实施者按上面的最小范围返修。累计候选再交给既不是 `cursor@host`、也不是 `codex@host`、也不是 `antigravity@host` 的独立主体复核。
