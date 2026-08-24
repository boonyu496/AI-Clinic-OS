# Manus 本地只读独立复审协议

## 目的和职责分离

Manus 只作为 `manus.independent-review` 验证主体。实施 AI 不把自己的判断包装成独立验证；Manus 不写实现、不修复、不提交、不合入、不 push。项目所有者仍是最终验收主体。

Manus 可以执行只读 Git/文件检查、测试、build，以及创建和删除精确命名的临时 Docker 数据库资源。它不得修改仓库文件；报告应留在 Manus 任务产物中，随后由实施 AI 去敏摘录到受控证据。

这里的“只读”是严格仓库只读，不适用实施者轮末交接例外。Manus 审查期间，实施者也不得追加 `AI-HANDOFF.md` 或更新临时快照，直到 Manus 完成并取得审查后 Git 证明。

## 何时送审

送审前必须满足：

- 每个工作项的应用提交已固定；批次有明确提交顺序。
- 当前治理 HEAD 固定且包含 TaskRequest、WorkItem、AgentOutput 和已有证据。
- 实施者已运行相称门禁并自审。
- 工作树干净；分支、HEAD 和 status 已记录。
- Prompt 不含真实患者/员工数据、密码、token、密钥或 `.env` 内容。

若主工作区存在无关脏资产，不得为送审而 stash、清理或混合提交。使用已获授权的干净隔离 review worktree，并在 Prompt 中给出它的绝对路径；Manus 不得跨到主工作区。没有干净审查路径时先解决该门禁，不发送一个无法证明前后状态的候选。

最多把两个边界清楚的相邻工作项合并一次送审。要求 Manus 对每项分别结论，再给批次结论。

## 发送前的即时确认

把最终去敏 Prompt 展示或概述给项目所有者，并在实际点击发送前请求“确认发送”。旧消息中的一般授权不能替代这次外部发送确认。

唯一例外是项目所有者在当前连续交付任务中明确授予 `STANDING_MANUS_REVIEW_AUTHORIZATION`，并同时限定：绝对工作区、工作项/队列范围、只读审查角色、去敏要求、允许的临时合成测试资源、禁止远程写入和终止条件。模糊的“继续项目”不构成该授权。有效的持续授权下，同一范围内每批固定候选无需再次停下来请求“确认发送”，但必须在治理记录中引用该授权，并在以下任一情况停止：审查路径/Manus 项目不明确、窗口不唯一、Prompt 出现敏感内容、候选超出授权队列、需要真实数据/凭据、Manus 尝试写仓库或连续两轮仍出现同一阻断 finding。

确认后：

1. 使用可用的 Windows Computer Use/UI Automation 工具列出应用和窗口。
2. 按 Manus 应用标识和窗口标题选择唯一窗口；若零个或多个候选，停止，不猜坐标。
3. 激活窗口并读取当前可访问性树/截图，确认正确项目和账号环境。
4. 在正确 Manus 项目中新建任务，把完整 Prompt 一次性写入编辑器。
5. 发送前复核工作区路径、全部 commit SHA、只读边界、测试命令和期望输出均存在。
6. 调用明确的发送按钮。若没有可靠 UI 控制能力，停止并把 Prompt 交给用户手动发送；不得声称已发送。

Prompt 只发送一次。临时界面无响应时先读取任务状态，不重复点击或创建副本；只有证明确实未发送且仍有授权时才重试。批次复审把两个工作项放入同一个完整审查包，避免拆成重复会话，但每项结论保持独立。

不要通过 Windows UI 自动化操作终端窗口。让 Manus 在它自己的任务工具中运行命令；实现 AI 只监控和独立核对外部状态。

## Prompt 模板

