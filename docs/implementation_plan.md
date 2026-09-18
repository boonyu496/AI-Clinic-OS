# 用药推荐与知识数据库 — 完整实施计划

状态：`DRAFT`。本文件不是 L4 授权，不是知识库已填充。下列分层必须分开：本切片已做（WP-1.1/1.2/1.3 候选）、本切片明确未做、未来须另批准。临床剂量/禁慎用阈值以已提交候选 JSON 为准，计划草稿中的示例值不得覆盖候选，也不得由实施者猜选。

---

## 一、数据从哪里来：全部数据源清单

### 1.1 西药数据

| 数据集                      | 获取方式                              | 具体URL / 操作                                                       | 数据格式            | 覆盖范围                         | 版权            |
| --------------------------- | ------------------------------------- | -------------------------------------------------------------------- | ------------------- | -------------------------------- | --------------- |
| **国家基本药物目录 2026版** | 卫健委官网下载 PDF → 解析为结构化数据 | `nhc.gov.cn` → 搜索"国卫药政发〔2026〕17号"                          | PDF → Excel/JSON    | 794种（化学药品476 + 中成药318） | ✅ 公开政策文件 |
| **NMPA 药品注册信息**       | 药监局公开查询页面数据采集            | `https://www.nmpa.gov.cn/datasearch/home-index.html` → 国产/进口药品 | 网页Ajax接口 → JSON | 全部已批准药品（20万+）          | ✅ 公开查询数据 |
| **药品说明书（结构化）**    | GitHub 开源项目 + 自建采集            | `github.com/dongzhenye/yuanyanyao`（原研药YAML数据库）               | YAML/JSON           | 原研药主要品种                   | ✅ 开源 MIT     |
| **openFDA 参考模型**        | 参考其结构化Schema设计                | `https://open.fda.gov/apis/drug/label/`                              | JSON Schema         | 设计参考，不直接使用数据         | ✅ 公开         |

### 1.2 中药/中医数据

| 数据集                         | 获取方式     | 具体URL / 操作                                        | 数据格式               | 覆盖范围                            | 版权        |
| ------------------------------ | ------------ | ----------------------------------------------------- | ---------------------- | ----------------------------------- | ----------- |
| **中医知识数据库（推荐主力）** | GitHub 克隆  | `github.com/xiaogege6697/tcm-db`                      | SQLite                 | 中药、方剂、症状、证型、医案        | ✅ 开源     |
| **中医古籍 700+本**            | GitHub 克隆  | `github.com/xiaopangxia/TCM-Ancient-Books`            | TXT                    | 黄帝内经/伤寒论/金匮要略/温病条辨等 | ✅ 公共领域 |
| **中医开源医典（结构化）**     | GitHub 克隆  | `github.com/lab99x/tcmoc`                             | Markdown + YAML 元数据 | 古籍结构化、带章节分层              | ✅ CC 许可  |
| **中医药知识图谱**             | GitHub 克隆  | `github.com/AI-HPC-Research-Team/TCM_knowledge_graph` | CSV/JSON               | 中药-方剂-靶点关系                  | ✅ 开源     |
| **中国哲学书电子化计划**       | 在线API/爬取 | `https://ctext.org/huangdi-neijing/zh`                | HTML → 结构化文本      | 黄帝内经/伤寒论等原文               | ✅ CC 许可  |

### 1.3 标准编码

| 数据集                                 | 获取方式                     | 具体URL                                       | 格式              |
| -------------------------------------- | ---------------------------- | --------------------------------------------- | ----------------- |
| **GB/T 15657-2021 中医病证分类与代码** | 国家标准全文公开系统在线查阅 | `https://openstd.samr.gov.cn/` → 搜索 "15657" | PDF → 结构化      |
| **ICD-10 临床版 2.0**（已有）          | 已在项目中实现               | 已有 `diagnosis_code_catalog`                 | DB                |
| **ATC 药物分类编码**                   | WHO 官方 / 国内药学会        | `https://www.whocc.no/atc_ddd_index/`         | 在线查询 → 结构化 |

### 1.4 安全规则数据（公开知识，无版权问题）

| 规则集           | 来源                       | 说明                      |
| ---------------- | -------------------------- | ------------------------- |
| 十八反           | 《儒门事亲》/《中国药典》  | 3组16对配伍禁忌           |
| 十九畏           | 《医经小学》/《中国药典》  | 9对相畏药对               |
| 妊娠禁忌中药     | 《中国药典》/教材          | 约80种禁用/慎用药         |
| 毒性中药         | 《中国药典》"毒性药材"章节 | 约28种大毒/有毒           |
| 中成药含西药成分 | 药品说明书                 | 维C银翘片含对乙酰氨基酚等 |

---

## 二、数据采集工具设计

### 2.1 采集工具架构

