# Knowledge Architecture

状态：`BASELINE v0.1`，实现阶段为 P0-18。

## 隔离知识域

- `KB-OFFICIAL-CLINICAL`
- `KB-DRUG-OFFICIAL`
- `KB-TCM-OFFICIAL`
- `KB-TCM-CLASSICS`
- `KB-TCM-NIHAIXIA`
- `KB-CLINIC-INTERNAL`
- `KB-PATIENT-EDUCATION`

不得把所有材料混进无元数据的单一向量库。官方规范、经典原文、现代解释和流派观点必须在存储、检索和 UI 中可区分。

## 摄取状态

```text
DRAFT -> PARSING -> REVIEW_REQUIRED -> APPROVED -> PUBLISHED
                                             \-> REJECTED
PUBLISHED -> SUPERSEDED | REVOKED
```

每份资料保存原始文件、哈希、来源、版权/授权、版本、生效状态、解析产物、chunk 和审核人。未经授权的现代版权材料不得向公众全文展示或分发。

## 患者隔离

患者病历只在单次 AI 调用中以最小临时上下文参与推理；不得作为公共 RAG 文档、embedding 语料或训练数据写入知识库。

## P0 检索

P0 使用 PostgreSQL + pgvector + 对象存储，采用 metadata filter、关键词与向量混合检索，输出 Evidence Pack。OpenSearch 和 Neo4j 只在真实规模证明需要后引入。

## 用药知识参考目录（Phase 1 基础设施）

状态：`DRAFT` 表结构已建。WP-2.1 合成路径保持：合成 NEDL/NMPA/yuanyanyao 身份夹具的
DRAFT/STAGED 导入，Python 合并身份行并生成可复现的 **来源身份** UUID
（`nedl:{code}`）；Integration `importWesternKnowledgeFixtures` /
`stage-western-knowledge` 再按 `tenant/clinic/release/nedlCode` 生成 **批次行 ID**，
以符合 0048 `knowledge_reference_drug.id` 全局主键。合成入口只接受已登记的三份合成夹具
产品行（允许名单中的 fixture 哈希与 `productLinks`），以及受控合并器产物；
`generatedBy` 不能单独证明内容。租户/诊所/操作者必须命中已登记的 WP-2.1 夹具导入
允许名单，进程环境变量不是独立授权证明。不是 794 种基药已入库，不是 live NMPA，
不是 GitHub 克隆正文，不是 L4，不是生产启用。同名但缺少已登记产品映射时不得猜测
合并；仅通用名或剂型不足以推断注册产品。NEDL 编码复用、跨来源字段冲突与
`TCM_HERB` 必须失败关闭。失败时只删除默认受控输出路径上可验证的本工具规范产物；
任何已存在的自定义 `--output` 文件一律不得覆盖或删除，不论信封或 `items`
如何完整。成功路径同样不得覆盖已存在的自定义文件。

ACI-0236 增加**平行官方身份通道**，不打开合成入口：`parse_nedl_identity.py` 读取
git-ignored JSON/CSV 公开身份摘录（仓库只提交 2–3 行官方形态测试夹具），可选
NMPA 公开字段侧车仅经显式 `productLinks` 合并。Integration
`importWesternOfficialIdentity` 使用 `sourceKind=OFFICIAL`、
`licenseKind=OFFICIAL_PUBLIC_NOTICE`（加法迁移 0058）、`datasetId=nedl-2026-identity`，
行级 `dataSource` 为 `NEDL_2026` 或 `NEDL_NMPA_PUBLIC`。导入保持 DRAFT/STAGED，
不得自动审核发布。Live NEDL PDF 仅 `--live-nedl-pdf --accept-public-policy`
可落到 git-ignored `data/raw/`；HTTP 403/412/429 与验证码失败关闭。合成脚本的
`--live-nedl-pdf` 继续拒绝。官方 `nedlCode` 不得使用 `SYN-` 前缀。794 行正文与
PDF 不进 git；`content_sha256` 在入库时写入 release。DRAFT 官方行不得进入 WP-3.1，
也不得显示为已核验说明书；诊所医生审核发布后 `sourceKind=OFFICIAL` 才可标
`KB-DRUG-OFFICIAL`。不是 794 种已填充，不是 PRODUCTION-READY。

