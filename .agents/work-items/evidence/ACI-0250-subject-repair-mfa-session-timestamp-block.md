# ACI-0250 身份 subject 修复与 MFA 会话时间戳阻断证据（脱敏）

- 执行主体：`codex@host`
- 执行时间：2026-09-20 21:20–21:38 GMT+8
- 所有者授权：`.agents/work-items/human-gates/ACI-0250-owner-identity-subject-repair-authorization.json`
- 证据分类：`NO_PATIENT_DATA`
- 结论：`SUBJECT_REPAIRED / PASSWORD_AND_TOTP_ACCEPTED / MFA_SESSION_POLICY_BLOCKED / STOP_NO_WRITE / GO_LIVE_WITHHELD`

## 身份 subject 修复

事务前置断言全部满足：旧 subject 恰好 1 行、新 subject 0 行、活动 membership 1 行、活动 DOCTOR 1 行、活动 PHYSICIAN 1 行、CONFIRMED TOTP 1 行、identity version 为 1。

修复在一个数据库事务中完成：

1. 锁定唯一目标 `identity_user` 行。
2. 再次断言 issuer、旧 subject、ACTIVE 状态、identity version 与全部关联行不变量。
3. 只把 `identity_user.subject` 更新为真实 Dex token 的稳定 subject。
4. 在同一事务追加 `IDENTITY_SUBJECT_CORRECTED` 身份审计事件。

提交后核验：subject 正确；identity id、issuer、ACTIVE 状态与 identity version 不变；活动 membership、DOCTOR、PHYSICIAN 与 CONFIRMED TOTP 仍各 1；审计事件 1 行。

## secret-safe 真实浏览器结果

真实 Chrome 经既有 SSH 回环路由完成：

1. Dex 接受轮换后的密码并完成授权。
2. Integration 首次会话请求返回 `MFA_CHALLENGE_REQUIRED`，页面显示服务器 TOTP 挑战。
3. 当前 TOTP 提交后，`POST /api/v1/staff-identity/sessions` 返回 HTTP 200。
4. 浏览器接收 `clinic_staff_session` cookie；domain、path、HttpOnly、Secure 与 SameSite 属性合格，未读取或输出 cookie 值。
5. 医生首页、直接接诊入口与直接接诊对话框可渲染。
6. 但会话恢复和所有受保护业务 API 返回 `MFA_SESSION_CHALLENGE_REQUIRED`，因此未创建或查询患者、Encounter 或任何业务记录。

无截图、trace、console、storage 或秘密产物留存；浏览器已关闭。

## 新阻断根因

数据库只读核验显示当前合成医师有 3 条本轮登录创建的未撤销 MFA 会话；3 条全部满足 `mfa_verified_at < issued_at`，差值 1–2 ms。

代码路径一致解释该事实：

- 路由在 TOTP 验证时把 `mfaVerifiedAt` 设为请求级 `issuedAt`。
- `staff_session.issued_at` 没有由应用传入，而由 PostgreSQL `DEFAULT CURRENT_TIMESTAMP` 在稍后写入。
- cookie-resume 与 bearer policy 都拒绝 `mfaVerifiedAt < issuedAt`，因此成功 TOTP 仍被判断为 `MFA_SESSION_CHALLENGE_REQUIRED`。

这不是密码、TOTP 值、cookie 属性、OIDC issuer/audience、subject、角色或资格失败，而是会话签发时间戳契约不一致。

## 安全边界

本轮授权仅允许 subject 修复与继续走查，不允许修改业务代码、部署 Integration 或直接回填会话时间戳。不得用数据库手工把 `mfa_verified_at` 改成 `issued_at` 绕过策略。需要另立最小软件修复：把同一个服务器时间显式作为 `issued_at` 与成功 TOTP 的 `mfa_verified_at` 持久化，并覆盖 repository、cookie-resume 与 bearer policy 回归测试；随后按 exact SHA 独立复核并另行授权部署到临床机后重试。

当前不是完整 P0、`TESTED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。