```text
tools/knowledge-ingestion/
├── README.md
├── package.json
├── scripts/
│   ├── 01-download-nedl.ts          # 基本药物目录 PDF 下载与解析
│   ├── 02-scrape-nmpa.ts            # NMPA 药品注册信息采集
│   ├── 03-import-tcm-db.ts          # tcm-db SQLite → 本项目 PostgreSQL
│   ├── 04-import-ancient-books.ts   # 古籍文本 → 分章结构化 → pgvector
│   ├── 05-import-tcmoc.ts           # TCMOC Markdown → 知识条目
│   ├── 06-parse-gbt15657.ts         # GB/T 15657 → 中医病证编码表
│   ├── 07-build-safety-rules.ts     # 十八反/十九畏 → SafetyRulePack JSON
│   └── 08-import-drug-labels.ts     # 药品说明书 → 结构化知识
├── data/
│   ├── raw/                         # 原始下载文件（git-ignored）
│   ├── processed/                   # 解析后的结构化数据
│   └── safety-rules/                # 安全规则 JSON
└── schemas/
    ├── drug-catalog.schema.json     # 药品目录 Schema
    ├── herb-catalog.schema.json     # 中药饮片 Schema
    ├── formula.schema.json          # 方剂 Schema
    ├── classic-text.schema.json     # 经典原文 Schema
    └── tcm-diagnosis.schema.json    # 中医诊断编码 Schema
```

### 2.2 采集优先级与执行顺序

```mermaid
gantt
    title 数据采集执行计划
    dateFormat  YYYY-MM-DD
    section Phase 1 核心安全
    十八反/十九畏结构化        :p1a, 2026-09-20, 3d
    妊娠禁忌中药清单           :p1b, after p1a, 3d
    毒性中药清单               :p1c, after p1a, 2d
    基本药物目录PDF解析         :p1d, 2026-09-20, 5d
    section Phase 2 药品知识
    tcm-db 导入                :p2a, after p1d, 5d
    NMPA药品注册采集            :p2b, after p1d, 7d
    yuanyanyao药品说明书导入    :p2c, after p2a, 5d
    section Phase 3 中医知识
    TCM-Ancient-Books 导入      :p3a, after p2a, 7d
    TCMOC 结构化导入            :p3b, after p3a, 5d
    GB/T 15657 编码导入         :p3c, after p2a, 3d
    section Phase 4 知识检索
    pgvector 索引建设           :p4a, after p3b, 5d
    RAG 检索管线                :p4b, after p4a, 7d
```

---

## 三、数据模型设计

### 3.1 药品统一目录（Integration PostgreSQL）

```sql
-- 药品主目录：西药 + 中成药 + 中药饮片统一
CREATE TABLE knowledge.drug_catalog (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL,

  -- 分类
  drug_type       VARCHAR(32) NOT NULL,  -- WESTERN | TCM_PATENT | TCM_HERB

  -- 标识
  generic_name    VARCHAR(256) NOT NULL,  -- 通用名/中药正名
  trade_names     JSONB,                  -- 商品名[]
  pinyin          VARCHAR(256),           -- 拼音首字母
  aliases         JSONB,                  -- 别名/异名[]

  -- 编码
  approval_number VARCHAR(64),            -- 国药准字号（西药/中成药）
  atc_code        VARCHAR(16),            -- ATC分类（西药）
  nedl_code       VARCHAR(32),            -- 基药目录编号
  barcode         VARCHAR(32),            -- 条码

  -- 药学属性
  dosage_form     VARCHAR(64),            -- 剂型
  strength        VARCHAR(128),           -- 规格/含量
  manufacturer    VARCHAR(256),           -- 生产企业

  -- 中药特有
  tcm_category    VARCHAR(64),            -- 中药分类（解表药/清热药/...）
  tcm_nature      VARCHAR(32),            -- 四气（寒/热/温/凉/平）
  tcm_flavor      JSONB,                  -- 五味[]（酸/苦/甘/辛/咸）
  tcm_meridians   JSONB,                  -- 归经[]
  tcm_processing  VARCHAR(128),           -- 炮制方法
  tcm_origin      VARCHAR(256),           -- 产地
  tcm_toxicity    VARCHAR(32),            -- 毒性等级（大毒/有毒/小毒/无毒）

  -- 临床信息
  indications     TEXT,                   -- 功能主治
  contraindications TEXT,                 -- 禁忌
  adverse_reactions TEXT,                 -- 不良反应
  interactions    TEXT,                   -- 相互作用

  -- 剂量
  dose_adult      JSONB,                  -- {min, max, unit, route, frequency}
  dose_pediatric  JSONB,                  -- 儿童剂量
  dose_max_daily  JSONB,                  -- 日极量

  -- 特殊人群
  pregnancy_category VARCHAR(16),         -- 妊娠用药分级
  lactation_safe  BOOLEAN,
  pediatric_min_age_months INTEGER,
  renal_adjustment TEXT,
  hepatic_adjustment TEXT,

  -- 元数据
  data_source     VARCHAR(64) NOT NULL,   -- NEDL_2026 | NMPA | TCM_DB | MANUAL
  source_version  VARCHAR(32),
  effective_status VARCHAR(16) DEFAULT 'ACTIVE',
  review_status   VARCHAR(16) DEFAULT 'DRAFT',
  reviewed_by     UUID,                   -- 审核医生
  reviewed_at     TIMESTAMPTZ,

  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_drug_catalog_type ON knowledge.drug_catalog(drug_type);
CREATE INDEX idx_drug_catalog_name ON knowledge.drug_catalog(generic_name);
CREATE INDEX idx_drug_catalog_pinyin ON knowledge.drug_catalog(pinyin);
```

### 3.2 中药方剂

