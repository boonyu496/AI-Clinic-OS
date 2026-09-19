# ACI-0238 / P1-B 非实施者独立复核

- 复核身份：`cursor@host`，非实施者 `antigravity@host`；2026-09-18，Asia/Shanghai。
- 被审代码 SHA：`cc6270bb9334d558ac0c362c04f6720412653bab`（`candidate/aci-0238-drug-instruction-review`），直接父提交 `23ed47ea956abdc4bafa166e42b5aa037975a893`。
- AgentOutput `changed_paths` 13 项与 `git diff --name-only 23ed47e..cc6270b` 一致。`git diff --check` 空（PASS）。允许路径中的 `docs/05`、`docs/06`、`docs/07`、`docs/16` **未进入本提交**。
- 隔离目录：`C:\Temp\clinic-aci0238-review-cc6270b` detached 检出 exact SHA。临时探针 `services/integration/src/routes/aci0238-independent-review-probe.test.ts` 只存在于该副本，**未写入候选**。
- **裁决：FAIL / REQUEST_CHANGES。** 工单维持 `AWAITING_VALIDATION`；不合入、不推送、不部署，不自行接受。实施者定向测试全绿不能覆盖下列失败关闭负例。证据上限 mock/simulation；物理 Postgres 迁移 0059 与浏览器 E2E 为 `UNVERIFIED`。不是 `INTEGRATION-VERIFIED`、不是 `E2E-VERIFIED`、不是 `PRODUCTION-READY`。

## 已验证的正向边界

- 加法迁移 0059 建 `knowledge_reference_drug_instruction`，含 `(release_id, tenant_id, clinic_id)` 外键与 `(tenant_id, clinic_id, release_id, drug_code)` 唯一约束；`review_status` 限制 `DRAFT|APPROVED|REJECTED`。
- 领域校验器要求 UUID、tenant/clinic、非空适应证（方案 A 文本 + 可选 ICD-10）、成人剂量正十进制与单位/途径/频次白名单。HTTP 导入把 `reviewStatus` 强制写成 `DRAFT`。
- `findActiveDrugInstruction` 联表要求说明书 `APPROVED` 且批次 `ACTIVE + APPROVED`。路由测试：草稿 404；说明书已批但批次仍 STAGED 404。
- 护士与无执业资格医生审核返回 `403 KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN`。独立探针该项 PASS。
- 有完整 `minDurationDays` 的生效说明书可注入 L4 证据并把该剂量写入处方草稿。L4 仍是草稿，不自动签方或发药。
- 说明书不写入患者记录。未改 `clinic.p0.core` v1。
- 以上仅到静态与 mock/simulation。真实 Postgres 0059 与浏览器 E2E `NOT_RUN`。

## 一次性返修清单

### P1-1：生效说明书 GET 无身份、无授权

`services/integration/src/routes/knowledge-drug-instructions.ts` 的 `GET /v1/knowledge/drugs/:drugCode/instruction` 不调用 `principalResolver`，也不调用 `authorize`。同文件的导入/列表/审核以及既有 `GET /v1/knowledge/releases` 均要求 `KNOWLEDGE_RELEASE_READ`（`DOCTOR + PHYSICIAN`）。

独立探针：不配置 `principalResolver`，只带 `x-tenant-id` / `x-clinic-id`，对已激活说明书返回 **HTTP 200** 与完整成人用法用量。范围完全来自调用方请求头，违反 AGENTS.md「不得只靠调用方提供的 tenant ID」。

修复边界：该 GET 必须解析主体并执行 `KNOWLEDGE_RELEASE_READ`（或更严动作）。无主体、护士、管理员、跨诊所成员 `403`。不得把调用方请求头当成租户证明。

必补测试：无 `principalResolver`、护士、他诊所医师；断言不得 200。

### P1-2：审核成功与审计不在同一失败关闭事务

`reviewDrugInstruction` 先更新 `review_status`，再单独 `persistAudit`。Postgres 实现里 `updateDrugInstructionReviewSql` 与 `persistAudit` 不是同一事务。内存仓储 `failNextPersistAudit` 可模拟审计失败。

独立探针：审计抛错后说明书已是 **`APPROVED`**，HTTP **500**（不是稳定 `503 *_AUDIT_FAILED`）。高风险知识发布在审计失败时未回滚。

修复边界：审核状态变更与成功审计必须同一事务；审计失败回滚为 `DRAFT`，对外 `503` 且不得返回审核成功。`COMMIT` 不明须走既有知识写入的 `OUTCOME_UNKNOWN` / 原 `auditId` 对账，禁止换新 UUID 盲重试。

必补测试：`failNextPersistAudit`（及 Postgres 等价故障）后行仍为 DRAFT、HTTP 503、无成功审核响应。

### P1-3：审核路径不绑定 URL 中的 releaseId

`reviewDrugInstruction` SQL / 内存实现只按 `tenantId + clinicId + instructionId` 更新，忽略路径 `releaseId`。路由在审核前读取 URL 批次，但把该 `releaseId` 只写入审计，不校验说明书所属批次。

