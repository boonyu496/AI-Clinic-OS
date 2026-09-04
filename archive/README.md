# 归档目录（历史证据，移动不删除）

本目录集中存放已完成阶段的历史报告与阶段快照。归档遵循 [`docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md`](../docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md) 第 9 节：**移动不删除**（用 `git mv` 保留历史），让根目录只留活跃入口。

> 归档文件是历史证据，不代表当前事实。当前状态以受控工单、`AI-HANDOFF.md`、`docs/` 基线和当前代码为准。

## 结构

| 目录               | 内容                                                  |
| ------------------ | ----------------------------------------------------- |
| `reports/stage02/` | Stage 02 WP01–WP03 实施/执行/验证计划与报告。         |
| `reports/wp-mvp/`  | WP-MVP-04A AI 助手相关发现/决策/实施/日志与验证报告。 |
| `runbooks/`        | 过期的受控试用恢复计划等 Runbook。                    |

## 说明

- 后续新增的临时报告应直接写入 `archive/` 或 `docs/` 对应位置，不再堆到仓库根目录。
- 若某报告被 `docs/` 或 `AGENTS.md`、`README.md` 以链接方式引用，归档前先更新引用或暂缓归档，避免断链。
