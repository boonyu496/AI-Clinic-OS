# ADR-038：官方基药公开身份摄取（软件切片）

- **状态：** `Accepted` — 仅软件切片与官方形态测试摘录；未授权生产、未合入 `main`、未部署、不是 794 种已填充
- **日期：** 2026-09-18
- **关联工作包：** Knowledge Phase 2 WP-2.1 真实身份填充通道（ACI-0236）；衔接 ADR-001 / `docs/06-KNOWLEDGE-ARCHITECTURE.md` / `docs/implementation_plan.md` WP-2.1
- **决策人：** 项目所有者（软件切片）。诊所医生审核发布仍走既有 WP-2.3。
- **前置条件：** 所有者选择官方 NEDL/NMPA 公开身份 DRAFT 导入。本 ADR 不自动批准说明书正文、自动 `APPROVED`/`ACTIVE`、中药包会签或上线。

## 背景与问题

WP-2.1 现有入口只接受 `SYNTHETIC_TEST_ONLY` 与硬编码两行合成目录。794 种官方身份不能写进 TypeScript 目录，也不能打开合成入口。需要一条**平行官方身份通道**：把国家基本药物目录公开身份（及可选 NMPA 公开字段）导入 Integration 知识参考层，状态固定 `DRAFT + STAGED`。

## 已接受决策（软件切片）

1. **数据归属：** 官方身份写入既有 0048 `knowledge_ingestion_release` + `knowledge_reference_drug`。这是知识参考层，不是 Patient / Encounter / MedicationRequest，不是 ERP 库存或价目。
2. **主数据是 NEDL 身份，不是说明书。** 允许 `nedlCode`、`genericName`、`drugType`（仅 `WESTERN` | `TCM_PATENT`）、剂型/规格、拼音。禁止 `indications` / `labelProse` / 说明书正文。`TCM_HERB` 失败关闭。
3. **许可与来源：** `source_kind=OFFICIAL`，`license_kind=OFFICIAL_PUBLIC_NOTICE`（加法迁移 0058，不改写 0048 原文）。含 NMPA 侧车时 release 仍锚定 NEDL；行级 `data_source` 为 `NEDL_2026` 或 `NEDL_NMPA_PUBLIC`。
4. **生命周期：** 导入固定 `review_status=DRAFT` 且 `status=STAGED`。不得自动 `APPROVED` / `ACTIVE`。诊所医生审核发布仍走 WP-2.3。DRAFT 行不得进入 WP-3.1 检索，也不得显示为已核验说明书。医生审核发布后 `sourceKind=OFFICIAL` 才可标 `KB-DRUG-OFFICIAL`。
5. **合成入口不得放宽。** `importWesternKnowledgeFixtures` 仍只接受 `nedl-2026-synthetic` 与硬编码两行。官方走 `importWesternOfficialIdentity`。
6. **操作者提供结构化摘录为默认。** `parse_nedl_identity.py` 读取 git-ignored JSON/CSV。扫描件/无法解析失败关闭，禁止猜行。仓库只提交 2–3 行官方形态测试夹具。794 行正文与 PDF 不进 git。
7. **Live PDF 下载默认关。** 仅 `--live-nedl-pdf --accept-public-policy` 才允许从卫健委公开文件落到 git-ignored `data/raw/`。合成导入脚本的 `--live-nedl-pdf` 继续拒绝。HTTP 403/412/429 失败关闭。禁止登录/验证码/限流绕过。
8. **NMPA 为可选侧车。** 合并只能走显式 `productLinks`（`nedlCode → approvalNumber`），禁止按通用名猜测。未映射基药行仍可纯 NEDL 入库。同名不同文号不得静默覆盖。
9. **编码规则。** 官方 `nedlCode` 不得使用 `SYN-` 前缀；合成夹具不得混进官方 payload。重复编码、空码、自由文本药名失败关闭。
11. **NMPA 映射在持久化入口再核验。** Python 合并器与 `importWesternOfficialIdentity` 都必须对照显式 `productLinks`。`generatedBy` 不能证明批准文号。未映射行不得带 `NEDL_NMPA_PUBLIC`、批准文号或厂家。重复或冲突 link 失败关闭。仓库 TypeScript 只钉测试摘录的一条映射，不得固化 794 行。
12. **官方 DRAFT 必须保留可审核来源锚点。** payload/release 写入 `sourceUrl`、`versionLabel`、`sourceRevision`（摘录哈希）与 `provenanceStatus`（仅 `TEST_EXTRACT_UNVERIFIED` 或 `OPERATOR_NOTICE_UNVERIFIED`）。缺失时标记未核验，不得写 `null` 冒充已核验公告。
13. **提交回执丢失保持结果不明。** 共享 persist helper 与合成同构路径遇到 `KNOWLEDGE_WRITE_OUTCOME_UNKNOWN` 时，用原 `releaseId/auditId` 只读核对成功审计与 DRAFT/STAGED 行；已成功则返回成功，核不实则持续不明，禁止误写 `IMPORT_FAILED`，禁止换新键盲重试。

## 备选方案与取舍

| 方案                   | 结论 | 原因                                    |
| ---------------------- | ---- | --------------------------------------- |
| 打开合成入口接受官方行 | 拒绝 | 会放宽 WP-2.1 合成门禁，794 行不能进 TS |
| 把 794 种正文写入 git  | 拒绝 | 版权与仓库膨胀；本切片只要身份通道      |
| 导入即 APPROVED/ACTIVE | 拒绝 | 跳过诊所医生审核                        |
| 按通用名合并 NMPA      | 拒绝 | 同名多批准号会静默盖写                  |
| 复用 0048 原地改 CHECK | 拒绝 | 已进入共享候选历史，只能加法迁移        |

## 数据、权限、临床安全与运营影响

患者与正式处方仍属 Medplum；库存财务仍属 ERPNext。官方 DRAFT 身份不是已核验说明书，不是签方依据。评估与签方权限不放宽。证据等级最多 `TESTED`。无 `TEST_DATABASE_URL` 时真库 `UNVERIFIED`。

## 迁移、回滚与验证

- 迁移 `0058_knowledge_official_public_notice_license.sql` 仅为 `license_kind` 增加 `OFFICIAL_PUBLIC_NOTICE`。共享环境接受前可还原 CHECK。
- 回滚：不接线官方入口即无法入库官方身份；既有合成 WP-2.1 与手工开方不受影响。
- 验证必须包含：合成 live 标志仍拒绝；未登记合成行仍拒绝；官方测试摘录 `DRAFT+STAGED`；说明书字段、`TCM_HERB`、`SYN-` 混入、按名合并、重复 NEDL 码、无 ack 的 live PDF 均失败关闭；无 NMPA 侧车时可纯 NEDL 入库；伪造 `generatedBy` 的未映射批准文号不得入库；提交已成但回执丢失不得误报失败审计；官方 release 必须带未核验来源 URL/版本/摘录哈希。