```sql
CREATE TABLE knowledge.tcm_formula (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL,

  formula_name    VARCHAR(128) NOT NULL,  -- 方名
  formula_pinyin  VARCHAR(128),           -- 拼音
  aliases         JSONB,                  -- 别名[]

  -- 来源
  source_type     VARCHAR(32) NOT NULL,   -- CLASSIC | OFFICIAL | SCHOOL | CLINIC
  source_book     VARCHAR(128),           -- 出处（伤寒论/金匮要略/...）
  source_chapter  VARCHAR(128),           -- 章节
  source_author   VARCHAR(64),            -- 作者（张仲景/李东垣/...）
  source_dynasty  VARCHAR(32),            -- 朝代

  -- 方剂组成
  composition     JSONB NOT NULL,         -- [{herb_name, amount, unit, processing, role, note}]
  -- role: 君/臣/佐/使
  -- note: 先煎/后下/包煎/另煎/烊化/冲服

  -- 临床
  functions       TEXT,                   -- 功用
  indications     TEXT,                   -- 主治
  tcm_pattern     VARCHAR(256),           -- 适用证型
  tcm_principle   VARCHAR(256),           -- 治法

  -- 用法
  decoction_method TEXT,                  -- 煎法
  administration  TEXT,                   -- 服法
  cautions        TEXT,                   -- 注意事项
  modifications   JSONB,                  -- 加减法 [{condition, add_herbs, remove_herbs}]

  -- 元数据
  data_source     VARCHAR(64) NOT NULL,
  review_status   VARCHAR(16) DEFAULT 'DRAFT',
  copyright_status VARCHAR(32) DEFAULT 'PUBLIC_DOMAIN',

  created_at      TIMESTAMPTZ DEFAULT now()
);
```

### 3.3 经典古籍知识

```sql
CREATE TABLE knowledge.classic_text (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- 书籍
  book_title      VARCHAR(128) NOT NULL,  -- 黄帝内经·素问
  book_author     VARCHAR(64),            -- 佚名/张仲景
  book_dynasty    VARCHAR(32),            -- 朝代
  book_category   VARCHAR(64),            -- 经典类/方书类/针灸类/...

  -- 章节
  chapter_title   VARCHAR(256) NOT NULL,  -- 热论第三十一
  chapter_number  INTEGER,
  section_title   VARCHAR(256),

  -- 内容层级（Master Spec 9.6 要求的分层）
  content_layer   VARCHAR(32) NOT NULL,   -- CLASSIC_ORIGINAL | MODERN_ANNOTATION | MODERN_INTERPRETATION
  original_text   TEXT NOT NULL,          -- 原文
  annotation_text TEXT,                   -- 校注（仅 MODERN_ANNOTATION）
  annotator       VARCHAR(64),            -- 校注者

  -- 关联
  related_diseases   JSONB,              -- 相关疾病[]
  related_patterns   JSONB,              -- 相关证型[]
  related_formulas   JSONB,              -- 相关方剂[]
  related_herbs      JSONB,              -- 相关中药[]
  related_acupoints  JSONB,              -- 相关穴位[]

  -- 向量检索
  embedding       vector(1536),           -- pgvector embedding

  -- 元数据
  data_source     VARCHAR(64) NOT NULL,   -- CTEXT | TCM_ANCIENT_BOOKS | TCMOC
  copyright_status VARCHAR(32) DEFAULT 'PUBLIC_DOMAIN',
  review_status   VARCHAR(16) DEFAULT 'DRAFT',

  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_classic_text_embedding ON knowledge.classic_text
  USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
```

### 3.4 中医诊断编码（GB/T 15657-2021）

```sql
CREATE TABLE knowledge.tcm_diagnosis_code (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  code_system     VARCHAR(64) NOT NULL DEFAULT 'urn:cn:gb-t-15657:2021',
  code            VARCHAR(16) NOT NULL,   -- A01.01.01 格式
  display         VARCHAR(256) NOT NULL,  -- 中医病名/证候名

  code_type       VARCHAR(16) NOT NULL,   -- DISEASE(A) | SYNDROME(B) | TREATMENT(C)

  parent_code     VARCHAR(16),            -- 上级分类代码
  category_level  INTEGER NOT NULL,       -- 分类层级 1-4

  -- 关联
  icd10_mappings  JSONB,                  -- 对应 ICD-10 编码（多对多）

  effective_status VARCHAR(16) DEFAULT 'ACTIVE',
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE UNIQUE INDEX idx_tcm_dx_code ON knowledge.tcm_diagnosis_code(code_system, code);
```

---

## 四、中药方剂处方的 FHIR 模型

### 4.1 推荐方案：Medication.ingredient 分解 + Extension

> 参考台湾 FHIR TWCM 实作指引，这是目前最成熟的中药方剂 FHIR 建模实践。

```text
FHIR 资源映射
─────────────────────────────────────────

中药饮片方剂处方
├── MedicationRequest             ← 处方指令（整方）
│   ├── medication → Medication   ← 复方药物定义
│   │   ├── code: 方剂名
│   │   └── ingredient[]          ← 每味药材
│   │       ├── item → Medication（单味药）
│   │       ├── strength: 9g
│   │       └── extension:
│   │           ├── tcm-herb-role: 君/臣/佐/使
│   │           └── tcm-processing: 先煎/后下
│   ├── dosageInstruction
│   │   ├── text: "水煎服，日一剂，分温三服"
│   │   └── extension:
│   │       ├── tcm-decoction-method: 水煎
│   │       └── tcm-doses-count: 3（剂数）
│   ├── subject → Patient
│   ├── requester → Practitioner
│   └── extension:
│       ├── tcm-pattern: "风寒束表"（辨证）
│       └── tcm-principle: "辛温解表"（治法）

中成药处方
├── MedicationRequest             ← 与西药处方一致
│   ├── medication → Medication
│   │   ├── code: 通用名 + 批准文号
│   │   └── form: 剂型
│   ├── dosageInstruction: 标准用法

针灸/艾灸记录
├── Procedure                     ← 已执行的操作
│   ├── code: 针灸/艾灸操作编码
│   ├── bodySite[]: 穴位（编码）
│   ├── extension:
│   │   ├── tcm-needle-method: 补法/泻法/平补平泻
│   │   ├── tcm-retention-time: 留针时间
│   │   └── tcm-moxa-method: 艾条灸/艾炷灸
│   ├── performer → Practitioner
│   └── encounter → Encounter
```

