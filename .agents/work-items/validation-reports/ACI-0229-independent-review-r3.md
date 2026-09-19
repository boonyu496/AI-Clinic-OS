# ACI-0229 / WP-2.2 第三轮 exact SHA 独立复核

- 独立复核者：`antigravity@host`；被审实施者：`cursor@host`。
- 被审候选：`5386fcaaa0f002c3b32e1c99e2d4054086ac6b26`（分支 `candidate/knowledge-phase2-wp22`）；父提交为已验证通过的 WP-2.1 `fded750448ed6d7c30e8e35beabbdc6a30529f71`；时间：2026-09-17 Asia/Shanghai。
- 隔离复核环境：从共享 Git 对象克隆至全新临时目录 `C:/Temp/clinic-aci0229-r3-5386fca`，detached checkout exact SHA `5386fcaaa0f002c3b32e1c99e2d4054086ac6b26`，工作树 100% clean（`git status --short` 零输出）；未切换共享 dirty main，未读实施者未提交内容，未修改候选业务代码；复核结束后临时目录已彻底递归清理。
- **第三轮复核结论：PASS。**

## 检查项目精确记录

### 1. 环境与提交精确性

| 检查                                | 结果                                                  |
| ----------------------------------- | ----------------------------------------------------- |
| Clone + detached checkout exact SHA | PASS，HEAD=`5386fcaaa0f002c3b32e1c99e2d4054086ac6b26` |
| 父提交                              | PASS，`fded750448ed6d7c30e8e35beabbdc6a30529f71`      |
| 工作树状态                          | PASS，100% clean（无未提交文件）                      |
| `git diff --check fded750..5386fca` | PASS，零告警                                          |
| 改动路径清单                        | PASS，27/27 精确匹配 AgentOutput changed_paths        |
| 离线依赖安装                        | PASS，全部 cached，0 downloads，lockfile 零改动       |

### 2. 分层测试

| 测试层                  | 命令                                                         | 结果                                |
| ----------------------- | ------------------------------------------------------------ | ----------------------------------- |
| Python 合成知识导入套件 | `pytest test_ingestion_scaffold.py`                          | **27 / 27 PASS**                    |
| WP-2.2 定向 Vitest      | 3 个 WP-2.2 测试文件                                         | **10 / 10 PASS**                    |
| WP-2.1 回归 Vitest      | 3 个 WP-2.1 测试文件                                         | **23 / 23 PASS**                    |
| Integration 全套        | `pnpm --filter @ai-clinic/integration run test`（180 files） | **1130 PASS，20 SKIPPED，0 FAILED** |
| TypeScript typecheck    | `tsc --noEmit`                                               | **PASS（exit 0）**                  |
| WorkItem 自哈希与治理   | `corepack pnpm validate:work-items`                          | **CONSTRUCTION_WORK_ITEMS=PASS**    |

### 3. 治理密码级核验

| 核验项                               | 结果                                                                        |
| ------------------------------------ | --------------------------------------------------------------------------- |
| `ACI-0229.json` 自哈希               | MATCH（`d78979121e24e0311c2ea4663fadb800ee58ba9c6954f81a9610e018669e7ce4`） |
| `ACI-0229.json`（TaskRequest）自哈希 | MATCH（`96b91f01962ab8f3526cd7d2513a45dd8af257fd3a9b271e64c9091768bd839f`） |
| `ACI-0229.json`（AgentOutput）自哈希 | MATCH（`6032c6e707775d96486fb4afd8f2b36d6c7b00ae7dc9d38469865177e3220dfd`） |
| AgentOutput changed_paths 文件存在性 | 27 / 27 全部存在                                                            |

### 4. 第三轮独立对抗性静态探针（全新探针集）

本轮全部探针为独立代码结构审计，不依赖实施者自测：

**TS 层关键拒绝路径（knowledge-tcm-ingestion.ts）：**

| 探针                      | 核验内容                                                                                                       | 结果 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- | ---- |
| liveClone 拒绝门卫        | `if (command.liveClone)` → `KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED` 在首行                                       | PASS |
| reviewStatus DRAFT 唯一性 | `requestedReviewStatus !== "DRAFT"` → `KNOWLEDGE_REVIEW_NOT_AUTHORIZED`                                        | PASS |
| classicText 版权散文保护  | `originalText !== tcmKnowledgeSyntheticClassicText` → `KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN`                  | PASS |
| 穴位散文保护              | `point.location \|\| point.indications \|\| point.contraindications` → `KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN` | PASS |
| 方剂组成饮片闭环          | `herbCodes.has(part.herbCode)` 否则 → `KNOWLEDGE_AMBIGUOUS_IDENTITY`                                           | PASS |

