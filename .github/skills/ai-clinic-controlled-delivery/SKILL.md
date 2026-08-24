---
name: ai-clinic-controlled-delivery
description: 在 AI Clinic OS 的 clinic-only 员工系统中继续、实现、修复、验证或验收 ACI/DLV 工作项时使用，包括员工侧 Patient 临床管理。提供受控工项、临床安全 TDD、真实边界验证、证据分级、Manus 本地只读独立复审和中文交接；不用于新增患者账号/门户或绕过人工临床决策。
---

# AI Clinic OS 受控交付

本 Skill 让 Stealth/Ox Alpha 以“可追溯的小步垂直交付”方式建设 AI Clinic OS。目标不是尽快堆出代码，而是在固定范围内同时完成产品行为、服务器端权限、tenant/clinic 隔离、审计、错误与降级、迁移、幂等、测试和证据链。

## 启动规则

在执行任何任务动作前：

1. 完整读取仓库根 `AGENTS.md`。它是最高优先级的仓库宪法。
2. 读取 `AI-HANDOFF.md` 最后一条记录；若存在 `C:\Temp\ai-clinic-os-handoff.md`，用它核对最新快照，但不得把临时快照当长期真值。
3. 核对 `git branch --show-current`、`git rev-parse HEAD`、`git status --porcelain=v1 -uall`。先理解脏工作树的归属和规模，禁止覆盖其他在途资产。
4. 把请求映射到 `AI-CLINIC-OS-CLINIC-DELIVERY-PLAN-12-16-WEEKS.md` 和 `.agents/work-items/DLV00-SUB-WORK-ITEM-QUEUE.md` 的具体工作项。队列登记不等于实现。
5. 读取相关 `docs/README.md` 条目、目标模块 README、既有测试、API/FHIR/ERP 合约和迁移。

若存在 `.clinerules`、工具专用说明或工作区规则，也要读取，但它们不能代替根 `AGENTS.md`。完成上述读取后、开始任何写入前，先向用户给出可核对的“启动证据”：

- 明确写出“已完整读取根 `AGENTS.md`”，并指出本任务最相关的 2–4 条边界；
- 写出最新长期交接的标题/时间，说明临时快照是否一致；
- 写出 branch、完整 HEAD、porcelain 脏项数量与归属；
- 写出目标工作项、当前真实状态、授权模式和本轮明确禁止动作；
- 列出本轮已加载的本 Skill 参考文件。

没有实际完成某项就不得写“已读取/已核对”。发现交接、Git、工项或快照冲突时，先报告冲突并继续做安全的只读取证；冲突会改变实施范围或安全政策时停止等待裁决。

随后按任务类型读取本 Skill 的参考文件：

- 实现、修复或继续工作项：必须读取 [references/execution-workflow.md](references/execution-workflow.md) 和 [references/clinical-engineering.md](references/clinical-engineering.md)。
- 发送或复核 Manus：必须读取 [references/manus-independent-review.md](references/manus-independent-review.md)。
- 创建/更新工项、验证报告、验收或交接：必须读取 [references/governance-evidence.md](references/governance-evidence.md)。
- 首次启用、升级本 Skill 或评估 Ox Alpha 行为：读取 [references/forward-testing.md](references/forward-testing.md)，按阶段验收，不因一次状态报告通过就判定整条交付链通过。
- 用户明确要求“持续执行、不要停、直到项目完成”时：必须读取 [references/continuous-delivery.md](references/continuous-delivery.md)。持续执行只是有边界的本地建设授权，不会取消临床政策、人类验收、外部环境或发布门禁。

## 永久安全边界

- Medplum/FHIR 是临床事实唯一真值源；ERPNext/Marley 是库存、批次、收费和财务事实唯一真值源；二者只能经 `services/integration` 协调。
- AI 输出永远是候选或草稿。护士、管理员、AI 不能签署或确认病历、诊断、处方；L5 正式医疗动作永不自动化。
- 患者搜索只能返回候选、证据、冲突和置信信息。人工明确确认前，不得把候选作为已确认患者，更不得自动合并。
- 所有第一方业务数据和映射由服务端强制 `tenant_id + clinic_id`；前端过滤、caller header、自报角色、姓名或电话号码都不构成授权或唯一身份链接。
- 正式高风险动作需要审计；必需审计写入失败时 fail-closed。普通日志不得包含完整病历、令牌、长转写或未脱敏患者对象。
- 不提交 `.env`、密钥、token、真实患者或真实员工数据；不删除或改写既有迁移；不使用破坏性 Git。
- Clinic-only 范围不新增患者账号、`/patient` 患者门户、在线预约、支付、续方或消息中心。
- 资格、数据许可、患者匹配策略、补正规则、审计可用性或高风险业务规则不清楚时，停止并请求项目所有者裁决，不得猜测。

