# 双 AI 交替执行与交叉审查协议（Dual-AI Alternating Execution Protocol）

版本：DRAFT v1.0（2026-08-23）。本协议是 .clinerules/01-execution-protocol.md 与 AGENTS.md 的操作层补充；冲突时以后者为准。任何一条被任务要求违反时：停止并请求项目所有者裁决。

## 1. 目标

让两个 AI（下称「执行方」与「审查方」，当前为 Manus 与 ox-alpha/Cline）在同一交付计划上轮流承担实现与审查职责，实现：

- 互相监督：任何进入交付分支的代码都经过**另一个** AI 的独立审查；
- 准确交付：以仓库既有治理工件（TaskRequest / AgentOutput / ValidationReport / AI-HANDOFF）为唯一事实源，杜绝口头交接与状态虚报；
- 人类主权：项目所有者是唯一门禁签字人与合并批准人，两个 AI 都不得代行。

## 2. 角色与轮换

| 角色               | 职责                                                                               | 禁止                                                                |
| ------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 执行方 AI          | 按 TaskRequest 在独立分支实现一个子工作项；自测全绿；追加交接记录                  | 直接推送 delivery 分支；自行宣告 IMPLEMENTED 以上等级；越出允许路径 |
| 审查方 AI          | 对执行分支做独立 diff 审查；复跑全部质量检查；产出 ValidationReport；通过/退回结论 | 直接修改执行分支代码；代替执行方补实现；跳过复跑检查仅凭描述放行    |
| 项目所有者（人类） | 门禁签字、合并批准、争议裁决、红线豁免（如有）                                     | ——                                                                  |

轮换规则：

1. 以**子工作项**为轮换单位：一个子项的完整周期 = 领取 → 实现 → 交叉审查 → 修复循环 → 所有者批准合入。
2. 相邻两个子项建议交换角色（A 执行/B 审查 → B 执行/A 审查），但**同一子项内角色不得互换**——任何人不得审查自己的实现。
3. 每次会话开始时，双方都必须先读 AI-HANDOFF.md 最后一条记录与 C:\Temp\ai-clinic-os-handoff.md 快照核对现场，防止基于过期状态行动。
4. 分支写权独占：同一时间一个分支只登记一个持有者（写入 TaskRequest 或交接记录）；另一方对该分支只读。

## 3. 工件流（全部落库、全部可校验）

`队列条目(DLV00-SUB-WORK-ITEM-QUEUE.md)
  └─> T1 执行交接提示词 ──> 执行方：TaskRequest JSON(schema 校验) + 独立分支实现 + 全量检查
        └─> T2 审查交接提示词 ──> 审查方：独立 diff 审查 + 复跑检查 + ValidationReport JSON(schema 校验)
              ├─ 通过 ──> 项目所有者批准 ──> 按分支保护合入 delivery 分支
              └─> 退回单(ValidationReport 记 REJECTED/CHANGES_REQUIRED) ──> 回到执行方修复 ──> 再次 T2
每次会话结束：AI-HANDOFF.md 追加 + C:\Temp 快照覆盖（双方同样义务）`

证据等级纪律对双方同等适用：IMPLEMENTED / TESTED / INTEGRATION-VERIFIED / E2E-VERIFIED / PRODUCTION-READY 只能由实际执行的检查输出支撑；没有证据不得声称，审查方有权降级任何虚报等级。

## 4. 交接提示词模板

### T0 会话交接提示词（完成方 → 接手方，每轮必发）

完成任务的一方在结束会话时，必须向另一方发出一份完整交接提示词，内容固定包含四段：

`【双AI交接 · 会话提示词】<日期> 由 <完成方> 发给 <接手方>
一、现场核对（接手方先做）：读 AI-HANDOFF.md 最后一条记录；用 C:\Temp\ai-clinic-os-handoff.md 核对快照；确认工作区与远程。
二、本轮已完成：<逐项列出，含分支/SHA/工件路径/自测结果/证据等级>
三、接下来需要你完成的任务：<按序列出，含验收标准与工件要求>
四、禁止事项：<不直推 delivery 分支 / 不越允许路径 / 不虚报等级 / 遇红线停止询问所有者>`

铁律：第二段只陈述有证据的事实；第三段必须可直接执行（含具体路径与检查命令）；全文只引用路径与 SHA。

### T1 执行方 → 审查方（请求审查）

`
【交叉审查请求】

- 子项：<ACI-XXXX> <名称>
- 执行分支：<branch> @ <full-sha>（GitHub 远程已同步）
- TaskRequest：repo://.agents/work-items/task-requests/<ACI-XXXX>.json
- 变更范围：<文件列表或 git range>
- 自测结果：<format/lint/typecheck/test 各自 EXIT 码>
- 声称等级：<IMPLEMENTED/TESTED/...> 及依据
- 已知限制/未做部分：<如实列出>
- 请你执行：按 TaskRequest 验收标准逐条核对 diff；复跑四项检查；重点核查
  <列出高风险点，如权限/审计/fail-closed/租户作用域>；
- 禁止：直接修改我的分支；若需修改请出退回单。
  `

### T2 审查方 → 执行方（审查结论）

`
【审查结论】<APPROVED / CHANGES_REQUIRED / REJECTED>

- 复核对象：<branch> @ <full-sha>
- 验收标准逐条结果：<每条 PASS/FAIL/NOT_EVIDENCED>
- 复跑检查：<各项 EXIT 码>
- 发现问题：<编号列表，每条含位置、严重度、依据>
- 结论工件：repo://.agents/work-items/validation-reports/<ACI-XXXX>-independent.json
- 若 CHANGES_REQUIRED：请修复以上第 N 项后重新提交 T1；不要扩大范围。
  `

两条模板的铁律：**只引用仓库路径与 SHA，不粘贴大段内容**；不含密钥/令牌/真实患者数据；结论必须落在 schema 校验过的 JSON 工件里，聊天文本只是通知。

## 5. 冲突与升级

1. 审查方与执行方结论冲突且无法靠复跑检查解决时：停止，提交项目所有者裁决，附双方工件路径。
2. 任一方发现对方违反 NON-NEGOTIABLE 规则（数据所有权、医生确认、审计 fail-closed、租户隔离等）：立即停止协作并在交接记录中标记，等待人类处理。
3. 触发 .clinerules/03-safety-red-lines.md 的必须停止情形时，无论当时扮演什么角色，一律停止并询问所有者。
4. 快照与长期日志不一致时，以仓库 AI-HANDOFF.md 追加日志为准，快照仅作最新现场参考。

## 6. 当前适用状态

- 试点对象：ci-0107-oidc-auth-adapter @ 2f0c276（已 TESTED，待首轮交叉审查）。
- 建议首轮分工：由非实现方 AI 担任审查方，按 T1/T2 模板走完第一个完整周期后再决定是否全面采用本协议。