### 4.2 中药处方 FHIR Extension 定义

```typescript
// 中医处方扩展定义（Integration 层）
const TCM_EXTENSION_BASE = "urn:ai-clinic:tcm:extension";

interface TCMPrescriptionExtensions {
  // 方剂级
  "tcm-pattern": string; // 辨证（风寒束表）
  "tcm-principle": string; // 治法（辛温解表）
  "tcm-formula-source": string; // 方源（伤寒论）
  "tcm-decoction-method": string; // 煎法（水煎服）
  "tcm-doses-count": number; // 剂数
  "tcm-administration": string; // 服法（日一剂，分温三服）

  // 药味级
  "tcm-herb-role": "jun" | "chen" | "zuo" | "shi"; // 君臣佐使
  "tcm-processing": string; // 炮制（去节/炙/酒洗）
  "tcm-decoction-note": string; // 煎法备注（先煎/后下/包煎/另煎/烊化/冲服）
}
```

---

## 五、针灸/艾灸处方模型

### 5.1 穴位编码

```sql
CREATE TABLE knowledge.acupoint (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  code            VARCHAR(16) NOT NULL,  -- WHO 标准编码（如 LU7, ST36）
  chinese_name    VARCHAR(32) NOT NULL,  -- 中文名（列缺、足三里）
  pinyin          VARCHAR(64),           -- 拼音
  meridian_code   VARCHAR(8) NOT NULL,   -- 经络代码（LU/LI/ST/SP/...）
  meridian_name   VARCHAR(32),           -- 手太阴肺经

  location        TEXT,                  -- 定位描述
  depth           VARCHAR(32),           -- 针刺深度
  angle           VARCHAR(32),           -- 进针角度

  indications     JSONB,                 -- 主治[]
  contraindications JSONB,               -- 禁忌[]（如不可灸/不可针/孕妇禁）

  special_points  JSONB,                 -- 特定穴属性[]（原穴/络穴/合穴/...）

  created_at      TIMESTAMPTZ DEFAULT now()
);
```

### 5.2 针灸/艾灸治疗记录（已否决）

> **已否决，不得实施：** 临床事实只保留 Medplum `Procedure` 建模，不创建第二套 `clinical.acupuncture_record`。下列 SQL 仅作反例。

```sql
-- REJECTED EXAMPLE. Do not implement.
CREATE TABLE clinical.acupuncture_record (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL,
  clinic_id       UUID NOT NULL,
  patient_id      VARCHAR(128) NOT NULL,
  encounter_id    VARCHAR(128) NOT NULL,

  treatment_type  VARCHAR(16) NOT NULL,  -- ACUPUNCTURE | MOXIBUSTION | COMBINED

  -- 辨证论治
  tcm_pattern     VARCHAR(256),          -- 辨证
  tcm_principle   VARCHAR(256),          -- 治法

  -- 选穴
  points          JSONB NOT NULL,        -- [{
                                         --   acupoint_code: "ST36",
                                         --   acupoint_name: "足三里",
                                         --   side: "bilateral" | "left" | "right",
                                         --   method: "reinforcing" | "reducing" | "neutral",
                                         --   needle_depth_mm: 25,
                                         --   retention_min: 30,
                                         --   moxa_type: "stick" | "cone" | null,
                                         --   moxa_count: 3,
                                         --   note: "得气后行补法"
                                         -- }]

  -- 总体
  duration_min    INTEGER,               -- 治疗时长
  response        TEXT,                  -- 针感/患者反应
  complications   TEXT,                  -- 并发症记录

  -- 状态
  performed_by    UUID NOT NULL,         -- 操作医生
  performed_at    TIMESTAMPTZ NOT NULL,
  status          VARCHAR(16) DEFAULT 'COMPLETED',

  -- FHIR 映射
  fhir_procedure_id VARCHAR(128),

  created_at      TIMESTAMPTZ DEFAULT now()
);
```

### 5.3 针灸/艾灸安全检查

```typescript
// 针灸安全检查族（扩展 SafetyRulePack）
const acupunctureSafetyChecks = [
  "ACUPOINT_PREGNANCY_FORBIDDEN", // 孕妇禁针穴位（合谷、三阴交、至阴等）
  "ACUPOINT_CONTRAINDICATION", // 穴位禁忌（如囟门未闭禁针百会）
  "ACUPOINT_DEPTH_WARNING", // 针刺深度警告（风府、哑门等危险穴位）
  "MOXA_FACE_FORBIDDEN", // 面部禁灸穴位
] as const;
```

---

## 六、Safety Engine 中医扩展

### 6.1 扩展安全检查族

在现有的 15 类西药安全检查族基础上，新增：

