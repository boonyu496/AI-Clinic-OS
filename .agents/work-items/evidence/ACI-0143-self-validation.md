# ACI-0143 自验证

- 日期：2026-09-08
- 实施主体：`codex@host`
- 隔离工作树：`C:/Temp/aci0143-login-baseline-repair`
- 分支：`codex/aci-0143-login-baseline-repair`
- 起始基线：`delivery/dlv00-clean-baseline@482a75a4bd56760e2ee16351f727d69eb0640de7`
- 实现候选：`d5bf0531ea64b29094ad9505397b9669d435aeb7`（tree `71b1f5d13c386df9ac5c6a40c1c1848efc13eebb`）

## 实现结果

- 选择性重整历史 ACI-0108 的持久身份域、诊所成员/角色/执业资格投影、员工邀请、TOTP、服务器会话与撤销；没有整分支合并。
- 新增迁移 `0019_create_staff_identity_lifecycle.sql` 与 `0020_enforce_identity_child_scope.sql`；未改写 `0001–0018`。
- 生产 OIDC 已接入持久身份仓储及服务器会话策略；身份、会话、tenant/clinic 范围或审计缺失时失败关闭。
- MFA 建立会话时必须由服务器校验当前 TOTP，`mfa_verified_at` 绑定到该服务器会话；仅有“已绑定”状态不能冒充已完成本次二次验证。
- Doctor Web 新增 OIDC Authorization Code + PKCE 登录/callback、内存态 bearer 注入、MFA challenge 与服务器会话撤销后退出。未配置 OIDC 时无模拟身份入口。

## 命令与实际结果

| 检查                                                                                                   | 结果                                                                                                               |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `pnpm exec eslint .`（bundled Node 24/pnpm）                                                           | PASS；0 errors                                                                                                     |
| `pnpm -r --if-present run typecheck`（bundled Node 24/pnpm）                                           | PASS；4 workspace projects                                                                                         |
| `pnpm -r --if-present run test`（bundled Node 24/pnpm）                                                | PASS；Integration 88 files passed / 4 skipped，601 tests passed / 13 skipped；Doctor Web 5 files / 35 tests passed |
| `pnpm -r --if-present run build`（bundled Node 24/pnpm）                                               | PASS；Integration tsc；Doctor Web Vite production build，27 modules                                                |
| touched-file Prettier + `git diff --check`                                                             | PASS                                                                                                               |
| 治理三检与敏感日志扫描                                                                                 | PASS                                                                                                               |
| deployment-security、migration-lab、recovery、P0 rehearsal、pilot monitor、go-live decision self-tests | PASS；均为 development/test 或合成自检，不提升为真实平台验证                                                       |
| 本地浏览器渲染 `http://127.0.0.1:5173/`                                                                | PASS；未配置 OIDC 时显示“员工登录暂不可用”，无模拟身份入口                                                         |
| `pnpm audit --prod --audit-level=high`                                                                 | FAIL；当前锁文件已有 10 项依赖漏洞（8 high、2 moderate，含 `fast-uri` 链），本候选未增加依赖，仍为独立阻塞         |

## 环境与未验证边界

- 系统 Node 18 不符合仓库 `engines`，根脚本中的系统 Corepack 会以 `Invalid host defined options` 失败；以上通过项均使用工作区提供的 Node 24/pnpm，并直接串行执行递归脚本。
- 当前主机没有可用 `docker` / `psql`，因此未实际把 `0001–0020` 跑入一次性 PostgreSQL，也未执行标记为 Postgres 的 13 项跳过测试。SQL 与仓储只通过静态、类型和 mock/contract 测试。
- 未连接真实 OIDC、Medplum 或 ERPNext/Marley；未做真实 IdP 浏览器 E2E、真实数据库集成、部署或试点。
- 本次实时 `git ls-remote origin` 因 TLS handshake 失败；本地 `origin/delivery/dlv00-clean-baseline` 仍指向 `482a75a`，不能据此宣称远程当前状态已再次在线确认。
- 未 merge、未 push、未 deploy；实施者未自我最终验收。

## 证据等级与下一门禁

当前仅为 `IMPLEMENTED + TESTED_CANDIDATE / AWAITING_VALIDATION`。不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED`、`CONTROLLED_PILOT_READY` 或 `PRODUCTION-READY`。

下一步必须由非 `codex@host` 主体对 exact candidate 独立逐文件安全复核，优先补跑一次性 PostgreSQL `0001–0020` 与 Postgres identity tests，并出具 ValidationReport；之后仍需项目所有者单独接受与合入授权。
