# ACI-0108 Manus 第二轮本地只读复审证据摘录

- 复审日期：2026-08-23（GMT+8）
- 验证主体：`manus.independent-review`
- 仓库：`D:/chengxu/clinic-clean-base`
- 分支：`aci-0108-invite-mfa-session-revocation`
- 应用修复提交：`39805937eeb2826dd03c5f92682c55fa6d27e930`
- 治理 HEAD：`8a6a47e8d0cf08db81c5e078015daea25c10412a`
- 复审方式：Manus Desktop 本地只读复审；隔离 PostgreSQL 16 容器仅使用合成数据。
- 结论：`PASS`

本文件是操作者从 Manus 可见结果整理的仓库内证据摘录，不是 Manus 导出的签名制品。复审期间未授权代码或治理文件写入、提交、推送或合入；未读取 `.env`、凭据、真实员工身份或患者数据。

## 提交与树一致性

- `git rev-parse 3980593` 解析为 `39805937eeb2826dd03c5f92682c55fa6d27e930`。
- 当前分支和治理 HEAD 与复审输入一致。
- `git merge-base --is-ancestor 39805937... HEAD` 返回 0。
- 应用提交之后仅有 ACI-0108 治理文件变化；`git diff --quiet 39805937... HEAD -- . ":(exclude).agents" ":(exclude)AI-HANDOFF.md"` 返回 0，应用、迁移和配置树一致。
- 复审结束时 `git status --short` 为空。

## 发现复核

- HIGH：无。
- MEDIUM：无。
- LOW：无。
- H-01 已关闭：不存在 server session 时返回结构化 401 `SESSION_NOT_FOUND`；撤销、过期、主体不匹配均 fail closed。仅 `POST /v1/staff-identity/sessions` 使用经过验证且带认证审计的 bootstrap resolver，其余受保护路由使用 session policy resolver。
- M-01 已关闭且达到 `INTEGRATION-VERIFIED`：migration 0009 增加 membership `(id, tenant_id, clinic_id)` 唯一约束以及 role/qualification 复合外键；真实 PostgreSQL 跨 clinic 子记录插入被拒绝。
- M-02 已关闭且达到 `INTEGRATION-VERIFIED`：真实 PostgreSQL 仓储测试由 6 增至 11，覆盖邀请、会话登记/撤销、TOTP 启动/确认的审计失败事务回滚；路由测试覆盖 503 `AUDIT_WRITE_FAILED`、`retryable: true` 和 `correlationId`。
- H-02 按所有者 `APPROVED_OPTION_C_INFRASTRUCTURE_ONLY` 裁决处理：每次登录 MFA 证明不阻塞本基础设施切片，但仍是后续生产身份策略风险。

## 实际命令与结果

- `corepack pnpm format:check`：PASS，exit 0。
- `corepack pnpm lint`：PASS，exit 0。
- `corepack pnpm typecheck`：PASS，exit 0。
- `corepack pnpm build`：PASS，exit 0。
- `corepack pnpm validate:agent-governance`：PASS，exit 0，agents=13、schemas=5。
- `corepack pnpm validate:work-items`：PASS，exit 0。
- `corepack pnpm validate:handoffs`：PASS，exit 0，tasks=8。
- `corepack pnpm audit:dependencies`：PASS，exit 0，无 high 或以上 production dependency 漏洞。
- `git diff --check`：PASS，exit 0。
- 隔离空库执行 migrations 0001—0009：PASS；第二次执行：PASS；迁移账本精确 9 行。
- 约束核查：`identity_clinic_membership_id_scope_key`、`identity_role_assignment_membership_scope_fkey`、`identity_qualification_projection_membership_scope_fkey` 均存在。
- 跨 clinic role 子记录插入：预期失败，exit 1；复合外键拒绝且测试主体残留数为 0。
- `@ai-clinic/integration` 全量测试：37 files、223/223 PASS。
- PostgreSQL 仓储测试：1 file、11/11 PASS。
- resolver 与 route 定向测试：2 files、18/18 PASS。

## 安全与证据等级

- 生产 bootstrap 使用 verified OIDC runtime 和带审计 resolver；其余受保护请求使用 session policy。
- migration 0009 未改写 0008，并加强数据库层 tenant/clinic 约束。
- 五类身份生命周期写入和审计保持在同一 PostgreSQL 事务；审计失败回滚并返回稳定 503 错误封装。
- TOTP 共享密钥保持 AES-256-GCM 密封存储。
- 邀请接受仅创建用户、成员关系和角色，不自动创建医师资格。
- 全量测试包含临床记录、AI 草稿与授权回归；无护士或 AI 可确认临床记录的证据。
- `IMPLEMENTED`：H-01 fail-closed session policy、审计 bootstrap 边界、migration 0009、五类高风险审计回滚路径。
- `TESTED`：质量门禁、223/223 integration 测试、18/18 定向测试。
- `INTEGRATION-VERIFIED`：隔离 PostgreSQL migrations 0001—0009、幂等复跑、账本、约束、跨 clinic 拒绝和 11/11 PostgreSQL 测试。
- 未达到 `E2E-VERIFIED`：未执行浏览器 + 真实 OIDC IdP E2E。
- 未达到 `PRODUCTION-READY`：未验证生产 OIDC、密钥管理、审计网络和部署配置。

## 复审后本地核对

- 独立核对分支与 HEAD 一致，工作树为空。
- Manus 使用的临时容器 `manus-aci0108-review2-postgres` 已不存在；其临时匿名卷也不存在。
- 未删除或触碰其他 Docker 容器、卷或工作区资产。