**TS 层权限与审计（knowledge-tcm-import-entry.ts）：**

| 探针                 | 核验内容                                                                            | 结果             |
| -------------------- | ----------------------------------------------------------------------------------- | ---------------- |
| CLI 角色即时拒绝     | `if (input.claimedActorRole)` → `KNOWLEDGE_ACTOR_NOT_AUTHORIZED` 最优先             | PASS             |
| env 三元允许名单校验 | tenantId / clinicId / actorId 三重 allowlist 检查                                   | PASS（4 处引用） |
| persistStatus 门卫   | `persistStatus !== "NOT_PERSISTED"` → `KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED` + 审计 | PASS             |
| 失败审计记录         | `persistAudit` 在所有失败路径调用                                                   | PASS（6 处调用） |

**WP-2.1 兼容性回归（knowledge-western-import-entry.ts）：**

| 探针            | 核验内容                                           | 结果 |
| --------------- | -------------------------------------------------- | ---- |
| TCM_HERB 仍拒绝 | `TCM_HERB` + `KNOWLEDGE_TCM_HERB_NOT_IN_WP21` 共存 | PASS |

**夹具文件内容审计：**

| 探针                     | 核验内容                                                    | 结果 |
| ------------------------ | ----------------------------------------------------------- | ---- |
| classic-text-sample.json | `originalText` = `"合成示范原文，非古籍全文。"`，无古籍全文 | PASS |
| acupoint-sample.json     | 无 `location`/`indications`/`contraindications` 字段        | PASS |
| `isPatientRecord: false` | 所有领域接口中强制为 `false`                                | PASS |
| 合成代码系统             | `urn:ai-clinic:synthetic-gbt-15657:test` 出现在目录中       | PASS |

**Python 脚本静态探针（import_tcm_reference.py）：**

| 探针                                                                    | 结果 |
| ----------------------------------------------------------------------- | ---- |
| 全部 live clone 标志（4 个）定义并拒绝                                  | PASS |
| `KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED` 错误码                           | PASS |
| `合成示范原文，非古籍全文。` 精确字面量                                 | PASS |
| 散文拦截（`assert_no_prose` / `KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN`） | PASS |
| 方剂组成 herb 闭环（`herb_codes` + `composition`）                      | PASS |
| 自定义 `--output` 存在时拒绝覆盖                                        | PASS |
| `persistStatus: NOT_PERSISTED` 输出标记                                 | PASS |
| `generatedBy: import_tcm_reference.py` 标记                             | PASS |
| `isPatientRecord: False` 输出字段                                       | PASS |

### 5. 真实性边界声明（遵守 Codex SOP 如实记录）

- 本地无 `psql`/`docker`，未对物理 PostgreSQL 0048 执行真实主键冲突、事务回滚、并发写入及跨诊所隔离验证。当前所有数据库路径仅基于 SQL fake 与内存仓储，**不可声称为 `INTEGRATION-VERIFIED` 或 `PRODUCTION-READY`**。
- `validate:handoffs` 依然因历史基点 `ACI-0226` 缺少 Task handoff 报错（既有阻断，非本工单引入）。
- 知识参考行保持 DRAFT / STAGED 状态，不是患者病历，不写入生产 `clinic.p0.core` v1；ADR-035 保持 Proposed，L4 仍未授权。
- 隔离临时目录 `C:\Temp\clinic-aci0229-r3-5386fca` 已彻底递归清理。

## 结论

**第三轮独立复核结论：PASS。**

候选 `5386fcaaa0f002c3b32e1c99e2d4054086ac6b26` 在 ACI-0229 软件切片验收标准范围内完全合格。三轮累积（VR-022901、VR-022902、VR-022903）均为 PASS，未发现任何回退、旁路或安全边界破坏。

候选具备提交项目所有者（`project_owner@ai-clinic-os`）人类门禁审批条件。本次复核未修改候选业务代码，不自行执行 merge/push/deploy。
