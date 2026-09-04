# 执行协议（每次会话强制）

本文件是根目录 `AGENTS.md` 宪法的操作层补充。冲突时以 `AGENTS.md` 和适用法律/患者安全为准。

## 会话开始（MUST，按顺序）

0. **领取在岗锁**：读根目录 `AI-ONDUTY.md`。状态 `FREE`（或已按总纲第 2.1 节接管过期锁）才能修改代码；`ACTIVE` 且非本身份时只做只读分析或停止。上岗后在锁文件填写统一身份、当前主线任务、允许路径、起始 SHA，状态改 `ACTIVE`。协作总纲见 `docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md`。
1. 读根目录 `AI-HANDOFF.md` 最后一条交接记录；若 `C:\Temp\ai-clinic-os-handoff.md` 存在，用它核对最新快照。
2. 核对当前 Git 状态：`git branch --show-current`、`git rev-parse HEAD`、`git status --porcelain=v1 -uall` 的规模。当前已知基线：分支 `delivery/p0-doctor-workspace`，HEAD `95ea59619b28`，约 19 个已跟踪修改 + 约 164 个未跟踪条目。
3. 确认用户任务对应交付计划 `AI-CLINIC-OS-CLINIC-DELIVERY-PLAN-12-16-WEEKS.md` 中的哪个工作包/子工作项；对不上时先向用户确认，不要自行发明范围。

## 当前门禁状态（截至最后交接）

- **`DLV-00` 尚未关闭**：在干净可复现交付基线建立之前，不得开始 `IAM-01`、`CLIN-01`、`RX-01`、`DISP-01`、`OPS-01` 等实现类工作。
- 允许的工作类型：DLV-00 对账表、文档基线裁决材料、脏工作树逐文件归属分类、只读分析、文档修订。
- 用户明确指示跳过门禁时，在回复中显式记录该决定及风险，但仍不得违反 `AGENTS.md` 的 NON-NEGOTIABLE 规则。

## 子工作项纪律（来自计划第 10 节）

- 只实施**一个**子工作项：2–5 个工作日粒度、单一垂直结果、最多跨一个高风险状态机和两个远程 seam。
- 实施前固定起始 SHA 并声明允许修改的路径；不把无关重构、格式化、重命名混入同一变更。
- 不从计划或旧报告推断"已实现"；状态只能是 `NOT_IMPLEMENTED` / `PARTIAL` / 有证据的更高等级。旧 WP-MVP/Stage 报告只能作为输入，不能替代当前 SHA 的测试证据。
- 只读基础（如 drug-catalog、inventory-status、billing 现有 route）不得被"顺手扩展"为处方/发药/收费写侧。

## 必须停止而不是猜测的情形

- 患者自动匹配/合并决策；
- 医生或护士资格不明；
- 药品/安全规则数据许可不明；
- 语音数据处理地或保留授权不明；
- 库存扣减与临床发药结果可能不一致；
- 审计写入不可用；
- 任何要求 AI 自动签署/开方/发药的要求；
- 真实数据迁移或正式上线未获人类签字。

遇到上述情形：停止，用 `ask_followup_question` 向用户提出，或在结果中明确标记为阻塞项。

## 会话结束（MUST）

1. 追加中文交接记录到 `AI-HANDOFF.md` 末尾（不覆盖、不删除已有记录），**开头标注执行 AI 身份（`工具@主机`）**，包含：更新时间与状态、任务目标、完成结果、变更文件、实际执行的检查及结果、数据归属/权限/审计/临床安全影响、阻塞或剩余风险、下一步明确动作、建议技能。
2. 用中文覆盖 `C:\Temp\ai-clinic-os-handoff.md` 最新快照。
3. 如实标注证据等级（`IMPLEMENTED` / `TESTED` / `INTEGRATION-VERIFIED` / `E2E-VERIFIED` / `PRODUCTION-READY`），没有证据不得声称。
4. **释放在岗锁**：把 `AI-ONDUTY.md` 状态改回 `FREE`，填写结果指针、剩余风险、下一步与下一个可领取任务；中/高风险改动置对应 Task 为 `AWAITING_REVIEW` 并指定由其他 AI 复审。
