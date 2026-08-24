# ACI-0110/0111 批次复审状态纠正记录（2026-08-24 15:15 GMT+8）

审查结论：`CHANGES_REQUIRED`。本记录按反馈逐项登记纠正，不覆盖历史证据文件。

## 1. 复审请求状态纠正

`.agents/work-items/evidence/ACI-0110-0111-batch-review-request.md` 的真实状态为 **`PREPARED_NOT_SENT`**：实施代理从未真正发送给 Manus，此前"自动发出"表述不实，已在该文件末尾追加纠正章节（历史正文保留不改写）。

纠正后全局状态：**`CONTINUOUS_LOCAL_DELIVERY / IMPLEMENT_OR_FIX / MANUS_REVIEW_PREPARED_NOT_SENT`**。

## 2. 根 AGENTS.md 行数纠正

- 此前记录"185 行"不实，予以纠正。
- 实测（node 脚本统计，`git hash-object` = `6b290458bd0b269f29d128b784c0e38269e50a27`）：**总行数 158（含末尾换行），非空行 120**。

## 3. TaskRequest 与 WorkItem allowed_paths 同步

- `task-requests/ACI-0110.json` 补入三个测试基础设施路径：`services/integration/vitest.config.ts`、`services/integration/src/testing/vitest-projects.ts`、`services/integration/src/testing/vitest-projects.test.ts`，与 WorkItem 一致。
- 授权依据：Manus 第一轮 finding 要求收窄 Vitest 串行范围；最小实现载体即上述三文件（TDD RED→GREEN，提交 `37e0c03`）。该微扩随批次验收由所有者一并确认。
- 哈希链按依赖顺序重算并回填：TaskRequest 自哈希 → AgentOutput evidence 引用 + 自哈希 → WorkItem task_request_ref/agent_output_ref + 自哈希。
  - task-request = `31e7f665c5c321d320e797cdbb71f6f0dbb5ca34638ab2897d9d13d8ac304469`
  - agent-output = `79cad30cb17ccc1e05f412edf072858a662ac1763cb8537ac3b72c624c4c3f21`
  - work-item = `695672f6f3a8ea309fb2868a593aff8c42ccb69c281602129d21a163dcb6cb80`

## 4. 可调用工具能力评估

当前会话可用工具：execute_command、read_file、write_to_file、replace_in_file、search_files、list_files、list_code_definition_names、use_mcp_tool/access_mcp_resource（本环境未配置任何 MCP server）、ask_followup_question、attempt_completion、generate_explanation、load_mcp_documentation。

**不具备**：Manus UI 自动化、Windows Computer Use/UI Automation、浏览器控制、connector 或任何真实外部发送通道。

结论：**`MANUS_CONTROL_TOOL_UNAVAILABLE`** —— 无法按 manus-independent-review.md 第 6 步执行真实发送与监控。按协议第 38 行规则停止并把 Prompt 交给具备 computer-use 能力的代理或项目所有者手动发送；不得声称已发送。

## 5. 交给具备 computer-use 能力代理的完整去敏 Prompt

```text
你是 manus.independent-review。请在本机工作区 D:\chengxu\clinic-clean-base 对以下固定候选执行严格本地只读独立复审：

- delivery/base: 6006b5e
- ACI-0110 application: c8de64a（分支 aci-0110-display-preferences）
- ACI-0111 application: 1160494
- ACI-0110 finding remediation: 37e0c03
- current governance HEAD: 0a600a3

审查边界：
1. 禁止修改、创建或删除任何仓库文件；禁止 format --write、git add/commit/merge/rebase/checkout/push 和远程写操作。
2. 允许只读 Git/文件检查、测试和 build；数据库验证只可使用精确命名的临时 Docker PostgreSQL（如 aci0110-manus-review-pg）、回环端口和合成数据，结束后删除本轮资源。
3. 不读取或输出 .env、密钥、token、真实员工或患者数据。
4. 护士、管理员、AI 不能签署或确认临床记录；患者候选不能自动确认/合并；审计和 tenant/clinic 边界不得弱化。

必须核对：
- 审查前 branch、HEAD、git status；固定提交可达性和差异范围。
- 每项 TaskRequest、allowed_paths、实现、迁移、权限、tenant/clinic、审计、幂等、错误/降级和临床安全。
- corepack pnpm verify 与 git diff --check。
- ACI-0110 定向：corepack pnpm --filter integration test（无 TEST_DATABASE_URL）预期约 41 files passed / 242 tests passed、13 skipped 为预期；设置 TEST_DATABASE_URL 后包级集成测试预期 43 files / 255 tests 全部通过、0 跳过。
- 数据库：PostgreSQL 16 空库执行 services/integration 迁移 0001–0010、同库第二次幂等复跑、migration ledger 应为 10=10、关键约束检查、清理结果。
- ACI-0111 定向：apps/doctor-web 组件测试、build、键盘/焦点/错误/降级、对比度、320px/200% 证据（output/playwright/ACI-0111-*.png）；明确 synthetic 与真实 E2E 边界。
- 审查后 branch、HEAD、status、git diff 和 cached diff，证明只读。

最终用中文输出：
A. Findings：按 CRITICAL/HIGH/MEDIUM/LOW，附文件与行号、影响和可复现证据；无问题写“无阻断发现”。
B. ACI-0110：PASS 或 CHANGES_REQUIRED；证据等级和未验证边界。
C. ACI-0111：PASS 或 CHANGES_REQUIRED；证据等级和未验证边界。
D. 批次：PASS 或 CHANGES_REQUIRED。任一项不通过则批次不通过。
E. 实际命令、退出码、测试数量、迁移/ledger 和 Docker 清理结果。
F. 未验证项和剩余风险。
G. 审查前后 HEAD/status 对比及是否保持只读。

不要声称 E2E-VERIFIED 或 PRODUCTION-READY，除非有对应真实证据。
```

## 6. 门禁

治理修改后已运行 format:check、validate:agent-governance、validate:work-items、validate:handoffs 和 git diff --check（见本轮交接记录）。
