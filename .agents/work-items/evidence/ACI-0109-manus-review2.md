# ACI-0109 Manus 第二轮本地只读复审证据摘录

- 复审日期：2026-08-23（GMT+8）
- 验证主体：`manus.independent-review`
- 仓库：`D:/chengxu/clinic-clean-base`
- 分支：`aci-0109-internal-route-authorization`
- 应用修复提交：`6ea0f8a8478f23cffb0a6a17f9f74d1cf22abea7`
- 治理 HEAD：`5aec9caaf51c42f423e82ae366facefbc5c3c4b1`
- 复审方式：Manus Desktop 本地严格只读复审；未启动数据库容器。
- 结论：`PASS`

本文件是操作者从 Manus 可见结果整理的仓库内证据摘录，不是 Manus 导出的签名制品。复审期间未授权代码或治理文件写入、提交、推送、合入、切换分支或修改 Git 配置；未读取 `.env`、凭据、真实员工身份或患者数据。

## 提交与树一致性

- 应用修复提交、当前分支和治理 HEAD 均与复审输入一致。
- `git merge-base --is-ancestor 6ea0f8a... HEAD` 返回 0。
- 应用修复提交之后仅有允许的 ACI-0109 治理、第一轮证据和长期交接变化。
- 排除 `.agents` 与 `AI-HANDOFF.md` 后，治理 HEAD 的应用代码树与应用修复提交完全一致。
- 复审前后工作树为空，分支与 HEAD 均未改变。

## Findings 与 L-01 关闭证据

- HIGH：无。
- MEDIUM：无。
- LOW：无；第一轮唯一 LOW `L-01` 已关闭。
- `internal-workspaces.ts` 在索引 `workspaceShells` 前使用 `Object.hasOwn(workspaceShells, workspace)`；`__proto__`、`constructor`、`toString` 不再通过 JavaScript 原型链被解析为工作台壳。
- `patient`、`__proto__`、`constructor`、`toString` 均在 tenant/clinic context、PrincipalResolver 与 AuthorizationService 之前进入稳定 404 `INTERNAL_WORKSPACE_NOT_FOUND` 路径。
- 定向 HTTP 测试逐项断言 404、稳定错误 envelope、正确 `correlationId`、无 `data`、resolver 未调用；15/15 通过。

## 授权、安全与临床边界

- platform-admin 继续稳定返回 503 `PLATFORM_ADMIN_IDENTITY_UNCONFIGURED`，在 clinic PrincipalResolver 前终止，未引入 `PLATFORM_ADMIN` clinic role 或 clinic-role fallback。
- clinic-admin、doctor、nurse 继续复用服务器 PrincipalResolver 与中央 AuthorizationService；要求 tenant/clinic 精确匹配、active membership 与 active exact role。
- doctor 继续要求同 scope 的 active `PHYSICIAN` qualification。
- 负向测试覆盖伪造 `x-role`、跨 tenant/clinic、inactive role、inactive membership、缺少医师资格和 resolver 未配置。
- 成功响应仍仅含 `{ id, route, state: "PROTECTED_SHELL" }` 与 `correlationId`，无患者、临床或业务数据。
- 修复仅收紧工作台白名单，未授予护士或 AI 确认、签署或写入临床记录的能力。

## 实际命令与结果

- `corepack pnpm format:check`：PASS，exit 0。
- `corepack pnpm lint`：PASS，exit 0。
- `corepack pnpm typecheck`：PASS，exit 0。
- `corepack pnpm build`：PASS，exit 0。
- `corepack pnpm validate:agent-governance`：PASS，exit 0，agents=13、schemas=5。
- `corepack pnpm validate:work-items`：PASS，exit 0。
- `corepack pnpm validate:handoffs`：PASS，exit 0，tasks=9。
- `corepack pnpm audit:dependencies`：PASS，exit 0，未报告 production dependency high 级及以上已知漏洞。
- `git diff --check`：PASS，exit 0。
- `@ai-clinic/integration` 全量测试：37 passed files、1 skipped file；227 passed tests、11 skipped tests。
- `app.internal-workspaces.test.ts` 定向测试：1 file、15/15 PASS。
- `@ai-clinic/doctor-web`：1 file、16/16 PASS。
- 最终 Git 核验：分支不变、HEAD 仍为 `5aec9ca...`、工作树为空。

## 限制与证据等级

- 未设置 `TEST_DATABASE_URL`；既有 PostgreSQL 条件测试 11 个被跳过。本包无数据库或迁移变更，未启动数据库容器。
- `IMPLEMENTED`：own-key 白名单修复、四个受保护工作台壳及既有治理材料有实现证据。
- `TESTED`：全部适用门禁、定向 HTTP 15/15、完整 integration 非数据库测试 227/227、doctor-web 16/16 通过。
- 未达到 `INTEGRATION-VERIFIED`：未执行真实数据库边界，应用内 HTTP 测试不提升为数据库集成验证。
- 未达到 `E2E-VERIFIED`：未执行浏览器、真实 OIDC/身份平台或完整诊所业务流。
- 未达到 `PRODUCTION-READY`：未验证生产身份模型、生产审计存储、真实外部服务或生产部署。

## 独立审查结论

第一轮 L-01 已由 own-key 校验和四值 HTTP 回归关闭；platform-admin fail-closed、clinic scope/角色/资格约束、稳定错误 envelope 和最小 shell 响应边界未被削弱。适用质量门禁和测试均通过，最终结论为 `PASS`。该结论不构成 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY` 声明。
