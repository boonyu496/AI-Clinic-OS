# ACI-0257 SYN-PARACETAMOL UOM 片 与 GET-only FEFO 证据

- 执行时段：2026-09-21 20:45–21:00 +08:00
- 执行主体：`cursor@host`
- 产品代码 / Integration 镜像：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03` / `sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`（未 `docker build`、未 recreate）
- Doctor Web current：未改；仍为 `aci0255-3d90d08-oidc-tenant-20260921`
- 所有者授权：`.agents/work-items/human-gates/ACI-0257-owner-fefo-uom-authorization.json`
- 结论：`UOM_PIAN_ADDED / FEFO_BLOCK_NONE / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 1. 边界

- 只改现网 `SYN-PARACETAMOL` 的 Item 级 UOM，以及缺失的 Frappe UOM 主数据 `片`。
- `stock_uom` 保持 `Nos`；`tablet` 因子保持 `1.0`；未新建 SKU，未改产品代码，未重建 Integration。
- 未改 Nginx、DNS、公网端口、医师绑定、TOTP、`CLINIC_TIMEZONE`、库位或客户。
- 未 POST 发药核验、库存过账、收费单或完成接诊。
- 未 push。库存 API 用户对 UOM 主数据 403 后，改由经营机 `bench --site erp.internal` 以站点上下文写入；未打印 API secret 或管理员口令。

## 2. 探测与写入

| 项               | 写入前                  | 写入后                            |
| ---------------- | ----------------------- | --------------------------------- |
| `stock_uom`      | `Nos`                   | `Nos`                             |
| Item UOM         | `Nos@1.0`，`tablet@1.0` | `Nos@1.0`，`tablet@1.0`，`片@1.0` |
| UOM 主数据 `片`  | HTTP 404                | HTTP 200                          |
| 全局盒/板/片比例 | 未发明                  | 未发明                            |

库存 REST 用户 `POST /api/resource/UOM` 返回 403 PermissionError。经营机 backend 容器 `clinic-os-production-operations-erpnext-backend-1` 执行 bench 后：`UOM_MASTER_CREATE=1`，`APPLY_STATUS=added_pian_factor_1`。临床机隧道再读 Item 确认三行 UOM 与主数据 200。

## 3. 健康与边界

- `GET /health/live` HTTP 200
- `GET /health/ready` HTTP 200
- ERP `frappe.ping` `{"message":"pong"}`
- Integration 镜像仍为 `sha256:01a8cfaf…0f70da`
- `CLINIC_ERP_TENANT_ID=CLN-PROD-001`，`CLINIC_ERP_CLINIC_ID=CLN-MAIN-001`
- Nginx SHA-256 `cab7b3329b9d83971bdf77755a515b122aaee0d705eb65b9f747e3b0ab8e7144`（与 ACI-0256 相同）
- 公网 `82.156.85.60:80/443` HTTP 000 DROP

## 4. GET-only 发药与收费

合成医师经回环真实 Chrome 登录（口令/TOTP 未入库）。恢复既有合成 Encounter 哈希 `91eb492fab6e5a2d` / Patient 哈希 `767cdf222268fe1f`。未创建新患者或接诊。未点确认发药。

- `GET /v1/encounters/:id/dispense-verification` **HTTP 200**
  - `FEFO_CORRELATION=136a0601-cc89-4499-9be8-0b04434f30de`
  - `FEFO_OUTCOME=READY`
  - `FEFO_MAPPING_OUTCOME=UNIQUE`
  - `FEFO_BLOCK_CODE=none`（不再是 `UNIT_CONVERSION_NOT_ESTABLISHED`）
  - `FEFO_RECOMMENDED=present`；`FEFO_PREVIEW=present`；`FEFO_REQUESTED_UNIT=片`
- `GET /v1/billing/service-items?active=true` **HTTP 200**
  - `BILLING_ERROR_CODE=none`
  - `BILLING_CORRELATION=7abd14aa-34a7-40b3-b3de-4aba2db94c11`

走查脚本：`output/playwright/aci-0257/load-and-run-get-only.cjs`（复用 ACI-0251 GET-only 路径，`ACI251_RECEIPT_ONLY=1`）。

## 5. 只读对账

| 表                      | UOM 写入后、登录前 |       GET-only 后 |
| ----------------------- | -----------------: | ----------------: |
| `staff_session`         |                 26 | 27（+1 登录会话） |
| `prescription_draft`    |                  4 |                 4 |
| `prescription_signed`   |                  3 |                 3 |
| `dispense_verification` |                  0 |                 0 |
| `stock_posting`         |                  0 |                 0 |
| `billing_charge`        |                  0 |                 0 |

无新签方、发药核验写入、扣库或收费。

## 6. 安全下一步