WP-2.2 在同一 0048 知识参考层提供合成中医夹具 DRAFT/STAGED 导入：tcm-db 身份
饮片/方剂、古籍身份条目（仅合成示范原文标记）、合成 GB/T 病证编码与穴位。
Python `import_tcm_reference.py` 按显式编码合并（`herbCode` / `formulaCode` /
`textCode` / `code`），禁止按名称猜测；方剂组成必须指向同一产物中的饮片编码。
Integration `importTcmKnowledgeFixtures` / `stage-tcm-knowledge` 再按
`tenant/clinic/release/kind/code` 生成批次行 ID。入口只接受已登记夹具哈希与
目录行；`KNOWLEDGE_WP22_*` 必须命中 `wp22-import-allowlist.json`。live clone
与官方 GB/T 拉取标志失败关闭。经典 `originalText` 只能是
「合成示范原文，非古籍全文。」。不是全文古籍入库，不是 live GitHub clone，
不是 WP-2.3 审核升格，不是 L4。自定义 `--output` 规则与 WP-2.1 相同。

WP-2.3 诊所医生审核把已导入的本诊所批次从 `DRAFT` 审核为 `APPROVED` 或 `REJECTED`，再经第二次显式发布把 `APPROVED + STAGED` 标为诊所范围 `ACTIVE`。计划用语 `PUBLISHED` 映射为 0048 `status=ACTIVE` 且 `review_status=APPROVED`。这不是平台公共知识租户，不是 L4，也不写入 `GET /v1/knowledge/sources`。第三方导入者不得审核或发布自己导入的批次；护士与诊所管理员不得审核。诊所自撰第一方方剂（ACI-0235）允许同一具备医师资格的医生执行审核与发布，但仍须两次独立显式动作，不得从 `DRAFT` 直接 `ACTIVE`。空批次与已有 ACTIVE dataset 冲突失败关闭。迁移 `0049_knowledge_release_review_audit.sql` 仅为审核失败事件补 CHECK；`0050_knowledge_release_review_decision_audit.sql` 增加 `KNOWLEDGE_RELEASE_APPROVED` / `KNOWLEDGE_RELEASE_REJECTED`；`0055_knowledge_clinic_formula_author_audit.sql` 增加自有方剂写入事件；`0056_knowledge_clinic_formula_operation.sql` 增加原键回执与写闸；`0057_knowledge_clinic_formula_catalog_lock.sql` 增加诊所 catalog 锁与未知回滚对账，均不改写 0048 表结构。

WP-3.1 在同一诊所范围知识参考层提供 L0 混合检索：只读取 `ACTIVE + APPROVED` 批次中的 **APPROVED 子行**，按 Knowledge Profile 域权重与经典展示规则输出 Evidence Pack。`sourceKind` 必须保留在证据包中；`SYNTHETIC_TEST_ONLY` / 开放来源 / 非 `OFFICIAL` 映射为检索域 `KB-SYNTHETIC-TEST`（权重 0.1），标签为「合成夹具（非官方出处）」或「非官方参考（未核验）」，不得标成药品说明书或药典。embedding 由适配器生成；测试使用确定性哈希向量（`SYNTHETIC_TEST_ONLY`）。提供方失败或查询含患者/证件/手机号时不得外送向量请求，回退关键词或结构化弃答。向量-only 弱相似不得 `ready`。Integration 迁移 `0051_knowledge_retrieval_chunk.sql` 以 JSONB 保存诊所范围 identity embedding，以便无 pgvector 的主机仍能迁移；余弦在应用层计算。ivfflat/pgvector 索引留待主机具备扩展后再做加法迁移，不是 OpenSearch/Neo4j。不得把患者语料、病历或身份号码写入检索表或当作训练数据。不得把检索结果标为 L4 用药候选。`GET /v1/knowledge/sources` 仍只返回出处目录，不自动投影 ACTIVE 参考行。

Integration 迁移 `0048_knowledge_reference_catalog.sql` 增加平台知识参考层：

- `knowledge_ingestion_release`：版本化导入批次（许可、哈希、STAGED/ACTIVE、审核状态）
- `knowledge_reference_drug`：西药 / 中成药 / 中药饮片身份字段（与诊所运营目录 `drug_catalog_item`、ERP 库存事实分离）
- `knowledge_tcm_formula`、`knowledge_classic_text`、`knowledge_tcm_diagnosis_code`、`knowledge_acupoint`
- `knowledge_ingestion_audit`

约束：

