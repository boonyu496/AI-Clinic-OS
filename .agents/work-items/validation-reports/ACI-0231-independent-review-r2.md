# ACI-0231 WP-3.1 独立复核报告（第二轮 R1–R7 返修候选）

- 报告编号：VR-023102
- 工单编号：ACI-0231
- 标题：用药知识 Phase 3 WP-3.1 诊所范围混合知识检索（R1–R7 返修候选）
- 实施主体：`cursor@host`
- 独立复核主体：`antigravity@host`
- 审批主体：`project_owner@ai-clinic-os`
- 被审候选分支：`candidate/knowledge-phase3-wp31`
- 被审代码 SHA：`1760592fe1d5fa518b1762230c785fdae14006e7`
- 交接 tip SHA：`d22a52c740c55cc0e3ac7ae9368a9b03a5b086f5`
- 基底提交：`24d024a319019e1eafdcc7b9b44463b4def36f20`
- 隔离复核环境：`C:\Temp\clinic-aci0231-r2-1760592`（全新隔离克隆，100% clean）
- 最终复核结论：**PASS / AWAITING_HUMAN_GATE**

---

## 1. 复核背景与目标

上一轮复核（VR-023101）中，`codex@host` 针对第一版候选发现并指出了 7 项关键安全与证据缺陷（R1–R7），裁定为 `FAIL / REQUEST_CHANGES`。实施者 `cursor@host` 在隔离分支 `candidate/knowledge-phase3-wp31` 进行了返修并提交冻结代码 SHA `1760592fe1d5fa518b1762230c785fdae14006e7`（tip `d22a52c740c55cc0e3ac7ae9368a9b03a5b086f5`）。
本次复核由 `antigravity@host` 作为独立复核人，依据 `docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` 规范七步法，从合同推导负例，在干净隔离环境中对新候选 SHA 执行全面对抗性复核。

---

## 2. R1–R7 逐项复核核对结果

| 检查项 | 规约要求                                                                                                 | 实际代码实现与对抗性验证                                                                                                                                                                                                                                                                        |       判定        |
| :----- | :------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------: |
| **R1** | 检索只收 ACTIVE 批次里的 APPROVED 子行；审核清单仍能看到 DRAFT                                           | `listPublishedKnowledgeIdentities` 严格过滤 `release.status === 'ACTIVE' && release.reviewStatus === 'APPROVED'`，子行查询限定 `reviewStatus: 'APPROVED'` 并由 `isApprovedPublishedIdentity` 双重守卫；探针实测 ACTIVE 批次中的 DRAFT/REJECTED 子行绝对无法被检索返回；审核清单保持全量子行可见 | **CLOSED / PASS** |
| **R2** | 合成/开放/未核验来源走 KB-SYNTHETIC-TEST，不再标成「药品说明书/药典标准」；Evidence Pack 保留 sourceKind | `resolveKnowledgeDomain` 判定非官方来源统一归入 `KB-SYNTHETIC-TEST`；`domainDisplayLabel` 明确映射为「合成夹具（非官方出处）」或「非官方参考（未核验）」，严禁标为官方标准；`KnowledgeEvidencePackItem` 保留真实 `sourceType: chunk.sourceKind`并在 UI 正确展示                                 | **CLOSED / PASS** |
| **R3** | 向量-only 低于 0.35 结构化弃答                                                                           | `hasRetrievalEvidence` 明确限定向量检索门槛 `MIN_KNOWLEDGE_VECTOR_SCORE = 0.35`；当关键词无命中且余弦相似度低于 0.35 时，探针实测严格 fail-closed 产生 `insufficient` 状态并返回 `INSUFFICIENT_EVIDENCE` 结构化弃答，严禁推送弱相关噪声                                                         | **CLOSED / PASS** |
| **R4** | 手机号/证件/患者上下文不进 embedding；提供方失败回退关键词                                               | 正则 `PATIENT_CONTEXT_QUERY` 识别患者、病历、身份证号、手机号；`knowledgeQueryMayEmbed` 阻断生成向量，探针验证实测零调用外部 provider；provider 报错异常被 `embedKnowledgeTexts` 安全捕获并降级为 `KEYWORD_ONLY` 模式，不阻断接诊                                                               | **CLOSED / PASS** |
| **R5** | embedding index 必须完整、唯一、在范围内                                                                 | `orderValidatedEmbeddings` 强制检查 `payload.data.length === texts.length`、`0 <= index < length`、重复 index 拦截、稀疏缺失拦截与有限浮点数值校验，防范伪造或错位向量响应                                                                                                                      | **CLOSED / PASS** |
| **R6** | 改词、空查询、检索失败会清掉上次出处                                                                     | `KnowledgeRetrievalPanel.tsx` 在 `input.onChange` 时立即调用 `clearCurrentResults()`（清空结果与错误）；检索中途与失败时立即置空旧结果；包含 `searchSeq` 竞态守卫，测试覆盖证明改词或失败后界面绝无幽灵旧出处残留                                                                               | **CLOSED / PASS** |
| **R7** | 代码规范与提交差异检查通过                                                                               | 执行 `git diff --check 24d024a` 零空白告警；`changed_paths` 30/30 路径与 `git diff --name-only 24d024a HEAD` 双向 100% 精确一致，无未声明文件                                                                                                                                                   | **CLOSED / PASS** |

