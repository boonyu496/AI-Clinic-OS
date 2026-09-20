# ACI-0250 合成医师密码轮换与身份 subject 不匹配证据（脱敏）

- 执行主体：`codex@host`
- 执行时间：2026-09-20 21:05–21:16 GMT+8
- 所有者授权：`.agents/work-items/human-gates/ACI-0250-owner-credential-rotation-authorization.json`
- 证据分类：`NO_PATIENT_DATA`
- 结论：`PASSWORD_ROTATED / OIDC_SUBJECT_MISMATCH / STOP_NO_WRITE / GO_LIVE_WITHHELD`

## 密码轮换结果

1. 新密码由临床机本地高熵随机源生成，未返回普通输出、未写入 git、聊天、截图、快照、trace 或普通日志。
2. 仅替换 `physician-01@clinic.local` 的 Dex static-password bcrypt 哈希，以及 `/root/aci0249-synthetic-physician-login.txt` 的 `idp_password` 字段。
3. 主机内布尔核验：新密码匹配新哈希；旧密码不匹配新哈希；TOTP 字段保持存在。
4. 凭据文件保持 `0600 root:root`；Dex 配置保持 `0644 root:root`；只重启既有 Dex 容器。
5. Dex discovery 恢复 HTTP 200，启动日志无 malformed bcrypt 或初始化失败。

## 真实浏览器复验

使用已安装 Chrome 的隔离上下文，经既有 SSH 回环路由完成：

1. Doctor Web 员工登录壳可达。
2. Dex 接受轮换后的密码。
3. Dex 授权页完成。
4. 浏览器回到 `/auth/callback` 后，`POST /api/v1/staff-identity/sessions` 携带 Authorization 与 tenant/clinic scope headers，但返回 HTTP 401、错误码 `AUTHENTICATION_REQUIRED`。
5. TOTP 挑战未出现，TOTP 码未提交；浏览器已关闭，未保留 trace、截图、快照、console 或 storage 产物。

## 根因证据

- JWT 的 issuer 与 audience 分别匹配运行态 `OIDC_ISSUER=https://clinic.boonai.cn/dex` 与 `OIDC_AUDIENCE=ai-clinic-doctor-web`。
- JWT `subject` 是 Dex 为 local connector 生成的稳定复合 subject；其中嵌入既有 UUID 与 connector 标识。
- `identity_user` 当前却把 subject 登记为裸 UUID。`IdentityDomainPrincipalResolver` 按 `(issuer, subject)` 精确查询，因此查不到身份快照并失败关闭为 `AUTHENTICATION_REQUIRED`。
- 该行为不是密码、TOTP、tenant/clinic header 或 audience 失败；是 ACI-0249 开通时的身份映射 subject 不一致。

## 安全边界与下一门禁

本轮授权仅允许密码轮换，未授权修改 `identity_user.subject`。纠正 subject 会改变身份到既有 membership、DOCTOR 角色、PHYSICIAN 资格与 TOTP 记录的解析入口，属于高风险身份数据修复；在项目所有者另行明确授权前保持 `STOP_NO_WRITE`。

未进入诊疗工作台，未读写任何患者、Encounter、病历、处方、收费、发药、库存或财务记录。不是 `TESTED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。
