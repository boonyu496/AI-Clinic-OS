# ACI-0242 exact SHA 技术复核（codex@vm）

- 复核身份：`codex@vm`（非实施者，但不是工单指定的 `antigravity@host`；本报告不冒充 `VR-024201`）
- 复核时间：2026-09-19 14:53 GMT+8
- exact SHA：`02b29f7b8f9bb91282378ceb93a87fb7bdef1cca`
- 实施提交：`c96fc2709b33ed48ba12b8854ff4d29816af544a`
- 业务父提交：`ecf5bb37c9e7066c233bc99df8dd9f9b188f70d8`
- 结论：**REQUEST_CHANGES / FAIL**
- 本轮独立证据上限：领域/路由 **`TESTED`**。本机无 Docker CLI/Engine，无法刷新物理 PostgreSQL 证据；浏览器 E2E、真实许可包、医师内容审核均未验证。不是 `PRODUCTION-READY`，K1 内容门仍为 `BLOCKED`。

## 阻断发现

### P1-1 撤回成功后使用原 `auditId` 重放会撞审计主键，无法按接口提示完成安全对账

`revokeClinicKnowledgeRelease` 在读取到已经 `REVOKED` 的批次后，先由领域层返回状态非法，再在 `services/integration/src/domain/knowledge-review-entry.ts:419-420` 尝试以同一个 `auditId` 写 `KNOWLEDGE_RELEASE_REVOKE_FAILED`。第一次成功撤回已经用该 ID 写入 `KNOWLEDGE_RELEASE_REVOKED`，因此重放会撞 `knowledge_ingestion_audit_pkey`；路由最终把它包装为 `503 KNOWLEDGE_REVOKE_OUTCOME_UNKNOWN`。

独立临时探针执行“第一次撤回成功 → 相同 release、actor、auditId 原键重放”，第二次调用实际抛出：

```text
KnowledgeIdentityConflictError: 唯一约束冲突: knowledge_ingestion_audit_pkey
at InMemoryKnowledgeReferenceCatalogRepository.persistAudit (...:259)
at revokeClinicKnowledgeRelease (...:420)
```

影响：客户端严格遵守接口文档“保留原 `auditId`、不要换新键盲重试”时仍无法得到已成功结果，且会把已完成撤回错误升级为结果不明；这违反独立复核协议的原键只读核对要求。候选测试只覆盖单次撤回，没有覆盖成功响应丢失后的原键重放。

最小修复：在终态非法判断和失败审计写入前，按 tenant/clinic + `auditId` 读取既有审计并核对操作身份。若同一操作已存在 `KNOWLEDGE_RELEASE_REVOKED` 且批次为 `REVOKED`，返回既有成功结果且不得新增审计；若同键对应不同 release/actor/操作，返回稳定的 409 幂等冲突，不得改状态。补充内存、路由及真实 PostgreSQL 三层测试：同键同操作重放为 200 且仅一条成功审计；同键异操作为 409；COMMIT 回执丢失后原键重放可收敛。

### P1-2 提交的许可 allowlist 工件没有接入实际导入入口，填充工件也不会开启许可导入

文档把 `tools/knowledge-ingestion/fixtures/wp21-licensed-import-allowlist.json` 描述为许可入口，但运行时代码没有读取或注入该工件：

- `services/integration/src/domain/knowledge-western-ingestion.ts:156-163` 另行硬编码一份 `westernKnowledgeWp21LicensedAllowlist`，其 `licensePack=null`、`productLinks=[]`。
- `services/integration/src/domain/knowledge-western-import-entry.ts:1275` 调用 `evaluateWesternLicensedImportGate` 时没有传入 allowlist，因此永远使用上述硬编码空值。
- 正向许可包测试只在纯函数测试中注入 `testPackAllowlist`；实际 `importWesternLicensedKnowledge` 入口只测试缺包拒绝。

影响：将来所有者按工件结构补齐真实许可包和小批量药品清单，生产导入入口仍稳定返回 `KNOWLEDGE_LICENSE_PACK_REQUIRED`；JSON 工件与硬编码常量形成两个真相源，测试正向绿不能证明实际入口可消费批准工件。当前空表仍然安全失败关闭，但“许可入口”尚未形成可用纵向链路。

最小修复：保留领域层纯函数，把经过 schema 校验、来源/hash 校验的唯一许可配置由基础设施/工具入口显式注入 `importWesternLicensedKnowledge`；不得在领域层直接读文件，也不得保留第二份手写常量。真实包尚未提供时默认仍为空并 fail closed。补充“同一个已批准工件 → 实际 merged-file/import 入口 → STAGED+DRAFT”的测试；物理 PostgreSQL 正向测试只能在所有者提供真实授权包后运行，合成注入只能标 `TESTED`。

