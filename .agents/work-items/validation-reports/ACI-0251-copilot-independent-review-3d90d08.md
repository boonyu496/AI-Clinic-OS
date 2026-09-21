# ACI-0251 3d90d08 部署后浏览器走查非实施者独立复核报告

- 报告编号：`VR-025102`
- 工单编号：`ACI-0251`
- 执行主体：`cursor@host`
- 独立复核主体：`copilot@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 12:20 +08:00
- 部署基线：`3d90d0872abea248c891c50ad49dee27bca1ca03`
- 验证模式：`EVIDENCE_REVIEW / HASH_AND_RUNTIME_CONSISTENCY`
- **裁决结论：`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

## 1. 独立复核范围

本次按独立复核协议只读核验 ACI-0251 最新部署后浏览器停止证据、所有者授权、AgentOutput、ACI-0253 部署证据及 OIDC 配置代码。复核者不是执行者 `cursor@host`，未重新连接临床主机、未打开 SSH 转发、未读取凭据、未重跑浏览器、未修改产品或主机。

## 2. 证据完整性与结果

| 检查项           | 结果                 | 证据                                                                                                                                           |
| ---------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 所有者浏览器授权 | **PASS**             | `ACI-0251-owner-post-3d90d08-browser-p0-authorization.json`，明确禁止绕过登录壳、force-click、DOM 注入和直接写 API                             |
| 部署基线         | **PASS**             | exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03` 与 ACI-0253 部署证据一致                                                                  |
| 停止证据哈希     | **PASS**             | `ACI-0251-post-3d90d08-browser-p0-stop.md` SHA-256 `ba7c1d2cb541b7567fcb12dad29e426b6424da06d5cb90fdf60c7c7f7846c944`，与 AgentOutput 声明一致 |
| 授权哈希         | **PASS**             | 授权记录 SHA-256 `3b434033a4150b51acbd8230ad79433a07e99759062de76c8af65c55e52fa64d`                                                            |
| 部署证据哈希     | **PASS**             | ACI-0253 部署报告 SHA-256 `3deb87bd6ccc9e38fa457564a0e3102a48df266b73853e38e0422937df8ddae2`                                                   |
| 运行健康         | **PASS（执行证据）** | live/ready、回环 HTTPS、Dex discovery、ERP `frappe.ping` 均通过；公网 80/443 未开放                                                            |
| 未认证门禁       | **PASS（执行证据）** | 无凭据 Patient POST 返回 401，而不是 423                                                                                                       |
| 浏览器登录壳     | **FAIL_CLOSED**      | 真实 Chrome 显示“登录未配置 / 员工登录暂不可用”，未出现员工登录按钮，在 `open_app` 停止                                                        |
| 临床/经营写入    | **PASS（零写入）**   | 未提交口令/TOTP，无 staff session，未创建/恢复 Patient/Encounter，未触碰病历、处方、收费、发药或库存                                           |

## 3. 阻断问题

### P0-1：3d90d08 Doctor Web 静态包缺少生产 OIDC 编译期配置

- **触发条件**：`clinic.boonai.cn` 通过新静态资源 `index-C5lViaoB.js` 启动；构建未写入 `VITE_STAFF_OIDC_*`。
- **实际后果**：`readStaffOidcConfig()` 返回 `undefined`，应用展示“员工登录暂不可用”，真实浏览器无法进入 Dex、MFA 或 Doctor Workspace。
- **静态代码依据**：`apps/doctor-web/src/auth/oidc-client.ts` 对 `clinic-preview.boonai.cn` 有预览回退，但对 `clinic.boonai.cn` 没有生产主机回退；生产 OIDC 必须在构建时注入。
- **最小修复边界**：使用同一 exact SHA `3d90d08`，复用上一版 `n3-loopback-20260920` 已验证的生产 OIDC 编译期环境，仅重新构建 Doctor Web 静态包并受控切换 release。不得混用旧 JS、运行时注入前端配置、修改 Nginx 或改变 OIDC/生产权限策略。
- **通过标准**：新静态包中生产 OIDC issuer/client/authorization/token/redirect 配置存在；回环 HTTPS 与 Dex 登录壳出现“员工安全登录”；随后由所有者另行授权真实浏览器 P0 复跑。

## 4. 未验证边界

1. 病历保存/正式确认、诊断、处方、收费、发药、库存和完成就诊均未在本轮进入或验证。
2. ACI-0253 的 Integration 修复运行在现网合成主机，但没有因为健康检查通过而把本轮升级为 E2E。
3. 先前 ACI-0251 恢复走查中已创建的合成 Patient/Encounter 未在本轮触碰；本轮没有新增临床事实。
4. 不得把旧 `n3-loopback-20260920` 作为当前候选验证，因为它会重新隐藏病历操作。

## 5. 独立裁决与安全移交

- **技术裁决**：`FAIL / REQUEST_CHANGES`。
- **工单状态**：保持 `AWAITING_VALIDATION`；保持 `GO_LIVE_WITHHELD`，不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
- **数据归属/权限/审计/临床安全**：未改数据归属、权限、审计或正式临床事实；登录壳失败关闭阻止了业务写入，符合 `STOP_NO_WRITE`。
- **下一步**：项目所有者另行授权同一 exact SHA 带生产 OIDC 编译期环境重打包 Doctor Web；修复候选经非 `cursor@host` 独立复核后，才能再次授权浏览器 P0。