```typescript
// 新增检查族（追加到 safetyCheckKinds）
export const tcmSafetyCheckKinds = [
  ...safetyCheckKinds, // 保留原有15类

  // 中药配伍
  "TCM_EIGHTEEN_INCOMPATIBLES", // 十八反
  "TCM_NINETEEN_FEARS", // 十九畏

  // 中药特殊安全
  "TCM_PREGNANCY_FORBIDDEN_HERB", // 妊娠禁用中药
  "TCM_TOXIC_HERB", // 毒性药材管控
  "TCM_DOSE_RANGE", // 中药剂量范围
  "TCM_PROCESSING_REQUIRED", // 须炮制药材

  // 中西药交叉
  "CROSS_TCM_WESTERN_INTERACTION", // 中西药相互作用

  // 针灸
  "ACUPOINT_PREGNANCY_FORBIDDEN", // 孕妇禁针穴
  "ACUPOINT_CONTRAINDICATION", // 穴位禁忌
] as const;
```

### 6.2 十八反/十九畏规则数据（第一批，公开知识）

> 下列 JSON 是计划草稿示例，**不是**候选规则包正文。现行候选以 `services/integration/resources/safety/clinic-p0-tcm-core-v1.json` 为准：`rulePackVersion` 为 `"1"`，全蝎编码为 `quanxie`（不是 `quantian`）。马钱子极量草稿写过 `"0.9"`，候选包为 `"0.6"`；临床阈值须由具备资格的维护人按版本化来源裁定，实施者不得猜选。

```json
{
  "rulePackId": "clinic.p0.tcm-core",
  "rulePackVersion": "v1",
  "license": "FIRST_PARTY_CLINIC_AUTHORED",
  "contentHash": "待计算",

  "tcmIncompatibleRules": [
    {
      "herbA": "gancao",
      "herbB": "gansui",
      "nameA": "甘草",
      "nameB": "甘遂",
      "group": "甘草组"
    },
    {
      "herbA": "gancao",
      "herbB": "daji",
      "nameA": "甘草",
      "nameB": "大戟",
      "group": "甘草组"
    },
    {
      "herbA": "gancao",
      "herbB": "haizao",
      "nameA": "甘草",
      "nameB": "海藻",
      "group": "甘草组"
    },
    {
      "herbA": "gancao",
      "herbB": "yuanhua",
      "nameA": "甘草",
      "nameB": "芫花",
      "group": "甘草组"
    },
    {
      "herbA": "wutou",
      "herbB": "beimu",
      "nameA": "乌头",
      "nameB": "贝母",
      "group": "乌头组"
    },
    {
      "herbA": "wutou",
      "herbB": "gualou",
      "nameA": "乌头",
      "nameB": "瓜蒌",
      "group": "乌头组"
    },
    {
      "herbA": "wutou",
      "herbB": "banxia",
      "nameA": "乌头",
      "nameB": "半夏",
      "group": "乌头组"
    },
    {
      "herbA": "wutou",
      "herbB": "bailian",
      "nameA": "乌头",
      "nameB": "白蔹",
      "group": "乌头组"
    },
    {
      "herbA": "wutou",
      "herbB": "baiji",
      "nameA": "乌头",
      "nameB": "白及",
      "group": "乌头组"
    },
    {
      "herbA": "lilu",
      "herbB": "renshen",
      "nameA": "藜芦",
      "nameB": "人参",
      "group": "藜芦组"
    },
    {
      "herbA": "lilu",
      "herbB": "shashen",
      "nameA": "藜芦",
      "nameB": "沙参",
      "group": "藜芦组"
    },
    {
      "herbA": "lilu",
      "herbB": "danshen",
      "nameA": "藜芦",
      "nameB": "丹参",
      "group": "藜芦组"
    },
    {
      "herbA": "lilu",
      "herbB": "xuanshen",
      "nameA": "藜芦",
      "nameB": "玄参",
      "group": "藜芦组"
    },
    {
      "herbA": "lilu",
      "herbB": "kushen",
      "nameA": "藜芦",
      "nameB": "苦参",
      "group": "藜芦组"
    },
    {
      "herbA": "lilu",
      "herbB": "xixin",
      "nameA": "藜芦",
      "nameB": "细辛",
      "group": "藜芦组"
    },
    {
      "herbA": "lilu",
      "herbB": "shaoyao",
      "nameA": "藜芦",
      "nameB": "芍药",
      "group": "藜芦组"
    }
  ],

  "tcmFearRules": [
    {
      "herbA": "liuhuang",
      "herbB": "puxiao",
      "nameA": "硫黄",
      "nameB": "朴硝"
    },
    {
      "herbA": "shuiyin",
      "herbB": "pishuang",
      "nameA": "水银",
      "nameB": "砒霜"
    },
    {
      "herbA": "langdu",
      "herbB": "mituoseng",
      "nameA": "狼毒",
      "nameB": "密陀僧"
    },
    {
      "herbA": "badou",
      "herbB": "qianniuzi",
      "nameA": "巴豆",
      "nameB": "牵牛子"
    },
    {
      "herbA": "dingxiang",
      "herbB": "yujin",
      "nameA": "丁香",
      "nameB": "郁金"
    },
    {
      "herbA": "chuanwu",
      "herbB": "xijiao",
      "nameA": "川乌/草乌",
      "nameB": "犀角"
    },
    { "herbA": "yaxiao", "herbB": "sanleng", "nameA": "牙硝", "nameB": "三棱" },
    {
      "herbA": "guangui",
      "herbB": "chishizhi",
      "nameA": "官桂",
      "nameB": "赤石脂"
    },
    {
      "herbA": "renshen",
      "herbB": "wulingzhi",
      "nameA": "人参",
      "nameB": "五灵脂"
    }
  ],

  "tcmPregnancyForbiddenHerbs": [
    { "herbCode": "banxia", "name": "半夏", "level": "FORBIDDEN" },
    { "herbCode": "fuzi", "name": "附子", "level": "FORBIDDEN" },
    { "herbCode": "chuanwu", "name": "川乌", "level": "FORBIDDEN" },
    { "herbCode": "caowu", "name": "草乌", "level": "FORBIDDEN" },
    { "herbCode": "dahuang", "name": "大黄", "level": "CAUTION" },
    { "herbCode": "mangxiao", "name": "芒硝", "level": "CAUTION" },
    { "herbCode": "taoren", "name": "桃仁", "level": "CAUTION" },
    { "herbCode": "honghua", "name": "红花", "level": "CAUTION" },
    { "herbCode": "shexiang", "name": "麝香", "level": "FORBIDDEN" },
    { "herbCode": "sanleng", "name": "三棱", "level": "FORBIDDEN" },
    { "herbCode": "ezhu", "name": "莪术", "level": "FORBIDDEN" }
  ],

  "tcmToxicHerbs": [
    {
      "herbCode": "fuzi",
      "name": "附子",
      "toxicity": "有毒",
      "maxDoseG": "15"
    },
    {
      "herbCode": "chuanwu",
      "name": "川乌",
      "toxicity": "有毒",
      "maxDoseG": "3"
    },
    {
      "herbCode": "caowu",
      "name": "草乌",
      "toxicity": "有毒",
      "maxDoseG": "3"
    },
    {
      "herbCode": "banmao",
      "name": "斑蝥",
      "toxicity": "大毒",
      "maxDoseG": "0.06"
    },
    {
      "herbCode": "maqianzi",
      "name": "马钱子",
      "toxicity": "大毒",
      "maxDoseG": "0.9"
    },
    {
      "herbCode": "chansu",
      "name": "蟾酥",
      "toxicity": "有毒",
      "maxDoseG": "0.03"
    },
    {
      "herbCode": "quantian",
      "name": "全蝎",
      "toxicity": "有毒",
      "maxDoseG": "5"
    },
    {
      "herbCode": "wugong",
      "name": "蜈蚣",
      "toxicity": "有毒",
      "maxDoseG": "3"
    }
  ]
}
```

