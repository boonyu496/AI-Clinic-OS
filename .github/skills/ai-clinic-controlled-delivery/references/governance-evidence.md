# 治理、证据、验收与交接

## 受控证据链

按仓库现有模板和相似工项维护，不自行发明替代格式：

```text
.agents/work-items/task-requests/<ACI-ID>.json
.agents/work-items/<ACI-ID>.json
.agents/work-items/approvals/<ACI-ID>-*.json
.agents/work-items/agent-outputs/<ACI-ID>.json
.agents/work-items/evidence/<ACI-ID>-*.md
.agents/work-items/validation-reports/<ACI-ID>-candidate-validation.json
.agents/work-items/handoffs/<ACI-ID>.md
.agents/work-items/handoffs/HANDOFF-INDEX.md
AI-HANDOFF.md
```

创建前先读取 `.agents/work-items/README.md`、`.agents/templates/`、`.agents/schemas/` 和最近一个风险/类型相似的已验收工项。

## 主体分离

- implementation principal：实际写实现的 AI，例如 `codex.primary` 或当前批准主体。
- validation principal：`manus.independent-review`，不得与实施者相同。
- approval principal：`project_owner@ai-clinic-os`，高/关键风险不得与前两者相同。

当前主体分离是建设期治理证据，不得声称已有生产 Agent runtime 强制。

## 状态更新

- 编码开始：`AUTHORIZED/IMPLEMENTING`。
- 代码和本地测试完成：`IMPLEMENTED_CANDIDATE`。
- 固定候选等待 Manus：`AWAITING_VALIDATION`。
- Manus PASS 且 validation report 登记：`VALIDATED_CANDIDATE`。
- 所有者明确验收：`ACCEPTED`。
- 获单独 merge 授权并完成合并树验证：`DONE` 或仓库当前约定的 delivery 完成状态。
- Manus 有发现：保持/回到 `CHANGES_REQUIRED`，不要伪装成 conditional acceptance。

## 哈希纪律

- 所有受控引用使用最终格式化后的精确文件 SHA-256。
- 先完成内容与 Prettier，再计算 hash；任何被引用文件改变后，按依赖顺序重算下游引用。
- self-integrity 字段遵循仓库当前相似工件的约定；不要凭记忆创造算法。
- 计算后同时验证：文件存在、引用 URI 正确、SHA-256 与实际文件一致、WorkItem/AgentOutput/ValidationReport 的互相引用闭合。
- 最后运行三个治理 validator；validator PASS 只证明结构门禁，不代替人工检查真实 hash 语义和证据真实性。

## ValidationReport 内容

每个工作项独立一份，至少包含：

- 固定 application commit 与 governance HEAD；
- 实施、验证、审批主体；
- validation mode；
- Manus 实际运行的每条命令、状态和证据引用；
- 覆盖的权限、scope、状态、迁移、幂等、审计和安全点；
- 未验证项；
- `PASS` 或 `CHANGES_REQUIRED`，不得把批次总评代替单项结论；
- 完整证据文件与代码/测试/审批引用。

Manus 报告中的首次 harness 失败和修正后有效运行都要透明记录。不要只摘“通过”句子。

## 所有者验收

只有收到明确文本（例如“确认验收 ACI-XXXX”）后才创建 owner-acceptance 记录。记录必须：

- 引用固定提交和 PASS ValidationReport；
- 保留所有未验证边界和证据等级；
- 明确护士/AI 不能签署或确认；
- 明确验收不授权 merge/push，除非同一消息明确分别授权。

如果一次消息验收两个工作项，仍创建两个独立验收记录，并按依赖顺序处理。

## 合入与 push

- 本地 merge：需要明确授权，使用非破坏性 merge，记录 delivery 合入前 SHA、候选 SHA、merge SHA 和父提交；合并树复跑相称门禁。
- 远程 push：单独确认远程、分支和提交范围；发送前再次检查无密钥/真实数据和工作树状态。
- 禁止把 owner acceptance、local merge 和 remote push 合并成一个默认动作。

## 中文长期交接模板

每轮末尾追加：

```markdown
## <时间>｜<工作项和事实性标题>

- **状态**：<状态、分支、固定 SHA、是否合入/推送、证据等级>
- **任务目标**：<本轮授权目标>
- **完成结果**：<实际结果；失败/未完成也如实写>
- **变更文件**：<主要文件或提交引用>
- **实际检查及结果**：<命令、EXIT、测试/跳过数、真实边界>
- **数据归属/权限/审计/临床安全影响**：<变化或明确无变化>
- **阻塞或剩余风险**：<人类门禁、未验证项、外部依赖>
- **下一步明确动作**：<唯一、可执行的下一步>
- **建议技能**：<下一轮适用 Skill>
```

长期 `AI-HANDOFF.md` 只追加；临时快照可覆盖。禁止在交接中记录凭据、token、真实患者或员工身份信息。

若本轮是只读审查，交接中的“变更文件”仍必须列出 `AI-HANDOFF.md` 和临时快照，并使用 `APPLICATION_READ_ONLY_WITH_HANDOFF_WRITE`。只有 Manus 外部复审本身可称严格仓库只读；其运行期间实施者也暂停交接写入，待前后状态证明完成后再登记。

## 最终报告检查

交付给用户前确认：

- 结论位于开头，且与 WorkItem/ValidationReport 一致。
- 清楚区分代码实现、测试、真实集成、E2E、生产。
- 报告实际命令和失败，不写笼统“全部通过”。
- 说明未运行项及原因。
- 说明数据归属、权限、审计和临床安全影响。
- 说明当前 branch、HEAD、status、是否提交/合入/push。
- 若需要人类决策，只提出最关键的下一步，不一次抛出多个模糊问题。
- “下一步明确动作”只能有一个主动推荐；其余动作以“后置/未授权”列示。标题称“唯一”时不得列出 `(a)/(b)/(c)` 并列选择。
- 明确记录根 `AGENTS.md` 的读取证据；`.clinerules`、旧交接或模型记忆均不能替代。
- 做语言一致性检查：写了交接就不能声称“未修改任何文件”；Manus `PASS` 不能与 WorkItem `CHANGES_REQUIRED` 并存；测试未运行不能写“全绿”。
