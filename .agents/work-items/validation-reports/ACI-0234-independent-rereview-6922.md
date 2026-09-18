# ACI-0234 / WP-4.1 第三轮独立复核报告（exact SHA）

- 报告编号：`VR-023403`
- 复核者：`antigravity@host`（独立第三方复核，主体分离，非实施者 `cursor@host`）；2026-09-18，Asia/Shanghai。
- 代码 SHA：`69226503c95d5105af29221ea7431f531f8bad78`，直接父提交 `e00d0077d7b41ea81230d4f07b7d45e190615420`。
- 治理 Tip SHA：`615004348b2d8b44850bb02fa237252b5f84e4e0`，直接父提交为上述代码 SHA。
- 独立审查工作目录：`C:\Temp\clinic-aci0234-review-6922`（全新独立克隆，detached exact SHA，对抗探针测试后已物理删除，工作树干净）。
- 候选业务源码：未直接做任何修改。
- **复核裁决：PASS**。
- 工单状态：维持 **`AWAITING_VALIDATION`**（转入待人类门禁授权 `AWAITING_HUMAN_GATE`）。
- **红线约束**：复核者严禁自我验收、严禁合入 `main`、严禁推送到远程仓库、严禁部署到生产或预发环境、严禁开始 WP-4.2。

---

## 一、第二轮 FAIL 缺陷返修核验结果

### P1-1：诊所级写意图与未决写门卫（迁移 0054）

- **核验结论：PASS**。
- **证据与实现细节**：
  1. 引入数据库迁移 `0054_clinic_medical_profile_write_intent.sql`，建立 `(tenant_id, clinic_id)` 主键的独立未决写入意图表。
  2. 在主写入事务前先在独立事务中预登记并提交 `IN_PROGRESS` 意图；主事务成功后清理意图；若提交发生不确定性错误（`SqlTransactionCommitUnknownError`），将意图置为 `OUTCOME_UNKNOWN` 并尽力记录回执。
  3. 即使未知回执插入失败，由于前置事务已持久化意图，服务重启后同诊所后续写入仍先锁住父行并查到意图，直接返回 409 `CLINIC_MEDICAL_PROFILE_WRITE_PENDING`。
  4. 同一诊所发生 `OUTCOME_UNKNOWN` 后，使用新幂等键重试、改换 medicineType、或更换其他管理员身份发起请求，均被服务端拦截（409），审计与配置均未落库。
  5. 普通 GET、配置吻合或前端点击均不能解除该锁；文档与迁移明确记录调和必须基于可核实的事务与审计证据（运维离线脚本处理），切片不提供 HTTP 随意解闸接口。

### P1-2：平台 GET 返回与原键只读核对

- **核验结论：PASS**。
- **证据与实现细节**：
  1. 平台管理员 `GET /v1/platform-admin/tenants/:tenantId/clinics/:clinicId/medical-profile` 返回体携带 `pendingWrite` 对象（包含 `status`、`idempotencyKey`、`actorId`、`medicineType`、`createdAt`）。
  2. 页面在加载或刷新诊所时，若服务端返回 `pendingWrite`，组件自动恢复 `writeLocked(true)` 并将 `medicalKey.current` 还原为原操作键，绝不生成新键。
  3. 切换诊所 A→B→A 或组件重新挂载后，锁态从服务端完整恢复，保存按钮保持禁用，并明确展示原操作键。
  4. 提供“只读核对原键”按钮，调用回执查询接口获取历史操作回执并刷新当前配置，展示“历史操作结果：... 这不是当前配置”，不阻塞只读核实。

### P1-3：跨 Scope 请求代次隔离

- **核验结论：PASS**。
- **证据与实现细节**：
  1. 前端通过 `isCurrentMedicalRequest` 校验发起请求时的 `selectedScopeRef.current === captured.scopeKey && loadGeneration.current === captured.generation`。
  2. 当诊所 A 在途保存晚于诊所 B 加载完成到达时，由于 scopeKey 与 generation 不匹配，响应被安全丢弃，绝不污染或覆写诊所 B 的表单。
  3. 诊所切换按钮在保存进行中（`busy`）保持禁用。

### P2-4：历史成功回执与当前配置隔离

- **核验结论：PASS**。
- **证据与实现细节**：
  1. 路由 `GET /operations/:idempotencyKey` 与 PUT 回放成功响应显式返回 `historical: true` 和 `currentProfile`。
  2. 前端组件对 `replayed || historical` 响应给出明确提示：“这是历史操作回执，不是当前配置”，表单严格绑定并展示 `currentProfile`，绝不拿旧操作的历史 profile 逆向覆写当前配置。

### P2-5：交付清单与格式门禁

