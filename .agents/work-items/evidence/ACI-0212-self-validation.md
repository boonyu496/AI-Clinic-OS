# ACI-0212 自验证

日期：2026-09-14

实施者：`cursor@host`

工作分支：`cursor/aci-0209-doctor-pilot-r0`

## 核对范围

- 有效 HttpOnly 会话 cookie 可恢复工作台，不要求重新输入密码。
- 过期或撤销会话失败关闭并退出临床页。
- 今日板仅有一个进行中 Encounter 时恢复该接诊，不 POST 新建 Encounter。
- 多个今日板接诊停留在今日板，不猜测对象。
- 操作身份由服务器角色 + 诊所 ID 显示，不再写死「未记录」。
- access token / refresh token / 病历不写入 localStorage 或 sessionStorage。
- 平台管理员页面仍后置。未 merge / push / deploy。

## 实际检查

- Integration 定向 Vitest：`staff-session-cookie`、`cookie-resume-principal-resolver`、`identity-domain-principal-resolver`、`staff-identity`：**通过**（33 tests）。
- Doctor Web 定向 Vitest：`StaffAuthShell`、`in-progress-encounter`、`App.session-restore`、`App.test`：**通过**（44 tests in the last App/auth batch; 14 in the restore-focused batch）。
- Integration `tsc --noEmit`：**通过**。
- Doctor Web `tsc --noEmit`：**通过**。
- `git diff --check`：**通过**。

未运行：真实 Dex 硬刷新浏览器 E2E、真实 PostgreSQL 迁移 0033、完整 Integration/Doctor Web 套件、独立 ValidationReport。

证据上限：`IMPLEMENTED_CANDIDATE` / `AWAITING_VALIDATION`。不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
