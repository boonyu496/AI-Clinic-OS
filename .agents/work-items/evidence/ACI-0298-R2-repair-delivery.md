# ACI-0298 R2 返修交付证据

- 工作包：G1-02-B / SCRIBE-H5-01；实施：`codex@host`。
- 依据：独立复核 `VR-029802` 的 F4。`VR-029801` 和 `VR-029802` 均保留原有 FAIL 历史；R1 的 F0–F3 软件模拟级闭环结论不由本文件提升为生产验证。
- 范围：仅为 `ClinicalScribeCapturePage.test.tsx` 中 mock 的 `isTypeSupported` 未使用参数补充局部 ESLint 说明；业务行为、迁移、API 与权限均未变。

## F4 复现与修复

在 R1 exact Candidate 上运行 `pnpm --filter @ai-clinic/doctor-web exec eslint src/ClinicalScribeCapturePage.test.tsx`，复现 `30:26 '_' is defined but never used @typescript-eslint/no-unused-vars`，退出码 1。`FakeMediaRecorder.isTypeSupported` 必须保持 `MediaRecorder` 接口形参，但测试 mock 固定返回 `false`，故在该单行上增加 `// eslint-disable-next-line @typescript-eslint/no-unused-vars`；与 mock 构造函数原有处理一致。

## 实施者检查

- 目标文件及 R1 其他改动 TypeScript 文件的 ESLint：PASS，0 错误、0 警告。
- `pnpm typecheck`：PASS。
- `pnpm --filter @ai-clinic/doctor-web exec vitest run src/ClinicalScribeCapturePage.test.tsx`：6/6 PASS。
- 目标文件 Prettier：PASS。
- 全仓 `pnpm lint`：FAIL，38 个错误位于本候选未改动的历史证据 `.cjs` 文件与 ACI-0292 原始代码快照；本轮没有修改这些历史文件，不能宣称全仓 lint 通过。详见本轮交接。
- 受控哈希、治理四检、候选 Parent/changed paths 与 `git diff --check`：以冻结后的回执为准。

## 复验边界

本轮仅关闭 VR-029802 F4 的目标文件静态检查错误。真实 PostgreSQL、对象存储/KMS、Android Edge 扫码与麦克风、24 小时保留现场观测仍未验证。ACI-0298 继续 `AWAITING_VALIDATION`，`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 保持。须由非 `codex@host` 主体复核新 exact Candidate，实施者自测不构成最终验收。