---

## 3. 独立验证与测试执行明细（隔离目录）

1. **依赖安装**：
   - 在全新克隆隔离环境 `C:\Temp\clinic-aci0231-r2-1760592` 执行 `corepack pnpm install --frozen-lockfile`，解析 267 packages，0 download，耗时 3.2s 成功。
2. **集成服务定向单测套件**：
   - 执行 9 个测试文件共 50 项测试（包含 `knowledge-profile`、`knowledge-retrieval`、`knowledge-retrieval-entry`、`openai-compatible-knowledge-embedding-provider`、`knowledge-reference-catalog-repository`、`knowledge-retrieval-chunk-repository`、`knowledge-review`、`knowledge-releases`、`tcm-prescription-safety`），**50/50 全部 PASS**。
3. **前端知识检索与审核面板单测套件**：
   - 执行 `KnowledgeRetrievalPanel.test.tsx` 与 `KnowledgeReviewPanel.test.tsx`，**13/13 全部 PASS**。
4. **前端全量单测套件无回归验证**：
   - 运行 `@ai-clinic/doctor-web` 全套单测，**34 个测试文件、188 项测试 100% 全部 PASS**。
5. **双端静态类型检查**：
   - `doctor-web`: `tsc --noEmit` **PASS**；
   - `integration`: `tsc --noEmit` **PASS**。
6. **工程治理与合规检查**：
   - `check-work-items.mjs`: `CONSTRUCTION_WORK_ITEMS=PASS`；
   - `check-governance.mjs`: `AGENT_GOVERNANCE_CONSTRUCTION=PASS`；
   - `check-handoffs.mjs`: `HANDOFF_CONTINUITY=PASS (tasks=104)`；
   - `check-sensitive-logs.mjs`: `SENSITIVE_LOG_SCAN=PASS`。
7. **独立对抗性探针验证**：
   - 编写并运行专用对抗测试套件（`Probe 1` 拦截 ACTIVE 批次内草稿、`Probe 2` 阻断合成数据伪造为官方药典说明书、`Probe 3` 向量相似度 0.34 弃答拦截、`Probe 4` 手机号身份证正则阻断），**4/4 全部 PASS**。临时探针已于测试后彻底清理。

---

## 4. 边界与未完成项风险声明

1. **未接入真实外部服务**：
   - 本次复核在假数据与内存/离线环境进行，真实物理 PostgreSQL 17 下的 `0051_knowledge_retrieval_chunk.sql` 物理迁移及真实的 pgvector 索引性能未完成现场物理验证；
   - 真实外部 OpenAI 兼容向量提供方 API 端点及真实多端浏览器 E2E 走查未执行。
2. **临床安全红线守卫**：
   - 检索功能严格属于 **L0 信息检索**，提供出处参考，**绝非 L4 用药推荐**；
   - `ADR-035` 保持 `Proposed`，严禁在未经过完整会签与独立 ADR 接受记录前实现 L4 API 或自动绑定推荐；
   - 知识库参考严格隔离在单个诊所内，不进入平台公共知识，不影响 Medplum 临床事实或 ERP 经营事实。

---

## 5. 复核结论与下一步建议

- 结论：**PASS**。ACI-0231 WP-3.1 返修候选完全满足 R1–R7 全部关闭条件，工单保持 `AWAITING_VALIDATION`，实施者未自我验收，未执行 push/merge/deploy。
- 下一步建议：提交项目所有者（`project_owner@ai-clinic-os`）进行人类门禁审查；获得显式门禁合入授权后方可合入 `main`。
