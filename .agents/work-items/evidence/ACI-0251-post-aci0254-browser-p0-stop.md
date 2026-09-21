# ACI-0251 合成临床测试主机浏览器 P0 走查停止证据（ACI-0254 部署后）

- 执行时段：2026-09-21 13:58–14:03 +08:00
- 执行主体：`antigravity@host`
- 部署基线：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`
- Integration 镜像：`clinic-os/production-integration:3d90d08@sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`
- Doctor Web current：`/opt/clinic-os/releases/aci0254-3d90d08-oidc-20260921`（`index-DEpMKIjJ.js` / `index-CEXJlkXk.css`）
- 所有者授权：`.agents/work-items/human-gates/ACI-0251-owner-browser-p0-rebuilt-oidc-authorization-20260921.json`
- 结论：`FAIL_CLOSED_STAFF_IDENTITY_FORBIDDEN / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 1. 边界与红线核验

- 未 push、未改动远程仓库。
- 未改动生产 DNS（`clinic.boonai.cn` 保持未解析到测试主机）。
- 未开放公网端口（公网 `82.156.85.60:80/443` 实测超时 DROP，HTTP 000）。
- 未修改 Nginx 配置（`clinic-os-loopback` 保持未改，仅监听回环与 Docker 网桥）。
- 未重建 Integration（容器 `3f5f0b9f2bf3` 持续运行）。
- 未使用真实患者数据（仅使用合成账号与合成租户）。
- 凭据文件 `/root/aci0249-synthetic-physician-login.txt` 保持属主 `root:root 600`，口令与 TOTP 仅在子进程内存中流转，未写入证据、日志或仓库。
- 走查结束后已及时关闭工作站回环 SSH 转发，释放本地 443/80/8080 端口。

## 2. 运行前置条件

1. Integration 容器健康：
   - `GET http://127.0.0.1:3001/health/live` -> 200 OK（`status: ok`）
   - `GET http://127.0.0.1:3001/health/ready` -> 200 OK（`clinicalPlatform=ok`、`identityRuntime=production_verified`、`erpPlatform=configured`、`clinicErpHttp=configured`、`clinicalWriteStores=configured`、`patientConfirmation=configured`、`todayBoard=configured`）
2. 跨机 ERPNext 隧道状态：
   - `GET http://127.0.0.1:8104/api/method/frappe.ping` -> 200 OK（`message: pong`）
3. Dex Discovery 状态：
   - `GET http://127.0.0.1:5556/dex/.well-known/openid-configuration` -> 200 OK（`issuer: https://clinic.boonai.cn/dex`）
4. 工作站回环转发建立：
   - `127.0.0.1:443 -> 82.156.85.60:443`
   - `127.0.0.1:80 -> 82.156.85.60:80`
   - `127.0.0.1:8080 -> 82.156.85.60:8080`
5. 登录壳前置校验：
   - `output/playwright/aci-0254/login-shell.cjs` 运行通过，页面正常展示「员工安全登录」与「使用员工账号登录」按钮。

## 3. 真实浏览器走查过程与阻断点

执行脚本：`output/playwright/aci-0251/load-and-run.cjs` -> `output/playwright/aci-0251/secret-safe-p0.cjs`。

运行输出记录：

```
HTTP=GET /api/v1/staff-identity/sessions/current 401
APP_LOGIN_SHELL=PASS
DEX_PASSWORD=PASS
DEX_APPROVAL=PASS
HTTP=POST /api/v1/staff-identity/sessions 403
ACI0251_SECRET_SAFE_P0=FAIL stage=mfa_challenge
SAFE_URL=https://clinic.boonai.cn/auth/callback
```

Integration 服务端日志截获：

```json
{"level":30,"timestamp":"2026-09-21T05:58:41.293Z","event":"http.request.started","service":"clinic-integration","method":"POST","route":"/v1/staff-identity/sessions"}
{"level":40,"timestamp":"2026-09-21T05:58:41.334Z","correlationId":"bdbde85b-29ed-4f69-963f-7b421ccacb4f","errorCode":"STAFF_IDENTITY_FORBIDDEN","msg":"Handled application error"}
{"level":30,"timestamp":"2026-09-21T05:58:41.334Z","event":"http.request.completed","service":"clinic-integration","method":"POST","route":"/v1/staff-identity/sessions","status_code":403}
```

