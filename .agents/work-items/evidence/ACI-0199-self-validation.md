# ACI-0199 T-02 录音/ASR 运行时自验证（实施者，不是独立验收）

- 实施者：`cursor@host`
- 建议独立复核者：`antigravity@host`（非 `cursor@host`）
- 交付基线：`delivery/dlv00-clean-baseline@7ec7a63ef69567783bebd480a01d96483b343f3f`
- 隔离工作树：`C:/Temp/aci0199-t02-scribe`
- 隔离分支：`cursor/aci-0199-t02-scribe`
- 时间：2026-09-13 +08:00
- 证据上限：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`

## 已证明的软件行为

- 诊所管理员可把境内 ASR/LLM 密钥交服务器保管；GET/状态只返回已配置或未配置，不回显密钥。
- 护士配置密钥被拒绝（HTTP 403）。境外 endpoint 返回 `OVERSEAS_PROCESSING_FORBIDDEN`。缺少封装密钥返回 503。
- 告知全文登记要求 `DOCTOR + PHYSICIAN` 且 `clinicDoctorConfirmed: true`；系统不代写生产告知全文。测试文本标明 `SYNTHETIC_TEST_ONLY`。
- 当 custody 已装配且 ASR 密钥未配置时，capability 为 `UNAVAILABLE_PROVIDER_SECRET`，启动 503 `CLINICAL_SCRIBE_PROVIDER_SECRET_UNCONFIGURED`。未装配 custody 时既有 ACI-0117 测试保持原行为。
- 合成转写成功后删除测试加密容器；运行时 ASR locked 失败时不删除。低置信度片段保持 `LOW_CONFIDENCE`。
- 默认 ASR 仍为 `RuntimeLockedAsrBatchTranscriptionProvider`。未接真实 Provider SDK。

## 实际检查

- `corepack pnpm --filter @ai-clinic/integration exec vitest run src/domain/scribe-runtime-policy.test.ts src/domain/authorization.test.ts src/config.test.ts src/application/clinical-scribe-application-service.test.ts src/application/clinical-scribe-transcript-application-service.test.ts src/routes/clinic-admin.test.ts src/routes/clinical-scribe.test.ts`：7 files / 73 tests PASS。
- `corepack pnpm --filter @ai-clinic/doctor-web exec vitest run src/AppClinicalScribePanel.test.tsx src/AppScribeRuntimePanel.test.tsx`：2 files / 8 tests PASS。
- `corepack pnpm --filter @ai-clinic/integration typecheck`：PASS。
- `corepack pnpm --filter @ai-clinic/doctor-web typecheck`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选源码与文档 Prettier：PASS（`.env.example` 无 Prettier parser，未格式化）。
- 治理三检：`check-governance.mjs` PASS；`check-work-items.mjs` PASS；`check-handoffs.mjs` PASS（tasks=71）。

## 未运行、未证明或未授权

- 未连接真实 ASR/LLM，未批准生产患者告知全文。
- 未装配生产 KMS 或对象存储。
- 未设置 `TEST_DATABASE_URL`，Postgres 仓储集成测试 NOT_RUN。
- 未自我最终验收、merge、push 或 deploy。
- T-02 复选框保持未勾选。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

T-02 复选框不得关闭。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。
