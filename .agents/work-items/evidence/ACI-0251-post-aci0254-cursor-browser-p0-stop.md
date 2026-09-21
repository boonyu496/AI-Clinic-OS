# ACI-0251 合成临床测试主机浏览器 P0 走查停止证据（cursor@host 独立复跑）

- 执行时段：2026-09-21 14:16–14:18 +08:00
- 执行主体：`cursor@host`
- 部署基线：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`
- Integration 镜像：`clinic-os/production-integration:3d90d08`，镜像 ID `sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`
- Integration 容器：`3f5f0b9f2bf3bbeba860fb303154bc44f4a213be447e9c1e76cd75d31e9e4dbc`（`running`）
- Doctor Web current：`/opt/clinic-os/releases/aci0254-3d90d08-oidc-20260921`（`index-DEpMKIjJ.js` SHA-256 `21a7977b84e327a25123dce4dd258ccae66b3cb59c7fec4184e459338413e7e4`）
- 所有者验收：`.agents/work-items/approvals/ACI-0254-owner-final-acceptance.json`（`AP-025401`）
- 所有者走查授权：`.agents/work-items/human-gates/ACI-0251-owner-browser-p0-rebuilt-oidc-authorization-20260921.json`
- 结论：`FAIL_CLOSED_STAFF_IDENTITY_FORBIDDEN / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

本轮是项目所有者在当前 `cursor@host` 会话再次发出同一指令后的独立真实 Chrome 复跑。先前 `antigravity@host` 已记录 `AP-025401` 与一次同类失败关闭；本轮未重复签发验收编号，也未改产品源码、Nginx、Integration、DNS 或公网端口。

## 1. 边界与红线核验

- 未 push、未改动远程仓库。
- 未改动生产 DNS。
- 未开放公网端口：工作站探测 `82.156.85.60:80/443` 连接超时，记为 HTTP 000 DROP。
- 未修改 Nginx 配置：`/etc/nginx/sites-enabled/clinic-os-loopback` SHA-256 仍为 `cab7b3329b9d83971bdf77755a515b122aaee0d705eb65b9f747e3b0ab8e7144`。
- 未重建 Integration；容器与镜像 ID 与 ACI-0254/ACI-0253 部署证据一致。
- 未使用真实患者数据；仅使用既有合成医师文件路径。
- 凭据文件 `/root/aci0249-synthetic-physician-login.txt` 属主 `root:root` mode `600`。口令与 TOTP 只进入隔离子进程环境，提交后立即删除；证据不含秘密、令牌、临床正文或未脱敏对象。
- 走查结束后已关闭工作站回环 SSH 转发。

## 2. 运行前置条件

1. Integration：`GET http://127.0.0.1:3001/health/live` HTTP 200 `status=ok`；`GET /health/ready` HTTP 200，子检查 `clinicalPlatform=ok`、`identityRuntime=production_verified`、`erpPlatform=configured`、`clinicErpHttp=configured`、`clinicalWriteStores=configured`、`patientConfirmation=configured`、`todayBoard=configured`。
2. 跨机 ERP：`GET http://127.0.0.1:8104/api/method/frappe.ping` HTTP 200 `message=pong`。
3. Dex discovery：HTTP 200，`issuer=https://clinic.boonai.cn/dex`。
4. 监听：`127.0.0.1:80/443/8080/3001/5556` 与 Docker 网桥 `172.17.0.1:443`、`172.18.0.1:443`；无 `0.0.0.0:80/443`。
5. 静态包字符串（`index-DEpMKIjJ.js`）：`tenant-local=1`、`clinic-local=1`、`CLN-PROD-001=0`、`CLN-MAIN-001=0`、`clinic-preview.boonai.cn/dex=0`、`visit-action-bar visually-hidden=0`。生产 Dex authorization 字符串存在。
6. 工作站回环转发 `127.0.0.1:443/80/8080` 后：回环 HTTPS、8080 与 Dex discovery 均为 HTTP 200。
7. 未认证登录壳 `output/playwright/aci-0254/login-shell.cjs` PASS：可见「员工安全登录」和「使用员工账号登录」，「员工登录暂不可用」不出现。
8. 走查前只读对账：`staff_session=9`、`patient_confirmation_receipt=1`。

