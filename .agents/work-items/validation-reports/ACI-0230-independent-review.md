# ACI-0230 / WP-2.3 exact-SHA 独立复核

- 复核者：`codex@host`；实施者：`cursor@host`；日期：2026-09-17（Asia/Shanghai）。
- 候选：`5cf5c89ac3c80e4f325629e50edaeef7594f1076`，父提交 `5386fcaaa0f002c3b32e1c99e2d4054086ac6b26`。独立检出 `C:\Temp\clinic-aci0230-review-5cf5c89`，detached HEAD；未修改候选源码、未 merge/push/deploy。
- 结论：**FAIL / REQUEST_CHANGES**。工单仍为 `AWAITING_VALIDATION`；本次软件复核未通过，不能提升为独立验收。以下两项须一次修复并增加负例。

## 必须修复

1. **R1 / 审核决定未进入不可变审计（高风险）**。`services/integration/src/domain/knowledge-review.ts:196-229` 中 APPROVE 与 REJECT 都写 `KNOWLEDGE_RELEASE_REVIEWED`，其他审计字段也相同；`knowledge_ingestion_audit` 与 `insertKnowledgeAuditSql` 均没有审核决定或前后状态。只凭 append-only 审计无法分辨医生批准还是拒绝，与 `docs/10-AUDIT-SPEC.md` 的 action/result/前后证据要求冲突。请在不改写既有 0048/0049 的前提下，用可迁移、可约束的审计表示记录 `DRAFT → APPROVED` 和 `DRAFT → REJECTED`（例如区分事件或持久化 outcome），并同步领域类型、SQL 映射、文档。补 APPROVE/REJECT 两条真实持久化路径的断言：审计可独立还原相反结论、actor/clinic/release/correlation 正确，写审计失败时状态回滚。

2. **R2 / COMMIT 结果不明时错误宣称状态未改变（高风险）**。`services/integration/src/database/encounter-note-repository.ts:160-180` 在 `COMMIT` 抛错时继续 `ROLLBACK` 并抛错；提交可能已经成功但回执丢失。`services/integration/src/domain/knowledge-review-entry.ts:102-112,179-189` 把所有保存异常当作未写入，尝试用同一个 auditId 另记失败审计；`services/integration/src/routes/knowledge-releases.ts:254-266,318-330` 对所有非 AppError 都回复“审计写入失败，未改变批次状态”。在提交后断链场景中，批次和成功审计可能已经持久化，回滚不能撤销已提交事务，补记失败审计会与已提交 auditId 主键冲突，接口仍错误声称状态未变。请区别事务内明确失败与提交结果不明；后者用 auditId/releaseId 做只读核对或返回明确 `OUTCOME_UNKNOWN`，不要声称未改变或盲目追加失败事件。补模拟 `COMMIT` 已落库但 ACK 丢失的独立负例，分别覆盖审核和发布；正常审计插入失败仍须 503 且状态不变。

## 已核验证据与边界

- exact SHA、父提交、`git diff --check`：PASS；独立离线 `pnpm install --offline --frozen-lockfile --ignore-scripts`：PASS。
- Integration 5 文件并行首次 29/30，一例 5 秒超时；单文件 4/4 重跑 PASS，串行 5 文件 30/30 PASS。doctor-web `KnowledgeReviewPanel.test.tsx` 1/1 PASS；Integration 与 doctor-web `tsc --noEmit` PASS；`validate:work-items` PASS。
- 审核与发布正常路径使用单一 PostgreSQL 事务；角色/医师资格/tenant/clinic 守卫及两步状态门卫静态检查符合目标。上述测试的绿灯不能覆盖 R1/R2。
- 未执行全量 `pnpm verify`、真实 PostgreSQL 0048/0049、浏览器 E2E、live 数据或部署。`GET /v1/knowledge/sources` 未见此次候选投影改动；不据此宣称生产隔离实测。
- 修复后应冻结新 SHA，由非实施者重新独立复核 R1/R2 与上述边界；ACI-0228/0229/0230 人类门禁、merge/push/deploy 均保持分离。
