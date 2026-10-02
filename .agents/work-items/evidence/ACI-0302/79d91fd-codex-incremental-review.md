# ACI-0302｜79d91fd F01 返修增量复验

- 复验主体：`codex@host`；2026-10-02 21:30 +08:00。
- 固定对象：`79d91fd67cff45ab9dd370e137dc7777c6a5e3d5`，父提交 `1ee8786df409e790f51bc74fc9bc29be4abb4928`；3 个变更文件。干净 detached worktree 的 `git rev-parse HEAD`、父提交与路径核对 PASS，`git diff --check 1ee8786d..HEAD` PASS。
- 范围与结论：仅复验 `antigravity@host` 对上轮 F01 的增量。逐卡误标的原独立探针已 **PASS**；面板级错误声称仍在，新对抗探针 **FAIL**，因此增量结论 **FAIL / REQUEST_CHANGES**。祖先 `12c200fc` 由 `codex@host` 实施，本记录不是累计候选的独立 ValidationReport；原 `VR-030207 BLOCKED` 不改写。

## F01 未关闭｜无候选时仍声称候选已签成正式处方

- **定位：** `apps/doctor-web/src/workspace/medication-candidate-copy.ts:5` 的 `signedNote` 写「用药候选已由医生签署为正式处方」；`MedicationCandidatesPanel.tsx:216-220` 只看 Encounter 级 `formalPrescriptionSigned` 就展示该句，与候选是否曾请求、点选或写入正式处方无关。`output/playwright/dimension1-success.cjs:30-40` 强制要求同一错误句子，可能把误导性文案当作通过证据。
- **触发：** 医生通过手工处方等既有路径签署正式处方，但从未请求用药候选。面板同时显示「尚未请求。系统不会自动推荐用药。」和「用药候选已由医生签署为正式处方。」这是对未发生的候选临床行为作出肯定声称。
- **独立复现：** 将 `.agents/work-items/evidence/ACI-0302/79d91fd-codex-residual-probe.tsx` 复制到隔离树 `apps/doctor-web/src/workspace/MedicationCandidatesPanel.independent-review-residual.test.tsx`，运行 `corepack pnpm exec vitest run src/workspace/MedicationCandidatesPanel.independent-review-residual.test.tsx --maxWorkers=1 --reporter=dot`：1/1 FAIL，实际找到 `#medication-candidate-formal-note` 中的错误句子。上轮逐卡探针在本候选 1/1 PASS，说明仅卡片误标被关闭。
- **后果：** 医生与走查者仍可能把未请求、未点选或被阻断的候选当作正式处方来源。正式签方应由服务端 `SIGNED`、可见正式处方表及处方行证明，不应由候选区的全局文案证明。
- **最小修复：** 将候选区的签方提示改为事实中性的「本次接诊已有正式签署处方；下方仍是未生效用药候选」，或不在候选区作签方声称；保留处方表的正式状态。修改 `dimension1-success.cjs`，不再要求「用药候选已由医生签署」这句；继续要求服务端 `SIGNED` 与可见正式处方表一致。无需改服务端处方状态或放宽安全门禁。
- **必补负例与关闭标准：** 无候选请求但手工处方已签；有未点选候选、`BLOCKED` 候选；签方后新请求候选。以上均不得声称该候选已签入处方。两个独立探针及正式签方/草稿负例全部 PASS，候选区不再制造签方证据，才可关闭 F01。

## 既有未验证边界与实际检查

- 候选 SHA 树内仍无当前候选的云端维度 1 截图、Medplum/ERP 对账及工单所引用 `VR-030207.json`；`git ls-tree` 对相关路径无结果。旧截图与旧回执不能证明新候选。维度 3 延续已观察 80/443 wildcard `FAIL`，维度 2/4/5 `NOT_RUN`。
- 固定依赖隔离安装 PASS；原逐卡探针 1/1 PASS；新残余探针 1/1 FAIL；候选自带 MedicationCandidatesPanel 测试 15/15、维度 1 谓词 8/8、Doctor Web typecheck、ESLint 切片、Prettier 切片、治理四检 PASS。`check-handoffs` 在 exact SHA 树为 `tasks=164`。未扩大运行全套、真 PostgreSQL/Medplum/ERP 或浏览器云端 E2E；已发现阻断项。
- 本次未修改候选业务代码、未登录云机、未 push/deploy。工单保持 `AWAITING_VALIDATION`，`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 保持。下一步由实施者按上述最小范围返修；累计候选由既非 `codex@host`、非 `cursor@host`、亦非 `antigravity@host` 的独立主体复核。
