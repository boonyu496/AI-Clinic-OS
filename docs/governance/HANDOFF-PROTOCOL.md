# AI Clinic OS Handoff Protocol

AI Clinic OS 使用三层交接：根目录 `AI-ONDUTY.md` 记录“当前唯一在岗 AI 与主线任务”（在岗锁，可覆盖）；`AI-HANDOFF.md` 记录跨项目的简短时间线（只追加）；`.agents/work-items/handoffs/ACI-XXXX.md` 保存单个 Task 的当前事实状态。三者分工与在岗锁规则见 [`MULTI-AI-COLLABORATION-PROTOCOL.md`](./MULTI-AI-COLLABORATION-PROTOCOL.md)。Task 交接文件是跨 Agent 接手该 Task 的主要入口。

## 执行 AI 身份（MUST）

由于多个 AI 工具轮流开发，每条交接记录（`AI-HANDOFF.md` 条目与 Task 交接更新）MUST 在开头标注执行者的统一身份 `工具@主机`（`copilot@host`、`codex@host`、`codex@vm`、`antigravity@host`、`cline@host`、`cursor@host`），以便识别改动来源与责任主体。

## 更新时机

接手前必须先读取该 Task 交接文件。开始实施后、进入阻塞状态、完成重要验证、请求人工决策、暂停以及交付时，执行者必须在本任务的 clean worktree 更新对应 Task 交接；任务结束或暂停时，还必须追加 `AI-HANDOFF.md`。任务候选提交完成后，再将同一摘要写入共享根控制账本并提交，使共享根恢复 `FREE + clean`。禁止把 Task 治理资产作为未跟踪文件留在共享根。

## 真实性规则

交接记录只陈述有文件、命令输出、测试结果、Review 或人工批准支持的事实。计划、推测、模拟结果和未通过检查必须明确标记为未完成，不能提升为已实现、已测试、已发布或安全。

## 接手顺序

接手 Agent 必须按顺序阅读：Project 宪章、Task 工单、该 Task 交接文件、相关证据、当前代码差异和依赖 Task。交接文件与仓库事实冲突时，以代码、受控工单和可复验的证据为准，并修正交接记录。

## 状态含义

- DRAFT：尚未准备实施。
- READY_FOR_IMPLEMENTATION：范围和依赖已满足，可开始。
- IN_PROGRESS：正在实施。
- BLOCKED：等待明确的外部、业务或临床决定。
- AWAITING_VALIDATION：实现已完成，尚待验证。
- AWAITING_REVIEW：验证证据已收集，等待 Review 或临床门。
- READY_FOR_MERGE：门禁通过，可进入合并流程。
- DONE：已按工单完成并保留证据；不等同于生产发布。
- REJECTED：不应继续实施或已被否决。
