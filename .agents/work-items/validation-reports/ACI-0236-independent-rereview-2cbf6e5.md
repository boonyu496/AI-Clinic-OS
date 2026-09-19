# Validation Report — ACI-0236 (VR-023602)

## 元数据

- 报告编号：VR-023602
- 工单编号：ACI-0236
- 任务标题：WP-2.1 官方基药公开身份 DRAFT 导入软件切片（VR-023601 P1 返修二次复核）
- 风险等级：HIGH
- 实施主体：cursor@host
- 验证主体：antigravity@host（非实施者独立第三方复核）
- 审批主体：project_owner@ai-clinic-os
- 验证模式：MIXED（代码走查 + 独立隔离 Worktree 取证 + 对抗性负例探针）
- 验证裁决：**PASS**（进入人类门禁 AWAITING_HUMAN_GATE / VALIDATED_CANDIDATE）
- 评审对象：返修代码 SHA `2cbf6e5cabe46bcb65fe24ad58df86624a5e1000`（直接父 `ac3ab3172c02ae1798bbc0c43a888a8a75455620`，治理 tip `c614d9944cf713b717f88d72fdb115fb14d761aa`，基线 `4ded989b054b60a1cc73e2c2847ee878437933e2`）
- 证据上限：**TESTED**。真实 PostgreSQL 0058 物理迁移与持久化仍为 **UNVERIFIED**（未配置 TEST_DATABASE_URL），绝非 INTEGRATION-VERIFIED、E2E-VERIFIED 或 PRODUCTION-READY。未合入 main、未 push、未部署。

---

## 一、隔离环境与工作树基线核验

1. 检出环境：在干净隔离目录 `C:\Temp\clinic-aci0236-review-2cbf6e5` 检出 detached HEAD `2cbf6e5cabe46bcb65fe24ad58df86624a5e1000`。
2. 提交节点核对：
   - `git rev-parse HEAD`：`2cbf6e5cabe46bcb65fe24ad58df86624a5e1000`（100% 一致）；
   - `git log -1 --pretty=format:"%P"`：`ac3ab3172c02ae1798bbc0c43a888a8a75455620`（与声明一致）；
   - `git diff --check ac3ab31..HEAD`：PASS，无多余空白符、无冲突标记；
   - 代码范围：全部变更位于工单 `allowed_paths` 内。`in-memory-knowledge-reference-catalog-repository.ts` 归属 `services/integration/src/adapters/construction/**` 允许路径。

---

## 二、VR-023601 三项阻断项（P1）返修核验

### P1-1：未映射 NMPA 不得入库（显式映射核验与失败关闭）

- **复核规则**：Python 合并器和 TS `importWesternOfficialIdentity` 必须对照显式 `productLinks`。伪造 `generatedBy`、未登记批准文号、link 不符、重复 link、纯 NEDL 行夹带批准文号/厂家，必须全部失败关闭，不写入 release 与 child 行。
- **代码实现**：
  1. `tools/knowledge-ingestion/scripts/parse_nedl_identity.py`：`product_links_by_nedl` 增加重复 `nedlCode` 冲突检测及跨码批准文号冲突检测；`merge_official_identity` 强制校验侧车数据源一致性；纯 NEDL 行若夹带批准文号或厂家，坚决抛出 `KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED`；批准文号必须严格取自 NMPA 侧车已核验数据。
  2. `services/integration/src/domain/knowledge-western-import-entry.ts`：`drugsFromOfficialIdentityPayload` 显式比对 `westernKnowledgeWp21OfficialProductLinks`。`NEDL_NMPA_PUBLIC` 必须命中登记 mapping 且批准文号一致；纯 `NEDL_2026` 携带批准文号或厂家拒绝；任何携带批准文号/厂家的行若未在 `productLinks` 登记坚决失败关闭。
