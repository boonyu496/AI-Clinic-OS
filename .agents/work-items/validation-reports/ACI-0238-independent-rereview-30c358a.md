# ACI-0238 / P1-B 非实施者独立再审（exact SHA 30c358a）

- 复核身份：`cursor@host`，非实施者 `antigravity@host`；2026-09-19，Asia/Shanghai。
- 被审代码 SHA：`30c358a55b085ab21123096fe512a3ef789461a7`（`candidate/aci-0238-drug-instruction-review`），直接父提交 `79310c86dadc85ac5ec4e4354d60ddfac5c8b088`。
- 治理冻结 tip：`8c277d96905130ceb3c7cf582c8d1955f01dcf22`（父即为代码 SHA）。
- AgentOutput `changed_paths` 15 项与 `git diff --name-only 79310c86..30c358a` 一致。`git diff --check` 空（PASS）。
- 隔离目录：`C:\Temp\clinic-aci0238-review-30c358a` detached 检出 exact 代码 SHA。临时探针 `services/integration/src/routes/aci0238-independent-rereview-probe.test.ts` 只加在该副本，**未改候选业务代码**。
- **裁决：PASS / VALIDATED_CANDIDATE。** 证据上限 **`TESTED`（mock/simulation）**。物理 Postgres 迁移 0059 与浏览器 E2E 仍为 **`UNVERIFIED`**。不是 `INTEGRATION-VERIFIED`、不是 `E2E-VERIFIED`、不是 `PRODUCTION-READY`。未合入 main、未 push、未部署。实施者未自签。移交所有者人类门禁 AP-023801。

## VR-023801 返修核对

| 项   | 要求                                        | 再审结果                                                                                                                                                                                                                                                                                     |
| ---- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1-1 | 生效说明书 GET 必须解析主体并授权           | PASS。`KNOWLEDGE_RELEASE_READ`。独立探针：无 `principalResolver` 不得 200（503 未配置）；护士 403；跨诊所医师 403。                                                                                                                                                                          |
| P1-2 | 审核与审计同一失败关闭事务                  | PASS。仓储 `reviewDrugInstruction` 带 `audit`；内存 `failNextPersistAudit` 后行仍 `DRAFT`，HTTP 503 `KNOWLEDGE_REVIEW_AUDIT_FAILED`。Postgres SQL 在同一 `runKnowledgeWriteTransaction` 中 `UPDATE … review_status='DRAFT'` 再 `insertAudit`。真库事务 `UNVERIFIED`。                        |
| P1-3 | 审核绑定 URL `releaseId`，仅 DRAFT 可审     | PASS。跨批次 instructionId → 404，B 行仍 DRAFT。`REJECTED` 再 `APPROVE` → 409 `KNOWLEDGE_DRUG_INSTRUCTION_NOT_DRAFT`。                                                                                                                                                                       |
| P1-4 | 不得向 ACTIVE 批次导入                      | PASS。ACTIVE 导入 409 `KNOWLEDGE_RELEASE_NOT_STAGED`。                                                                                                                                                                                                                                       |
| P1-5 | 无说明书或缺疗程不得伪造 3 天               | PASS。生成 `instructionStatus: NOT_ESTABLISHED`；无说明书 apply 409 `MEDICATION_CANDIDATE_DURATION_NOT_ESTABLISHED` 且不 `saveDraft`。缺 `minDurationDays` 时 `dosageInstruction.durationDays` 不是 `"3"`，apply 409 且不写草稿。合成 proposer 不再发明 oral/bid/3。                         |
| P2-6 | 写入鉴权、auditId、自审隔离、文档、去 `any` | PASS。导入改 `KNOWLEDGE_RELEASE_REVIEW`；body 强制 UUID `auditId`；`release.importedBy === principal.id` → 403；`docs/05/06/07/16` 已写契约；`KnowledgeDrugInstructionDbRow` 替代 `any`；`pediatricDosage.allowed === true`；`ORDER BY i.created_at DESC`；证据 `contentSha256` 为真实哈希。 |

## 已验证正向边界

- 护士审核仍 403。有完整 `minDurationDays` 的生效说明书可注入 L4 并写入草稿。
- 说明书不写入患者记录。未改 `clinic.p0.core` v1。不自动签方或发药。
- 导入仍强制 `DRAFT`。`findActive` 仍要求说明书 `APPROVED` 且批次 `ACTIVE + APPROVED`。

## 剩余风险（不阻断本次 PASS）

- 无说明书时若调用方 proposer 自带 `catalogBoundUsage`，生成结果仍可能带剂量展示，但 `instructionStatus` 为 `NOT_ESTABLISHED`，apply 仍因缺疗程拒绝。当前软件切片合成 proposer 已改为不发明剂量。
- 缺 `minDurationDays` 时，独立探针看到 apply 409 `MEDICATION_CANDIDATE_BLOCKED`（安全行疗程缺失），实施者用例为 `DURATION_NOT_ESTABLISHED`。两条路径均不写草稿、均不填 `"3"`。
- apply 在已有疗程后仍保留 `route ?? "oral"` / `frequency ?? "bid"` / `doseAmount ?? "1"` 死分支；当前说明书校验要求这些字段，不构成本次 FAIL。
- 导入/审核要求 body `auditId`，未再要求 HTTP `Idempotency-Key` 与 `COMMIT` 不明的独立 `OUTCOME_UNKNOWN` 码（不明提交仍可能被映射为 503 `KNOWLEDGE_REVIEW_AUDIT_FAILED`）。与 ACI-0235 方剂写入相比偏弱，但是审计失败已回滚。
- 真实 Postgres 0059 与 `reviewDrugInstruction` 同事务：`UNVERIFIED`。

## 独立执行

- 隔离 `HEAD=30c358a55b085ab21123096fe512a3ef789461a7`，父 `79310c86`，`git diff --check` PASS。
- `corepack pnpm install --frozen-lockfile --offline` PASS。
- 定向 4 文件 **47 tests PASS**。
- 独立探针 **11/11 PASS**。
- 相关回归 3 文件 **25 PASS**。
- 全量 Integration（排除临时探针）：**192 files passed，1300 tests passed，25 skipped**。
- Integration `tsc --noEmit` PASS；改动 TS ESLint PASS；改动 TS/MD Prettier PASS。
- 治理四检在共享工作树写入本报告后执行。
- 真实 Postgres、浏览器 E2E、全量 `pnpm verify`、merge/push/deploy：`NOT_RUN`。

## 下一步

工单 `VALIDATED_CANDIDATE`。移交 `project_owner@ai-clinic-os` 办理 AP-023801。未获所有者最终验收与授权前，严禁 merge 到 main、push 到 GitHub 或部署。
