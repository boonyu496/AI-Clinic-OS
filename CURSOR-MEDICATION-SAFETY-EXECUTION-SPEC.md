# Cursor 执行规范：用药推荐与安全检查落地

编制：2026-09-19，`cursor@host`。

状态：`DRAFT / OWNER-DIRECTED EXECUTION PROTOCOL`。本文落实所有者要求：让 Cursor **按** [`docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md`](docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md) **持续、准确、高质量执行**。本文不是临床政策、不是 L4 生产授权、不是已实施证明，也不改变 `AGENTS.md`、已接受 ADR 或生产门禁。

短规则入口：[`.cursor/rules/medication-recommendation-execution.mdc`](.cursor/rules/medication-recommendation-execution.mdc)。会话用 `@` 引用本文，不要把 31 计划全文贴进一次 prompt。

## 1. 唯一执行模型

**禁止**把整份 31 计划丢进一次会话并要求“一直做下去”。31 计划是 Phase 0～6 的门禁剧本；仓库制度要求一次只领取一个受控工单，高风险路径必须由**另一个 AI** 独立复核，实施者不得自我最终验收。

所谓持续执行 = **同一套开工协议，一张工单接一张工单**：

```
所有者粘贴提示词 → Plan Mode（只规划本工单）→ 上岗 → Agent 实施
→ 相称自检 → 三层交接并离岗 → 其他 AI 独立复核 → 所有者验收 → 下一张工单新开聊天
```

当前基线（执行前仍须重读工单与代码，不得从本文推断已合入）：

- 在岗锁空闲时才可写入共享工作树。
- ACI-0231～0237 软件范围已 `ACCEPTED`，禁止重复实现。
- ACI-0238 软件范围已 `ACCEPTED`（业务 SHA `30c358a55b085ab21123096fe512a3ef789461a7`）；G0 / AP-023801 已完成。
- ACI-0239 V1 隔离 Postgres 0059 与合成说明书纵向已独立复核 `VALIDATED_CANDIDATE`（exact SHA `0acaaec3abe4e0ecd33aef0f71b1776245e0103b`，VR-023901）；待所有者 AP-023901。浏览器 E2E `NOT_TESTED`。
- ACI-0240 S1 已独立复核 `VALIDATED_CANDIDATE`（exact SHA `c76dab5eced8eec12a2bd190667f91830017b9c7`，VR-024001）；待所有者 AP-024001。证据上限 `TESTED`。共享/生产路径内存 run/audit 要等 R1 合入。
- ACI-0241 R1 已独立复核 `VALIDATED_CANDIDATE`（exact SHA `ecf5bb37c9e7066c233bc99df8dd9f9b188f70d8`，VR-024101）；待所有者 AP-024101。persist/restart 上限 `INTEGRATION-VERIFIED`。
- ACI-0242 K1 已独立复核 `VALIDATED_CANDIDATE`（exact SHA `d04324d9bf2a0460a6dbc39e372829ebb26f4bc7`，VR-024201）；待所有者 AP-024201。实际发布清单 `BLOCKED`。浏览器 E2E `NOT_TESTED`。
- ACI-0243 E1 已独立复核 `VALIDATED_CANDIDATE`（exact SHA `50633f68ac1bdf383fafeee5005e2b57b9697a6a`，VR-024301）；待所有者 AP-024301。合成知识不得关闭 K1。K1 发布清单仍 `BLOCKED`。浏览器 E2E `NOT_TESTED`。
- ACI-0244 T1 已独立复核 `VALIDATED_CANDIDATE`（exact SHA `09734bd6ad822f30d0a04888562ae956641f36ac`，VR-024401）；待所有者 AP-024401。会签仍 BLOCKED。浏览器 E2E `NOT_TESTED`。
- ACI-0245 X1 已独立复核 `VALIDATED_CANDIDATE`（exact SHA `d3c17c426474b25b1f626bfb492e9bfb27350066`，VR-024501）；待所有者 AP-024501。会签仍 BLOCKED。浏览器 E2E `NOT_TESTED`。不是 `PRODUCTION-READY`。
- ACI-0246 P1 准入矩阵 FAIL 返修中，状态 `AWAITING_VALIDATION`。总状态 `SOFTWARE_SLICE_TESTED / PRODUCTION_ENABLEMENT_WITHHELD`。4b25b59 复核未通过，不是复核不了。不是 AP-024501，不是 merge/push/deploy，不是 PRODUCTION-READY。交非 `cursor@host` 再审，不得指定具体审查 AI。不得自签 VR-024601。
- 未经单独授权不得 merge / push / deploy，不得标 `PRODUCTION-READY`。

P1 工单：**ACI-0246**。不要另建同范围工单。不要 `/loop`。叠 SHA 不是 merge。AP-023901 / AP-024001 / AP-024101 / AP-024201 / AP-024301 / AP-024401 / AP-024501 / AP-024601 仍待所有者决定。

## 2. 每次开工粘贴的提示词

每次开**新聊天**，粘贴以下全文，把 `ACI-XXXX` / 标签换成当前工单，并 `@` 该工单 JSON。不要在同一超长会话里连做 V1→S1→R1。

