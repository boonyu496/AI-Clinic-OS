# AI Clinic OS Handoff Protocol

AI Clinic OS 使用双层交接：`AI-HANDOFF.md` 记录跨项目的简短时间线；`.agents/work-items/handoffs/ACI-XXXX.md` 保存单个 Task 的当前事实状态。后者是跨 Agent 接手该 Task 的主要入口。

## 更新时机

接手前必须先读取该 Task 交接文件。开始实施后、进入阻塞状态、完成重要验证、请求人工决策、暂停以及交付时，执行者必须更新对应的 Task 交接文件；任务结束或暂停时，还必须向根目录 `AI-HANDOFF.md` 追加一条简短中文记录。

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
