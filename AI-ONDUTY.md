# AI Clinic OS 在岗锁（当前唯一在岗 AI）

> 本文件是"一次只有一个 AI 在岗"的协作互斥锁。规则见 [`docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md`](./docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md) 第 2 节。
>
> - 上岗前 MUST 读取本文件；状态为 `FREE` 或已按规则接管过期锁才能开工。
> - 本文件只反映"当前状态"，可覆盖更新。历史时间线追加到 [`AI-HANDOFF.md`](./AI-HANDOFF.md)，不写这里。
> - 状态取值：`FREE`（无人在岗，可领取）｜`ACTIVE`（有人在岗，勿并行修改）。

## 当前在岗状态

| 字段         | 值     |
| ------------ | ------ |
| 状态         | `ACTIVE` |
| 在岗 AI      | `codex@host` |
| 上岗时间     | 2026-09-07 11:00 +08:00 |
| 最后活动时间 | 2026-09-07 11:00 +08:00 |
| 当前主线任务 | ACI-0141 共享树治理维修候选（DLV-00） |
| 允许修改路径 | 共享树 salvage 快照；`.agents/**`、`docs/governance/**`、`AGENTS.md`、`AI-HANDOFF.md`、`AI-ONDUTY.md`、`README.md`、`C:\Temp\ai-clinic-os-handoff.md` |
| 起始 SHA     | `36f439c7e37d36231c7bd655b1fae204b0bb551a`（共享根）；交付基线 `65f707a89388a2a7befee52eb69dc8322e484236` |
| 计划检查     | salvage commit/tree、逐文件哈希分类、治理三检、Prettier、diff/secret scan；不 push/deploy/最终验收 |

## 上一次离岗小结

| 字段             | 值                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| 上一在岗 AI      | `codex@host` |
| 结果指针         | 共享根只读审计：34 tracked + 138 untracked；38 个非治理脏路径已在 `683ca63`/交付历史保护。详见 `AI-HANDOFF.md` 2026-09-07 10:54 条。 |
| 剩余风险         | 122 个交付提交中不存在的治理/证据路径待裁定；共享根继续写入会扩大污染；ACI-0119 仍待独立复核。 |
| 下一步明确动作   | 共享根保持只读；如所有者授权，另立 HIGH 风险治理维修工单做 salvage 快照、哈希清单、clean-worktree 吸收及独立复核。业务主线仍是非 `cursor@host` 复核 `c2a38f8`。 |
| 下一个可领取任务 | ACI-0119 独立复核；或经所有者明确授权后的共享树治理维修。 |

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