## 3. 真实浏览器走查过程与阻断点

执行脚本：`output/playwright/aci-0251/load-and-run.cjs` → `output/playwright/aci-0251/secret-safe-p0.cjs`。

脚本哈希：

- `load-and-run.cjs` SHA-256 `5fb8f6ec686edefa15fd8fb7c2bf56b3fa33198be66041b8911c94fa191fb44b`
- `secret-safe-p0.cjs` SHA-256 `976d2096ec3f35513af2f50c3e17c7c11bf4737769877db18fd60c09e6409927`

运行输出：

```
HTTP=GET /api/v1/staff-identity/sessions/current 401
APP_LOGIN_SHELL=PASS
DEX_PASSWORD=PASS
DEX_APPROVAL=PASS
HTTP=POST /api/v1/staff-identity/sessions 403
ACI0251_SECRET_SAFE_P0=FAIL stage=mfa_challenge
SAFE_URL=https://clinic.boonai.cn/auth/callback
```

Integration 日志（脱敏）：

```json
{"timestamp":"2026-09-21T06:17:18.204Z","event":"http.request.started","service":"clinic-integration","correlation_id":"a3938a85-542e-4528-b822-ee87c353d05c","method":"POST","route":"/v1/staff-identity/sessions"}
{"correlationId":"a3938a85-542e-4528-b822-ee87c353d05c","errorCode":"STAFF_IDENTITY_FORBIDDEN","msg":"Handled application error"}
{"timestamp":"2026-09-21T06:17:18.240Z","event":"http.request.completed","service":"clinic-integration","correlation_id":"a3938a85-542e-4528-b822-ee87c353d05c","method":"POST","route":"/v1/staff-identity/sessions","status_code":403}
```

前端在 403 后未展示「输入动态验证码」，脚本在 `mfa_challenge` 等待超时失败关闭。未建立 `clinic_staff_session`，未进入 Doctor Workspace。

## 4. 阻断根因

ACI-0254 重打包只注入了生产 `VITE_STAFF_OIDC_*`，未注入 `VITE_CLINIC_TENANT_ID=CLN-PROD-001` 与 `VITE_CLINIC_ID=CLN-MAIN-001`。现网 JS 固化 `tenant-local` / `clinic-local`。合成医师属于 `CLN-PROD-001` / `CLN-MAIN-001`，服务端租户隔离对跨租户会话创建返回 403 `STAFF_IDENTITY_FORBIDDEN`。这是失败关闭，不是门禁被绕过。

对照旧包 `n3-loopback-20260920` 含 `CLN-PROD-001`，但该包仍隐藏病历动作栏，本轮未切回。

## 5. 写入后只读对账

走查后 Integration PostgreSQL 只读计数：

- `staff_session=9`（新增 0）
- `patient_confirmation_receipt=1`（新增 0）
- `encounter_note_draft=0`
- `prescription_draft=0`
- `dispense_verification=0`
- `stock_posting=0`
- `billing_charge=0`

未产生会话、患者、病历、处方、发药、库存或收费写入。

## 6. 安全下一步

由项目所有者另行授权：在 exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03` 上同时注入已验证生产 OIDC 与 `VITE_CLINIC_TENANT_ID=CLN-PROD-001` / `VITE_CLINIC_ID=CLN-MAIN-001`，重打包 Doctor Web 并受控切换 `current`，再恢复合成浏览器 P0。继续禁止 push、改 DNS、开放公网端口、修改 Nginx、重建 Integration 或使用真实患者数据。保持 `GO_LIVE_WITHHELD`。本证据不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`；实施者不得自验收。