---

## 七、经典知识的「应用度」控制

### 7.1 Knowledge Profile 机制

```typescript
// 检索时的知识域权重配置
interface KnowledgeProfile {
  profileId: string;
  name: string; // "中西医结合诊所默认"

  domainWeights: {
    "KB-OFFICIAL-CLINICAL": 1.0; // 官方指南：最高权重
    "KB-DRUG-OFFICIAL": 1.0; // 药品说明书：最高权重
    "KB-PHARMACOPOEIA-CN": 0.9; // 中国药典
    "KB-TCM-OFFICIAL": 0.9; // 中医官方规范
    "KB-TCM-CLASSICS": 0.3; // 经典古籍：低权重，体现但不喧宾夺主
    "KB-TCM-SCHOOL": 0.2; // 流派知识：更低权重
    "KB-CLINIC-INTERNAL": 0.8; // 诊所内部知识
    "KB-SYNTHETIC-TEST": 0.1; // 合成/未核验来源：可检索但不得当官方说明书
  };

  // 显示规则
  displayRules: {
    maxClassicResults: 2; // 经典最多展示2条
    classicPosition: "AFTER_OFFICIAL"; // 经典排在官方之后
    classicLabel: "经典参考"; // 明确标注"参考"
    schoolLabel: "流派观点（非官方指南）";
    conflictDisplay: "SIDE_BY_SIDE"; // 冲突并列展示
  };
}
```

### 7.2 经典知识在 UI 中的展示方式

按照截图中的分层结构，经典知识放在最后、最小化：

```text
──── 官方/现行规范 ────               ← 首要位置，最大字号
推荐：...
来源：《xxx 指南》

──── 药品说明书/药典标准 ────          ← 第二位置
候选 1：...
候选 2：...

──── 中医官方规范（中医/中西医诊所）──── ← 第三位置
辨证：...
推荐方：...

──── 经典参考 ────                    ← 最后位置，较小字号，折叠
📖 《伤寒论》："太阳之为病，脉浮，头项强痛而恶寒。"
   — 仅供学术参考，以现行规范为准
   [展开原文]

──── 流派观点 ────                    ← 默认折叠，需主动展开
⚠ 流派观点，非官方指南
```

---

## 八、三类诊所的配置化实现

### 8.1 诊所医学类型配置

> `platform.clinic_medical_profile` **不是 Phase 1 交付物**，须另批准。西药生产规则包 ID 是 `clinic.p0.core` v1，不存在 `clinic.p0.western-core.v1`。ACI-0234 / ADR-036 已把 WP-4.1 **软件切片**落到 Integration 表 `clinic_medical_profile`（主键 `(tenant_id, clinic_id)`，不是下方草稿里的 `clinic_id UUID`）。计划草稿 SQL 不得当作已应用 schema。

