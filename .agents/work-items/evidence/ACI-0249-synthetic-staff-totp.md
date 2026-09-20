# ACI-0249 主机合成医师 + TOTP（口令未入库）

状态：`HOST_SYNTHETIC_PHYSICIAN_PROVISIONED / TOTP_CONFIRMED / AWAITING_VALIDATION / GO_LIVE_WITHHELD`
实施者：`cursor@host`
时间：2026-09-20 17:52 +08:00
所有者授权：`.agents/work-items/human-gates/ACI-0249-owner-synthetic-staff-totp-authorization.json`

绝非 `E2E-VERIFIED`，绝非 `PRODUCTION-READY`。未提交浏览器口令走查。实施者不得自验收。

## 授权范围

所有者指令：「只在主机上建合成员工 + TOTP（口令不得入库）」。

已做：临床机 Dex 合成医师、Integration 身份域行、服务端已确认 TOTP、主机 0600 凭据文件。
未做：公网 DNS、公网 80/443、git push、真实患者、真实员工、登录后 P0 浏览器走查。

## 主机事实（无密钥）

| 项                      | 值                                                                  |
| ----------------------- | ------------------------------------------------------------------- |
| 邮箱                    | `physician-01@clinic.local`                                         |
| Dex / identity `userID` | `02490000-0000-4000-8000-000000000001`                              |
| Issuer                  | `https://clinic.boonai.cn/dex`                                      |
| 租户 / 诊所             | `CLN-PROD-001` / `CLN-MAIN-001`                                     |
| 角色 / 资格             | `DOCTOR` / `PHYSICIAN`                                              |
| TOTP                    | `staff_mfa_totp.status=CONFIRMED`                                   |
| 凭据文件                | `/root/aci0249-synthetic-physician-login.txt` mode `600`            |
| 仓库 Dex                | `infra/docker/production/dex.yaml.example` **无** `staticPasswords` |

明文口令与 TOTP 种子只写在上述主机文件，未写入 git、未写入本证据、未写入交接正文。

## 为使令牌可校验而做的主机-only 对齐

Doctor Web 静态站 client 为 `ai-clinic-doctor-web`。主机 Compose 原 `OIDC_AUDIENCE=ai-clinic-integration`，已在 `/etc/clinic-os/production/compose.clinical.yml` 改为 `ai-clinic-doctor-web` 并 recreate Integration。VR-024901 P1-2：仓库 `infra/docker/production/compose.clinical.yml` 已同步为同一 audience，避免重装后 JWT 校验失败。

Integration 需拉取 `https://clinic.boonai.cn/dex/.well-known/openid-configuration`。容器 `extra_hosts` 把该名指到 `host-gateway`（`172.17.0.1`）。Nginx 在 `127.0.0.1:443` 之外另听 `172.17.0.1:443` 与 `172.18.0.1:443`。Node 额外 CA 为 Postgres CA + 回环证书拼接文件。容器内 discovery **200** 且 issuer 匹配。

## 实测

- Dex recreate 后 discovery `https://clinic.boonai.cn/dex/.well-known/openid-configuration`（`--resolve` 到 `127.0.0.1`）成功。
- `identity_user` count=1；`staff_mfa_totp`=`CONFIRMED`。
- Integration `OIDC_AUDIENCE=ai-clinic-doctor-web`；`/health/live` 200。
- 容器内 JWKS discovery 200。
- 公网 `82.156.85.60:80/443` HTTP 000 timeout。
- `ss`：`127.0.0.1:80/443/8080/3001/5556`；另 `172.17.0.1:443`、`172.18.0.1:443`。无 `0.0.0.0:80/443`。

首次 Dex recreate 曾因 bcrypt 哈希写成 `$$` 转义而崩溃（`malformed bcrypt hash`）。已改回字面 `$2…` 哈希后 Dex `running`、exit 0。口令未轮换，仍在原 0600 文件。

## 未做

- 未在真实浏览器提交该合成口令或 TOTP。
- 未声称登录会话已建立。
- 未 push、未改公网 DNS、未开公网 80/443。
