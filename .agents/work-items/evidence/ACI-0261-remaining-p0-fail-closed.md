# ACI-0261 恢复后合成接诊剩余写入失败关闭证据

- 执行时段：2026-09-22 11:13–11:35 +08:00
- 执行主体：`cursor@host`
- 产品代码：exact SHA `61331142eea709b63b43ba40d449d61a28ff23eb`（本工单未改产品源码）
- Integration：`clinic-os/production-integration:61331142` digest `sha256:f15456e1784ec55dae600ff535e92641b8d7feab4aa380621d76c969896f269f`（ACI-0260 已部署）
- 所有者授权：`.agents/work-items/human-gates/ACI-0261-owner-synthetic-p0-restored-writes-authorization.json`
- 结论：`FAIL_CLOSED_FEFO_ALLOCATION_IDENTITY_UNSTABLE / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 1. 边界

- 仅恢复既有合成已签 Encounter（哈希 `91eb492fab6e5a2d` / Patient 哈希 `767cdf222268fe1f`）；未新建 Patient/Encounter。
- 未结束接诊。
- 收费 POST 已发生且结清；发药核验 POST 两次均为 `409 FEFO_ALLOCATION_MISMATCH` 且未落库；库存过账未 POST。
- 未改 Nginx、DNS、公网端口或产品源码。未 push。
- 口令与 TOTP 只在隔离子进程内存中，提交后清除。证据不含姓名、批次号或库位明文。

## 2. 健康与边界

- `GET /health/live` HTTP 200
- `GET /health/ready` HTTP 200；`clinicalPlatform=ok`，`identityRuntime=production_verified`，`erpPlatform=configured`，`clinicErpHttp=configured`，`clinicalWriteStores=configured`，`patientConfirmation=configured`，`todayBoard=configured`
- ERP `frappe.ping` `{"message":"pong"}`
- Nginx 回环站点 SHA-256 `cab7b3329b9d83971bdf77755a515b122aaee0d705eb65b9f747e3b0ab8e7144`（`/etc/nginx/sites-enabled/clinic-os-loopback`，未改）
- 主机 `80/443` 仅 `127.0.0.1`（及 Docker 网桥 `443`）；无 `0.0.0.0:80/443`
- 公网 `82.156.85.60:80/443` HTTP 000 连接超时（DROP）
- 工作站回环 HTTPS 与 Dex discovery HTTP 200

## 3. 真实浏览器结果

脚本：`output/playwright/aci-0261/load-and-run-remaining.cjs` → `remaining-p0.cjs`。

- `APP_LOGIN_SHELL=PASS` / `DEX_PASSWORD=PASS` / `DEX_APPROVAL=PASS` / `TOTP_AND_SESSION=PASS` / `QUALIFIED_WORKSPACE=PASS`
- `TODAY_BOARD_HTTP=200`，`TODAY_BOARD_DATE=2026-09-22`，`TODAY_BOARD_ITEMS=15`，全部 `WAITING_INTAKE`，`TODAY_BOARD_HAS_TARGET=true`
- `QUICK_VISIT_RESUMED=PASS` patient=`767cdf222268fe1f` encounter=`91eb492fab6e5a2d`
- 首次写入：`POST /v1/billing/charges`、`.../post`、`.../payments` 均为 HTTP 200。随后 UI 文案等待超时，但库内收费已结清。
- 续跑：`GET billing-status` HTTP 200 `status=PAID`，脚本跳过重复创建/过账/收款（`BILLING=ALREADY_PAID`）
- 发药页可见「推荐批次」。`POST /v1/encounters/:id/dispense-verification` 两次均 HTTP `409`，`error.code=FEFO_ALLOCATION_MISMATCH`。`dispense_verification` 仍为 0。
- 第三次跑仅 GET 诊断、不再 POST 发药：连续两次 `GET dispense-verification` HTTP 200，`allocationStatus=PREVIEW_COMPLETE`，`conversion=CONVERTED`，`allocations=1`，`allocatedBaseQuantity=12`，`baseStockUnit=Nos`，`asOfDate=2026-09-22`，`sourceVersion=erpnext-batch-read-v1`（两次相同），`validUntil` 分别为 `2026-09-22T03:31:26.491Z` 与 `2026-09-22T03:31:26.619Z`（相差 128ms）。
- `ACI0261_REMAINING_P0=FAIL stage=dispensing`
- `SAFE_ERROR=FEFO_ALLOCATION_IDENTITY_UNSTABLE validUntil changes between GET snapshots`

根因（只读对照现网代码，本工单未改产品）：ERP 批次 Reader 每次读取把 `sourceVersion` 固定为 `erpnext-batch-read-v1`，并把 `validUntil` 设为 `now + 5min`。核验门禁对完整 FEFO identity 做 `JSON.stringify` 相等比较；`sourceVersion` 不变故不是 `FEFO_SNAPSHOT_STALE`，`validUntil` 每次不同故 `FEFO_ALLOCATION_MISMATCH`。UI 提交的是 GET 快照，POST 再读一次 ERP，因此现网 POST 无法与推荐身份对齐。未绕过 FEFO，未手填批次。

## 4. 只读对账

| 表                      | ACI-0258 失败关闭后 | 本工单结束后 |
| ----------------------- | ------------------: | -----------: |
| `staff_session`         |                  32 |     37（登录） |
| `prescription_draft`    |                   4 |            4 |
| `prescription_signed`   |                   3 |            3 |
| `dispense_verification` |                   0 |            0 |
| `stock_posting`         |                   0 |            0 |
| `billing_charge`        |                   0 |            1 |

收费单脱敏状态：`POSTED|PAID|outstanding 0|paid 100`。无新签方、无发药核验行、无库存过账、未完成接诊。

## 5. 安全下一步

由非 `cursor@host` 独立复核：今日板恢复与收费结清属实；发药因 FEFO identity 含每次读取变化的 `validUntil` 失败关闭；库存未写；公网 DROP。修复该 identity 比较或快照时钟属于产品变更，须另行授权，不在本工单。禁止实施者自验收。禁止把本次标为 `E2E-VERIFIED` 或 `PRODUCTION-READY`。保持 `GO_LIVE_WITHHELD`。
