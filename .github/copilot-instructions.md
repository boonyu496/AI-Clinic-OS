# GitHub Copilot 指令（AI Clinic OS）

本文件只是 VS Code Copilot 的入口指针，不重复定义规则。规则的权威来源如下，**开工前按顺序读取**：

1. **宪法**：根目录 [`AGENTS.md`](../AGENTS.md)（NON-NEGOTIABLE 规则、数据归属、临床安全、审计）。
2. **多 AI 轮流开发总纲**：[`docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md`](../docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md)。
3. **在岗锁**：根目录 [`AI-ONDUTY.md`](../AI-ONDUTY.md)。

## 本工具的统一身份

在在岗锁、交接记录、提交信息中，本工具一律标识为 **`copilot@host`**。

## 每次会话必做（与总纲一致）

- **上岗**：读 `AI-ONDUTY.md`。状态 `FREE` 才开工；`ACTIVE` 且非本身份则只做只读分析或停止。上岗后在锁文件填写身份、主线任务、允许路径、起始 SHA，状态改 `ACTIVE`。
- **对齐主线**：任务须映射到交付计划工作包；一次只做一个子工作项；不自行发明范围（唯一真相链见总纲第 3 节）。
- **验证**：按 [`.clinerules/02-environment-and-commands.md`](../.clinerules/02-environment-and-commands.md) 的"验证命令映射"选择相称检查；一律用 `corepack pnpm ...`。
- **评审分级**：中/高风险改动离岗时置 `AWAITING_REVIEW`，交由**其他 AI** 独立复审；实施者不做自己候选的最终验收（详见总纲第 5 节）。
- **离岗**：追加 `AI-HANDOFF.md`（含 `copilot@host` 身份，只追加不覆盖）；更新 Task 交接；把 `AI-ONDUTY.md` 状态改回 `FREE`。

## 红线（详见 AGENTS.md 与 `.clinerules/03-safety-red-lines.md`）

- AI 输出永远是草稿/建议，不得静默转为已确认临床记录；L5 正式医疗动作永久禁止自动化。
- 临床事实唯一源 = Medplum/FHIR；经营事实唯一源 = ERPNext/Marley；跨系统只经 `services/integration`。
- 所有业务数据带 `tenant_id` + `clinic_id`，服务端强制。
- 共享工作树下禁止破坏性 Git/文件操作；不提交密钥或真实患者数据；不删除/改写已存在的迁移。
