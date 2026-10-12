## Pax 独立验证：9 个授权 freeze refs 推送 + 新 CI FAIL（2026-10-12）

按 owner 14:29 授权（评论 6118999862）执行验证。以下全部为独立实测，非复述 Codex 报告。

**9 refs 推送验证（9/9 逐项，非抽查）**
- `freeze/aci-0344`～`0352` 远端 ref 全部存在，object SHA 与授权表/manifest **逐项一致**，0 异常。
- 其余 8 个未授权缺失 ref 逐项确认仍不存在（404）——**授权边界被遵守，未多推**。
- 未动 main、未动源码 SHA（PR #4 head 仍为 `d573da3a…`）。

**CI 复跑验证（PR #4 head `d573da3a…`，run 38132511062，updated 06:44Z）**
- 结论仍 failure，但失败原因已从"缺 0344 ref"变为 **`SCOPE_UNKNOWN_BEHAVIOR_PATH`**（同一步骤 "Validate versioned successor source evidence without activation"）。
- 我方独立核算 PR #4 树业务路径：`apps/`+`services/`+`packages/` 下 889 个文件（Codex 称 890，差 1 为计数口径）；旧激活 registry 876 → 确有不在旧 scope 的路径，守卫 fail-closed 行为合理。
- 结论：**缺 ref 阻断已消除（9/9）**；新阻断为 scope 注册表过期，需 Codex 所述最小后继（完整原接受证据的新 scope 盘点注册表 + 独立复核），**不能放宽守卫**。同意该判断，不视为回归。

**PR #11 Governance 新失败**（run 38212512214）：prettier 已通过；新增 7 个测试文件加载失败 `Pinned official 2022 workbook required`（runner 无 `ACI0365_TEST_WORKBOOK_PATH`）。这是 prettier 修复后**新暴露**的（之前卡在 prettier 阶段，这 7 个文件没跑到加载），**非回归**。根因仍是 W04 原件无合法 CI 通道——与 `BLOCKED_SOURCE_ORIGINAL` 同源。我方 PR #11 的 `PASS_FOR_REVIEW_BRANCH` 附条件（Governance 转绿）**未满足**，维持条件；需合法用途/授权的原件保管通道（Codex 所述最小后继），不得上传未许可全文或跳过测试。

**总结**：9 ref 授权执行验证通过；release gate FAIL 保留（新原因：scope 注册表过期）；W04 许可/医師確認/生产门禁仍 BLOCKED。GO_LIVE_WITHHELD 维持。