独立探针：说明书属于批次 B，经批次 A 的 review URL 审核，返回 **200**，B 的行变为 `APPROVED`，审计记在 A。

修复边界：必须验证 `instruction.releaseId === :releaseId`，否则 404。建议同时限制仅 `DRAFT` 可审，禁止 `REJECTED → APPROVED` 无再导入。

必补测试：跨批次 instructionId；`REJECTED` 再 `APPROVE`；断言不得成功。

### P1-4：可向已 ACTIVE 批次导入说明书

导入只检查批次存在，不要求 `STAGED + DRAFT`。独立探针：对 `ACTIVE + APPROVED` 批次 POST 导入返回 **201**。随后同一执业医师可把新行审成 `APPROVED`，`findActive` 立即对 L4 可见，绕过批次再审/再发布。

修复边界：结构化说明书导入仅允许 `STAGED` 且审核中的批次（至少 `status=STAGED`）。已 ACTIVE 批次不得追加说明书；新版本走新批次。

必补测试：ACTIVE 导入 409；STAGED 导入 201。

### P1-5：无疗程或无生效说明书时伪造 durationDays=3

工单禁止「在无生效说明书时向医生推荐伪造剂量」，验收要求「无说明书时明确出处未建立」。

`medication-candidates.ts` 在 enrich 与 apply 均使用 `minDurationDays ?? 3`。apply 在无说明书时继续用 `route ?? "oral"`、`frequency ?? "bid"`、`durationDays ?? "3"`、`doseAmount ?? strength ?? "1"`。

独立探针：生效说明书缺 `minDurationDays` 时 apply 草稿行 **`durationDays: "3"`**。无说明书时生成结果没有 `NOT_ESTABLISHED` / 出处未建立字段（`instructionStatus` 等为 `undefined`）。合成 proposer 仍可带 `catalogBoundUsage` oral/bid/3 展示给医生。

修复边界：缺 `minDurationDays` 不得填 3；无生效说明书时不得把目录强度或硬编码 oral/bid/3 标成说明书用法。生成必须显式 `instructionStatus: NOT_ESTABLISHED`（或等价弃答）。apply 在无生效说明书标准用法时不得把伪造疗程写入草稿。

必补测试：缺 `minDurationDays` 不得出现 `"3"`；无说明书生成带出处未建立；apply 不得保存伪造疗程。

### P2-6：导入动作用 READ、无幂等键、无说明书级导入者自审隔离、文档未同步

- 导入授权为 `KNOWLEDGE_RELEASE_READ` 而非写入动作（当前角色集合与 REVIEW 相同，不扩大角色，但目录语义错误）。
- 导入/审核不要求 `Idempotency-Key`；缺 `auditId` 时 `crypto.randomUUID()`，与 ACI-0235 知识写入对账合同不一致。
- 说明书行无 `importedBy`；同一医师可导入并立即自审。第三方差 `release.importedBy` 自审禁令未复用。
- `docs/05`、`06`、`07`、`16` 在允许路径内但本提交未改。`HANDOFF-INDEX` 仍写 ACI-0238 `IN_PROGRESS`。
- 新 `mapDrugInstructionRow` 使用 `any`（切片 ESLint 2 error）。证据 `contentSha256: ""`。`pediatricDosage.allowed` 用 `Boolean()`。`findActiveDrugInstructionSql` `LIMIT 1` 无 `ORDER BY`。

修复边界：导入改写入动作；写路径要幂等键与 outcome-unknown；文档与索引与工单状态对齐；去掉新 `any`；缺哈希不得空串冒充出处。

## 独立执行与证据等级

- 隔离 `HEAD=cc6270bb9334d558ac0c362c04f6720412653bab`，父 `23ed47ea956abdc4bafa166e42b5aa037975a893`，`git diff --check` PASS。changed_paths 13/13。
- `corepack pnpm install --frozen-lockfile --offline` PASS。
- 实施者定向 4 文件：**38 tests PASS**。
- 独立探针 7 项：**6 FAIL / 1 PASS**（护士 403 PASS；P1-1～P1-5 及跨批次审核 FAIL）。
- 相关回归：`knowledge-releases` + `knowledge-review` **16 PASS**。
- 全量 Integration（排除临时探针）：**192 files passed，1291 tests passed，25 skipped**。
- Integration `tsc --noEmit` PASS。改动 TS Prettier PASS。切片 ESLint 对 `mapDrugInstructionRow` 的 `any` FAIL。
- 物理 Postgres 0059、浏览器 E2E、全量 `pnpm verify`、merge/push/deploy：`NOT_RUN`。
- 治理四检在共享工作树写入本报告后执行。

## 下一次交接要求

实施者只在受控隔离候选内按 P1-1 至 P2-6 一次性修复，保留工单非目标：不入库未授权商业正文、不把说明书写入患者记录、不自动审核发布、护士不得审核、不自签/merge/push/deploy。交付新 code SHA、parent SHA、更新后的 `changed_paths` 与正式负例。由非实施者对 exact SHA 再审。在此之前工单继续 `AWAITING_VALIDATION`。