## 4. 阻断根因分析

1. **现网账号数据归属**：
   - 合成医师 `physician-01@clinic.local` 在数据库中归属于生产合成租户/诊所 `CLN-PROD-001` / `CLN-MAIN-001`，具有 `DOCTOR` 角色和 `PHYSICIAN` 执业资格。
2. **前端编译期租户注入缺失**：
   - 前端代码 `apps/doctor-web/src/api/clinic-api.ts`（L582–583）读取：
     ```typescript
     const tenantId = import.meta.env.VITE_CLINIC_TENANT_ID || "tenant-local";
     const clinicId = import.meta.env.VITE_CLINIC_ID || "clinic-local";
     ```
   - 在 ACI-0254 中，`cursor@host` 仅注入了 6 个 `VITE_STAFF_OIDC_*` 环境变量，未注入 `VITE_CLINIC_TENANT_ID=CLN-PROD-001` 与 `VITE_CLINIC_ID=CLN-MAIN-001`。
   - 导致编译产物 `/opt/clinic-os/current/site/assets/index-DEpMKIjJ.js` 中固化了 `"tenant-local"` 与 `"clinic-local"`。
3. **服务端严格租户隔离拦截（Fail-Closed）**：
   - 浏览器在 Dex 完成认证并回调后，携带已签发的 Dex Access Token 向后端发起 `POST /v1/staff-identity/sessions`，同时 HTTP 请求头带上了前端内置的 `x-tenant-id: tenant-local` 与 `x-clinic-id: clinic-local`。
   - 后端 `services/integration/src/routes/staff-identity.ts` 中的 `resolveAuthorizedContext` 校验医师权限：由于 `physician-01@clinic.local` 仅在 `CLN-PROD-001` / `CLN-MAIN-001` 具备成员资格，在 `tenant-local` / `clinic-local` 下无任何角色，服务端授权直接判定为 `DENY`，拒绝跨租户会话创建，返回 HTTP 403 `STAFF_IDENTITY_FORBIDDEN`。
   - 前端捕获 403 后进入错误状态，未展示 MFA 动态验证码输入框，走查脚本在 `mfa_challenge` 阶段等待超时失败关闭。
4. **对比历史包事实**：
   - 经核对先前旧包 `/opt/clinic-os/releases/n3-loopback-20260920/site/assets/index-Cyyl9v7N.js`，该包中明确包含 `CLN-PROD-001`（无 `tenant-local`），证明上一版构建时确实注入了 `VITE_CLINIC_TENANT_ID=CLN-PROD-001`。但该旧包仍包含病历操作栏隐藏缺陷，不能直接切回。

## 5. 写入后只读对账

实机执行 Integration Postgres 只读查询：

- `staff_session`：本次走查新增 0 笔（保持历史 9 笔不变）。
- `patient_confirmation_receipt`：本次走查新增 0 笔（保持先前历史 1 笔不变）。
- 未产生任何病历、处方、发药核验、库存过账或收费记录。
- 未产生跨租户越权写入。

## 6. 安全下一步建议

1. 由项目所有者授权后续软件打包切片：在 exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03` 基础上，**完整注入生产 OIDC 与生产合成租户环境变量**：
   - `VITE_STAFF_OIDC_ISSUER=https://clinic.boonai.cn/dex`
   - `VITE_STAFF_OIDC_CLIENT_ID=ai-clinic-doctor-web`
   - `VITE_STAFF_OIDC_AUTHORIZATION_ENDPOINT=https://clinic.boonai.cn/dex/auth`
   - `VITE_STAFF_OIDC_TOKEN_ENDPOINT=https://clinic.boonai.cn/dex/token`
   - `VITE_STAFF_OIDC_REDIRECT_URI=https://clinic.boonai.cn/auth/callback`
   - `VITE_STAFF_OIDC_SCOPE=openid profile email`
   - `VITE_CLINIC_TENANT_ID=CLN-PROD-001`
   - `VITE_CLINIC_ID=CLN-MAIN-001`
2. 重新编译 Doctor Web 静态包并受控切换 `current`。
3. 恢复合成真实浏览器 P0 接诊走查。
4. 继续严格禁止 push、改 DNS、开放公网端口、修改 Nginx、重建 Integration 或使用真实患者数据；保持 `GO_LIVE_WITHHELD`。