```sql
-- DEFERRED. Not in Phase 1. Do not treat as authorized schema.
-- 诊所医学能力配置（Platform Admin 维护）
CREATE TABLE platform.clinic_medical_profile (
  clinic_id       UUID PRIMARY KEY REFERENCES platform.clinic(id),

  -- 基本类型
  medicine_type   VARCHAR(32) NOT NULL,  -- WESTERN | TCM | INTEGRATED

  -- 启用的处方模式
  rx_modes        JSONB NOT NULL DEFAULT '[]',
  -- ["WESTERN_RX", "TCM_PATENT_RX", "TCM_HERBAL_RX", "ACUPUNCTURE", "MOXIBUSTION"]

  -- 启用的知识域
  knowledge_domains JSONB NOT NULL DEFAULT '[]',
  -- ["KB-DRUG-OFFICIAL", "KB-TCM-OFFICIAL", "KB-TCM-CLASSICS", ...]

  -- 启用的安全规则包
  safety_rule_packs JSONB NOT NULL DEFAULT '[]',
  -- ["clinic.p0.core", "clinic.p0.tcm-core"]

  -- 知识检索配置
  knowledge_profile_id VARCHAR(64),

  -- 诊断编码系统
  diagnosis_systems JSONB NOT NULL DEFAULT '[]',
  -- ["urn:ai-clinic:nhc-icd10-clinical:2.0", "urn:cn:gb-t-15657:2021"]

  updated_at      TIMESTAMPTZ DEFAULT now(),
  updated_by      UUID
);
```

### 8.2 三类诊所的预设配置

```yaml
# 西医诊所预设
western_clinic:
  medicine_type: WESTERN
  rx_modes: [WESTERN_RX, TCM_PATENT_RX] # 可开中成药
  knowledge_domains:
    - KB-DRUG-OFFICIAL
    - KB-OFFICIAL-CLINICAL
    - KB-PHARMACOPOEIA-CN
  safety_rule_packs:
    - clinic.p0.core
  diagnosis_systems:
    - "urn:ai-clinic:nhc-icd10-clinical:2.0"

# 中医诊所预设
tcm_clinic:
  medicine_type: TCM
  rx_modes: [TCM_HERBAL_RX, TCM_PATENT_RX, ACUPUNCTURE, MOXIBUSTION]
  knowledge_domains:
    - KB-TCM-OFFICIAL
    - KB-TCM-CLASSICS
    - KB-PHARMACOPOEIA-CN # 药典一部（中药卷）
    - KB-CLINIC-INTERNAL
  safety_rule_packs:
    - clinic.p0.tcm-core
  diagnosis_systems:
    - "urn:cn:gb-t-15657:2021" # 中医病证编码

# 中西医结合诊所预设
integrated_clinic:
  medicine_type: INTEGRATED
  rx_modes: [WESTERN_RX, TCM_PATENT_RX, TCM_HERBAL_RX, ACUPUNCTURE, MOXIBUSTION]
  knowledge_domains:
    - KB-DRUG-OFFICIAL
    - KB-OFFICIAL-CLINICAL
    - KB-PHARMACOPOEIA-CN
    - KB-TCM-OFFICIAL
    - KB-TCM-CLASSICS
    - KB-CLINIC-INTERNAL
  safety_rule_packs:
    - clinic.p0.core
    - clinic.p0.tcm-core
    - clinic.p0.cross-check # 中西药交叉检查；尚未授权实现
  diagnosis_systems:
    - "urn:ai-clinic:nhc-icd10-clinical:2.0"
    - "urn:cn:gb-t-15657:2021"
```

---

## 九、分阶段实施路线图

### Phase 1：数据采集与安全规则（3-4 周）

```text
工作包 1.1：采集工具搭建
  - 创建 tools/knowledge-ingestion/ 目录
  - 基本药物目录 2026 PDF 下载 + 解析脚本
  - tcm-db / TCM-Ancient-Books / TCMOC GitHub 克隆 + 导入脚本

工作包 1.2：核心安全规则数据
  - 十八反/十九畏 → 结构化 JSON
  - 妊娠禁忌中药清单 → 结构化 JSON
  - 毒性中药清单 + 极量 → 结构化 JSON
  - Safety Engine 扩展：新增 TCM 安全检查族
  - 单元测试 + 临床安全回归测试

工作包 1.3：数据库 Schema
  - 创建 knowledge 参考表迁移（本切片为 0048，空表）
  - drug / tcm_formula / classic_text / acupoint / tcm_diagnosis_code 参考表
  - 不包含 clinic_medical_profile（延后，须另批准）
  - 不创建第二套针灸临床记录表
```

### Phase 2：知识库填充（4-6 周）

