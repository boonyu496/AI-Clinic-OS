# 受控工作项执行流程

## 1. 先判定请求和权限

把请求归入以下一种：

- `READ_ONLY_REVIEW`：只检查、诊断、对账或报告；不得修改应用代码或受控工件。轮末强制交接是唯一治理写入例外，状态写作 `APPLICATION_READ_ONLY_WITH_HANDOFF_WRITE`。
- `IMPLEMENT_OR_FIX`：在明确工作项和允许路径内修改并验证。
- `VALIDATE`：由不同验证主体复跑固定候选；不得顺手修复。
- `ACCEPT`：仅登记项目所有者验收。
- `MERGE_LOCAL`：仅在明确授权后本地合入 delivery。
- `PUSH_REMOTE`：必须有单独明确授权。

若最新消息改变了任务，以最新明确意图为准；若只是补充，则合并处理。不能从“继续项目”推断 push、发布、真实数据访问或高风险业务政策。

用户明确授予 `CONTINUOUS_LOCAL_DELIVERY` 时，按 `continuous-delivery.md` 连续选择下一项、实现、验证和固定候选。不要在每个普通技术选择或定向测试后暂停；只有该参考定义的硬人类门禁才停止。

## 2. 建立当前真值

按顺序执行并记录：

```powershell
git branch --show-current
git rev-parse HEAD
git status --porcelain=v1 -uall
git remote -v
```

然后：

1. 读最新长期交接与临时快照。
2. 查看目标工作项、依赖、允许路径、人类门禁和当前受控工件。
3. 用 `git log --all`、`git branch --all`、`rg --files` 和按编号搜索核对是否已有候选，不从文件名或旧报告猜测完成状态。
4. 若发现脏工作树，区分：本工作项资产、用户其他在途资产、未知资产。只触碰第一类；重叠无法安全处理时停止询问。
5. 固定起始 SHA、目标 delivery 基线和当前候选栈。

在写代码、创建工件或运行可能产生仓库文件的命令前，输出启动证据清单。必须明确证明根 `AGENTS.md` 已完整读取；读取 `.clinerules` 不能替代这项证据。若工具输出或上下文不足以证明，先补读，不凭记忆声称完成。

状态判断必须遵循证据：

```text
REGISTERED
  -> AUTHORIZED
  -> IMPLEMENTING
  -> IMPLEMENTED_CANDIDATE
  -> AWAITING_VALIDATION
  -> VALIDATED_CANDIDATE
  -> ACCEPTED
  -> DONE_LOCAL_DELIVERY
```

`CHANGES_REQUIRED` 回到 `IMPLEMENTING`；`BLOCKED` 必须说明缺失的人类决策或外部条件。无受控工件、提交和测试证据时最多是 `PARTIAL` 或 `NOT_IMPLEMENTED`。

## 3. 编码前形成一页设计约束

不要先写 JSX、路由或 SQL。先形成简短、可审查的设计约束：

- 目标用户和每天解决的具体问题。
- 系统真值源和唯一写 owner。
- actor、角色、资格、tenant/clinic/patient/resource scope。
- 允许状态、禁止状态、显式状态转换和人工门禁。
- API 输入/输出、稳定错误 envelope、降级行为。
- audit event、correlation ID、幂等键和并发策略。
- 迁移、历史行、约束、回滚/纠正迁移方案。
- 正向与负向测试矩阵。
- 非目标、允许路径和完成证据。

设计深度和领域检查见 `clinical-engineering.md`。这份约束用于暴露假设，不要求输出模型的私有思维过程。

## 4. 建立受控工项

读取 `.agents/work-items/README.md`、`.agents/templates/`、`.agents/schemas/` 和最近相似工项。创建或更新：

- TaskRequest：范围、目标、非目标、允许路径、禁止动作、验收、safe default、审批计划。
- WorkItem：状态、风险、依赖、实施/验证/审批主体及受控引用。
- 高/关键风险 Approval/GateRecord：必须在实现前取得。

项目级代码任务用 `PROJECT + GLOBAL/GLOBAL`，但这不授权访问真实业务数据。真实 tenant/clinic 数据任务必须有可验证 scope proof。

## 5. 分支与提交纪律

- 从已确认的干净基线创建 `<work_item_id>-<slug>` 分支。
- 不混入无关重构、批量格式化、依赖升级或另一个工作项。
- 每项一个最小应用提交；治理/证据可独立提交；跨项测试设施修复独立提交。
- 脏工作树中禁止使用 `git add .`、`git add -A` 或目录级宽泛暂存。只按 TaskRequest 的允许文件逐个暂存，再用 `git diff --cached --name-only` 和 `git diff --cached --check` 证明提交边界；`AI-HANDOFF.md`、Skill 和其他工项不得意外进入应用提交。
- 不使用 `reset --hard`、`clean`、`checkout --` 覆盖或其他破坏性操作。
- 不改写已共享迁移；新增迁移编号递增。
- 提交前再次检查 `git diff --stat`、`git diff --name-only` 和 `git diff --check`，确认路径与 TaskRequest 一致。