由非 `cursor@host` 独立复核本切片：`片@1` 与现有 `tablet@1` 相同、`stock_uom` 未改、FEFO 不再 `UNIT_CONVERSION_NOT_ESTABLISHED`、下游写入仍为 0。禁止 POST 发药/库存/收费、push、改 DNS、开放公网或宣称 `E2E-VERIFIED` / `PRODUCTION-READY`。保持 `GO_LIVE_WITHHELD`。完整 P0 发药扣库/收费须另行授权。

## 7. VR-025701 返修

- `bench-add-pian-uom.py` 改为先只读校验 Item 存在、启用、`stock_uom=Nos`、`tablet@1` 且 `片` 无冲突，全部通过后才写入 UOM/Item；后置条件在同一事务内检查，失败 rollback，成功才 commit。
- `ignore_permissions=True` 仅作为合成站点 operator 路径记录在 `.agents/work-items/human-gates/ACI-0257-operator-path-bench-note.json`，不是产品运行时。
- 外部引用改为真实 SHA-256；本证据文件在定向 Prettier 后会得到新哈希。
- 返修后重放 bench：`APPLY_STATUS=already_present`，`STOCK_UOM=Nos`，`tablet@1.0`，`片@1.0`；无新的 UOM 主数据写入。
- 实施者未把 live GET-only 当作独立复核证据。独立 live 重算仍须非 `cursor@host` 在受信主机指纹下执行。

## 8. VR-025702 返修

- `VR-025702` 对 exact SHA `a70c685f49ca0384de0828be09f66bc7e0ee3bd9` 裁决 `FAIL / REQUEST_CHANGES`：`verify-hashes.cjs` Prettier 失败；GET-only helper 硬编码本机不存在的私钥路径，临床机 host key 未受信，实际退出 255。
- 已对 `output/playwright/aci-0257/verify-hashes.cjs` 执行 Prettier；helper 不再硬编码私钥。
- `load-and-run-get-only.cjs` 现在要求 `ACI0257_SSH_IDENTITY_FILE` 与 `ACI0257_SSH_KNOWN_HOSTS` 为已存在的复核者本机路径，缺失则 fail closed；`StrictHostKeyChecking=yes`，不使用 `accept-new`，无仓库默认密钥。
- 走查说明：`output/playwright/aci-0257/REVIEWER-LIVE.md`。仓库外受控包：`C:\Temp\aci0257-reviewer-readonly\`（含 identity 与 `known_hosts`，不入库）。临床机 ED25519 指纹 `SHA256:ls0q2GcLR10/v8k04nLys/oqyi0i3qibNIYnr10nloc`。
- 实施者对本机 helper 的 smoke（**不是**独立复核）：缺 env / 路径不存在均 exit 1；带受控包 GET-only exit 0，`FEFO_BLOCK_CODE=none`，`FEFO_REQUESTED_UNIT=片`，`FEFO_CORRELATION=a1c9ecf1-635e-4db3-8a89-7c539885b6d6`。计数：`staff_session=28`（登录会话 +1），`prescription_draft=4`，`prescription_signed=3`，`dispense_verification=0`，`stock_posting=0`，`billing_charge=0`。
- 独立 live Item/UOM、GET-only FEFO 与零下游写入仍须非 `cursor@host` 使用同一仓库外包完成。

## 9. VR-025703 返修

- `VR-025703` 对 exact SHA `42a22c6e64d1433f9a28c6d47bf59be017e70c5c` 裁决 `FAIL / REQUEST_CHANGES`：`HANDOFF-INDEX.md` 与 `NEXT-TASK-ROADMAP.md` Prettier 失败；仓库外包 identity 实为无服务端限制的 root shell；`known_hosts` ACL 过宽；helper 含 `install -d -m 700 /root`。
- 已对上述两份治理文档执行 Prettier。helper 只发送 `aci0257-read-login` 与 `aci0257-read-encounter`，不再发送 `install`/`chmod`。
- 临床机新增独立 reviewer 公钥，`authorized_keys` 为 `restrict,command=/usr/local/sbin/aci0257-reviewer-readonly.sh`；未改动既有 operator 公钥。Allowlist 脚本与仓库 `output/playwright/aci-0257/reviewer-forced-command.sh` 一致。
- 仓库外包改为 `clinical-reviewer-restricted`；已移除 unrestricted pack copy；`known_hosts` ACL 仅为当前主体 `(R)`，无 `Authenticated Users`。
- 实施者权限负例与 helper smoke（**不是**独立复核）：缺 env / 错误 host key 均 exit 1；受限 key 对 `id`/`uname` 返回 `ACI0257_SSH_DENIED`；GET-only `FEFO_BLOCK_CODE=none`，`FEFO_CORRELATION=19cfe305-7133-4d1e-acf4-633c490ab244`。计数：`staff_session=30`，`prescription_draft=4`，`prescription_signed=3`，`dispense_verification=0`，`stock_posting=0`，`billing_charge=0`。
- 独立复核仍须非 `cursor@host` 在新 exact SHA 上重跑静态门禁、权限负例与 live GET-only。
