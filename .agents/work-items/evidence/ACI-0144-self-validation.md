# ACI-0144 实施者自证（非独立复核）

- 时间：2026-09-09 00:30 +08:00
- 实施主体：`cursor@host`
- 基线：`delivery/dlv00-clean-baseline@33714c2d385fa5889041e749b82d3c87b243ffda`
- 分支 / worktree：`cursor/aci-0144-synthetic-lab` @ `C:\Temp\aci0144-synthetic-lab`
- 实验室：`infra/docker/compose.integration-lab.yml`（既有 Medplum 5.1.29 + PostgreSQL；新增 Dex `v2.41.1` + Caddy `2.9.1-alpine` loopback `:8443`）

## 已执行命令与结果

| 命令                                                                                                              | 结果                                                                                       |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `node infra/docker/prepare-integration-lab.mjs`                                                                   | PASS；未跟踪 30 天 SAN 证书写入 `infra/docker/.integration-lab-certs/`，私钥未打印         |
| `docker compose --env-file .env.integration-lab -f infra/docker/compose.integration-lab.yml config --quiet`       | PASS                                                                                       |
| `docker compose ... up -d`                                                                                        | PASS；OIDC proxy `127.0.0.1:8443` healthy；Medplum `/healthcheck` `ok` version `5.1.29`    |
| `node infra/docker/bootstrap-integration-lab.mjs`                                                                 | PASS；ClientApplication 与 OIDC 开关写入未跟踪 `.env.integration-lab`，密钥未打印          |
| HTTPS discovery `https://127.0.0.1:8443/dex/.well-known/openid-configuration`                                     | PASS；`issuer` / `token_endpoint` / `jwks_uri` 均为 `https://127.0.0.1:8443/dex...`        |
| password grant（用户为 Dex email）                                                                                | PASS；返回 `id_token`，`aud=ai-clinic-integration`                                         |
| `vitest run src/testing/live/aci0144-oidc.live.test.ts src/adapters/oidc/oidc-verified-identity-resolver.test.ts` | PASS：2 files / 19 tests                                                                   |
| `vitest run src/testing/live/clinical-records.live.test.ts`                                                       | PASS：1 file / 4 tests（既有 Medplum 实验室仍可用）                                        |
| `pnpm --filter @ai-clinic/integration run typecheck`                                                              | PASS                                                                                       |
| `vitest run src/testing/live/postgres-migrations.live.test.ts`                                                    | FAIL（既有实验室 volume 上 `0011` checksum mismatch；ACI-0144 未改迁移。不作为本切片回归） |

## 证据等级（诚实标注）

- loopback HTTPS 员工 OIDC 发现、JWKS、password-grant `id_token` 校验：实验室 `TESTED`
- HTTP issuer 构造拒绝：`TESTED`（单测 + ACI-0144 文件内始终运行的用例）
- 既有 Medplum 临床记录 live：实验室 `TESTED`（复跑 ACI-0139 切片，非新 E2E）
- 浏览器 Doctor Web 登录 E2E：未执行
- ERPNext/Marley：`NOT_PROVISIONED`
- 独立复核：未执行（须另一 AI，不能是 `cursor@host`）
- 生产使用 / 云部署 / `clinic-preview.boonai.cn`：未授权、未触碰

## 实现说明（复核要点）

- Dex 镜像使用 Docker Hub `dexidp/dex:v2.41.1`（本机 `ghcr.io` 拉取 EOF）。
- Caddy 站点绑定 `:8443` 且关闭 HTTP/3，避免 Windows 对 IP 目标不发 SNI 时握手失败。
- Dex password grant 的 username 是 **email**（`synthetic-doctor@ai-clinic.local`），不是 `username` 字段。
- Dex `sub` 是联邦编码，不是裸 `userID`；live 测试断言 token `sub` 回读且解码字节含 `synthetic-doctor-001`。
- 实验室证书与 `.env.integration-lab` 不入库。未设置 `NODE_TLS_REJECT_UNAUTHORIZED=0`；自定义 CA 经 `https.request({ ca })`。
- 未弱化 `OidcVerifiedIdentityResolver` 的 HTTPS issuer 校验。

## 禁止项核对

- 未使用 `manus.pem` 或主机 SSH 钥匙，未连接云服务器
- 未修改 `clinic-preview.boonai.cn`、`/opt/clinic-preview` 或 `www.boonai.cn`
- 未写入真实员工/患者数据
- 未启动 ERPNext/Marley
- 未 merge、push origin 或 deploy
- 实施者未自我最终验收