## 6. TDD 执行环

对每个可观察行为运行小循环：

1. `RED`：新增最小失败测试，证明缺失行为；记录失败原因，而不只记录退出码。
2. `GREEN`：实施满足该行为的最小代码。
3. `NEGATIVE`：补跨 tenant/clinic、无权限、停用成员、资格缺失、重复请求、同键异载荷、审计失败和依赖不可用等相称负向测试。
4. `REFACTOR`：只有在能减少重复或加深模块接口时才做；禁止顺手重写。
5. 运行定向测试；一个行为稳定后再进入下一个。

失败测试不能通过删除、跳过、降低断言或把真实边界换成 mock 来“修复”。测试本身错误时，明确区分 harness/命令问题和产品问题，并保留透明记录。

为降低 token 与重复执行成本，维护一份本轮事实账本：固定基线、允许路径、已证明行为、失败证据、命令结果、未验证项和下一门禁。后续更新只报告变化，不反复粘贴完整计划、历史日志或测试输出。定向 RED/GREEN 阶段不重复全仓 `verify`；候选固定时运行一次适用全量验证。Manus 发送前若应用提交未变化，只复核 SHA/status 和治理增量，不由实施者重复同一全量门禁；由 Manus 独立复跑。合并树再运行一次相称门禁。

## 7. 风险相称验证

Windows 环境统一使用 `corepack pnpm ...`。普通 shell 命令分开执行或使用适配当前 shell 的分隔方式，避免环境变量尾随空格。

最低门禁：

| 变化              | 必须验证                                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| 仅 Markdown       | `corepack pnpm format:check`、`git diff --check`                                                |
| `.agents/**` 治理 | 上述 + 三个 `validate:*`                                                                        |
| 应用代码          | format、lint、typecheck、相关包 test、`git diff --check`                                        |
| 迁移/数据库仓储   | 上述 + 隔离真实 PostgreSQL，从空库迁移、二次幂等复跑、ledger/结构检查、数据库集成测试           |
| UI/A11Y           | 组件测试、键盘/焦点/错误/降级、对比度、窄屏和 200% 缩放；真实浏览器证据需标明 synthetic 或 real |
| 发布候选          | `corepack pnpm verify` + 适用真实集成/E2E/恢复门禁                                              |

真实 PostgreSQL 验证要使用精确命名的临时容器/数据库，绑定回环地址，使用合成数据，结束后只删除本轮明确创建的资源，并验证清理结果。

不要用一个全局串行开关掩盖共享 fixture 竞争。优先让只有共享数据库的测试组串行，普通测试仍保持并行，以保留竞争覆盖。

## 8. 固定候选并自审

在独立验证前：

1. 运行适用全量门禁并记录命令、退出码、文件数、测试数和跳过数。
2. 逐项复查权限、tenant/clinic、审计、临床安全、错误、幂等、迁移、敏感日志和依赖降级。
3. 生成/更新 AgentOutput 和工作项 handoff，重算受控引用哈希。
4. 形成固定的 application commit、可能的 fixture commit 和 governance HEAD。
5. 确保 Manus 接收的是干净工作树，再交付审查。若当前工作区含无关未提交资产，不得 stash、删除或顺手提交；优先请求所有者先独立处理，或在获得相称授权后从固定治理 HEAD 创建明确路径的隔离 review worktree。把实际审查路径写入 Prompt。Manus 审查期间实现者不得修改该 review worktree 或其候选。

## 9. 复审、修复、验收和合入

- Manus 复审过程见 `manus-independent-review.md`。
- `CHANGES_REQUIRED`：只修复报告中的可复现问题；新增回归测试，重新跑相称门禁，固定新提交，再做第二轮只读复审。
- `PASS`：保存原始结论的去敏证据，生成每项 ValidationReport，状态改为 `VALIDATED_CANDIDATE`。
- 请求项目所有者明确验收；不能由实施 AI 或 Manus 代替。
- 验收后才登记 owner acceptance；本地 merge 和远程 push 仍分别等待明确授权。
- 本地 merge 后在合并树复跑相称门禁，记录 merge SHA 和父提交；远程仍保持不变，除非另获 push 授权。

## 10. 每轮结束

无论完成、暂停、只读检查还是文档修改：

1. 在 `AI-HANDOFF.md` 末尾追加中文记录，不覆盖历史。
2. 用中文覆盖 `C:\Temp\ai-clinic-os-handoff.md`。
3. 交接包含状态、目标、结果、变更文件、实际检查、数据/权限/审计/临床安全影响、风险、下一步和建议 Skill。
4. 运行与变更相称的格式/治理检查。
5. 最终报告如实说明当前 `git status`；交接本身造成的修改也要说明。
6. 最终报告只推荐一个下一步。其选择顺序通常为：关闭当前阻断发现 → 固定并验证候选 → Manus → 所有者验收 → 本地合入 → 远程 push。后面的动作列为未授权/后置，不让用户同时裁决多个阶段。

若先前交接存在事实性措辞错误，不覆盖或改写历史；追加一条关联纠正记录，并在临时快照使用最新准确表述。
