# ACI-0261 f3cf017 续跑失败关闭证据

- 执行时段：2026-09-22 21:25–21:35 +08:00
- 执行主体：`cursor@host`
- 现网 Integration：`clinic-os/production-integration:f3cf017@sha256:6ff64a0fb68721af086af4caf8dab581c81aa163195b44fcd125852a8e586cbc`
- 续跑授权：`.agents/work-items/human-gates/ACI-0261-owner-f3cf017-continuation-authorization.json`
- 结论：`FAIL_CLOSED_DEX_SYNTHETIC_PHYSICIAN_MISSING / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 1. 边界

- 仅尝试恢复既有合成已签 Encounter；未新建 Patient/Encounter。
- 未结束接诊。
- 未成功登录，因此未 POST 发药核验或库存过账。收费保持此前 `POSTED|PAID`。
- 未改 Nginx、DNS、公网端口或产品源码。未 push。未改 Dex 配置（发现回归后失败关闭，等待另行授权恢复）。
- 口令与 TOTP 只在隔离子进程内存中。证据不含口令、TOTP 或真实患者。

## 2. 健康与边界

- Integration 镜像 tag/digest 与 ACI-0263 验收一致。
- `GET /health/live` HTTP 200，`status=ok`
- `GET /health/ready` HTTP 200；`todayBoard=configured`，其余组成检查为 ok/configured
- ERP `frappe.ping` `{"message":"pong"}`
- 监听：`:80` 仅 `127.0.0.1`；`:443` 为 `127.0.0.1` 与 Docker 网桥；无 `0.0.0.0:80/443`
- 工作站回环 HTTPS 与 Dex discovery HTTP 200
- 公网 `82.156.85.60:80/443` 连接超时（curl 28）

## 3. 真实浏览器结果

脚本：`output/playwright/aci-0261/load-and-run-remaining.cjs` → `remaining-p0.cjs`（续跑去掉了 `validUntil` 预检失败关闭，因 ACI-0262 已把 TTL 排除出身份比较）。

- `APP_LOGIN_SHELL=PASS`
- `GET /api/v1/staff-identity/sessions/current` HTTP 401（登录前预期）
- Dex 本地登录两次均为 `Invalid Email Address and password.`
- Dex 日志：`failed login attempt: Invalid credentials.`（两次）
- `ACI0261_REMAINING_P0=FAIL stage=dex_password`
- 未进入 MFA、工作台、今日板恢复或任何业务 POST

## 4. 根因（只读）

ACI-0263 部署时 compose 在同一分钟 recreate 了 Dex。当前容器把 `/opt/clinic-os/infra/docker/production/dex.yaml.example`（1317 字节，无 `physician-01@clinic.local`）挂到 `/etc/dex/config.yaml`。

主机仍保留 ACI-0249 合成医师口令文件（mode 600）以及 `/etc/clinic-os/production/dex.yaml.example`（1553 字节，含 `physician-01@clinic.local`）。现网 Dex 未挂载该文件。本续跑未授权改 Dex，因此失败关闭，未自行恢复 staticPasswords。

## 5. 只读对账

| 表                      | 续跑前 | 续跑后 |
| ----------------------- | -----: | -----: |
| `staff_session`         |     37 |     37 |
| `prescription_draft`    |      4 |      4 |
| `prescription_signed`   |      3 |      3 |
| `dispense_verification` |      0 |      0 |
| `stock_posting`         |      0 |      0 |
| `billing_charge`        |      1 |      1 |

收费单仍为 `POSTED|PAID|outstanding 0|paid 100`。无新会话、无发药核验、无库存过账、未完成接诊。

## 6. 安全下一步

由项目所有者另行授权：把现网 Dex 重新挂回已含合成医师的主机配置（`/etc/clinic-os/production/dex.yaml.example`），仅 recreate Dex，再续跑 ACI-0261 发药核验与库存过账。禁止实施者自验收。禁止 push、改 DNS、开放公网。保持 `GO_LIVE_WITHHELD`。
