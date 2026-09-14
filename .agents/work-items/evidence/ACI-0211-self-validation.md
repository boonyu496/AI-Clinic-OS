# ACI-0211 自验证

日期：2026-09-13

实施者：`cursor@host`

工作分支：`cursor/aci-0209-doctor-pilot-r0`

## 核对范围

- 密钥写入口只允许 `PLATFORM_ADMIN`。
- 旧 `POST /v1/clinic-admin/provider-secrets` 稳定 403。
- 语音转写供应商固定科大讯飞 LFASR；大模型不是讯飞星火。
- 官方 `api.deepseek.com` 按境内处理接受；`openai.com` 仍拒绝。
- 默认运行时仍 fail-closed。
- 未 merge / push / deploy。

## 实际检查

- Integration 定向 Vitest：`scribe-runtime-policy`、`authorization`、`clinic-admin`、`platform-admin`、讯飞 LFASR adapter、OpenAI 兼容草稿 adapter、scribe generator、clinical-scribe、authorization-workspace-shell：**通过**。
- Integration `tsc --noEmit`：**通过**。
- Doctor Web 定向 Vitest：`AppScribeRuntimePanel`、`AppPlatformProviderSecretsPanel`：**通过**。
- Doctor Web `tsc --noEmit`：**通过**。
- `git diff --check`：**通过**。

未运行：真实讯飞/DeepSeek HTTP、真实 PostgreSQL 迁移、完整 Integration/Doctor Web 套件、浏览器 E2E、独立 ValidationReport。

证据上限：`IMPLEMENTED_CANDIDATE` / `AWAITING_VALIDATION`。不是 `INTEGRATION-VERIFIED` 或 `PRODUCTION-READY`。
