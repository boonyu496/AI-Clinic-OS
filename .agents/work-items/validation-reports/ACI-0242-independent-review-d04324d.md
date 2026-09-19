# ACI-0242 K1 真实许可西药知识导入门禁与撤回重放独立复核报告（exact SHA d04324d）

- 复核身份：`antigravity@host`（工单指定独立复核人，非实施者 `cursor@host`）；2026-09-19，Asia/Shanghai。
- 候选分支与提交：
  - 候选代码 SHA：`9686c38167a83c1a860227059aeab07357b1e852`（返修实施提交）
  - 治理冻结 tip：`d04324d9bf2a0460a6dbc39e372829ebb26f4bc7`（直接父提交为 `9686c38`）
  - 叠接前序提交：`02b29f7b8f9bb91282378ceb93a87fb7bdef1cca`（`codex@vm` 失败复核节点）
  - 业务基线 Parent SHA：`ecf5bb37c9e7066c233bc99df8dd9f9b188f70d8`（ACI-0241 R1 验证通过 tip）
  - 隔离目录：`C:/Temp/clinic-aci0242-k1`，detached 检出 exact SHA `d04324d9bf2a0460a6dbc39e372829ebb26f4bc7`。
- 变更范围与格式一致性：
  - 实施提交 `ecf5bb3..9686c38` 涉及 12 个文件，与 AgentOutput `changed_paths` **100% 吻合**。
  - 治理提交 `9686c38..d04324d` 涉及 6 个治理文件，与 AgentOutput `stamp_paths` **100% 吻合**。
  - `git diff --check ecf5bb3..d04324d` 零空白符问题，零冲突标记。
  - 全量 30 个格式化受支持文件 `prettier --check` 全部通过。
- 裁决结论：**PASS / VALIDATED_CANDIDATE**。
  - 证据等级：**`INTEGRATION-VERIFIED`（仅针对隔离 Postgres 物理缺包失败关闭与探针撤回原键重放）**，其余领域/路由/测试为 **`TESTED`**。
  - 缺口与保留项：实际许可发布清单保持 **`BLOCKED`**；真实 Medplum/FHIR 与浏览器 E2E 确认记录为 **`NOT_TESTED`**；不是 `PRODUCTION-READY`；K1 内容门仍为 `BLOCKED`。
  - 严禁自行 merge/push/deploy；实施者未自签。移交项目所有者人类门禁（`project_owner@ai-clinic-os`）。

---

## 1. 核心业务、契约与前序缺陷返修审查核验

| #   | 核心契约与缺陷返修要求                                    | 独立复验取证与断言核对                                                                                                                                                                                                                                                                                                                                                                                                                                                | 裁决 |
| --- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 1   | **P1-1 缺陷修复：撤回原 auditId 重放幂等与 409 冲突保护** | **PASS**。`knowledge-review-entry.ts:380-422` 在写失败审计前，优先根据 tenant/clinic + `auditId` 检索既有审计记录。若已存在且同一 release、同一 actor 且 `eventType === "KNOWLEDGE_RELEASE_REVOKED"`，则判定为原操作成功重放，直接返回既有 `release` 与 `audit`，不再调用 `persistAudit`，彻底消除 `knowledge_ingestion_audit_pkey` 主键冲突；若既有审计与当前请求的 releaseId 或 actorId 不一致，抛出 409 `KNOWLEDGE_ID_CONFLICT` 并拒绝写入失败审计，状态保持不变。 |
| 2   | **P1-2 缺陷修复：许可 allowlist 工件贯通实际导入入口**    | **PASS**。`knowledge-western-ingestion.ts` 提供 `parseWesternLicensedAllowlist`，对配置工件执行 schemaVersion、字段及 licensePack 强校验。`stage-western-knowledge.ts:137-155` 读取配置路径并解析 allowlist，显式注入 `importWesternKnowledgeMergedFile` 与 `importWesternLicensedKnowledge`。领域层删除硬编码空常量；无所有者许可包时，运行时严格 fail closed 返回 409 `KNOWLEDGE_LICENSE_PACK_REQUIRED`。                                                           |
| 3   | **文档与权限同步（docs/09, docs/10）**                    | **PASS**。`docs/09-RBAC-PERMISSIONS.md` 明确增加 `knowledge:revoke` 权限条目；`docs/10-AUDIT-SPEC.md` 完整补充 `KNOWLEDGE_RELEASE_REVOKED` 与 `KNOWLEDGE_RELEASE_REVOKE_FAILED` 审计事件规范、原键重放及冲突保护语义。                                                                                                                                                                                                                                                |
| 4   | **AgentOutput 口径分离与格式合规**                        | **PASS**。`agent-outputs/ACI-0242.json` 明确标注 `code_sha`（实施提交 `9686c38`）与 `review_scope_note`，将 12 个实施变更路径与 6 个治理 stamp 路径清晰拆分；前序审查指出的 trailing whitespace 与 Prettier 格式全部修复。                                                                                                                                                                                                                                            |
| 5   | **实际许可发布清单真实性边界（Fail-Closed）**             | **PASS**。`.agents/work-items/evidence/ACI-0242-k1-publish-list.json` 状态为 `BLOCKED`，行数为空，显式记录“所有者未提供许可包与西药清单”。测试中使用合成探针验证撤回链路，未把合成探针或官方身份伪造成真实许可知识，K1 内容门保持安全锁闭。                                                                                                                                                                                                                           |
| 6   | **撤回后检索隔离**                                        | **PASS**。物理 Postgres 测试与单元测试均验证：批次执行 `revoke` 后，状态变为 `REVOKED`，`listPublishedKnowledgeIdentities` 返回空数组，撤回批次内的药品不再进入临床检索候选。                                                                                                                                                                                                                                                                                         |