- **核验结论：PASS**。
- **证据与实现细节**：
  1. `git diff --name-only ead19cd..6150043` 共有 22 个文件，与 `.agents/work-items/agent-outputs/ACI-0234.json` 中的 `changed_paths` 100% 完全吻合，已包含此前遗漏的 `docs/governance/NEXT-TASK-ROADMAP.md`。
  2. `prettier --check` 运行于本次改动的 Markdown 文件（包括 `docs/adr/ADR-036-CLINIC-MEDICAL-PROFILE.md`、`docs/05-INTEGRATION-CONTRACT.md`、`docs/10-AUDIT-SPEC.md`），全部通过。
  3. 改动涉及的 TypeScript/TSX 文件通过 Prettier 与 ESLint 检查。

---

## 二、独立七步法复核执行记录

1. **Git 拓扑与工作区审查**：
   - 基线：`99e5d8dffef298e594a1f29c42f3f6b38636cfef`
   - 被审代码 SHA：`69226503c95d5105af29221ea7431f531f8bad78`（Parent: `e00d0077d7b41ea81230d4f07b7d45e190615420`）
   - 治理 Tip SHA：`615004348b2d8b44850bb02fa237252b5f84e4e0`（Parent: `69226503c95d5105af29221ea7431f531f8bad78`）
   - `git diff --check ead19cd..6150043` 无多余空白、无冲突。
   - `changed_paths` 对账 22/22 匹配。
2. **切片依赖安装与定向自动化测试**：
   - 离线/冻结锁定安装通过：`pnpm v11.16.0`。
   - Integration 定向 11 个测试文件：**78 PASS / 1 skipped**（物理 PostgreSQL 交错 skipped）。
   - doctor-web 定向 5 个测试文件：**53 PASS**。
   - 事务测试 `encounter-note-repository.test.ts`：**20 PASS**。
3. **类型与代码风格检查**：
   - `corepack pnpm --filter @ai-clinic/integration exec tsc --noEmit`：PASS。
   - `corepack pnpm --filter @ai-clinic/doctor-web exec tsc --noEmit`：PASS。
   - TypeScript ESLint：PASS。
   - ADR-036 及接口规范 Markdown Prettier：PASS。
4. **治理四检（在治理 Tip SHA 6150043 运行）**：
   - `check-governance.mjs`：PASS（agents=13, schemas=5）。
   - `check-work-items.mjs`：PASS（CONTROLLED_WORK_ITEMS_AND_CI）。
   - `check-handoffs.mjs`：PASS（tasks=107）。
   - `check-sensitive-logs.mjs`（self-test + scan）：PASS。
5. **独立对抗性探针测试（在隔离临时副本运行后物理删除）**：
   - 后端探针 1：`OUTCOME_UNKNOWN` 锁阻断同诊所任意新 key、同/异 medicineType、其他管理员写入（409），审计与 profile 零落库：PASS。
   - 后端探针 2：原 key 载荷变更冲突返回 409 `IDEMPOTENCY_CONFLICT`，拒绝覆盖：PASS。
   - 后端探针 3：跨诊所隔离：诊所 A 发生未决写不影响诊所 B 的正常配置与读取：PASS。
   - 前端探针 1：切换诊所 A→B→A 恢复服务端锁定，展示原操作键，保存按钮禁用，提供只读核对：PASS。
   - 前端探针 2：历史回执重放不篡改当前配置，界面明确提示历史操作状态：PASS。
   - 探针运行完毕后已物理删除，临时工作树恢复 clean。
6. **真实证据天花板与限制定级**：
   - `TEST_DATABASE_URL` 未配置，物理 PostgreSQL 0052/0053/0054 真实迁移与多会话双首写并发交错仍为 **`UNVERIFIED`**。
   - 真实多浏览器多 Tab 走查与端到端集成未测。
   - TCM 规则包未正式会签，跨药种检查未授权。
   - **证据天花板严格为 `TESTED`，绝非 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`**。
7. **裁决签发与交接**：
   - 签发本次独立复核报告 `VR-023403`。
   - 维持 ACI-0234 为 `AWAITING_VALIDATION`（进入人类门禁）。

---

## 三、下一步明确动作

1. 待项目所有者（Human Owner）审查本复核报告（`VR-023403`）及候选分支 `candidate/clinic-phase4-wp41`。
2. 在项目所有者明确签发人类门禁审批（Human Gate Approval）前：
   - **严禁**将 `candidate/clinic-phase4-wp41` 合入 `main`；
   - **严禁**推送到远端 Git仓库；
   - **严禁**部署到生产环境；
   - **严禁**启动 WP-4.2。
3. 若人类所有者决定推进，需在独立具备物理 PostgreSQL 的环境中进行迁移验证与首写交错测试，补齐集成证据。