## 治理、格式与证据边界

1. `git diff --check ecf5bb37..02b29f7` 失败：`AI-HANDOFF.md:5794` 有 trailing whitespace。
2. 对 exact SHA 变更中 Prettier 支持的文件执行检查，`.agents/work-items/handoffs/HANDOFF-INDEX.md` 与 `services/integration/src/testing/aci0242-postgres-licensed.test.ts` 未通过。
3. AgentOutput 的 20 个 `changed_paths` 与 `ecf5bb37..c96fc270` 实施提交完全吻合；但 exact SHA 的治理冻结提交另含 8 个路径。按独立复核协议对 `parent..exact HEAD` 逐项核对时，这 8 个路径未体现在 AgentOutput：`.agents/work-items/ACI-0242.json`、AgentOutput 自身、任务 handoff/index、human gate、task request、`AI-HANDOFF.md`、执行规范。若 AgentOutput 约定只列 `base_sha..code_sha`，应在协议/字段中明确，不能同时声称 exact-tip 全范围已经对齐。
4. 新增撤回权限与审计语义只更新了 `docs/05-*`、`docs/06-*`、`docs/16-*`；`docs/09-RBAC-PERMISSIONS.md` 仍只描述 review/publish，`docs/10-AUDIT-SPEC.md` 没有记录 `KNOWLEDGE_RELEASE_REVOKED`、`KNOWLEDGE_RELEASE_REVOKE_FAILED` 及 outcome-unknown/replay 约束。应按仓库宪法同步权限/审计基线。
5. 候选的 PostgreSQL 测试 `aci0242-postgres-licensed.test.ts:99-140` 先断言真实许可导入因缺包而失败，随后直接调用 repository `saveStagedRelease` 注入软件探针，再审核、发布和撤回。因此可支持的表述是“物理库缺包失败关闭 + 手工探针撤回”，不能表述为“真实许可导入路径成功”。实际发布清单仍为空且 `BLOCKED`。

## 独立执行结果

- exact SHA 与父链：PASS；`02b29f7` 的父提交为 `c96fc270`，后者叠在 `ecf5bb37` 上；复核树在探针删除后恢复 clean。
- 依赖：bundled Node `v24.19.0`、pnpm `11.19.0`，`pnpm install --frozen-lockfile --offline` PASS。
- 候选定向测试：4 files / 31 tests PASS。
- 扩展知识回归：9 files / 60 tests PASS。
- Integration `tsc --noEmit`：PASS。
- 改动 TS/MJS ESLint：PASS。
- 治理四检：`check-governance`、`check-work-items`、`check-handoffs`、`check-sensitive-logs` 均 PASS。
- `git diff --check`：FAIL（`AI-HANDOFF.md` trailing whitespace）。
- 改动文件 Prettier：FAIL（2 个文件；SQL 因无 parser 单独排除）。
- 独立原键重放探针：FAIL，稳定复现 P1-1；探针已删除。
- 真实 PostgreSQL 脚本：本轮 **NOT_VERIFIED / ENVIRONMENT_BLOCKED**，返回 `DOCKER_ENGINE_UNAVAILABLE`（`spawnSync docker ENOENT`），未进入迁移/测试；这不是候选代码失败，但不能计为本轮独立真库 PASS。
- 浏览器 E2E、真实 Medplum、真实许可包、医师内容审核：`NOT_TESTED`。

## 裁决与返修验收

当前 exact SHA **不得签发 PASS / VALIDATED_CANDIDATE**，`ACI-0242` 保持 `AWAITING_VALIDATION`，实际发布清单保持 `BLOCKED`。

实施者应在原隔离分支完成以下最小返修并冻结新 exact SHA：

1. 修复撤回原键成功重放和异载荷冲突语义，补内存/路由/PostgreSQL 负例。
2. 让唯一、经校验的许可工件通过显式配置边界进入实际 importer；真实包未提供时继续 fail closed。
3. 同步 `docs/09-*`、`docs/10-*`，修复 exact-tip whitespace/Prettier，并明确 AgentOutput 对 code SHA 与治理 tip 的清单口径。
4. 由工单指定验证主体 `antigravity@host` 在干净隔离树复跑候选、上述负例、真实 PostgreSQL、范围/格式/治理检查，再决定是否签发 `VR-024201`。

未经另授不得 merge、push、deploy，也不得把合成夹具或软件探针升级为 K1 内容门关闭。
