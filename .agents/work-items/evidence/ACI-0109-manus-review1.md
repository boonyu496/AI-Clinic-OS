# ACI-0109 Manus 第一轮本地只读复审证据摘录

- 复审日期：2026-08-23（GMT+8）
- 验证主体：`manus.independent-review`
- 仓库：`D:/chengxu/clinic-clean-base`
- 分支：`aci-0109-internal-route-authorization`
- 应用提交：`226caaaf386e0c411802a4572a0c875c0d62dc24`
- 治理 HEAD：`45057c1cd00d4406cebe2698725301f26c460b7b`
- 复审方式：Manus Desktop 本地只读复审，不使用数据库或真实数据。
- 结论：`CHANGES_REQUIRED`

本文件是操作者从 Manus 可见结果整理的仓库内证据摘录，不是 Manus 导出的签名制品。复审期间未授权文件写入、提交、推送或合入；未访问 `.env`、凭据、真实员工身份或患者数据。

## 提交与工作树核对

- 应用提交、分支和治理 HEAD 与复审输入一致；应用提交是治理 HEAD 的祖先。
- 应用提交之后仅有 `.agents/work-items/handoffs/ACI-0109.md` 与 `AI-HANDOFF.md` 两份交接材料；排除两份交接文件后应用代码树一致。
- 复审前后分支和 HEAD 均未改变，工作树保持洁净。

## 发现

- HIGH：无。
- MEDIUM：无。
- LOW `L-01`：`services/integration/src/routes/internal-workspaces.ts` 使用普通 `Record<string, WorkspaceShellDefinition>` 与直接索引。`__proto__`、`constructor`、`toString` 可通过原型链解析为非空继承属性，绕过未知 workspace 的稳定 404 分支，随后返回 403 或 503。
- Manus 明确确认该问题未造成未授权访问或业务数据泄露，但违反未知 workspace 的稳定拒绝契约，且缺少原型键回归测试。
- 最小修复建议：使用 `Map` 或 `Object.hasOwn` 做 own-key 白名单校验；为三个原型键补 HTTP 回归，断言 404 `INTERNAL_WORKSPACE_NOT_FOUND`、无 data、resolver 未调用。

## 已验证行为

- platform-admin 在 clinic principal、tenant/clinic context 和中央授权前稳定返回 503 `PLATFORM_ADMIN_IDENTITY_UNCONFIGURED`，不引入伪造的 `PLATFORM_ADMIN` clinic role。
- clinic-admin、doctor、nurse 复用服务端 PrincipalResolver 与中央 AuthorizationService；同范围 active membership、active exact role 以及 doctor 的同范围 active PHYSICIAN 均受策略强制。
- 伪造 `x-role`、跨 tenant/clinic、inactive role/membership、缺资格、resolver 未配置均有 HTTP 负向覆盖。
- 成功响应仅含工作台壳元数据；护士和 AI 未获得临床确认或签署能力。
- WorkItem、TaskRequest、批准记录、AgentOutput 与 handoff 的结构和范围一致。

## Manus 实际命令与结果

- `corepack pnpm format:check`：PASS，exit 0。
- `corepack pnpm lint`：PASS，exit 0。
- `corepack pnpm typecheck`：PASS，exit 0。
- `corepack pnpm build`：PASS，exit 0。
- `corepack pnpm validate:agent-governance`：PASS，exit 0，agents=13、schemas=5。
- `corepack pnpm validate:work-items`：PASS，exit 0。
- `corepack pnpm validate:handoffs`：PASS，exit 0，tasks=9。
- `corepack pnpm audit:dependencies`：PASS，exit 0，无 high 或以上 production dependency 漏洞。
- `git diff --check`：PASS，exit 0。
- `@ai-clinic/integration` 全量测试：37 files passed、1 skipped；224 passed、11 skipped。
- 内部 workspace 定向测试：1 file、12/12 PASS。
- `@ai-clinic/doctor-web`：1 file、16/16 PASS。

## 未验证边界与证据等级

- 未设置 `TEST_DATABASE_URL`；既有 11 个 PostgreSQL 条件测试跳过。本项无数据库或迁移变更，不据此声明 `INTEGRATION-VERIFIED`。
- 未执行浏览器、真实 OIDC/身份平台、完整临床工作流、生产身份模型、生产审计存储或生产部署验证。
- 第一轮证据支持 `IMPLEMENTED` + `TESTED`，不支持 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 本地修复状态

- `codex.primary` 已用 TDD 独立复现：三个原型键在修复前均返回 403，定向运行出现 3 个失败。
- 固定应用修复提交：`6ea0f8a`。路由增加 `Object.hasOwn` 白名单校验；HTTP 回归覆盖 `patient`、`__proto__`、`constructor`、`toString`，均要求稳定 404 且 resolver 未调用。
- 修复后本地全量 integration 为 227 passed、11 skipped；格式、lint、typecheck、build、doctor-web、治理与依赖门禁均通过。
- 第一轮 `CHANGES_REQUIRED` 不能自行提升为 PASS；修复提交仍需 `manus.independent-review` 第二轮只读复审。
