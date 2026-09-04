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

| 字段             | 值                                                                                                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 上一在岗 AI      | `copilot@host`                                                                                                                                                                                                                                                            |
| 结果指针         | 主线 `delivery/dlv00-clean-baseline`（编译全绿）已迁入治理与归档；worktree 42→**1**、分支已收敛；salvage/\* 已抢救+远程备份；已创建受控评估工单 **ACI-0133**（评估 patient-confirmation 候选并入，门禁全过）；详见 `AI-HANDOFF.md` 最新记录                               |
| 剩余风险         | ACI-0133 评估尚未执行；`salvage/dec01-pc01-patient-confirmation`（含完整 patient-confirmation 实现，dlv00 尚无，且迁移 0007 与主线冲突）待评估裁定；回退依据 `backup/gov-4d1a134`、`stash@{0}`、`delivery/p0-doctor-workspace`、`archive/*` 标签、origin 分支——勿随意清理 |
| 下一步明确动作   | ① 下一在岗 AI 领取 **ACI-0133**，检出 salvage 到独立评估 worktree 做只读评估并产出 `agent-outputs/ACI-0133.json`；② 其他 AI 独立复审；③ 若建议并入，另立 HIGH 风险实现工单走所有者门禁                                                                                    |
| 下一个可领取任务 | **ACI-0133**（评估 patient-confirmation 候选并入）；其余见 `docs/governance/NEXT-TASK-ROADMAP.md` 与 `DLV00-SUB-WORK-ITEM-QUEUE.md`；切换 AI 前确认本文件为 `FREE`                                                                                                        |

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