```text
身份：cursor@host。先读并遵守 @AGENTS.md、@AI-ONDUTY.md、@AI-HANDOFF.md 最后一条、
@docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md、
@CURSOR-MEDICATION-SAFETY-EXECUTION-SPEC.md、
@docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md 第 1/3/10 节及本工单对应节。

本次只做：ACI-XXXX / 标签 P1（或你指定的下一张）。禁止扩大到下一 Phase。
禁止：重复 ACI-0231～0245；重写 clinic.p0.core v1；把库存/价格纳入推荐；自动签方/发药；
把缺事实当成 PASS；merge / push / deploy；实施者自我最终验收。

先 Plan Mode 列出：复用的现有模块、允许路径、测试命令、停止条件。我确认后再改代码。
代码质量：调用 karpathy-guidelines、tdd、codebase-design；改 UI 时用浏览器或 Playwright 验证行为。
完成时：跑相称测试、写三层交接、释放在岗锁。证据只写实际跑过的命令。
```

普通本地可逆实现、测试与修复不必逐项询问。遇到政策冲突、缺失许可、需要真实患者/Provider、或必须 merge/push/deploy 时停止并报告阻塞，不得自行放宽门禁。

## 3. 开工清单（每个工单 MUST）

1. 读取 `AGENTS.md`、`AI-ONDUTY.md`、`AI-HANDOFF.md` 最后一条、协作总纲、当前 ACI 工单与 Task 交接、`docs/README.md`、31 计划第 1/3/10 节及本工单对应节。
2. 若在岗锁为 `ACTIVE` 且非 `cursor@host`，只做只读分析或停止。为 `FREE` 时上岗，填写允许路径与起始 SHA；保护他人未提交改动。
3. 固定分支、完整 SHA、工作树状态。实现高风险候选时使用干净隔离工作树/分支，不把脏共享树当候选 SHA。
4. Plan Mode 列出：复用模块、允许/禁止路径、测试命令、停止条件。所有者确认前不改业务代码。
5. 待办只列本工单 5～8 个可验证步骤，不把 Phase 2～6 放进同一张待办。
6. 实现只在允许路径内。领域规则放 `services/integration/src/domain/*`；路由保持薄；前端不写权威安全、权限或推荐规则。
7. 跑相称测试。没跑过的检查标 `NOT TESTED`，不得把 mock 绿写成真库或 E2E。
8. 追加 `AI-HANDOFF.md`、更新 Task 交接、覆盖 `C:\Temp\ai-clinic-os-handoff.md`，将在岗锁改回 `FREE`。下一步写“由其他 AI 复核 ACI-XXXX”，不要自己开始下一 Phase。

## 4. 必须调用的 skill 与禁止的连续执行工具

| 阶段                    | MUST 遵循                                                                                                                                      | MUST NOT                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 每个实现工单            | `karpathy-guidelines`：先陈述假设、最小改动、不顺手重构                                                                                        | `/loop` 驱动整份 31 计划              |
| 领域 / 安全 / 回执      | `tdd`：一条行为一条测试，垂直切片，测公开契约                                                                                                  | 先写完所有测试再写代码                |
| 新模块 / 接缝           | `codebase-design`：深模块；领域不依赖 Fastify / React / SDK                                                                                    | 新建平行推荐服务或第二套草稿库        |
| 测试失败 / 真库异常     | `diagnosing-bugs`：先做可红绿信号再猜                                                                                                          | 删除、跳过或弱化失败测试              |
| Doctor Web / 浏览器验证 | Playwright skill + 浏览器工具：点选候选、草稿、阻断/弃答、降级                                                                                 | 只截一张静态图就宣称 E2E              |
| 本规范 / 规则变更       | `create-rule`：规则保持短、可行动                                                                                                              | 把 31 计划全文塞进 `alwaysApply` 规则 |
| 所有者明确要求审查      | Bugbot / Security Review 子代理；独立复核走 [`docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md`](docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md) | 实施会话里给自己签发 ValidationReport |

Autopilot 与 Cursor Automations 只适合已授权 PR 的 CI/评论轮询，**不适合**跨工单推进本计划。临床安全以 `AGENTS.md`、ADR-035～038、[`docs/07-AI-CLINICAL-SAFETY.md`](docs/07-AI-CLINICAL-SAFETY.md) 为准。

## 5. 每个工单必须使用的工具

1. **Plan Mode → 所有者确认 → Agent Mode**。31 计划常有多条合法路径（例如 V1 只验证不修 vs 发现缺口另开 S1），不得静默选择。
2. **只读对齐**：工单、交接、相关 domain/route/测试。用 explore 子代理扫 `medication-candidates`、`prescription-safety`、`safety-fact-snapshot`、`MedicationCandidatesPanel`，禁止重写已验收切片。
3. **上岗**：`AI-ONDUTY.md` 写 `ACTIVE` / `cursor@host`、允许路径、起始 SHA。
4. **TodoWrite**：仅本工单步骤。
5. **实现后 ReadLints** 检查刚改文件。
6. **验证**：定向 Vitest/集成测试、`tsc --noEmit`、切片 ESLint/Prettier、治理检查；真库与浏览器按工单范围执行。
7. **交接并离岗**。高风险下一步是其他 AI 按七步法复核 exact SHA，不是实施者继续下一 Phase。

