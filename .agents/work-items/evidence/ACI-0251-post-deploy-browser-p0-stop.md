# ACI-0251 部署后真实浏览器 P0 走查停止证据

- 执行时段：2026-09-20 23:11–23:17 +08:00
- 执行主体：`codex@host`
- 部署基线：`44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7`
- 结论：`PARTIAL_PASS / BLOCKED_CLINIC_OPERATIONAL_REGISTRY / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 边界与秘密保护

- 仅使用临床测试主机上已有的合成医师、既有 TOTP、工作站回环监听及 SSH 隧道。
- 凭据文件 `/root/aci0249-synthetic-physician-login.txt` 的属主与权限核对为 `root:root 0600`。
- 浏览器脚本从进程环境读取秘密，提交密码/TOTP 后立即删除对应环境变量；未生成截图、trace 或 storage state，输出不包含密码、TOTP 种子、令牌、临床正文或未脱敏患者对象。
- 首次运行因根目录无法解析 `@playwright/test`，在浏览器启动前失败；随后改为复用 Doctor Web 已安装的 Playwright。该失败未提交凭据、未访问远端业务 API、未产生写入。

## 真实浏览器结果

1. Doctor Web 登录壳加载：PASS。
2. Dex 密码验证：PASS。
3. Dex 授权确认：PASS。
4. 首次 staff session 请求返回预期 MFA challenge；提交当前 TOTP 后 staff session 创建返回 200：PASS。
5. 会话 cookie 为 `HttpOnly`、`Secure`：PASS。
6. `GET /api/v1/staff-identity/sessions/current` 返回 200：PASS。
7. `GET /api/v1/ops/today-board` 返回 200：PASS。
8. 已部署的 `issued_at` / `mfa_verified_at` 时间戳契约在真实登录会话中通过；合成医师进入具备资格的 Doctor Workspace：PASS。
9. Direct Visit 中使用本轮唯一合成标记执行患者检索，`GET /api/v1/patients/search` 返回 200：PASS。
10. `POST /api/v1/patients` 返回 423 `CLINIC_NOT_OPERATIONAL`：FAIL-CLOSED，脚本立即停止并关闭浏览器。

## 阻断根因与写入状态

对 Integration PostgreSQL 做了严格只读、精确作用域查询：

```sql
SELECT status, status_version
FROM platform_clinic_registry
WHERE tenant_id = 'CLN-PROD-001'
  AND clinic_id = 'CLN-MAIN-001';
```

结果为零行。Integration 的运营门禁会在进入 Patient gateway 前，对缺失或非 `ACTIVE` 的诊所注册记录返回 423。因此本轮没有创建 Patient、Encounter，也没有进入病历、处方、收费、发药、库存扣减或就诊完成步骤。

## 安全下一步

需要项目所有者另行授权：仅为既有合成作用域 `CLN-PROD-001 / CLN-MAIN-001` 补齐可审计的 platform-clinic 生命周期记录及必要绑定，然后重新走独立验证。不得把合成医师改绑到其他诊所，不得绕过或弱化运营门禁。本证据不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