---

## 2. 独立执行验证命令与结果

所有命令均在隔离工作树 `C:/Temp/clinic-aci0242-k1`（exact SHA `d04324d`）独立执行：

1. **Integration 候选及撤回定向测试**：
   - 命令：`node ./node_modules/vitest/vitest.mjs run src/domain/knowledge-western-licensed-import.test.ts src/domain/knowledge-review.test.ts src/domain/knowledge-retrieval-entry.test.ts src/routes/knowledge-releases.test.ts src/database/stage-western-knowledge.test.ts`
   - 结果：**PASS**（5 files, 45 passed, 1.92s）。
2. **知识库全量回归套件**：
   - 命令：`node ./node_modules/vitest/vitest.mjs run knowledge`
   - 结果：**PASS**（26 passed, 1 skipped, 165 passed tests, 2.79s）。
3. **Integration TypeScript 严格类型检查**：
   - 命令：`node ./node_modules/typescript/bin/tsc --noEmit`
   - 结果：**PASS**（0 error, 0 warning）。
4. **代码规范与格式检查**：
   - ESLint（8 个变更 TS 文件）：**PASS**（0 error, 0 warning）。
   - Prettier（30 个变更文件）：**PASS**（`All matched files use Prettier code style!`）。
   - `git diff --check ecf5bb3..d04324d`：**PASS**（零空白错误，零冲突标记）。
5. **隔离环境 Host Postgres 17 容器迁移与撤回实验室**：
   - 命令：`node scripts/migration-lab/run-aci0242-host-postgres.mjs`
   - 过程：拉起临时 Postgres 17 容器，全量执行 0001～0060 数据库迁移，执行 `aci0242-postgres-licensed.test.ts`，验证真实缺包导入 409 拒绝、探针入库发布、发布后可检索、异载荷 409 冲突拒绝、首次撤回成功、撤回后不可检索、同原键重放撤回 200 且无重复审计、验证容器销毁无残留。
   - 结果：**PASS**（`{"workItemId":"ACI-0242","status":"PASS","evidenceLevel":"ISOLATED_POSTGRES","licensedPublishList":"BLOCKED","westernIngestOriginalKeyReplay":"BLOCKED","container":"aci0242-pg-...","cleanupVerified":true,"productionReady":false}`）。
6. **治理与工作项四检**：
   - `node .agents/scripts/check-work-items.mjs` -> **PASS** (`CONSTRUCTION_WORK_ITEMS=PASS`)
   - `node .agents/scripts/check-handoffs.mjs` -> **PASS** (`HANDOFF_CONTINUITY=PASS`)
   - `node .agents/scripts/check-governance.mjs` -> **PASS** (`AGENT_GOVERNANCE_CONSTRUCTION=PASS`)
   - `node .agents/scripts/check-sensitive-logs.mjs --self-test && node .agents/scripts/check-sensitive-logs.mjs` -> **PASS** (`SENSITIVE_LOG_SCAN=PASS`)

---

## 3. 证据等级与未验证边界（不假装全绿）

- **证据等级认定**：
  - 隔离 Postgres 物理缺包拒绝与探针撤回重放：**`INTEGRATION-VERIFIED`**。
  - 领域、路由与测试套件：**`TESTED`**。
- **客观未测项与阻断项**：
  - **实际西药许可发布清单（BLOCKED）**：所有者未提供真实许可包与西药清单，实际发布清单保持 `BLOCKED`。
  - **真实外部集成（NOT_TESTED）**：真实 Medplum 服务与物理患者档案未接入。
  - **真实端到端（NOT_TESTED）**：真实多端浏览器 Playwright E2E 未测试。
  - **西药 Ingest 原键重放（BLOCKED）**：西药 Ingest 批次原键重放仍保持阻断状态。
  - **前置工单门禁（PENDING）**：ACI-0239 待 AP-023901，ACI-0240 待 AP-024001，ACI-0241 待 AP-024101。
  - **生产就绪度**：`productionReady: false`，非生产就绪。

---

## 4. 结论与移交

- 裁决：**PASS / VALIDATED_CANDIDATE**
- 报告 ID：`VR-024201`
- 移交主体：项目所有者 `project_owner@ai-clinic-os`（人类门禁）。
- 约束提醒：未获项目所有者最终验收（AP-024201）前，严格禁止合入 main、推送到远程仓库或执行生产部署；不得将合成探针演练升级为真实知识发布。
