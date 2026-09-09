# AI Clinic OS 在岗锁（当前唯一在岗 AI）

> 本文件是"一次只有一个 AI 在岗"的协作互斥锁。规则见 [`docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md`](./docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md) 第 2 节。
>
> - 上岗前 MUST 读取本文件；状态为 `FREE` 或已按规则接管过期锁才能开工。
> - 本文件只反映"当前状态"，可覆盖更新。历史时间线追加到 [`AI-HANDOFF.md`](./AI-HANDOFF.md)，不写这里。
> - 状态取值：`FREE`（无人在岗，可领取）｜`ACTIVE`（有人在岗，勿并行修改）。

## 当前在岗状态

| 字段         | 值                                                                                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 状态         | `ACTIVE`                                                                                                                                                                                           |
| 在岗 AI      | `cursor@host`                                                                                                                                                                                      |
| 上岗时间     | `2026-09-09 17:30:00 +08:00`                                                                                                                                                                       |
| 最后活动时间 | `2026-09-09 18:20:00 +08:00`                                                                                                                                                                       |
| 当前主线任务 | `ACI-0149` 本机合成 ERPNext 日结聚合只读对账 live 联调（OPS-01 / 交付计划 §7.4；依赖 ACI-0130/0148）                                                                                               |
| 允许修改路径 | `services/integration/src/adapters/erpnext/**`、`services/integration/src/ports/erpnext-billing-writer.ts`、`services/integration/src/testing/live/**`、`infra/docker/erpnext-lab/**`、`docs/04-ERPNEXT-DATA-MODEL.md`、`docs/05-INTEGRATION-CONTRACT.md`、`docs/15-DEPLOYMENT.md`、`docs/governance/NEXT-TASK-ROADMAP.md`、`.agents/work-items/**`、`AI-ONDUTY.md`、`AI-HANDOFF.md`、`C:/Temp/ai-clinic-os-handoff.md` |
| 起始 SHA     | `90e4c80c31c91d2cf1998d793ad9dd9035c9b258`（`delivery/dlv00-clean-baseline`）                                                                                                                       |
| 计划检查     | 单元测试、本机合成 ERPNext live、Integration/Doctor Web 回归、typecheck、lint、敏感日志扫描、治理三检                                                                                             |

## 上一次离岗小结

| 字段             | 值                                                                                                                                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 上一在岗 AI      | `antigravity@host`                                                                                                                                                                                 |
| 结果指针         | ACI-0148 独立复核 PASS（VR-014801），项目所有者最终人工验收并授权合入；交付基线 `delivery/dlv00-clean-baseline` 已快进至 `90e4c80`。                                                              |
| 剩余风险         | 未 push origin；未 deploy；生产 server 与 Billing Provider 未装配；日结 adapter 未完成自证；真实 ERPNext 未开通。                                                                                  |
| 下一步明确动作   | 完成 ACI-0149 单元/live 与门禁后交给非 cursor@host 独立复核。未经另发明确书面指令，严禁 push origin 或 deploy。                                                                                    |
| 下一个可领取任务 | ACI-0149（实施中，`cursor@host`）                                                                                                                                                                  |
