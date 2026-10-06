# ACI-0307 R2 实施者测试回执

- 基线：`ae65896c`；实施者：`codex@host`。范围：QA-02/03/05/06/07/08 的本地代码候选与 QA-01 的只读复核。
- Doctor Web 定向 Vitest：4 文件、44 测试通过；Integration `doctor-workspace.test.ts`：12 测试通过。两端 `pnpm typecheck` 通过；改动 TS/TSX 的 ESLint、Prettier 与 `git diff --check` 通过。
- 本机 Vite + Playwright CLI：开发演练视角，320 CSS px/22px 与 1440 CSS px/22px 的首页均无文档横向溢出；320 菜单可展开，直接接诊按钮可见。没有实际平台会话/后端，不构成患者候选、病历、处方、收费或发药的 E2E。原生 200% 缩放未测。
- 标准 TLS 校验：`curl.exe --head https://clinic-preview.boonai.cn/` 仍为 `SEC_E_WRONG_PRINCIPAL`；`https://clinic.boonai.cn/` 返回 200。预览证书修复待运维，不绕过告警。
- 409 归因：本地网关对非 `in-progress` Encounter 抛 `ENCOUNTER_NOT_ACTIVE`；批量摘要只跳过该稳定码和原 403/404，审计失败仍整体失败关闭。线上 409 的 correlation ID/运行版本未回读，不宣称均属此因。
- 未完成：真实 100+ 任务、患者候选、320px 临床全链、原生缩放、线上 409 逐条归因、ERP/FHIR/审计读回、独立复核、预览证书与生产发布。`GO_LIVE_WITHHELD`。
