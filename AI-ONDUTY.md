# AI Clinic OS 在岗锁（当前唯一在岗 AI）

> 本文件是"一次只有一个 AI 在岗"的协作互斥锁。规则见 [`docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md`](./docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md) 第 2 节。
>
> - 上岗前 MUST 读取本文件；状态为 `FREE` 或已按规则接管过期锁才能开工。
> - 本文件只反映"当前状态"，可覆盖更新。历史时间线追加到 [`AI-HANDOFF.md`](./AI-HANDOFF.md)，不写这里。
> - 状态取值：`FREE`（无人在岗，可领取）｜`ACTIVE`（有人在岗，勿并行修改）。

## 当前在岗状态

| 字段         | 值                                               |
| ------------ | ------------------------------------------------ |
| 状态         | `FREE`                                           |
| 在岗 AI      | —                                                |
| 上岗时间     | —                                                |
| 最后活动时间 | —                                                |
| 当前主线任务 | —（领取时填写，须映射到交付计划工作包/子工作项） |
| 允许修改路径 | —                                                |
| 起始 SHA     | —                                                |
| 计划检查     | —                                                |

## 上一次离岗小结

| 字段             | 值                                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 上一在岗 AI      | `cursor.cloud.independent-reviewer`                                                                                                               |
| 结果指针         | ACI-0118 R2：`65f707a` locked ASR seam VR-01182 `CONDITIONAL_PASS`；工单 BLOCKED。PR #1 关闭未合并。详见 `AI-HANDOFF.md` 2026-09-07 条目          |
| 剩余风险         | D-03 PENDING；真实 ASR STOP_NO_WRITE；未接线；ADR-009 删音频缺位；直推交付无 AgentOutput；继承的 Fastify/`fast-uri` 高危审计使 `pnpm verify` 红灯 |
| 下一步明确动作   | 保持 runtime-locked；补治理或所有者例外；另立接线+删除工单；`fast-uri` 另立依赖工单；勿把 65f707a 当作 DONE                                       |
| 下一个可领取任务 | ACI-0118 验收仍阻断。可领取 ACI-0117 独立复审或 ACI-0133。切换 AI 前确认本文件为 `FREE`                                                           |

<!--
上岗填写示例（把整段"当前在岗状态"表替换为实际值）：

| 状态         | `ACTIVE`                                              |
| 在岗 AI      | `copilot@host`                                        |
| 上岗时间     | 2026-09-04 15:30 +08:00                               |
| 最后活动时间 | 2026-09-04 15:30 +08:00                               |
| 当前主线任务 | ACI-0112（映射交付计划 WP-xx 子工作项 y）             |
| 允许修改路径 | services/integration/src/**, docs/governance/**       |
| 起始 SHA     | 95ea59619b28                                          |
| 计划检查     | pnpm lint + typecheck + integration test              |

离岗时把状态改回 `FREE`，并填写"上一次离岗小结"。
-->
