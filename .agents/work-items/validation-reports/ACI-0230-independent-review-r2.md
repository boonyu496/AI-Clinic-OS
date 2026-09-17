# ACI-0230 / WP-2.3 第二轮 exact-SHA 独立复核

- 复核者 `codex@host`；实施者 `cursor@host`；2026-09-17 Asia/Shanghai。
- 被审 SHA `cd11fc190c7e28ed39207e4fb61f67bdd588736a`，父 `5cf5c89ac3c80e4f325629e50edaeef7594f1076`。独立克隆至 `C:\Temp\clinic-aci0230-r2-cd11`、detached exact SHA；未改候选业务代码，未 merge/push/deploy。
- **结论：FAIL / REQUEST_CHANGES；ACI-0230 保持 AWAITING_VALIDATION。** 上轮 R1 审计决定拆分、R2 服务端 COMMIT 不明分流的静态和内存/假 SQL 检查已通过；医生端仍有一条可重复的新键盲重试路径，R2 端到端恢复契约未闭合。

## 一次性返修要求

1. **R2-F1 / 不明结果后医生端丢失原操作 ID（阻断项）**。`apps/doctor-web/src/workspace/KnowledgeReviewPanel.tsx:67-106` 在审核和发布点击时内联生成 `crypto.randomUUID()`，失败后只保留错误文案，`busy` 复位，原 `auditId` 无状态且未展示；同一个按钮仍可点击，下次生成新 ID。`KNOWLEDGE_*_OUTCOME_UNKNOWN` 文案要求“按原 auditId 核对、不要换新键盲重试”，但医生既拿不到原 ID，也没有该 ID 的只读核对入口。独立浏览器组件负例（临时复核副本 `KnowledgeReviewPanel.independent-probe.test.tsx`）模拟 503 UNKNOWN 后连续两次点击：按钮仍启用、两次 POST 的 `auditId` 不同、页面无首次 ID，测试 **1/1 复现**。请对审核与发布统一处理所有写入结果不明（包括 HTTP/网络响应丢失）：保存当次 `auditId`/releaseId/decision，显示可用于对账的操作 ID，锁住新写入，提供受同范围医师鉴权的只读核对/人工处理路径。只有确认未提交或已对账后才允许新操作；不得在 UNKNOWN 后自动或手动一键换新 UUID 重试。加 UI 负例验证两种动作和网络丢响应；不要把不明误标成失败且“可重试”。
2. **治理元数据小修**：`git diff --name-only 5cf5c89..cd11fc1` 有 23 条路径，`.agents/work-items/agent-outputs/ACI-0230.json` 的 `changed_paths` 有 22 条，唯一漏项是 `AI-HANDOFF.md`。请补入并重算引用/自哈希，维持候选路径清单与 exact SHA 一致。这不是临床行为故障，但不能把不完整的清单交给人类门禁。

## 已通过与未验证边界

- R1：`reviewKnowledgeRelease` 以 APPROVE/REJECT 分别产生 `KNOWLEDGE_RELEASE_APPROVED` / `KNOWLEDGE_RELEASE_REJECTED`；0050 只扩展 CHECK，0048/0049 历史事件仍合法。actor/clinic/release/correlation 审计字段保留。没有真库迁移验证。
- R2 服务端：`PostgresSqlDatabase.transaction` 在 COMMIT 已尝试后不再 ROLLBACK，标记结果不明；知识入口以原 auditId、releaseId 和诊所作用域只读核对，可证实则成功，否则 UNKNOWN；明确事务内审计失败仍走 503、回滚状态。无真 PostgreSQL COMMIT-ACK 丢失实测。
- `git diff --check`、离线冻结依赖、Integration 定向 6 文件 **59/59 PASS**、doctor-web 原测试和独立负例 **2/2 PASS**、两端 `tsc --noEmit` 与 `validate:work-items` PASS。Integration 全套 **172 文件 PASS / 10 SKIPPED，1148 测试 PASS / 20 SKIPPED**（362 秒）。未跑全量 `pnpm verify`、真 PostgreSQL 0048/0049/0050、浏览器 E2E、部署。
- 诊所范围知识参考仍非病历、非平台公共知识、非 L4；ACI-0228/0229/0230 人类门禁及 merge/push/deploy 仍分离。修复后冻结新 exact SHA，由非实施者重测上述负例及 R1/R2 回归。
