# ACI-0258 合成 P0 剩余写入失败关闭证据

- 执行时段：2026-09-22 00:14–00:25 +08:00
- 执行主体：`cursor@host`
- 产品代码：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`（未改）
- Doctor Web current：`/opt/clinic-os/releases/aci0255-3d90d08-oidc-tenant-20260921`
- Integration 镜像：`sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`（未 rebuild）
- 所有者授权：`.agents/work-items/human-gates/ACI-0258-owner-synthetic-p0-remaining-writes-authorization.json`
- 结论：`FAIL_CLOSED_RESUME_NOT_ON_TODAY_BOARD / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 1. 边界

- 仅恢复既有合成已签 Encounter；未新建 Patient/Encounter。
- 未结束接诊。
- 未 POST 收费、发药核验或库存过账。
- 未改 Nginx、DNS、公网端口、Integration 镜像或产品源码。
- 未 push。口令与 TOTP 只在隔离子进程内存中，提交后清除。

## 2. 健康与边界

- `GET /health/live` HTTP 200
- `GET /health/ready` HTTP 200
- ERP `frappe.ping` `{"message":"pong"}`
- `CLINIC_ERP_TENANT_ID=CLN-PROD-001`，`CLINIC_ERP_CLINIC_ID=CLN-MAIN-001`
- Nginx SHA-256 `cab7b3329b9d83971bdf77755a515b122aaee0d705eb65b9f747e3b0ab8e7144`
- 公网 `82.156.85.60:80/443` HTTP 000 DROP
- 回环 HTTPS 与 Dex discovery HTTP 200（`curl --noproxy '*'`；本机 `https_proxy` 会把直连 443 拐到代理，Chrome 使用 `--no-proxy-server`）

## 3. 真实浏览器结果

脚本：`output/playwright/aci-0258/load-and-run-remaining.cjs` → `remaining-p0.cjs`。

- `APP_LOGIN_SHELL=PASS`
- `DEX_PASSWORD=PASS`
- `DEX_APPROVAL=PASS`
- `TOTP_AND_SESSION=PASS`
- `QUALIFIED_WORKSPACE=PASS`
- `GET /v1/encounters/:id/workspace` HTTP 200（既有合成 Encounter 哈希 `91eb492fab6e5a2d` / Patient 哈希 `767cdf222268fe1f` 仍可读取）
- `GET /v1/ops/today-board` HTTP 200，`TODAY_BOARD_DATE=2026-09-22`，`TODAY_BOARD_ITEMS=0`，`TODAY_BOARD_HAS_TARGET=false`，`CONTINUE_LABELS=[]`
- `ACI0258_REMAINING_P0=FAIL stage=resume_visit`
- `SAFE_ERROR=authorized synthetic encounter is not on today's board`

今日任务板按诊所日过滤。既有已签处方属于 2026-09-21 的未完成接诊，不出现在 2026-09-22 的「继续接诊」列表。医生目录「开始接诊」会 `POST` 新 Encounter，超出本授权。因此失败关闭，未进入收费/发药/扣库 UI。

## 4. 只读对账

| 表                      | 写入前 | 两次登录后 |
| ----------------------- | -----: | ---------: |
| `staff_session`         |     30 |   32（+2） |
| `prescription_draft`    |      4 |          4 |
| `prescription_signed`   |      3 |          3 |
| `dispense_verification` |      0 |          0 |
| `stock_posting`         |      0 |          0 |
| `billing_charge`        |      0 |          0 |

无新签方、收费、发药核验或库存过账。

## 5. 安全下一步

由非 `cursor@host` 独立复核本失败关闭。项目所有者须另行决定其一：授权同一合成日再开一张含签方的新接诊并续跑三步；或授权产品变更以恢复跨日未完成接诊（将改变产品 SHA，不在本工单）。禁止把本次标为 `E2E-VERIFIED` 或 `PRODUCTION-READY`。保持 `GO_LIVE_WITHHELD`。
