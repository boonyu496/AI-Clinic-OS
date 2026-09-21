# ACI-0256 同一镜像对齐 CLINIC_ERP_* 证据

- 执行时段：2026-09-21 20:15–20:28 +08:00
- 执行主体：`cursor@host`
- 产品代码 / Integration 镜像：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03` / `sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`（对齐前后相同，未 `docker build`）
- Doctor Web current：未改；仍为 `aci0255-3d90d08-oidc-tenant-20260921`
- 所有者授权：`.agents/work-items/human-gates/ACI-0256-owner-clinic-erp-scope-alignment-authorization.json`
- 结论：`SCOPE_ALIGNED / BILLING_GET_200 / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 1. 边界

- 只改 `/etc/clinic-os/clinical.env` 的 `CLINIC_ERP_TENANT_ID` 与 `CLINIC_ERP_CLINIC_ID`。
- 备份：`/etc/clinic-os/clinical.env.bak-aci0256-20260921201739`。
- 用同一 pinned 镜像 `docker compose ... up -d --no-deps --no-build integration` recreate 容器以加载新环境。
- 未改 Nginx 配置、DNS、公网端口、医师绑定、TOTP、`CLINIC_TIMEZONE`、库位或客户。
- 未 POST 发药核验、库存过账、收费单或完成接诊。
- 未 push，未合入 ACI-0254 未跟踪文件。

## 2. 对齐前后映射

| 项                       | 对齐前                                                             | 对齐后         |
| ------------------------ | ------------------------------------------------------------------ | -------------- |
| `CLINIC_ERP_TENANT_ID`   | `7542a2df-3c37-4dd9-87ef-b5b350074b04`                             | `CLN-PROD-001` |
| `CLINIC_ERP_CLINIC_ID`   | `ce7c181d-fa77-4e5a-bc13-6bb9a1830f94`                             | `CLN-MAIN-001` |
| `ERP_TENANT_IS_CLN_PROD` | 0                                                                  | 1              |
| `ERP_CLINIC_IS_CLN_MAIN` | 0                                                                  | 1              |
| Integration image        | `sha256:01a8cfaf…0f70da`                                           | 相同           |
| `CLINIC_TIMEZONE`        | `Asia/Shanghai`                                                    | 未改           |
| Nginx SHA-256            | `cab7b3329b9d83971bdf77755a515b122aaee0d705eb65b9f747e3b0ab8e7144` | 相同           |

`DIFF_KEYS` 仅上述两行；`---`/`+++` 文件头被计数为 `DIFF_OTHER=2`，无其它配置键改动。

## 3. 健康与边界

对齐 recreate 后：

- `GET /health/live` HTTP 200
- `GET /health/ready` HTTP 200，`status=ok`，`erpPlatform=configured`，`clinicErpHttp=configured`
- ERP `frappe.ping` `{"message":"pong"}`
- 公网 `82.156.85.60:80/443` HTTP 000 DROP
- 工作站回环 HTTPS / Dex discovery HTTP 200

## 4. GET-only 收费与发药观察

合成医师经回环真实 Chrome 登录（口令/TOTP 未入库）。恢复既有合成 Encounter 哈希 `91eb492fab6e5a2d` / Patient 哈希 `767cdf222268fe1f`。未创建新患者或接诊。

- `GET /v1/billing/service-items?active=true` **HTTP 200**
  - `BILLING_ERROR_CODE=none`
  - `BILLING_CORRELATION=6b0aeec9-f4d7-4743-81e0-5150e3e9b9fb`
  - 不再返回 403 `CLINIC_ERP_MAPPING_SCOPE_MISMATCH`
- `GET /v1/encounters/:id/dispense-verification` **HTTP 200**（只读观察，未授权修复）
  - `FEFO_CORRELATION=85fb01d1-7447-4d9e-8556-b48f7b2e359f`
  - `FEFO_OUTCOME=READY`
  - `FEFO_MAPPING_OUTCOME=UNIQUE`
  - `FEFO_BLOCK_CODE=UNIT_CONVERSION_NOT_ESTABLISHED`
  - `FEFO_RECOMMENDED=absent`；`FEFO_PREVIEW=present`；`FEFO_REQUESTED_UNIT=片`
  - 前序时区阻断 `INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED` 在本轮映射对齐后不再出现；单位换算仍失败关闭，不在本授权内修复

走查脚本：`output/playwright/aci-0256/load-and-run-get-only.cjs`（复用 ACI-0251 GET-only 路径，`ACI251_RECEIPT_ONLY=1`）。

## 5. 只读对账

| 表                      | 对齐前 |       GET-only 后 |
| ----------------------- | -----: | ----------------: |
| `staff_session`         |     25 | 26（+1 登录会话） |
| `prescription_draft`    |      4 |                 4 |
| `prescription_signed`   |      3 |                 3 |
| `dispense_verification` |      0 |                 0 |
| `stock_posting`         |      0 |                 0 |
| `billing_charge`        |      0 |                 0 |

无新签方、发药、扣库或收费写入。

## 6. 安全下一步

由非 `cursor@host` 独立复核本切片：同一镜像 digest、仅两行 env 变更、收费 GET 200 且不再 403 `CLINIC_ERP_MAPPING_SCOPE_MISMATCH`、下游写入仍为 0。禁止 POST 发药/库存/收费、push、改 DNS、开放公网或宣称 `E2E-VERIFIED` / `PRODUCTION-READY`。保持 `GO_LIVE_WITHHELD`。单位换算失败关闭须另行授权。
