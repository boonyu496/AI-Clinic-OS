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

| 字段             | 值                                                                                                                                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 上一在岗 AI      | `cursor@host`                                                                                                                                                                                      |
| 结果指针         | ACI-0149 本机合成 ERPNext 日结只读聚合候选待独立复核；实现提交 `5e5af4a9a3e4e894547a0e8486e9830dbaa7adcc`；隔离工作树 `C:/Temp/aci0149-erpnext-daily-close`。                                      |
| 剩余风险         | 未独立复核；未 merge；未 push origin；未 deploy；生产 server 与 Billing Provider 未装配；真实 ERPNext 未开通。                                                                                    |
| 下一步明确动作   | 由非 `cursor@host` 主体复核候选 `5e5af4a9a3e4e894547a0e8486e9830dbaa7adcc`。未经另发明确书面指令，严禁 merge、push origin 或 deploy。                                                             |
| 下一个可领取任务 | 由其他 AI 独立复核 ACI-0149。见 `docs/governance/NEXT-TASK-ROADMAP.md`。切换 AI 前确认本文件为 `FREE`。                                                                                            |