- 行默认 `review_status=DRAFT`；未审核不得当现行知识。
- 发布批次、子行与导入审计均必须有 `tenant_id` 与 `clinic_id`。本切片只实现诊所作用域知识行。平台公共参考租户模型须另以被接受的 tenant-model ADR 批准后才能设计启用、ACTIVE 发布或跨诊所消费路径；本迁移不得插入或激活该类行。
- ADR-056 记录所有者 2026-10-20 的后续决定：药品身份可以只有一份，诊所调用时留下诊所、医师和就诊，诊所自己的用法不写回这份身份。加法迁移 `0081_platform_drug_reference.sql` 新建平台身份表、调用记录和诊所用法表，不改写 0048，不插入患者、处方或库存列。调用入口是 `POST /v1/platform-drug-references/:referenceId/calls`。这不是 `ACTIVE` 说明书，也不是剂量发布。
- ADR-057 / ACI-0478：通用说明书与通用用法以平台版本为准；诊所私有补充隔离且不回写。加法迁移 `0082` 审计/幂等、`0083` 不可变多版本+回执、`0084` 负向资格事件（0081-83 字节保持）。原 31 条身份无合法正文仍为 `DRAFT`。临床可用复用 provenance 契约且仅 `PRODUCT_INSTRUCTION`；药典/古籍/指南不作说明书剂量。普通 API 不泄露未许可正文；缺配置或审计失败 503。独立复核与 PG/E2E 证据另核。
- ADR-057 / ACI-0479：药典、官方指南、古籍出处元数据归平台 Knowledge 层；诊所自编私有仍归 tenant/clinic。加法迁移 `0086_platform_knowledge_source_catalog.sql` 新建空平台来源版本表、追加失效事件与读取审计（无公共临床 tenant、无私有资料迁移、无已发布种子）。`GET /v1/knowledge/sources` 保持诊所 `data.state/sources/abstention`，新增可选 `data.platformSources`；缺许可/未审/草稿/过期/撤回/冲突不 ready，审计失败仅平台 unavailable。医生面板分组「平台通用资料」与「本诊所资料」。正文摄取、真实许可与 W12 整卡另证，不称本切片已填充临床知识。
- ACTIVE dataset 与 content hash 唯一性绑定 `(tenant_id, clinic_id)`，两个诊所可以各自发布同一 dataset/同一内容哈希。`knowledge_reference_drug.id` 仍是全局主键，因此同一来源药在不同诊所或不同 release 必须使用不同行 ID；`nedl_code` 保留可追溯来源身份。
- WP-2.1 夹具导入允许名单见 `tools/knowledge-ingestion/fixtures/wp21-import-allowlist.json`，含 fixture 内容哈希与 NEDL→NMPA/yuanyanyao 产品映射。`KNOWLEDGE_WP21_TENANT_ID` / `CLINIC_ID` / `ACTOR_ID` 只能与该名单一致，不能把任意进程环境当作已验证授权。入库还须核对已登记产品行。`DATABASE_URL` 是独立的最小权限操作凭据，本切片不把它伪装成 IAM。
- WP-2.1 官方身份允许名单见 `tools/knowledge-ingestion/fixtures/wp21-official-import-allowlist.json`。`KNOWLEDGE_WP21_OFFICIAL_TENANT_ID` / `CLINIC_ID` / `ACTOR_ID` 只能与该名单一致。`stage-western-knowledge` 按 payload `generatedBy` 分流；合成 payload 仍走旧入口。加法迁移 `0058_knowledge_official_public_notice_license.sql` 仅为 `license_kind` 增加 `OFFICIAL_PUBLIC_NOTICE`，不改写 0048。官方持久化入口必须再核验显式 `productLinks`，`generatedBy` 不能证明批准文号。官方 DRAFT 批次保留 `sourceUrl` / `versionLabel` / 摘录哈希，测试或操作者摘录一律标未核验，不得自称已核验公告。提交回执丢失返回 `KNOWLEDGE_WRITE_OUTCOME_UNKNOWN`，用原键核对，不得误写失败审计或换新键盲重试。
- ACI-0242 / K1 许可西药入口见 `tools/knowledge-ingestion/fixtures/wp21-licensed-import-allowlist.json`。该 JSON 经 schema 校验后由 CLI/`importWesternLicensedKnowledge` 显式注入，领域层不得另写空 allowlist 常量。当前 `licensePack` 与 `productLinks` 为空：缺少所有者许可包或选定药品清单时导入失败关闭（`KNOWLEDGE_LICENSE_PACK_REQUIRED`），不得编造药品或把合成/官方身份标成已许可 `ACTIVE` 知识。许可批次使用 `INTERNAL` + `FIRST_PARTY_LICENSED` + `clinic-licensed-western`。`POST /v1/knowledge/releases/:releaseId/revoke` 把 `ACTIVE+APPROVED` 标为 `REVOKED` 并写入 `KNOWLEDGE_RELEASE_REVOKED`；原 `auditId` 成功重放不得补写失败审计。检索与生效说明书只读 `ACTIVE`。实际发布清单在许可包补齐前为 `BLOCKED`。不是 794 种已填充，不是 `PRODUCTION-READY`。
- WP-2.2 夹具导入允许名单见 `tools/knowledge-ingestion/fixtures/wp22-import-allowlist.json`。`KNOWLEDGE_WP22_TENANT_ID` / `CLINIC_ID` / `ACTOR_ID` 只能与该名单一致。中药饮片写入 `knowledge_reference_drug`（`drug_type=TCM_HERB`，`nedl_code` 保存显式 `herbCode`）；方剂显式编码写入 `knowledge_tcm_formula.aliases`。WP-2.1 西药入口仍拒绝 `TCM_HERB`。
- 不把患者语料写入这些表。WP-3.1 只为已发布身份行建立诊所范围检索索引，不把患者记录向量化。针灸/艾灸正式操作仍属 Medplum Procedure，不建第二套临床记录表。
- 采集脚手架在 `tools/knowledge-ingestion/`。GitHub 克隆与 NMPA 原始页在 `data/raw/`，不进 git。
- 中药安全规则是第一方并行包 `clinic.p0.tcm-core` v1，**不是**已会签 `clinic.p0.core` v1 的原地改写，生产钉扎仍只有西药包。
- ACI-0234 / WP-4.1：已配置诊所的 L0 检索使用派生 Knowledge Profile（西医 `clinic.p0.western-default.v1`、中医 `clinic.p0.tcm-default.v1`、结合 `clinic.p0.combined-default.v1`）。客户端不得改用其他 profile 以扩大知识域。未配置诊所保持结合默认权重。这不是知识库已填充，也不是把未会签中药包标生产就绪。