## 6. 工单链（防止一次做完整份计划）

按 31 计划第 10 节。**G0 已完成**，不得再领取“重复实现说明书审核”或“再签 AP-023801”作为实现范围。

| 标签    | 目标                                                                                        | 停止条件                                      |
| ------- | ------------------------------------------------------------------------------------------- | --------------------------------------------- |
| V1      | 0059 物理 PostgreSQL + 合成说明书纵向：导入→审核→发布→候选→草稿及拒绝路径。优先验证已有切片 | 发现 S1/R1 缺口记 `BLOCKED`，不在 V1 内修完   |
| S1      | 剩余患者事实、产品/人群/适应证匹配、完整处方重评                                            | 不得用客户端字段冒充 FHIR 事实                |
| R1      | run/audit/apply 持久回执与并发                                                              | 不得新建平行推荐库；只扩展既有端口 + 加法迁移 |
| K1      | 首批真实许可知识；与合成夹具分开登记                                                        | 无许可/无医师审核不得 `ACTIVE + APPROVED`     |
| E1      | 综合合成临床闭环                                                                            | 合成知识不能冒充 K1                           |
| T1 / X1 | 可选中药会签、跨药种规则                                                                    | 未完成则生产关闭/弃答                         |
| P1      | 现场与生产准入                                                                              | 另需人类分别签认试点/上线                     |

第 13.1～13.3、13.6（确定性提出器、目录绑定、疗程由医生选择、整方重评）可并入后续 S1/R1，必须对照现有代码，不得新建第二套 API。第 13.5 Top 30 是 **K1 内容候选清单**，不是授权把无许可说明书正文写入仓库，也不是让实施者编造剂量。

## 7. 永久禁止（执行时写死）

- AI 或候选流程自动签署正式处方；候选 apply 自动创建正式 `MedicationRequest`、收费、发药或扣库存。
- 用模型输出替代确定性 Safety Engine；用页面输入、请求头或模型自报内容冒充患者安全事实。
- 把库存、价格、可售状态作为临床推荐依据。
- 把 `BLOCKED` 或 `ABSTAINED` 渲染成安全通过。
- **缺适用患者事实时默认 `PASS`。** 31 计划第 13.4 节“无肝肾/过敏/妊娠记录也可 PASS”与 `AGENTS.md` 及同文件第 11.1 节冲突。执行时 MUST：适用检查族缺失、冲突、过期或未覆盖 → `ABSTAIN`（或规则包规定的 `BLOCKED`）。要改为“基层默认正常”必须另开 ADR/工单并经所有者+医师会签，不得夹带实现。
- 重写已会签 `clinic.p0.core` v1 正文；未经会签启用中药规则包；跨药种无规则包时输出整体安全通过。
- 创建第二套患者记录、处方草稿存储、库存主数据、知识审核状态机或针灸临床事实表。
- 重复实现 ACI-0231～0238 已验收软件范围。
- 实施者自我最终验收；未经单独授权 merge / push / deploy / 真实患者 / 真实 Provider / 生产 L4。

## 8. 代码质量与复用锚点

MUST 复用，禁止平行重建：

- `services/integration/src/domain/medication-candidates.ts`
- `services/integration/src/routes/medication-candidates.ts`
- `services/integration/src/domain/prescription-safety.ts`
- `services/integration/src/domain/tcm-prescription-safety.ts`（仅会签后讨论生产启用）
- `services/integration/src/domain/safety-fact-snapshot.ts`
- `apps/doctor-web/src/workspace/MedicationCandidatesPanel.tsx`

质量标准：

- 最小可工作改动。不顺手格式化、重命名或重构无关文件。
- 持久化只给现有 run/audit/draft 端口加适配器与加法迁移。
- L4 只写既有 `prescription_draft`；知识失败不得阻塞手工开方。
- 测试至少覆盖：越权、跨租户/诊所、无确认诊断、未审核知识、`BLOCKED` 不可 apply、审计失败关闭、操作键重放。禁止为了绿而弱化这些测试。

状态词不得通胀：

- 软件切片最多 `TESTED`
- V1 真库通过才可讨论 `INTEGRATION-VERIFIED`
- 浏览器实链才是 `E2E-VERIFIED`
- 没有现场门禁就没有 `PRODUCTION-READY`

## 9. 每个工单必须提交的证据

对照 31 计划第 6 节与第 12.2 节，至少记录：实施 exact SHA 与干净工作树证据；修改/未修改边界；数据归属与权限矩阵；审计、失败关闭与回执语义；临床安全负例；迁移与回滚；实际执行的测试命令及结果；未执行的真库/平台/浏览器项；非实施者独立复核报告；所有者最终验收。未知结果、范围泄漏或审计缺失时停止对应启用，不删除历史记录。