```text
你是 manus.independent-review。请在本机工作区 <ABSOLUTE_WORKSPACE> 对以下固定候选执行严格本地只读独立复审：

- delivery/base: <BASE_SHA>
- <WORK_ITEM_1> application: <SHA>
- <OPTIONAL_FIXTURE_COMMIT>: <SHA>
- <WORK_ITEM_2> application/governance: <SHA>
- current governance HEAD: <SHA>

审查边界：
1. 禁止修改、创建或删除任何仓库文件；禁止 format --write、git add/commit/merge/rebase/checkout/push 和远程写操作。
2. 允许只读 Git/文件检查、测试和 build；数据库验证只可使用精确命名的临时 Docker PostgreSQL、回环端口和合成数据，结束后删除本轮资源。
3. 不读取或输出 .env、密钥、token、真实员工或患者数据。
4. 护士、管理员、AI 不能签署或确认临床记录；患者候选不能自动确认/合并；审计和 tenant/clinic 边界不得弱化。

必须核对：
- 审查前 branch、HEAD、git status；固定提交可达性和差异范围。
- 每项 TaskRequest、allowed_paths、实现、迁移、权限、tenant/clinic、审计、幂等、错误/降级和临床安全。
- corepack pnpm verify 与 git diff --check。
- <按工作项列出定向命令和预期 test file/test 数>。
- 如含数据库：PostgreSQL 16 空库执行全部迁移、同库第二次幂等复跑、migration ledger/关键约束、设置 TEST_DATABASE_URL 后的包级集成测试、清理结果。
- 如含 UI/A11Y：组件测试、build、键盘/焦点/错误/降级、对比度、320px/200% 证据；明确 synthetic 与真实 E2E 边界。
- 审查后 branch、HEAD、status、git diff 和 cached diff，证明只读。

最终用中文输出：
A. Findings：按 CRITICAL/HIGH/MEDIUM/LOW，附文件与行号、影响和可复现证据；无问题写“无阻断发现”。
B. <WORK_ITEM_1>：PASS 或 CHANGES_REQUIRED；证据等级和未验证边界。
C. <WORK_ITEM_2>：PASS 或 CHANGES_REQUIRED；证据等级和未验证边界。
D. 批次：PASS 或 CHANGES_REQUIRED。任一项不通过则批次不通过。
E. 实际命令、退出码、测试数量、迁移/ledger 和 Docker 清理结果。
F. 未验证项和剩余风险。
G. 审查前后 HEAD/status 对比及是否保持只读。

不要声称 E2E-VERIFIED 或 PRODUCTION-READY，除非有对应真实证据。
```

按候选实际情况删除不适用占位符，不要向 Manus 提供期望它“通过”的暗示。

## 监控方式

- Manus 运行期间每不超过约 60 秒读取一次任务状态，向用户提供简短阶段更新。
- 不因界面暂时不更新就重复发送任务。
- Manus 运行时不要修改仓库，否则审查前后 status 证明失效。
- 可在独立终端只读核对当前 HEAD/status、容器状态和日志，但不抢占 Manus 的工作。
- 只处理本轮明确命名的临时容器；不删除历史容器或卷。

## 命令或测试失败的归因

先区分三类：

1. `PRODUCT_FAILURE`：实现、迁移、测试或契约真实不满足。
2. `HARNESS_FAILURE`：shell quoting、环境变量尾随空格、端口、Docker 未启动、镜像不可用或命令写错。
3. `UNVERIFIED`：环境确实不可用，无法得到证据。

仅在原因明确、修正不改变候选代码时允许重跑 harness 命令。报告必须同时记录首次失败和有效重跑，不能把命令错误算产品失败，也不能隐去失败。连续盲目重试应停止。

数据库 URL 在 Windows `cmd` 中设置时，避免 `set NAME=value & command` 把分隔符前的空格写入值；使用无尾随空格的安全形式或分开的 PowerShell 进程环境。

## 收集最终结论

Manus 完成后：

1. 打开完整报告产物，读取正文而不只看聊天摘要。
2. 提取 findings、每项/批次结论、命令/退出码/数量、未验证边界和前后 Git 证明。
3. 独立复核本地 branch、HEAD、status、diff/cached diff 和临时容器清理。
4. 若 Manus 写入仓库，立即停止，列出精确变化并恢复前请求所有者；不得擅自覆盖。
5. `CHANGES_REQUIRED` 时不登记 owner acceptance。若实现任务仍获授权，可按 TDD 做报告范围内最小修复；若本轮只是审查，则只报告并等待授权。
6. `PASS` 时按 `governance-evidence.md` 保存去敏证据和每项 ValidationReport，再请求所有者验收。

普通模式下，报告用户时只给一个主动下一步：`CHANGES_REQUIRED` 推荐最小修复；`PASS` 推荐所有者验收。不要同时要求验收、合入和 push。连续交付模式且存在有效 Manus 持续授权时，`CHANGES_REQUIRED` 自动进入范围内最小 TDD 修复并重新送审，最多两个修复轮次；`PASS` 后才停止请求批次所有者验收。

Manus 结论是独立复核输入，不是不可质疑的真理。实施 AI 必须检查报告是否引用了固定 SHA、是否真实运行命令、是否夸大 synthetic 证据、是否保持只读。