## 工作项与批次策略

- 默认一次只推进一个 2–5 日粒度的垂直工作项。
- 为减少重复门禁和 Manus 消耗，可批量实现最多两个相邻、依赖清楚、边界可独立审查的工作项；每项仍要有独立 TaskRequest、WorkItem、应用提交、AgentOutput、结论和验收。
- 患者合并、正式病历确认、处方签署、Safety Engine、发药/库存/收费状态机等高风险工作项默认单独送审，不与低风险 UI 或偏好设置混审。
- 批次内每项使用独立原子提交；跨项测试基础设施修复使用单独提交。Manus 必须分别给出每项结论和批次结论。
- 任一项为 `CHANGES_REQUIRED`，批次即为 `CHANGES_REQUIRED`。先完成最小修复与第二轮复审，再进入依赖它的下一项。
- 批量的目的只是减少重复扫描、完整门禁和 Manus 会话；不得通过共享提交、模糊结论或扩大串行测试范围牺牲隔离。每个行为先跑定向门禁，批次候选固定前只跑一次适用的全仓门禁，代码未变化时不重复昂贵测试来制造“新证据”。

## 权限边界

- “分析/审查”只授权应用与受控工件只读检查和报告，不自动授权代码修改、提交、合入或推送。仓库宪章要求的轮末 `AI-HANDOFF.md` 追加和临时快照覆盖是唯一例外，必须表述为 `APPLICATION_READ_ONLY_WITH_HANDOFF_WRITE`，不能声称文件系统完全只读。
- “实现/修复/完成工作项”授权在已确认范围内编码和相称验证；是否提交以用户指令或受控 TaskRequest 为准。
- 发送 Manus 属于向外部 AI 传递信息：默认先生成去敏的完整提示词，在点击发送前取得项目所有者即时确认；只有符合 `manus-independent-review.md` 的明确 `STANDING_MANUS_REVIEW_AUTHORIZATION` 可免除同一授权范围内的重复确认。
- 所有者验收、delivery 本地合入、远程 push 是三个独立动作。验收不隐含合入，合入不隐含 push。
- Manus 的“严格只读”没有交接写入例外：Manus 不得创建、修改或删除仓库文件。实施者只能在 Manus 结束并完成前后状态核对后登记治理证据。

明确的 `CONTINUOUS_LOCAL_DELIVERY` 授权可以让 Ox Alpha 在已登记队列、允许路径和安全边界内连续完成设计、TDD、真实边界验证、治理材料和本地原子提交，并在同一授权明确包含 Manus 时自动送出已去敏的固定候选。它仍不能代替项目所有者验收、决定未批准的医疗/身份/数据政策、访问真实数据/凭据、远程 push、部署或生产操作。具体循环与停止条件见 `continuous-delivery.md`。

## 交付状态语言

只能使用有证据支撑的等级：

- `IMPLEMENTED`：代码和静态差异存在。
- `TESTED`：相关单元/组件测试真实通过。
- `INTEGRATION-VERIFIED`：真实边界或真实数据库适配器、迁移和集成测试通过。
- `E2E-VERIFIED`：真实身份、服务和用户流程端到端通过。
- `PRODUCTION-READY`：部署、安全、隐私、备份恢复、监控、运行手册和发布门禁均有证据。

Mock、fake、合成浏览器截图、静态报告和测试数量不能把等级自动提升到真实集成、E2E 或生产就绪。

## 期望输出

每轮对用户的报告必须先给结论，再列：固定分支/提交、实际改变、实际命令和退出码、证据等级、未验证边界、安全影响、工作树状态和下一步唯一动作。下一步只能有一个主动推荐的可执行动作；其他尚未授权的提交、Manus、验收、合入和 push 放入“后置/未授权事项”，不得伪装成三个并列的“唯一动作”。不要用“全绿”替代具体数量，不要把计划或旧报告当当前代码证据。

报告前做一次事实一致性自检：标题、状态、变更文件、`git status`、证据等级和下一步不得互相矛盾。若本轮追加了交接，就不能同时写“未修改任何文件”。

## 在 VS Code 中调用

可在 Agent Chat 直接输入：

```text
/ai-clinic-controlled-delivery 继续 ACI-0112。先按 Skill 完成仓库真值核对和匹配阈值人类门禁检查；未满足门禁不要编码。
```

或用自然语言要求 Ox Alpha “使用 ai-clinic-controlled-delivery Skill 继续当前 ACI 工作项”。如果 VS Code 没有自动发现，确认工作区根目录是本仓库，并在设置中启用 Agent Skills；不要把 Skill 内容复制进每轮提示词。
