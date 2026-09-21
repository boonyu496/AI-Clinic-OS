# ACI-0251 3d90d08 部署后合成浏览器 P0 走查停止证据

- 执行时段：2026-09-21 11:55–12:08 +08:00
- 执行主体：`cursor@host`
- 部署基线：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`
- Integration 镜像：`clinic-os/production-integration:3d90d08@sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`
- Doctor Web current：`/opt/clinic-os/releases/aci0253-3d90d08-20260921`（`index-C5lViaoB.js` / `index-CEXJlkXk.css`）
- 所有者授权：`.agents/work-items/human-gates/ACI-0251-owner-post-3d90d08-browser-p0-authorization.json`
- 结论：`FAIL_CLOSED_OIDC_UNCONFIGURED / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 边界与秘密保护

- 仅使用既有合成医师凭据文件路径核验、工作站回环 SSH 转发与隔离真实 Chrome。
- 凭据文件 `/root/aci0249-synthetic-physician-login.txt` 属主核验为 mode `600`；本轮浏览器在登录壳即停止，未把口令或 TOTP 提交到 Dex。
- 未生成截图、trace、storage state；证据不含秘密、令牌、临床正文或未脱敏患者对象。
- 未 force-click、未 DOM 注入、未直调写 API，未改运行配置、容器、DNS 或公网端口。

## 前置核验

1. Integration 容器 `Up`，镜像 tag `3d90d08`，digest 与 ACI-0253 部署证据一致。
2. `/health/live` HTTP 200；`/health/ready` HTTP 200，子检查 `clinicalPlatform=ok`、`identityRuntime=production_verified`、`erpPlatform=configured`、`clinicErpHttp=configured`、`clinicalWriteStores=configured`、`patientConfirmation=configured`、`todayBoard=configured`。
3. 回环 HTTPS 与 Dex discovery HTTP 200；跨机 ERP `frappe.ping` 为 `pong`。
4. 公网 `80/443` 探测超时/000，监听仍为 `127.0.0.1` 与 Docker 网桥，不是 `0.0.0.0:80/443`。
5. 工作站回环转发 `127.0.0.1:80/443/8080` 建立后本地 HTTPS/8080 均为 200；走查结束后已关闭。
6. 无凭据 `POST /api/v1/patients` 返回 401 `AUTHENTICATION_REQUIRED`，不是 423。
7. 部署 JS 含“保存医生草稿”，且 `visit-action-bar visually-hidden` 计数为 0。

## 真实浏览器结果

1. 打开 `https://clinic.boonai.cn/`：HTTP 200。
2. 登录壳可见徽章“登录未配置”和标题“员工登录暂不可用”。
3. 页面正文说明当前浏览器没有完整的 OIDC Authorization Code + PKCE 配置，系统不会使用模拟员工身份进入诊疗工作台。
4. 没有出现“员工安全登录”按钮，脚本在 `open_app` 失败关闭并关闭浏览器。
5. 未进入 Dex 口令页、TOTP、会话、Doctor Workspace、Patient 或 Encounter。

## 阻断根因

当前 `current` 静态包 `index-C5lViaoB.js` 中 `clinic.boonai.cn/dex` 与 `ai-clinic-doctor-web` 计数均为 0。Doctor Web 只在构建时写入 `VITE_STAFF_OIDC_*`，或在预览主机名 `clinic-preview.boonai.cn` 时使用预览 Dex 回退；`clinic.boonai.cn` 回环入口没有这些编译期值时，`readStaffOidcConfig()` 返回空并进入 `unconfigured`。

对照上一版静态包 `/opt/clinic-os/releases/n3-loopback-20260920`（`index-Cyyl9v7N.js`）中 `clinic.boonai.cn/dex` 与 `ai-clinic-doctor-web` 计数均为 1。本轮未切换回旧包，因为旧包仍含隐藏病历动作栏；也未重打包或改 Nginx。

## 写入后只读对账

本轮未建立 staff session，未创建或恢复 Patient/Encounter，未进入病历、诊断、处方、发药、库存或收费。无需、也未执行新的临床/经营写入对账。先前 ACI-0251 恢复走查留下的那个合成 Patient/Encounter 本轮未触碰。

## 安全下一步

由非 `cursor@host` 独立复核本证据后，项目所有者可另行授权：用与 `n3-loopback-20260920` 相同的生产 OIDC 编译期环境，按 exact SHA `3d90d08` 重打包 Doctor Web 静态资源并受控切换 `current`，然后再恢复合成浏览器 P0。禁止在未授权时改 Nginx、混用旧 JS、注入前端配置或宣称 `E2E-VERIFIED` / `PRODUCTION-READY`。