- **对抗性探针验证**：
  - PROBE 1.1：`NEDL-W-001` 冒充未登记文号 `国药准字H99999999`，返回 `KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED`，数据库 0 release、0 drug；
  - PROBE 1.2：纯 `NEDL_2026` 携批准文号 `国药准字Z12345678`，返回 `KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED`，0 release；
  - PROBE 1.3：将 `NEDL-W-001` 的合法文号赋给 `NEDL-P-001`，返回 `KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED`，0 release；
  - 角色/租户/诊所越权探针：非白名单租户/诊所或非 `westernKnowledgeFixtureImporterRole` 角色操作，坚决返回 `KNOWLEDGE_ACTOR_NOT_AUTHORIZED`。
- **裁决**：**PASS**。

### P1-2：提交回执丢失保持结果不明（原键只读核对与不明态传播）

- **复核规则**：共享 persist helper 在回执丢失时通过原 `releaseId/auditId` 做只读核对；若真实已写入则记成功，核不实或读取超时则返回 `KNOWLEDGE_WRITE_OUTCOME_UNKNOWN`，绝不得误写 `KNOWLEDGE_RELEASE_IMPORT_FAILED` 审计；CLI 明确要求不得换新键盲重试。
- **代码实现**：
  1. `knowledge-western-import-entry.ts`：新增 `commitStagedWesternKnowledgeRelease` 与 `confirmWesternImportWrite`。当保存事务抛出异常时，先只读检查库中是否存在对应 `releaseId`（STAGED+DRAFT、行数一致）及 `auditId` 成功审计。若核实已写成，返回 staged 成功；若未核实或读取异常，保持 `KNOWLEDGE_WRITE_OUTCOME_UNKNOWN` 并保留原 `auditId`，禁止写假失败审计。
  2. `services/integration/src/database/stage-western-knowledge.ts`：CLI 捕获 `KNOWLEDGE_WRITE_OUTCOME_UNKNOWN` 或对应异常，向操作者明确提示：`KNOWLEDGE_WRITE_OUTCOME_UNKNOWN: ... 请用原 releaseId=... auditId=... 核对，不要换新键盲重试。`。
- **对抗性探针验证**：
  - PROBE 2.1：写事务成功但 Commit ACK 丢失，只读对账确认为成功，审计记录为 `KNOWLEDGE_RELEASE_IMPORTED`，不产生 `IMPORT_FAILED`；
  - PROBE 2.2：写事务未落地且 Commit ACK 丢失，返回 `KNOWLEDGE_WRITE_OUTCOME_UNKNOWN`，库中 0 release、0 audit，无伪造的 `IMPORT_FAILED` 记录，错误信息明确包含“不要换新键盲重试”；
  - 失败审计写入失败探针：若持久化失败审计本身异常，降级返回 `KNOWLEDGE_WRITE_OUTCOME_UNKNOWN`，不伪造成明确导入失败。
- **裁决**：**PASS**。

### P1-3：官方 DRAFT 带可审核锚点（来源 URL/版本/摘录哈希落库）

- **复核规则**：官方 DRAFT 批次写入 `sourceUrl`、`versionLabel`、`sourceRevision`（摘录哈希）；测试夹具标记为 `TEST_EXTRACT_UNVERIFIED`，操作者摘录标记为 `OPERATOR_NOTICE_UNVERIFIED`，不得自称已核验公告。
- **代码实现**：
  1. `parse_nedl_identity.py`：新增 `official_extract_revision` 与 `official_payload_provenance`，自动计算输入摘录的 SHA-256 哈希作为 `sourceRevision`；受控测试夹具写入 `TEST_EXTRACT_UNVERIFIED`，外部传入标记为 `OPERATOR_NOTICE_UNVERIFIED`；
  2. `knowledge-western-import-entry.ts`：`officialReleaseProvenance` 解析 `sourceUrl`、`sourceRevision`、`versionLabel` 并固化至 release 记录；
  3. 门禁防御：任何 payload 自称 `OFFICIAL_VERIFIED` 或非未核验标记的，一律以 `KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED` 拒绝。
- **对抗性探针验证**：
  - PROBE 3.1：正常官方测试 payload 正确落库 `sourceUrl`、`versionLabel` 与 `sourceRevision`（含摘录 SHA），状态固定 `DRAFT`+`STAGED`；
  - PROBE 3.2：自称 `OFFICIAL_NOTICE_VERIFIED` 的 payload 被直接拒绝（`KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED`），报错明确指出“官方身份摘录不得自称为已核验公告”。