## 结构化西药说明书参考目录与审核（ACI-0238）

- 加法迁移 `0059_knowledge_reference_drug_instruction.sql` 建立结构化西药说明书表 `knowledge_reference_drug_instruction`，外键包含 `(release_id, tenant_id, clinic_id)`，唯一约束为 `(tenant_id, clinic_id, release_id, drug_code)`。说明书包括适应证（文本与可选 ICD-10）、禁忌症、成人用法用量、儿科指导及注意事项。
- 说明书初始导入强制为 `DRAFT`，且仅允许在处于 `status=STAGED && reviewStatus=DRAFT` 的批次下导入；已处于 `ACTIVE` 的生效批次不得追加导入（409 `KNOWLEDGE_RELEASE_NOT_STAGED`）。
- 说明书审核由执业医师（`DOCTOR + PHYSICIAN`）显式执行，且严格遵守导入者自审隔离（`release.importedBy === principal.id` 报 403 拒绝）。
- 审核状态更新与审计持久化在同一事务中完成；若审计持久化失败，说明书状态回滚为 `DRAFT`，接口返回 503 `KNOWLEDGE_REVIEW_AUDIT_FAILED`，实现失败关闭。
- 生效说明书查询（`findActiveDrugInstruction` 与 `GET /v1/knowledge/drugs/:drugCode/instruction`）要求说明书所属批次处于 `ACTIVE + APPROVED` 且说明书行本身处于 `APPROVED`。GET 查询接口必须执行主体解析与权限校验，未授权请求拒绝（403）。
- 说明书数据作为诊所范围知识参考层，绝不持久化为 Medplum 患者事实记录或第二套患者数据。

## ACI-0327 软件后继（DRAFT，待独立复核）

来源可信性、许可用途、说明书独立审核和历史行失败关闭合同；新增迁移0078，不更改事实归属。见 [来源返修合同](./governance/ACI-0327-KNOWLEDGE-PROVENANCE-REPAIR.md)。

## ACI-0365国家临床版2022来源后继

新增2022 DRAFT来源pin与操作员预览CLI，复用历史第一方解析、保留原文及来源行，接入既有预览校验；2021来源/停用表保留。原件和全量预览在Git外，无知识发布/患者事实/正式目录激活。版本与缺失退休映射语义见governance/ACI-0365-W04-2022-SOURCE-SUCCESSOR.md。

## ADR058：平台来源核验与诊所临床纳入

平台统一采集和核验原件出处、版本、完整性、用途许可与更新状态；诊所临床纳入由该诊所合资格医师针对指定版本确认。平台来源核验不是全租户临床审批，诊所纳入也不是当次处方签署。按诊所采用记录和私有补充不得回写共享原文。当前基线已包含诊所临床范围与来源采用的软件切片；缺任一适用门禁时，临床候选保持弃答，手工工作流可用。边界见[ADR058](adr/ADR-058-PLATFORM-SOURCE-VERIFICATION-AND-CLINIC-ADOPTION.md)及[ACI0481](governance/ACI-0481-SOURCE-REVIEW-AND-CLINIC-ADOPTION.md)。
