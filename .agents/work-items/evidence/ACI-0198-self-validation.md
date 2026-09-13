# ACI-0198 T-01 身份与密钥链自验证（实施者，不是独立验收）

- 实施者：`cursor@host`
- 建议独立复核者：`antigravity@host`（非 `cursor@host`）
- 交付基线：`delivery/dlv00-clean-baseline@7ec7a63ef69567783bebd480a01d96483b343f3f`
- 隔离工作树：`C:/Temp/aci0198-t01-identity`
- 隔离分支：`cursor/aci-0198-t01-identity`
- 时间：2026-09-13 +08:00
- 证据上限：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`

## 已证明的软件行为

- `verifyQualification` 拒绝仅有 `DOCTOR` 角色、无已审核 `PHYSICIAN` 投影的主体。
- 空诊所 D-01 开通要求至少一名医师，且 `PractitionerRole/*` 绑定；bootstrap 路径要求已验证 OIDC issuer/subject 与医师锚点一致，否则 403。
- 护士不能把 `PHYSICIAN` 授给自己或他人（HTTP 403；域层 `NURSE_PHYSICIAN_FORBIDDEN` / `PHYSICIAN_ACTOR_REQUIRED`）。
- 密钥轮换登记拒绝请求体额外 `secret` 字段（400）；只记录种类与单调版本。
- 生产 Dex 示例不含实验室 `staticPasswords`，compose 为内部网络且不发布实验室端口。

## 实际检查

- `corepack pnpm --filter @ai-clinic/integration exec vitest run src/domain/identity-access.test.ts src/routes/staff-identity.test.ts src/domain/authorization.test.ts src/config.test.ts src/testing/production-dex-template.test.ts`：5 files / 64 tests PASS。
- `corepack pnpm --filter @ai-clinic/integration typecheck`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选源码与文档 Prettier：PASS（`.env.example` 无 Prettier parser，未格式化）。
- 治理三检在固化 AgentOutput / Task Handoff 后重跑；结果写入本工单交接。

## 未运行、未证明或未授权

- 未在成都生产 VPC 装配 Dex，未改 DNS，未签发生产证书。
- 未连接真实员工 IdP 或真实人员；无浏览器真实登录 E2E。
- 未设置 `TEST_DATABASE_URL`，Postgres 仓储集成测试 NOT_RUN。
- 未实施 T-02～T-10，未自我最终验收、merge、push 或 deploy。
- 实验室 Dex 与 `clinic-preview.boonai.cn` 不得当作生产。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

T-01 复选框不得关闭。成都生产 Dex 装配保持 WITHHELD。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。
