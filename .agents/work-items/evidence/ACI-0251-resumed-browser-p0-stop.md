# ACI-0251 合成 N3 浏览器 P0 恢复走查停止证据

- 执行时段：2026-09-21 09:23–09:42 +08:00
- 执行主体：`codex@host`
- 部署基线：`44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7`
- 所有者恢复授权：`.agents/work-items/human-gates/ACI-0251-owner-resume-authorization-20260921.json`
- 结论：`PARTIAL_PASS / BLOCKED_HIDDEN_CLINICAL_ACTION / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 边界与秘密保护

- 仅使用既有合成医师、现有 TOTP、工作站回环 SSH 转发及唯一标记的合成 Patient/Encounter。
- 凭据文件只在临床测试主机保留，核对为 `root:root 0600`；秘密仅进入当前浏览器子进程环境，提交后立即删除。
- 未生成截图、trace、storage state 或包含秘密/临床正文的普通日志。
- 浏览器辅助脚本 `output/playwright/aci-0251/secret-safe-p0.cjs` 本轮 SHA-256 为 `976d2096ec3f35513af2f50c3e17c7c11bf4737769877db18fd60c09e6409927`；它新增 UUID 路径脱敏和精确 Encounter 恢复能力，未修改产品代码。

## 前置条件与运行结果

1. 工作站回环转发 `127.0.0.1:80/443/8080` 建立成功；结束时已关闭。
2. 临床主机 `/health/live`、`/health/ready`、Dex discovery 均为 HTTP 200；跨机 ERP `frappe.ping` 为 PASS。
3. 已激活合成作用域的无凭据 `POST /api/v1/patients` 返回 401，而非上轮 423；ACI-0252 生命周期对齐已解除原运营门禁阻断。
4. 真实浏览器密码、Dex 授权、TOTP、staff session、受保护 API 与具备资格的 Doctor Workspace 均通过。
5. 患者检索、合成 Patient 创建、人工身份确认及 Encounter 创建均返回 HTTP 200。证据只保留哈希：Patient `938477ef5a58493e`，Encounter `fa90fa3b7cd55f0e`。
6. 后续重试均通过“继续接诊”显式恢复同一 Encounter，未重复创建 Patient/Encounter。

## 失败关闭位置

- 当前部署的 Doctor Workspace 可显示并编辑“主诉与现病史”和“查体 / 客观检查”，但“保存医生草稿”和“确认正式病历”所在操作条带有 `visually-hidden`，真实 Playwright 浏览器无法等待到可见控件。
- 本轮未使用 `force`、DOM 注入、直调写 API或其它方式绕过显式医生 UI。浏览器在 `note_save` 阶段停止并关闭。
- 工作台加载时 `GET /api/v1/encounters/:id/billing-status` 返回 403；本轮没有绕过，也没有进入收费动作。该权限边界仍需后续受控定位。

## 写入后只读对账

Integration PostgreSQL 对本 Encounter 的精确作用域只读查询结果：

- `encounter_note_draft=0`
- `prescription_draft=0`
- `dispense_verification=0`
- `stock_posting=0`
- `billing_charge=0`

因此本轮仅新增一个合成 Patient、一次人工身份确认和一个合成 Encounter；未持久化病历草稿/正式病历、诊断、处方、发药核验、库存扣减或收费单。不是完整 P0，不是 `E2E-VERIFIED`，不是 `PRODUCTION-READY`。

## 安全下一步

先由非 `codex@host` 独立复核本次恢复证据、脚本哈希和精确作用域对账。若确认阻断成立，再由项目所有者另行授权开发工单：让病历保存与正式确认成为可见、键盘可达且语义明确的医生操作，并单独核对 SOLO 医生访问 `billing-status` 的 403 权限边界。修复候选必须绑定 exact SHA 并再次独立复核，之后才能恢复 ACI-0251 合成浏览器 P0 走查。