- **裁决**：**PASS**。

---

## 三、独立环境命令执行与结果清单

在隔离工作树 `C:\Temp\clinic-aci0236-review-2cbf6e5` 独立执行：

| 检查项               | 命令                                                                                            | 执行结果                     | 耗时/备注                           |
| :------------------- | :---------------------------------------------------------------------------------------------- | :--------------------------- | :---------------------------------- |
| **Python 测试**      | `python tools/knowledge-ingestion/scripts/test_ingestion_scaffold.py`                           | **43 passed**                | 10.45s，覆盖官方与合成脚手架        |
| **Integration 定向** | `pnpm --filter @ai-clinic/integration exec vitest run ...` (5 文件)                             | **38 passed**                | 1.45s，含官方导入、CLI、迁移编号    |
| **Integration 扩展** | `vitest run ...` (8 文件)                                                                       | **62 passed**                | 4.61s，含方剂、审核、发布全链路回归 |
| **独立复核探针**     | `vitest run src/domain/independent-review-probe-2cbf6e5.test.ts`                                | **7 passed**                 | 334ms，7 项对抗性安全负例全绿       |
| **TypeScript 检查**  | `pnpm --filter @ai-clinic/integration exec tsc --noEmit`                                        | **PASS (0 errors)**          | 编译 0 错误                         |
| **代码样式检查**     | `pnpm exec prettier --check ...`                                                                | **PASS**                     | 全部符合 Prettier 规范              |
| **静态语法分析**     | `pnpm exec eslint ...`                                                                          | **PASS (0 errors/warnings)** | 0 报错                              |
| **治理脚本四检**     | `check-governance` / `check-work-items` / `check-handoffs` (109 tasks) / `check-sensitive-logs` | **PASS**                     | 全绿                                |

---

## 四、数据归属、隔离与安全边界核查

1. **数据事实源归属**：官方基药身份参考数据严格存储于 Integration 的 `knowledge_reference_drug` 与 `knowledge_reference_release`，绝非 Medplum 的正式患者病历/处方（`Patient` / `MedicationRequest`），亦非 ERPNext 的库存账。
2. **状态机安全**：导入入口强制固定 `status: "STAGED"` 与 `reviewStatus: "DRAFT"`。没有任何路径会自动跃迁为 `APPROVED` 或 `ACTIVE`。
3. **合成与官方隔离**：官方入口严格拒绝 `SYN-` 前缀和 `NEDL_SYNTHETIC` 数据源；合成入口严格拒绝非 `SYNTHETIC_TEST_ONLY` 与未登记行；两套通道物理分流，互不污染。
4. **探针已清理**：独立复核取证探针文件已在隔离树内彻底删除，未污染代码工作树。

---

## 五、未验证边界与已知局限（必须声明）

1. **真实数据库物理迁移**：未配置真实 PostgreSQL 环境变量（`TEST_DATABASE_URL` 为空），0058 物理迁移仅完成结构与编号单元测试，真实多连接并发持久化与事务锁处于 **UNVERIFIED**；
2. **794 行真实基药目录**：本工单仅为基础软件切片与夹具验证，794 种正式基本药物全文、说明书及 NMPA 真实抓取均 **未入库**；
3. **未跑全量验证**：未跑全仓 `pnpm verify`、未跑浏览器端真实 Playwright E2E、未执行云端部署。

---

## 六、复核结论与移交建议

- **裁决结论**：**PASS**
- **工单流转**：工单 `ACI-0236` 状态流转为 **`VALIDATED_CANDIDATE`**（待人类门禁 `AWAITING_HUMAN_GATE`）。
- **移交对象**：移交项目所有者（`project_owner@ai-clinic-os`）进行人类门禁审查（签署 `AP-023601` 最终验收）。
- **禁止操作**：复核者及实施者严禁自行 merge、push 到 GitHub origin 或部署到生产环境。