```text
工作包 2.1：西药知识导入
  - 基本药物目录 794 种 → drug_catalog
    （当前软件切片：合成 NEDL 夹具身份行 → knowledge_reference_drug，DRAFT/STAGED；
     ACI-0236 另提供平行官方身份通道：公开身份摘录 → DRAFT/STAGED，不是 794 种
     已入库，不是自动审核发布）
  - NMPA 药品注册信息采集（先采集基药范围）
    （当前软件切片：合成路径与 NMPA 公开字段夹具按唯一身份合并；官方路径仅经
     显式 productLinks 合并操作者提供的 NMPA_PUBLIC_QUERY 侧车；同名多批准号与
     TCM_HERB 失败关闭；live 产品页默认拒绝，403/412/429 失败关闭）
  - yuanyanyao 药品说明书导入（有结构化的品种）
    （当前软件切片：身份字段夹具，不复制说明书正文，不 clone GitHub）

工作包 2.2：中医知识导入
  - tcm-db SQLite → drug_catalog (中药) + tcm_formula (方剂)
    （当前软件切片：合成 tcm-db 饮片/方剂身份夹具 → knowledge_reference_drug
     TCM_HERB + knowledge_tcm_formula，DRAFT/STAGED；不 clone SQLite）
  - TCM-Ancient-Books → classic_text（黄帝内经/伤寒论/金匮要略优先）
    （当前软件切片：古籍身份条目，originalText 仅合成示范标记，不是全文古籍）
  - GB/T 15657-2021 → tcm_diagnosis_code
    （当前软件切片：合成编码系统 urn:ai-clinic:synthetic-gbt-15657:test，
     不是国家标准全文）
  - 穴位标准数据 → acupoint
    （当前软件切片：合成穴位编码夹具，不写部位/主治正文）

工作包 2.3：数据审核流程
  - 诊所医生审核界面（简化版）
    （当前软件切片：医生工作台「知识审核」只展示编码/名称身份行）
  - 知识条目 DRAFT → APPROVED → PUBLISHED 流转
    （当前软件切片：PUBLISHED 映射为诊所范围 0048 ACTIVE+APPROVED；
     两次显式动作；导入者不得审核/发布；不是平台公共租户，不是 L4）
```

### Phase 3：知识检索与 L4 推荐（4-6 周）

```text
工作包 3.1：pgvector 检索
  - 知识条目 embedding 生成
  - 混合检索（向量 + 关键词 + metadata filter）
  - Knowledge Profile 权重机制
    （当前软件切片 ACI-0231：诊所范围 ACTIVE+APPROVED 身份行 L0 检索与
     Evidence Pack；测试用确定性哈希 embedding；0051 JSONB 索引。
     不是 L4，不是患者向量，不是 OpenSearch/Neo4j）

工作包 3.2：L4 用药候选推荐
  - 候选推荐 API（ADR-035 已接受为软件切片；ACI-0232）
  - 默认合成确定性提出器；可选 LLM 适配器生产不接线
  - Safety Engine 先评（西药 clinic.p0.core v1；中药 tcm-core 未会签）
  - Evidence Pack 溯源；draftOnly；不签方
    （当前软件切片：显式医师请求、最多 4 条、跨药种无规则包则弃答。
     不是 PRODUCTION-READY。WP-3.3 替换硬编码推荐卡片，仍不得标已通过）

工作包 3.3：前端替换
  - 用真实 L4 候选替换硬编码假数据（ACI-0233 软件切片）
  - 中药方剂在 L4 卡中可区分并写入处方草稿；非正式、不签方
  - 针灸/艾灸记录 UI：诚实不可用卡，正式操作仍属 Medplum Procedure
    （当前软件切片：不标已通过；不建第二套针灸临床表；不是 PRODUCTION-READY）
```

### Phase 4：诊所差异化与完善（2-4 周）

```text
工作包 4.1：诊所类型配置（ACI-0234 软件切片，隔离候选；不是 PRODUCTION-READY）
  - Platform Admin 诊所医学类型配置 UI（只提交 WESTERN|TCM|INTEGRATED）
  - 根据诊所类型动态显示/隐藏功能模块（服务端仍强制诊断系统与 rx_mode）
  - 中医/西医/中西医诊断编码自动切换；未配置保留 ICD-10 + 横幅
  - 明确未做：WP-4.2；正式 GB/T 导入；cross-check 包；中药包会签

工作包 4.2：医生知识维护（ACI-0235 软件切片仅诊所自有方剂；不是 PRODUCTION-READY）
  - 诊所自有方剂的录入（本切片）
  - 明确未做：药品信息补充/修正界面；安全规则诊所级扩展和会签
```

---

## 十、关键决策确认

> [!IMPORTANT]
> **所有者已于 2026-09-16 确认，Phase 1 按此执行：**

1. **同意**从登记的 GitHub 开源项目导入数据作为知识库基础（tcm-db、TCM-Ancient-Books、TCMOC，以及 yuanyanyao）。导入保持 `DRAFT`，须诊所医生审核后才能启用。
2. **接受**使用 Python 脚本从药监局公开查询页面采集公开显示字段。默认 dry-run；live 须显式确认；禁止登录/验证码/限流绕过。
3. **先做安全规则数据**，再做批量知识库填充。
4. **L4 用药候选软件切片已接受（ADR-035），生产能力未完成。** 见 [ADR-035](./adr/ADR-035-L4-MEDICATION-CANDIDATES.md)（2026-09-17 所有者已接受为 `Accepted — 仅软件切片`，ACI-0232/0233 已合入 main；但西药结构化知识未审核发布、患者安全事实不完整、PostgreSQL 持久化未实现、中药包未会签，不是 `PRODUCTION-READY`）。

> [!WARNING]
> **重要约束提醒**（来自 [07-AI-CLINICAL-SAFETY.md](./07-AI-CLINICAL-SAFETY.md)）：
>
> - L4 用药方案候选**软件切片已接受**（ACI-0232/0233 已合入）；从软件切片推进到生产就绪仍需：西药知识结构化+审核发布、患者安全事实完整（当前用药与相互作用）、PostgreSQL 持久化、E2E 验证、诊所医生会签，中药包未会签前不得用于生产推荐
> - 商业药典/规则许可需另行 ADR
> - 所有导入的知识数据最终必须经过诊所医生审核
> - Safety Engine 扩展后必须运行完整临床安全回归测试
> - 已会签 `clinic.p0.core` v1 不得原地改写；中药规则是并行候选包 `clinic.p0.tcm-core` v1，生产未钉扎
