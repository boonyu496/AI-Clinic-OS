# ACI-0218 自验证

日期：2026-09-14

实施者：`cursor@host`

工作分支：`cursor/aci-0209-doctor-pilot-r0`

## 核对范围

- `GET /v1/knowledge/sources` 返回出处字段，或 `not-configured` / `stale` / `conflict` / `insufficient` / `unavailable` 结构化弃答；空诊所不编造药典或指南正文。
- 医生首页可一键展开发布机构、版本、许可、适用范围、链接或存档、章节/页码、复核人。
- 许可说明书摘要展示同一出处字段；说明书不是患者病历。
- 讯飞转写 confidence `< 0.2` → `AMBIGUOUS`，`< 0.6` → `LOW_CONFIDENCE`。
- 知识来源或 ASR 不可用不得阻断手工病历、开方、收费、发药。
- 合成 P0 契约测试核对 `cloud-full-workflow.spec.ts` 仍覆盖直接接诊→正式病历→诊断→安全检查→签方→发药核验→库存扣减→收费→完成接诊。
- 未改 `clinic-p0-core-v1.json`。未调用真实 ASR/LLM/打印/商业知识供应商。未 merge / push / deploy。

## 实际检查

- Integration 定向 Vitest：`knowledge-source-catalog`、`knowledge-sources`、`authorization`、`migration-numbering`、`clinical-write-runtime`、`iflytek-lfasr-batch-transcription-provider`、`dispense-leaflet`、`audit-coverage-catalog`、`r8-synthetic-coverage`：**通过**（9 files / 40 tests）。
- Doctor Web 定向 Vitest：`KnowledgeSourcesPanel`、`AppPrescriptionPanel`、`App.session-restore`、`App.test`、`StaffAuthShell`：**通过**（5 files / 55 tests）。
- Integration `tsc --noEmit`：**通过**。
- Doctor Web `tsc --noEmit`：**通过**。
- `git diff --check`：**通过**（仅既有 CRLF 提示）。
- `validate:work-items` / `validate:handoffs`：**通过**。

未运行：完整 Integration/Doctor Web 套件、云 E2E、Postgres 0037 真实迁移、独立 ValidationReport、接后端的浏览器实机走查（本机无 integration `:3001`，预览站仍是旧静态包）。未接真实 ASR/知识供应商。

证据上限：`IMPLEMENTED_CANDIDATE` / `AWAITING_VALIDATION`。不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
