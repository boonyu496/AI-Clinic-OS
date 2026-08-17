# AI Clinic OS — 小诊所 AI 原生操作系统 Master Development Spec

**版本：** v2.0  
**日期：** 2026-08-17  
**文档类型：** Product + UX + Architecture + AI + Data + Engineering Master Spec  
**目标机构：** 1 名医生（SOLO） / 1 名医生 + 1 名护士（MICRO）  
**建设原则：** AI Native，但 AI 不得成为基础医疗流程的单点依赖

> 本文档由原《AI Clinic OS 总体开发方案 v1.2》与《需求优化方案 v1.3》的优点重新收敛而成。  
> v1.2 保留：AI 原生定位、Medplum/FHIR + ERPNext、Knowledge Engine、RAG、Evidence/Safety、Ambient Scribe、完整 UI/UX、药柜位置和库存细节。  
> v1.3 吸收：高风险状态机、采购验收、隔离/召回、病历签署后补正、退款—退药—库存联动、断网降级、地图公共域隔离、权限审计与放行门槛。  
> 本版不采用“第一版完全无 AI”的路线；正确策略是：**基础业务没有 AI 也能安全运行，但首个可用产品必须已经具备可关闭、可降级、可审计的 AI 辅助能力。**

---

# 0. 一页结论

AI Clinic OS 不是另一个复杂 HIS，也不是一个会聊天的“AI 医生”。

它要解决一个中国小诊所每天真正发生的问题：

```text
病人进门
  ↓
快速识别/建档
  ↓
医生自然问诊（可开启语音病历）
  ↓
系统自动整理患者历史 + 本次病历草稿
  ↓
官方指南 / 药品说明书 / 中国药典 / 中医规范 / 经典 / 名家流派资料检索
  ↓
Safety Engine 检查：过敏、禁忌、剂量、相互作用、重复用药、特殊人群、红旗风险
  ↓
医生做最终诊断和处方确认
  ↓
系统直接告诉医生：药在哪里、还有多少、哪个批次先发
  ↓
收费 → 实际发药 → 库存扣减 → 用药说明
  ↓
复诊/随访
  ↓
日结、库存预警、采购建议
```

产品价值不应被描述为“AI 替代医生”，而应是：

> **让一个能力普通、时间不足、没有完整团队的小诊所，在关键节点少漏问、少漏记、少开错、少配错、少发错、少找药、少算错账，并知道什么时候需要补充信息、升级处置或转诊。**

AI 可以：

- 听；
- 记；
- 总结；
- 查证据；
- 检查风险；
- 提供候选路径；
- 提醒遗漏；
- 解释冲突；
- 生成待确认草稿。

AI 不可以：

- 冒充执业医生；
- 自动完成正式诊断签署；
- 自动生成并签署正式处方；
- 自动发药；
- 在证据不足时编造确定结论；
- 把某一名家/流派观点伪装成国家指南；
- 因库存多、利润高或平台推广而提高某药的临床推荐优先级。

---

# 1. 产品定位与目标用户

## 1.1 产品定位

**AI Clinic OS = AI 原生小诊所操作系统。**

由六个核心组成：

1. `Clinic Workspace`：医生/护士每天工作的统一前端；
2. `Clinical Core`：Medplum/FHIR 医疗事实核心；
3. `Clinic ERP`：ERPNext/Marley Health 经营、药房、库存、采购、收费核心；
4. `Knowledge Engine`：药典、指南、药品说明书、中医规范、经典、名家流派和诊所内部知识；
5. `Evidence + Safety Engine`：证据、规则、冲突、风险与审方；
6. `Patient MiniApp + Clinic Directory`：患者连续服务、地图发现、沟通、复诊和评价。

## 1.2 第一核心用户：SOLO CLINIC

典型现实：

- 1 名医生；
- 没有专职前台；
- 没有专职药师；
- 没有专职仓管；
- 医生自己建档、问诊、写病历、开方；
- 有时自己收费、发药、采购、盘点；
- 现场患者多，不要求预约；
- 老患者比例高；
- 电脑操作必须非常少。

**产品约束：** 所有 P0 操作必须允许医生一个人完成。

## 1.3 第二核心用户：MICRO CLINIC

典型现实：

- 1 名医生 + 1 名护士；
- 护士兼前台、收费、药房、仓库、随访；
- 医生负责临床判断和最终医疗确认；
- 两人必须在极少页面完成一天工作。

## 1.4 首批适配诊所

- 私人全科/综合诊所；
- 中医诊所；
- 中西医结合诊所；
- 小型专科诊所；
- 社区/基层医疗点。

暂不把住院、ICU、手术中心、大型医院、多院区集团作为 P0/P1 目标。

---

# 2. 从医生、护士、病人、经营者角度定义问题

## 2.1 医生真正的问题

| 问题               | 后果                           | 产品答案                                   |
| ------------------ | ------------------------------ | ------------------------------------------ |
| 同时看病和打字     | 问诊被打断、病历漏项           | Ambient Clinical Scribe                    |
| 老患者历史太长     | 忘记疾病、用药和上次变化       | AI Patient Summary + History Diff          |
| 信息没有问全       | 剂量/用药判断基础不足          | Missing Information Checklist              |
| 药品知识靠记忆     | 相互作用、禁忌、特殊人群容易漏 | Safety Engine                              |
| 不熟悉某疾病/药物  | 容易凭经验或搜索引擎碎片判断   | Evidence-based Copilot                     |
| 中医资料体系复杂   | 官方、经典、流派容易混在一起   | Knowledge Profiles + Source Separation     |
| 不知道药放哪       | 看完病还要翻药柜               | Prescription UI 直接显示库位               |
| 不知道有没有药     | 开完才发现缺货                 | 实时可用库存                               |
| 一个人还要收费盘点 | 管理负担大                     | Simple Billing + Daily Command Center      |
| AI 会不会胡说      | 医疗风险更大                   | Evidence + Abstention + Human Confirmation |

## 2.2 护士真正的问题

| 问题                   | 产品答案                        |
| ---------------------- | ------------------------------- |
| 新老患者容易建重       | 候选患者 + 人工确认，不自动合并 |
| 收费、退费、退药不同步 | 一条关联链路统一处理            |
| 药太多、位置难找       | 柜/层/位 + 搜索 + 条码          |
| 批号效期难记           | FEFO + 近效期预警               |
| 采购入库容易只记数量   | 到货先进入待验收，逐批确认      |
| 盘点太麻烦             | 手机/平板“边走边盘”             |
| 诊后随访容易忘         | Task + 今日待随访               |

## 2.3 病人真正的问题

| 问题                           | 产品答案                       |
| ------------------------------ | ------------------------------ |
| 不知道附近哪家诊所适合         | 地图 + 已核验服务能力          |
| 不知道医生是否真的提供某项服务 | 资质/服务标签 + 审核状态       |
| 看完病忘了怎么吃药             | 已签署处方说明 + 用药提醒      |
| 不知道什么时候复诊             | 复诊计划 + 提醒                |
| 有小问题不知道怎么联系         | 医患安全消息通道               |
| 怕泄露病历                     | 授权中心 + 访问记录 + 最小权限 |
| 想评价服务但不想暴露病情       | 非疗效型、隐私过滤的受控评价   |

## 2.4 诊所经营者的问题

- 今天看了多少人；
- 收了多少钱；
- 退了多少钱；
- 还有多少欠款；
- 药品采购花了多少钱；
- 哪些药快没了；
- 哪些药快过期；
- 哪些药长期不动；
- 今天现金是否对得上；
- 哪些患者需要复诊；
- 哪些库存/质量问题还没处理。

系统应该直接回答这些问题，不要求医生学习会计凭证和 ERP 菜单。

---

# 3. 产品北极星与非目标

## 3.1 北极星

一个功能进入 P0/P1 前必须回答：

> **它是否能让 1 名医生或 1 医 1 护的诊所在真实一周内节省时间、减少错误、减少找药、减少漏账，或者提升复诊连续性？**

## 3.2 产品成功指标

首个真实试点建议跟踪：

- 新患者建档中位时间；
- 老患者找到并进入 Encounter 的时间；
- 每次接诊医生手工打字时间；
- AI 病历草稿医生修改率；
- 病历漏项率；
- 安全规则命中后医生处理完成率；
- 发药找药平均时间；
- 盘点时间；
- 近效期/过期损耗金额；
- 日结差异率；
- 待随访完成率；
- 系统故障时人工流程完成率。

**不把“AI 回答数量”“模型调用次数”当北极星。**

---

# 4. 核心产品策略：AI Native，但不 AI Dependent

## 4.1 双轨运行

每一个 AI 功能都必须有人工降级路径：

```text
语音病历失败 → 手工病历
AI 摘要失败   → 查看历史病历
知识检索失败   → 正常手工诊疗
Safety AI 解释失败 → 确定性规则仍运行
网络失败       → 本地必要工作台继续
```

## 4.2 P0 中的 AI 定义

P0 不是“没有 AI”。

P0 分两类：

### P0-Core（不可缺失）

- Quick Visit；
- Patient / Encounter；
- 手工病历；
- 医生签署；
- 处方；
- 基础确定性 Safety Rules；
- 药品/批次/效期/库位；
- 发药；
- 收费；
- 支出；
- 日结；
- 审计；
- 故障降级。

### P0-AI（首版就提供，但可关闭/失败降级）

- 实时语音转写；
- 医患说话人区分；
- AI 病历草稿；
- 历史患者摘要；
- 历史差异；
- 官方知识检索；
- Evidence Card；
- Safety Rule 解释；
- Missing Information 提醒。

这样第一版已经有 AI Clinic OS 的差异化，同时不存在“模型挂了就不能看病”的问题。

---

# 5. 完整门诊业务闭环

## 5.1 默认入口：Quick Visit

```text
患者直接到诊所
  ↓
输入 姓名 / 手机号 / 性别 / 年龄或生日
  ↓
Patient Match
  ├─ 唯一高可信候选 → 人工确认
  ├─ 多个候选 → 展示最小历史核验信息
  └─ 无合适候选 → 快速新建
  ↓
Create Encounter
  ↓
[可选] 护士录入生命体征
  ↓
医生进入 Doctor Workspace
  ↓
[可选] 开始语音会诊记录
  ↓
问诊 + 病历 + AI Copilot
  ↓
医生确认诊断/治疗
  ↓
处方 + Safety Check
  ↓
医生签署
  ↓
收费
  ↓
实际发药确认
  ↓
库存扣减
  ↓
用药说明/收据
  ↓
复诊/随访任务
  ↓
Complete Encounter
```

## 5.2 预约入口：可选模块

预约、签到、候诊、叫号不能成为创建 Encounter 的强制前置条件。

机构 Feature Flag：

```yaml
appointment: false
check_in: false
queue: false
nurse_triage: true
ambient_scribe: true
pharmacy: true
billing: true
ai_copilot: true
patient_miniapp: true
clinic_directory: false
```

## 5.3 必须专门设计的异常分支

1. **疑似急危重/超出服务能力**：红旗提醒 → 医生确认 → 急诊/转诊建议 → 交接摘要 → 记录；
2. **患者身份不确定**：不得自动串历史病历；
3. **关键临床信息缺失**：明确显示“无法可靠判断，需要补充……”；
4. **药品质量异常**：隔离 → 禁止正常发药 → 追溯 → 处置；
5. **退药/退款**：确认实物 → 质量状态 → 退款 → 库存/隔离处理；
6. **AI/ASR 故障**：不阻塞诊疗；
7. **断网**：本地队列记录必要业务，恢复后幂等同步；
8. **打印失败**：不影响医疗记录保存。

---

# 6. Doctor Workspace：产品最核心页面

## 6.1 页面目标

医生不应该进入“患者管理 → 病历管理 → 诊断 → 处方 → 药房”菜单迷宫。

页面只回答三个问题：

> **我正在看谁？我还需要知道什么？我现在需要做什么？**

## 6.2 推荐三栏结构

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ AI Clinic OS | 今日 12 人 | 搜索患者 | +直接接诊 | 消息 | 医生 | 设置      │
├───────────────┬──────────────────────────────────────┬───────────────────┤
│ 今日患者       │ 当前患者：张三  57岁 男               │ AI Clinical Copilot│
│               │ [过敏：青霉素] [高血压] [糖尿病]       │                   │
│ ● 接诊中       │                                      │ ① 历史摘要         │
│ ○ 等候         │ Tabs: 病历 | 处方 | 检查 | 治疗 | 历史 │ ② 缺失信息         │
│ ✓ 已完成       │                                      │ ③ 安全风险         │
│               │ 主诉                                  │ ④ 候选路径         │
│ [搜索]         │ 现病史                                │ ⑤ Evidence         │
│ [+患者]        │ 既往史 / 用药 / 过敏                   │ ⑥ 来源冲突         │
│               │                                      │                   │
│               │ [🎙开始会诊记录]                       │ [展开证据]          │
│               │                                      │ [采纳为草稿]        │
│               │ [保存草稿] [签署病历] [开处方]          │                   │
├───────────────┴──────────────────────────────────────┴───────────────────┤
│ 本次：处方待确认  | 应收 ¥126 | 待发药 3 项 | [收费] [发药] [完成接诊]       │
└──────────────────────────────────────────────────────────────────────────┘
```

## 6.3 医生打开患者时自动展示

### Patient Safety Header

- 姓名 / 年龄 / 性别；
- 过敏；
- 主要慢病；
- 妊娠/哺乳（适用）；
- 当前长期用药；
- 重要器官功能异常；
- 最近一次就诊；
- 未结清欠款只作为经营提示，不阻断必要医疗。

### AI Patient Summary

必须只来自可追溯事实：

```text
近 12 个月：
- 高血压持续记录
- 血压：148/93 → 152/96 → 144/90
- 2 型糖尿病
- HbA1c：7.2 → 7.6 → 8.1
- 长期用药：...
- 过敏：青霉素（2024-03 已确认）

与上次相比：
- 新增咳嗽 3 天
- 新报告使用 XX 药
- 本次尚未确认肾功能情况
```

## 6.4 高频操作必须 ≤ 2 次点击

- 直接接诊；
- 开始语音记录；
- 开处方；
- 查看药品库存/库位；
- 收费；
- 发药；
- 完成就诊；
- 查看 Evidence；
- 新建支出；
- 开始盘点。

---

# 7. 患者与病历管理

## 7.1 Patient Match

禁止直接依靠姓名或 AI 模糊匹配自动合并。

流程：

```text
Exact Identifier
  ↓
Strong Demographic Match
  ↓
Candidate List
  ↓
Human Confirmation
```

候选卡仅展示核验需要的信息，例如：

- 姓名；
- 性别；
- 年龄；
- 手机尾号；
- 最近就诊日期；
- 最小疾病摘要。

## 7.2 Encounter 是真实就诊核心

无论患者来自：

- 预约；
- 直接到店；
- 复诊；
- 临时加号；

最终都进入明确的 Encounter。

## 7.3 病历来源状态

所有关键事实应支持来源：

```text
PATIENT_REPORTED
CLINICIAN_OBSERVED
HISTORICAL_INHERITED
DEVICE_CAPTURED
AI_CANDIDATE
CLINICIAN_CONFIRMED
UNKNOWN_NOT_COLLECTED
```

**没有问 ≠ 阴性。**

## 7.4 病历签署

状态：

```text
DRAFT
DRAFT_AI_GENERATED
READY_FOR_REVIEW
SIGNED
AMENDED
VOIDED_WITH_REASON
```

签署后：

- 原文锁定；
- 只能增加补正/附记；
- 记录原因、操作者、时间和关联版本；
- 禁止静默覆盖历史病历。

---

# 8. Ambient Clinical Scribe：聊天生成病历

## 8.1 使用体验

医生点击：

`[开始会诊记录]`

患者同意后，医生继续像平常一样聊天。

系统后台：

```text
Audio Session
  ↓
Streaming ASR
  ↓
Speaker Diarization
  ├─ Doctor
  └─ Patient
  ↓
Transcript
  ↓
Clinical Fact Extraction
  ↓
History Compare
  ↓
Draft Note
  ↓
Safety / Missing Info
  ↓
Doctor Review
```

## 8.2 实时阶段

不要在医生说话时不断弹“诊断结论”。

只显示：

- 录音状态；
- 当前说话人；
- 实时转写；
- 低置信度片段；
- 已识别关键事实；
- 过敏/当前药物；
- 高优先级红旗；
- 明显历史冲突。

## 8.3 会后阶段

停止记录后生成：

- SOAP 草稿；
- 中国门诊病历格式草稿；
- 中医病历草稿（中医模式）；
- 本次新增/变化；
- 与历史病历冲突；
- 待确认问题；
- 医生主动开启时的候选诊疗/用药路径。

## 8.4 历史冲突示例

历史：

`高血压，2025-05 医生确认`

本次语音：

`患者：“我没有高血压。”`

系统不能覆盖历史，应提示：

```text
⚠ 历史信息冲突
历史记录：高血压（医生确认，2025-05-18）
本次患者陈述：否认高血压
建议：请核实是否为误解、已停药、既往诊断错误或患者表述不准确。
```

## 8.5 语音数据模型

```yaml
ScribeSession:
  id:
  tenant_id:
  clinic_id:
  patient_id:
  encounter_id:
  started_by:
  started_at:
  ended_at:
  consent_record_id:
  recording_mode:
  asr_provider:
  asr_model_version:
  status:

TranscriptSegment:
  id:
  session_id:
  speaker: DOCTOR|PATIENT|UNKNOWN
  text:
  start_ms:
  end_ms:
  asr_confidence:
  reviewed:
  audio_ref:

ClinicalFact:
  id:
  session_id:
  fact_type:
  value:
  unit:
  temporal_status:
  negation_status:
  source_segment_ids: []
  clinical_confidence:
  review_status:
  fhir_target:
```

## 8.6 授权与生命周期

录音默认关闭。

建议支持：

- `TRANSCRIPT_ONLY`：确认后按机构策略删除原始音频；
- `CLINICAL_RECORDING`：在合法授权和机构制度下保留加密音频；
- 单独记录录音/转写/AI 辅助的授权版本；
- 患者拒绝录音不影响正常接诊。

---

# 9. Medical Knowledge Engine：真正的知识底座

## 9.1 知识域必须隔离

```text
Knowledge Engine
│
├─ KB-PHARMACOPOEIA-CN
├─ KB-OFFICIAL-CLINICAL
├─ KB-DRUG-OFFICIAL
├─ KB-TCM-OFFICIAL
├─ KB-TCM-CLASSICS
├─ KB-TCM-SCHOOL-NIHAIXIA
├─ KB-CLINIC-INTERNAL
└─ KB-PATIENT-EDUCATION
```

不能把所有材料扔进一个向量库后让 LLM 自由“融合”。

## 9.2 中国药典

截至本版编制时，系统默认知识版本应以 **2025 年版《中华人民共和国药典》**作为现行基准之一，并支持后续增补/勘误/标准变更版本化。

注意：

- 药典是国家药品标准的重要组成部分；
- 它不是“某个疾病该怎么开方”的完整临床指南；
- 不能把药典条目错误解释为个体化处方建议；
- 药典正文/数据的合法获取、授权和再利用需单独确认。

建议结构：

```yaml
PharmacopoeiaEntry:
  edition: 2025
  volume:
  entry_name:
  entry_type:
  standard_number:
  effective_date:
  source_location:
  structured_fields: {}
  rights_status:
  review_status:
```

## 9.3 官方临床知识

来源优先：

- 国家卫生健康委员会；
- 国家中医药管理局；
- 国家药监局；
- 国家级/正式临床指南；
- 正式临床路径和规范；
- 合法获得的专业指南。

## 9.4 药品官方知识

结构化字段：

```text
generic_name
trade_name
approval_number
dosage_form
strength
manufacturer
indications
contraindications
administration
dose
max_dose
pediatric
geriatric
pregnancy
lactation
renal_adjustment
hepatic_adjustment
adverse_reactions
interactions
warnings
monitoring
label_version
effective_status
```

正式药品安全判断不能只依赖 LLM 内部知识。

## 9.5 中医官方知识

- 中医疾病；
- 证候；
- 治法；
- 方剂；
- 中药；
- 针灸；
- 艾灸；
- 穴位；
- 经络；
- 操作规范；
- 禁忌。

## 9.6 中医经典

经典原文、现代校注、现代解释必须分层存储：

```text
CLASSIC_ORIGINAL
MODERN_ANNOTATION
MODERN_INTERPRETATION
AI_SUMMARY
```

AI Summary 永远不能反向变成“经典原文”。

## 9.7 名医/流派知识

例如倪海厦资料必须以：

`流派知识助手 / 经方知识助手`

呈现，而不是：

`倪海厦本人在线医生`

每条资料保存：

```yaml
source_person:
source_type:
course_or_book:
lesson_or_chapter:
original_text:
structured_summary:
related_symptoms: []
related_patterns: []
related_formulas: []
related_herbs: []
related_acupoints: []
source_file:
source_location:
copyright_status:
license:
review_status:
```

## 9.8 知识摄取 Pipeline

```text
Original File / URL
  ↓
Ingestion Request
  ↓
Virus Scan
  ↓
Hash / Dedup
  ↓
Parser
  ↓
Document Structure Recognition
  ↓
Chapter / Section Split
  ↓
Medical Entity Extraction
  ↓
Metadata
  ↓
Human Review
  ↓
Approved
  ↓
Embedding + Keyword Index
  ↓
Published
```

状态：

```text
DRAFT
PARSING
REVIEW_REQUIRED
APPROVED
PUBLISHED
SUPERSEDED
REVOKED
```

## 9.9 知识可追溯

```text
AI Recommendation
  ↓
Evidence ID
  ↓
Chunk ID
  ↓
Document Version
  ↓
Original File / URL
  ↓
Chapter / Page / Paragraph
```

## 9.10 RAG

P0：

```text
PostgreSQL + pgvector + MinIO + Redis
```

检索：

```text
Clinical Query
  ↓
Query Normalize
  ↓
Knowledge Profile Select
  ↓
Metadata Filter
  ↓
Vector Search + Keyword Search
  ↓
Hybrid Ranking
  ↓
Reranker
  ↓
Evidence Pack
  ↓
LLM
  ↓
Structured Output
```

数据扩大后再引入 OpenSearch。Neo4j 只在中医知识关系规模确实需要时增加。

---

# 10. Doctor Copilot + Evidence + Safety Engine

## 10.1 AI 不是“自由聊天框”

Clinical Copilot 应输出固定结构：

```yaml
ClinicalCopilotResponse:
  patient_summary:
  missing_information: []
  risk_flags: []
  candidate_paths: []
  medication_candidates: []
  tcm_candidates: []
  evidence_cards: []
  source_conflicts: []
  uncertainty:
  abstain_reason:
```

## 10.2 知识优先级

不同知识不是简单“多数票”。

建议：

1. 法律法规/国家强制要求；
2. 药品正式说明书与现行国家药品标准；
3. 当前有效官方/专业指南；
4. 诊所已批准内部规范；
5. 中医经典；
6. 名医/流派学术观点；
7. AI 推理。

出现冲突必须展示冲突，不可静默融合成“唯一答案”。

## 10.3 Safety Engine 以确定性规则为核心

至少检查：

- 已知过敏/不良反应；
- 重复用药；
- 药物相互作用；
- 禁忌；
- 年龄；
- 儿童；
- 妊娠；
- 哺乳；
- 体重；
- 肝功能；
- 肾功能；
- 给药途径；
- 单次剂量；
- 日剂量；
- 最大剂量；
- 频次；
- 疗程；
- 药品状态；
- 处方权限；
- 中药十八反/十九畏等经审核规则；
- 中西药潜在相互作用（仅在有可靠数据时）；
- 针灸/艾灸禁忌；
- 红旗症状；
- 急危重风险；
- 信息不足。

## 10.4 Safety Finding

```yaml
SafetyFinding:
  id:
  encounter_id:
  type:
  severity: BLOCKER|HIGH|MEDIUM|INFO
  message:
  matched_patient_facts: []
  matched_medications: []
  rule_id:
  rule_version:
  evidence_ids: []
  can_override:
  override_roles: []
  clinician_action:
  clinician_reason:
```

## 10.5 严重度行为

| 级别    | 行为                         | 示例                                  |
| ------- | ---------------------------- | ------------------------------------- |
| BLOCKER | 阻止提交/正常发药            | 过期、召回、隔离批次，身份/规格不一致 |
| HIGH    | 强提示 + 医生原因 + 二次确认 | 重要过敏、禁忌、关键患者信息缺失      |
| MEDIUM  | 不阻断但需确认阅读           | 可能相互作用、近效期、信息不完整      |
| INFO    | 提供效率/资料信息            | 库位、知识解释、监测建议              |

硬阻断项必须来源于预先批准的规则，不能由 LLM 临时“觉得很危险”就自动成为 BLOCKER。

## 10.6 剂量建议

用户需要的“药量建议”必须不是一句自然语言。

建议输出：

```yaml
MedicationCandidate:
  medication:
  indication_context:
  source_type:
  source_version:
  population_match:
  dose_range:
  route:
  frequency:
  duration:
  max_dose:
  renal_adjustment:
  hepatic_adjustment:
  pregnancy_note:
  interaction_findings: []
  contraindication_findings: []
  missing_inputs: []
  evidence_ids: []
  status: CANDIDATE_ONLY
```

如果缺少体重、年龄、肾功能等关键输入：

> **不要猜剂量；列出缺失信息。**

## 10.7 名医建议如何显示

```text
【官方/现行规范】
...

【药品说明书/药典相关标准】
...

【中医官方规范】
...

【经典依据】
...

【XX 流派/名家资料】
...

【安全检查】
...

【冲突】
官方资料与流派资料在 XX 方面不同，未自动合并。
```

## 10.8 AI 调用审计

```yaml
AIRun:
  ai_run_id:
  patient_id:
  encounter_id:
  user_id:
  task_type:
  model_provider:
  model_name:
  model_version:
  prompt_version:
  knowledge_snapshot:
  retrieved_evidence_ids: []
  rule_engine_version:
  input_hash:
  output_hash:
  doctor_action: ACCEPTED|MODIFIED|REJECTED|IGNORED
  created_at:
```

---

# 11. 处方工作流

## 11.1 处方状态

```text
DRAFT
  ↓
SAFETY_CHECKED
  ↓
READY_FOR_SIGNATURE
  ↓
SIGNED_BY_DOCTOR
  ↓
READY_TO_DISPENSE
  ↓
DISPENSED / PARTIALLY_DISPENSED
```

取消：

```text
DRAFT → CANCELLED
SIGNED → VOID/REVOKE WITH REASON（按适用规则）
```

## 11.2 AI 候选与正式处方分离

```text
AI Candidate
  ↓
Doctor Select/Edit
  ↓
Safety Check
  ↓
Doctor Confirm
  ↓
Doctor Sign
  ↓
Formal MedicationRequest
```

正式处方不能由 AI 自动提交或签名。

## 11.3 开药页必须同时看到运营信息

示例：

```text
阿莫西林胶囊 0.25g
可用库存：36 盒
位置：A柜-02层-03位
最近效期：2027-01-31
状态：可用
```

库存信息只帮助运营，绝不进入“临床推荐排序”。

---

# 12. 药品、货架、库存、采购和发药

这是小诊所 P0 核心，不是后台附属模块。

## 12.1 药品主数据

至少：

```text
通用名
商品名
剂型
规格
批准文号
生产企业/上市许可持有人
条码
药品分类
处方属性
采购单位
库存单位
发药单位
单位换算
采购价
零售价
储存条件
默认库位
批号策略
效期策略
最低库存
目标库存
启停状态
```

中药饮片额外：

```text
正名/别名
炮制规格
产地
采购 kg / 发药 g 换算
每克成本
药斗位置
```

## 12.2 物理位置模型

```text
Clinic
  ↓
Pharmacy / Storage Area
  ↓
Cabinet（柜）
  ↓
Shelf（层）
  ↓
Bin（位）
```

编码：

`A柜-02层-03位`

位置表只描述位置；**ERPNext Stock Ledger 是数量事实来源。**

## 12.3 采购流程

```text
库存低
  ↓
建议补货
  ↓
医生/护士确认采购清单
  ↓
供应商
  ↓
到货
  ↓
PENDING_INSPECTION（待验收）
  ↓
逐批核对
  ↓
批号 / 效期 / 数量 / 单价 / 供应商 / 票据 / 储存要求
  ↓
PASS → AVAILABLE
FAIL → QUARANTINED
```

**到货 ≠ 可用库存。**

## 12.4 批次状态

```text
PENDING_INSPECTION
AVAILABLE
NEAR_EXPIRY
QUARANTINED
RECALLED
EXPIRED
DAMAGED
DISPOSED
RETURNED_TO_SUPPLIER
```

## 12.5 发药

处方签署后才生成 `Dispense Order`。

发药核对：

- 患者；
- 处方；
- 药品；
- 剂型；
- 规格；
- 数量；
- 批号；
- 有效期；
- 库位；
- 批次状态。

默认 FEFO 推荐，但发药人必须确认实际批次。

SOLO：医生可自核验，但记录 `SELF_DISPENSE_VERIFIED`。  
MICRO：医生签方 + 护士发药确认。

## 12.6 库存流水

禁止：

`UPDATE stock = 123`

必须通过事件：

```text
OPENING
PURCHASE_RECEIPT
DISPENSE
PATIENT_RETURN
SUPPLIER_RETURN
STOCK_COUNT_GAIN
STOCK_COUNT_LOSS
DAMAGE
EXPIRY
TRANSFER
ADJUSTMENT
RECALL
```

每条流水：

```yaml
StockMovement:
  id:
  item_id:
  batch_id:
  location_id:
  movement_type:
  quantity_delta:
  before_qty:
  after_qty:
  reference_type:
  reference_id:
  reason:
  operator_id:
  occurred_at:
```

## 12.7 近效期与 FEFO

默认管理阈值可以提供：

- 90 天：提醒；
- 30 天：高提醒；
- 过期：阻断。

但阈值必须可配置，并明确它是内部管理阈值。

## 12.8 隔离与召回

```text
发现质量问题 / 收到召回
  ↓
选择批次
  ↓
NORMAL → QUARANTINED / RECALLED
  ↓
立即禁止正常发药
  ↓
查看该批次已发放记录
  ↓
生成待联系患者/处置清单（按合规流程）
  ↓
退供 / 报损 / 销毁 / 解除隔离
  ↓
审计留痕
```

## 12.9 储存与养护

记录：

```text
区域
温度
湿度
检查人
检查时间
异常
涉及批次
处置
```

支持：

- 普通药；
- 中药饮片；
- 中成药；
- 化学药；
- 生物制品；
- 冷藏；
- 隔离/不合格区。

特殊管理药品不能因为软件有库存模块就默认满足专项监管，应单独 Feature/Compliance Profile。

## 12.10 盘点：边走边盘

```text
选择 A柜
  ↓
A-01-01  阿莫西林  账面 12盒
实际 [11]
  ↓
差异 -1
  ↓
原因：破损 / 漏记 / 过期 / 拆零误差 / 其他
  ↓
下一位置
```

## 12.11 初始库存导入

必须支持 Excel/CSV：

```text
药名
规格
厂家
批准文号
单位
数量
采购价
零售价
批号
有效期
库位
最低库存
目标库存
供应商
```

导入先预览错误，不直接污染正式库存。

## 12.12 智能补货

第一版不需要黑盒供应链 AI。

```text
建议采购量 = 目标库存 - 可用库存 - 在途数量
```

增加：

- 近 30/60/90 天消耗；
- 最后采购价；
- 最近供应商；
- 长期不动库存提示。

只生成建议，不自动下单。

---

# 13. 收费、财务与日结

## 13.1 医生/护士看到的是“小账本”，后台才是 ERP

收费页面：

```text
本次项目
├─ 诊查费
├─ 药费
├─ 治疗费
└─ 材料费

应收：¥180
已收：¥150
待收：¥30
支付：微信 / 支付宝 / 现金 / 银行卡 / 组合
```

## 13.2 支出

快速记账：

- 房租；
- 水电燃气；
- 工资；
- 社保；
- 药品采购付款；
- 耗材；
- 维修；
- 设备；
- 检验外送；
- 消毒保洁；
- 软件；
- 推广；
- 税费；
- 其他。

## 13.3 退款—退药—库存联动

```text
选择原收费
  ↓
选择退款项目/金额
  ↓
是否涉及已发药？
  ├─ 否 → 退款
  └─ 是
      ↓
    是否收到实物？
      ↓
    检查药品/批次/包装/机构退回规则
      ├─ 可恢复 → PATIENT_RETURN → 可用库存（如制度允许）
      └─ 不可恢复 → QUARANTINED / DISPOSE
      ↓
    退款
```

禁止删除原收款和原发药记录来“改正确”。

## 13.4 日结

每日结束：

```text
今日收入
今日退款
今日待收
今日支出
现金应有
现金实点
微信
支付宝
银行卡
差异
低库存
近效期
待处理退款/退药
```

日结后通过冲销/调整更正，不硬删除历史。

## 13.5 经营驾驶舱

只展示小诊所能理解的数字：

- 今日患者；
- 新患者/复诊；
- 今日收入；
- 今日支出；
- 今日现金流；
- 估算药品成本；
- 估算毛利（明确非正式会计利润）；
- 欠款；
- 待随访；
- 低库存；
- 近效期；
- 报损金额；
- 近 7/30 天趋势。

---

# 14. 患者微信小程序

## 14.1 信息架构

```text
首页
├─ 附近诊所
├─ 我的诊所/医生
├─ 预约（可选）
├─ 今日就诊
├─ 就诊记录
├─ 已签署处方
├─ 用药说明/提醒
├─ 检验报告
├─ 复诊/随访
├─ 医患消息
├─ 健康资料
└─ 我的授权
```

## 14.2 患者端 AI 边界

允许：

- 解释已签署病历中的术语；
- 解释已签署处方说明；
- 健康教育；
- 用药提醒；
- 复诊提醒；
- 引导联系诊所/线下就医。

不允许：

- 根据聊天自动诊断；
- 自动改变药量；
- 自动开药；
- 把医生未确认 AI 草稿给患者；
- 把聊天窗口包装成急诊服务。

---

# 15. 医患沟通（Secure Clinic Messaging）

用户提出的“医患沟通”不能只做普通客服聊天。

## 15.1 线程类型

```text
ADMIN         预约/时间/地址
FOLLOW_UP     诊后随访
MEDICATION    已签署用药说明相关沟通
REPORT        检验/报告通知
CARE_PLAN     复诊计划
GENERAL       非紧急一般沟通
```

## 15.2 Message Thread

```yaml
MessageThread:
  id:
  clinic_id:
  patient_id:
  practitioner_id:
  encounter_id: optional
  category:
  status: OPEN|WAITING_CLINIC|WAITING_PATIENT|CLOSED
  urgency_label: NORMAL|PATIENT_MARKED_URGENT
  created_at:
  closed_at:
```

## 15.3 安全设计

- 首页明确“非急诊通道”；
- 患者标记紧急不代表系统完成急诊判断；
- 触发红旗关键词时可显示标准紧急就医提示，但不能让 AI 完成诊断；
- 医生消息可以关联 Encounter 或 Follow-up Task；
- 用药变化必须回到正式医疗工作流，不允许在普通聊天里悄悄改正式处方；
- 所有涉及临床沟通的读取、回复和附件留审计；
- 患者可关闭非必要通知。

## 15.4 AI 在消息中的角色

AI 可以：

- 生成待发送回复草稿；
- 总结长对话；
- 提取患者反馈；
- 建议创建随访任务；
- 提醒医生可能需要重新接诊。

AI 草稿必须由医护确认后发送。

---

# 16. 地图：附近诊所与服务能力

## 16.1 不做“神医排行榜”

产品名称建议：

**附近诊所与服务能力**

而不是：

- AI 推荐名医；
- 疗效排名；
- 治愈率排行榜；
- “最擅长 XX 病”的黑盒排名。

## 16.2 Clinic Directory 必须与医疗数据分域

```text
Public Clinic Directory
  ├─ 公开机构资料
  ├─ 公开医生资料
  ├─ 服务能力标签
  ├─ 营业时间
  ├─ 地理位置
  ├─ 评价
  └─ 审核日志

绝不读取：
Medplum 病历 / 处方 / 音频 / 患者画像
ERPNext 内部库存 / 成本 / 营收
```

## 16.3 “优势擅长”改为可核验标签

三层：

1. `机构基础信息`；
2. `服务能力标签`；
3. `医生公开专业资料`。

示例：

```text
✓ 已核验：针灸服务
✓ 已核验：中医内科
✓ 已核验：儿童常见病门诊（仅在资质/服务范围支持时）
营业中
距您 1.2km
```

标签保存：

```yaml
ClinicCapability:
  id:
  clinic_id:
  type:
  label:
  evidence_type:
  evidence_ref:
  verification_status:
  verified_by:
  verified_at:
  expires_at:
```

## 16.4 公开资料状态机

```text
DRAFT
  ↓
PENDING_VERIFICATION
  ↓
VERIFIED
  ↓
PUBLISHED
  ↓
SUSPENDED / EXPIRED
  ↓
ARCHIVED
```

## 16.5 地图排序

优先：

- 距离；
- 当前营业；
- 用户主动筛选；
- 已核验服务能力匹配；
- 评价可信度；
- 无障碍/停车等服务条件。

付费推广必须明确标记，不能伪装自然结果。

## 16.6 评价

建议维度：

- 环境；
- 流程便利；
- 沟通体验；
- 等候体验；
- 总体服务体验。

限制：

- 已完成就诊才可评价；
- 同一就诊一次；
- 禁止公开病历、处方、检验、联系方式；
- 禁止“包治”“神医”“治愈率第一”等；
- 隐私检测 → 违规检测 → 风控 → 发布/人工复核；
- 有举报、下架、申诉、复审链路。

---

# 17. SOLO / MICRO 权限矩阵

| 动作            |    SOLO 医生 |   MICRO 医生 |         MICRO 护士 |
| --------------- | -----------: | -----------: | -----------------: |
| 快速建档        |            ✓ |            ✓ |                  ✓ |
| 创建 Encounter  |            ✓ |            ✓ |                  ✓ |
| 录生命体征      |            ✓ |            ✓ |                  ✓ |
| 开启语音病历    |            ✓ |            ✓ | 协助，不签临床结论 |
| 编辑病历        |            ✓ |            ✓ |     仅授权分诊字段 |
| 签署病历        |            ✓ |            ✓ |                  ✗ |
| 诊断            |            ✓ |            ✓ |                  ✗ |
| AI 临床 Copilot |            ✓ |            ✓ | 非诊疗角色默认受限 |
| 创建处方草稿    |            ✓ |            ✓ |                  ✗ |
| 签署处方        |            ✓ |            ✓ |                  ✗ |
| 收费            |            ✓ |         可选 |                  ✓ |
| 发药            |  ✓（自核验） |         可选 |                  ✓ |
| 采购入库        |            ✓ |         可选 |                  ✓ |
| 盘点            |            ✓ |         可选 |                  ✓ |
| 记录支出        |            ✓ |         可选 |                  ✓ |
| 退款            | ✓/管理员规则 | ✓/管理员规则 |             按授权 |
| 覆盖 HIGH 风险  |     ✓ + 理由 |     ✓ + 理由 |                  ✗ |

机构设置必须支持一人多角色，但最终权限仍按动作检查。

---

# 18. 数据架构

## 18.1 主数据边界

| 数据           | 主系统                            |
| -------------- | --------------------------------- |
| 患者身份       | Medplum                           |
| Encounter      | Medplum                           |
| 病历事实       | Medplum/FHIR                      |
| 诊断           | Medplum                           |
| 过敏           | Medplum                           |
| 生命体征       | Medplum                           |
| 正式处方       | Medplum                           |
| 发药执行       | ERPNext + MedicationDispense 映射 |
| 药品运营目录   | ERPNext                           |
| 库存/批次/效期 | ERPNext                           |
| 库位           | ERPNext/Frappe 扩展               |
| 采购           | ERPNext                           |
| 收费/退款      | ERPNext                           |
| 支出/日结      | ERPNext                           |
| 医学知识       | Knowledge Engine                  |
| AI 输出/审计   | AI Audit Store                    |
| 语音辅助数据   | Scribe Store + FHIR 最终确认映射  |
| 地图公开目录   | Clinic Directory                  |

原则：

> **Medplum 管医疗事实；ERPNext 管经营事实；Knowledge Engine 管知识；Directory 管公开资料；AI 不成为主数据源。**

## 18.2 Integration Service

```text
clinic-integration

Node.js / TypeScript / Fastify
PostgreSQL
Redis
BullMQ
```

职责：

- ID Mapping；
- 数据转换；
- 事件同步；
- 幂等；
- 重试；
- Dead Letter；
- 审计；
- 对账；
- 第三方接口。

## 18.3 ID Mapping

```yaml
IntegrationIdMapping:
  id:
  resource_type:
  source_system:
  source_id:
  target_system:
  target_id:
  sync_status:
  version:
  last_synced_at:
```

禁止用姓名/手机号作为跨系统永久唯一键。

## 18.4 事件

```text
patient.created
patient.updated
encounter.started
encounter.completed
clinical_note.signed
prescription.signed
prescription.cancelled
dispense.completed
dispense.reversed
invoice.created
payment.completed
refund.completed
inventory.low
batch.expiring
batch.quarantined
batch.recalled
followup.created
message.received
```

---

# 19. 推荐工程结构

```text
ai-clinic-os/
│
├─ apps/
│  ├─ clinic-web/             # SOLO/MICRO 自适应工作台
│  ├─ admin-web/
│  └─ patient-miniapp/
│
├─ services/
│  ├─ api-gateway/
│  ├─ integration/
│  ├─ ai-orchestrator/
│  ├─ speech-gateway/
│  ├─ clinical-scribe/
│  ├─ patient-matching/
│  ├─ knowledge-ingestion/
│  ├─ knowledge-search/
│  ├─ evidence-engine/
│  ├─ safety-engine/
│  ├─ clinic-directory/
│  ├─ messaging/
│  ├─ notification/
│  └─ printing/
│
├─ packages/
│  ├─ ui/
│  ├─ design-tokens/
│  ├─ auth/
│  ├─ fhir/
│  ├─ erpnext/
│  ├─ clinical-types/
│  ├─ knowledge-types/
│  ├─ safety-types/
│  ├─ api-client/
│  ├─ config/
│  └─ observability/
│
├─ infra/
│  ├─ docker/
│  ├─ medplum/
│  ├─ frappe/
│  ├─ postgres/
│  ├─ redis/
│  ├─ minio/
│  ├─ reverse-proxy/
│  └─ monitoring/
│
└─ docs/
   ├─ product/
   ├─ ux/
   ├─ architecture/
   ├─ fhir/
   ├─ erp/
   ├─ api/
   ├─ ai/
   ├─ knowledge/
   ├─ safety/
   ├─ security/
   ├─ compliance/
   ├─ testing/
   └─ deployment/
```

P0 不引入 Kubernetes、Service Mesh、Kafka、大型数据湖。

---

# 20. API 合同（第一批）

## 20.1 Patient / Encounter

```text
GET    /api/patients/search
POST   /api/patients
GET    /api/patients/:id/summary
POST   /api/patient-match/candidates
POST   /api/patient-match/confirm
POST   /api/encounters
GET    /api/encounters/:id/workspace
POST   /api/encounters/:id/complete
```

## 20.2 Scribe

```text
POST   /api/scribe/sessions
POST   /api/scribe/sessions/:id/consent
WS     /api/scribe/sessions/:id/stream
POST   /api/scribe/sessions/:id/stop
GET    /api/scribe/sessions/:id/transcript
GET    /api/scribe/sessions/:id/draft-note
POST   /api/scribe/facts/:id/confirm
POST   /api/scribe/draft-note/:id/apply
```

## 20.3 AI / Knowledge / Safety

```text
POST   /api/copilot/patient-summary
POST   /api/copilot/clinical-review
POST   /api/knowledge/search
GET    /api/evidence/:id
POST   /api/safety/check-prescription
POST   /api/safety/findings/:id/acknowledge
POST   /api/safety/findings/:id/override
```

## 20.4 Pharmacy

```text
GET    /api/pharmacy/items/search
GET    /api/pharmacy/items/:id/availability
POST   /api/pharmacy/purchase-receipts
POST   /api/pharmacy/inspection/:id/pass
POST   /api/pharmacy/inspection/:id/quarantine
GET    /api/pharmacy/dispense-orders
POST   /api/pharmacy/dispense-orders/:id/confirm
POST   /api/pharmacy/stock-counts
POST   /api/pharmacy/batches/:id/quarantine
POST   /api/pharmacy/batches/:id/recall
GET    /api/pharmacy/alerts
```

## 20.5 Billing

```text
POST   /api/billing/invoices
POST   /api/billing/payments
POST   /api/billing/refunds
POST   /api/billing/expenses
GET    /api/billing/daily-close/preview
POST   /api/billing/daily-close
```

## 20.6 MiniApp / Directory / Messaging

```text
GET    /api/public/clinics/map
GET    /api/public/clinics/:id
GET    /api/public/clinics/:id/reviews
POST   /api/public/reviews
GET    /api/patient/records
GET    /api/patient/prescriptions
GET    /api/patient/followups
GET    /api/messages/threads
POST   /api/messages/threads
POST   /api/messages/threads/:id/messages
```

所有写接口必须包含：

- authenticated actor；
- tenant/clinic scope；
- idempotency key（需要时）；
- correlation_id；
- audit event。

---

# 21. UI / UX 规范

## 21.1 关键词

`专业 / 安静 / 高效 / 可信 / 清晰 / 不压迫 / AI 可解释`

避免传统 HIS 的：

- 密集蓝色表格；
- 一屏几十个按钮；
- 菜单多层嵌套；
- AI 紫色炫技；
- 大量弹窗打断医生。

## 21.2 设计原则

1. Clinical First；
2. One Patient, One Workspace；
3. Progressive Disclosure；
4. AI Must Be Distinguishable；
5. Evidence One Click Away；
6. Keyboard Friendly；
7. Errors Must Be Recoverable；
8. High-risk Actions Need Clear Confirmation。

## 21.3 Design Tokens

字体：

```css
font-family:
  "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif;
```

字号：

```text
Display        28/36
Page Title     24/32
Section Title  18/26
Body           14/22
Body Large     16/24
Caption        12/18
Numeric KPI    24/30
```

间距：

`4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 / 48`

圆角：

```text
Input/Button 8
Card         12
Modal/Drawer 16
Pill         999
```

颜色沿用青绿色医疗主色：

```text
Primary 600  #176B6D
Primary 500  #1F7A7C
Primary 100  #DFF2F1
Primary 50   #F1F9F8
```

AI：

```text
AI Background #F4F1FA
AI Border     #DED5F0
Label         AI草稿 / AI建议
```

AI 内容被医生确认后，转为普通临床内容视觉。

## 21.4 页面一级导航

```text
首页
患者
接诊
药品库存
收支
知识库
```

根据 Feature Flags 动态隐藏非必要模块。

---

# 22. 小诊所首页：Daily Command Center

不是 BI 大屏，只显示“今天要处理什么”。

```text
今日患者 12
接诊中 1
待收费 2
待发药 2
待随访 3
待收款 ¥260

库存：
缺货 3
低库存 8
30天内到期 2
待验收 1
隔离批次 1

今日：
收入 ¥2,680
退款 ¥120
支出 ¥860
现金差异 ¥0
```

首页提醒优先级：

1. 临床安全/急需处理；
2. 召回/隔离/过期；
3. 待发药/待收费；
4. 今日随访；
5. 低库存/近效期；
6. 普通经营信息。

---

# 23. 安全、隐私与审计

## 23.1 关键原则

- 最小权限；
- Clinic/Tenant 隔离；
- 患者 Scope；
- TLS；
- Secrets 隔离；
- 敏感日志脱敏；
- 关键动作二次确认；
- 导出审计；
- AI 审计；
- 访问病历也留痕；
- 不把原始病历/语音写入公共知识库。

## 23.2 同意拆分

不得用一份笼统同意覆盖所有场景。

建议：

- 临床诊疗必要处理；
- 录音；
- 语音转写；
- AI 辅助；
- 患者消息通知；
- 精确定位；
- 公开评价；
- 资料导出；

根据适用法律和实际业务分别处理。

## 23.3 Audit Event

```yaml
AuditEvent:
  id:
  tenant_id:
  clinic_id:
  actor_id:
  actor_role:
  action:
  resource_type:
  resource_id:
  patient_id: optional
  encounter_id: optional
  before_hash:
  after_hash:
  reason:
  ip_or_device:
  correlation_id:
  created_at:
```

---

# 24. 断网、离线与故障降级

## 24.1 基线

AI 不可用：仍能完成手工病历、处方、收费、发药。  
ASR 不可用：停止录音/转写，继续手工。  
Knowledge 不可用：隐藏/置灰证据区，不阻塞诊疗。  
ERP 同步暂时失败：进入可靠队列，不重复扣库存/收费。  
打印失败：记录失败，可重试，不回滚病历签署。

## 24.2 断网最小能力

本地受控缓存建议只保留：

- 当日患者必要列表；
- 当日 Encounter 必要信息；
- 药品主数据只读快照；
- 必要库存快照；
- 待同步操作队列。

离线写操作记录：

```text
offline_operation_id
device_id
local_timestamp
operation_type
payload_hash
sync_status
conflict_status
```

服务恢复后使用幂等键合并，冲突进入人工工作台。

---

# 25. 打印、扫码、导入导出

## 25.1 必须打印

- 门诊处方；
- 中药处方；
- 发药标签；
- 用药说明；
- 收据/小票；
- 病历摘要；
- 采购清单；
- 盘点单。

建议 `clinic-print-agent` 负责本地打印机兼容。

## 25.2 扫码

优先用于：

- 药品搜索；
- 采购验收；
- 发药；
- 盘点。

扫码结果仍需规格/批次校验。

## 25.3 导入导出

导入：

- 患者；
- 药品；
- 初始库存；
- 供应商；
- 费用项目。

导出：

- 患者列表；
- 库存；
- 库存流水；
- 收支；
- 审计（按权限）。

所有导出留审计。

---

# 26. 开发路线图

## Phase 0 — 架构与高风险状态机冻结

输出：

```text
architecture.md
data-ownership.md
role-permission-matrix.md
encounter-state-machine.md
clinical-note-state-machine.md
prescription-state-machine.md
dispense-state-machine.md
inventory-state-machine.md
refund-return-state-machine.md
fhir-model.md
erp-model.md
integration-contract.md
ai-safety-policy.md
knowledge-policy.md
privacy-consent-model.md
```

完成标准：高风险对象先有状态、权限、不可逆动作和审计定义，再写业务 UI。

## Phase 1 — P0-Core + P0-AI 骨架

同时建立：

- Medplum；
- ERPNext/Marley；
- Integration；
- Clinic Web；
- Patient/Encounter；
- Quick Visit；
- Manual Clinical Note；
- Drug Master/Location/Batch；
- Billing；
- AI Gateway；
- Speech Gateway Skeleton；
- Knowledge Engine Skeleton；
- Safety Engine Skeleton。

**注意：** AI 服务可失败，但工程从第一阶段就预留真实调用链，不后补一套割裂架构。

## Phase 2 — 从患者进门到离店

交付：

- Quick Visit；
- Patient Match；
- Doctor Workspace；
- 手工病历；
- 处方；
- 基础规则；
- 收费；
- 发药；
- 库存扣减；
- 随访；
- 完成 Encounter。

## Phase 3 — Ambient Scribe + Patient Summary

交付：

- Consent；
- Streaming ASR；
- Diarization；
- Transcript；
- Clinical Facts；
- Draft Note；
- History Diff；
- Doctor Review。

## Phase 4 — Knowledge + Evidence + Safety

交付：

- Official Knowledge；
- Drug Label；
- Pharmacopoeia metadata/profile；
- TCM Official；
- Classics；
- 流派 PoC；
- Hybrid Search；
- Evidence Card；
- Safety Findings；
- Missing Information；
- Source Conflict UI。

## Phase 5 — 药房深化 + 财务闭环

交付：

- 采购验收；
- 供应商；
- FEFO；
- 隔离；
- 召回；
- 温湿度/养护；
- 盘点；
- 补货；
- 退药退款；
- 日结；
- 经营看板。

## Phase 6 — Patient MiniApp + Messaging

- 就诊记录；
- 已签署处方；
- 用药提醒；
- 复诊；
- 随访；
- 医患消息；
- 授权中心。

## Phase 7 — Clinic Directory / 地图

只有机构资料核验、评价治理、申诉、隐私和多租户隔离完成后上线公共地图平台。

---

# 27. Codex 可执行 Backlog

以下可以直接变成 GitHub Issues / Linear / Jira Epics。

## FND — Foundation

### FND-001 Repository & Monorepo

- 初始化 apps/services/packages；
- TypeScript 基础配置；
- lint/test/build；
- Docker Compose；
- 环境变量与 Secrets 模板。

**AC：** 新机器按 README 可启动全部基础服务。

### FND-002 Tenant / Clinic Scope

- Tenant；
- Clinic；
- User/Role；
- Request Context；
- 数据 Scope 中间件。

**AC：** 跨 Clinic 请求默认 403。

### FND-003 Audit Framework

- Audit schema；
- middleware；
- correlation_id；
- append-only 策略。

**AC：** 关键写操作和病历读取均可追溯。

---

## PAT — Patient

### PAT-001 Quick Patient Search

- 姓名；
- 手机；
- 身份标识；
- 最近就诊；
- 候选卡。

### PAT-002 Candidate Matching

- exact；
- strong demographic；
- fuzzy candidate ranking；
- human confirm。

**AC：** 系统不得自动合并不确定患者。

### PAT-003 Patient Merge Review

- 人工合并申请；
- 冲突字段；
- 保留原 ID 映射；
- Audit。

---

## ENC — Encounter

### ENC-001 Direct Encounter

- Quick Visit 创建；
- source=walk_in；
- started_by；
- status。

### ENC-002 Doctor Workspace API

返回：

- Patient Header；
- history summary inputs；
- note；
- prescription；
- billing status；
- dispense status；
- tasks。

### ENC-003 Encounter Completion Guard

完成前检查：

- 病历状态；
- 处方状态；
- 未处理 HIGH finding；
- 收费提示；
- 随访。

---

## NOTE — Clinical Note

### NOTE-001 Manual Note

- 西医门诊模板；
- 中医模板；
- autosave；
- version。

### NOTE-002 Sign & Amend

- Signed immutable；
- Amendment；
- reason；
- version chain。

---

## SCR — Ambient Scribe

### SCR-001 Consent Session

### SCR-002 Streaming ASR

### SCR-003 Speaker Diarization

### SCR-004 Transcript Store

### SCR-005 Clinical Fact Extraction

### SCR-006 Note Generator

### SCR-007 History Diff

### SCR-008 Review & Apply

**核心 AC：** AI 事实不经医生确认不得写入正式病历。

---

## KNO — Knowledge

### KNO-001 KnowledgeDocument / Chunk Schema

### KNO-002 Upload & Hash

### KNO-003 Parser & Chunker

### KNO-004 Metadata & Knowledge Domain

### KNO-005 Human Review Workflow

### KNO-006 Embedding / Hybrid Search

### KNO-007 Version / Supersede

### KNO-008 Source Rights Metadata

**AC：** 任意正式 Evidence 可追到原始文档位置。

---

## EVD — Evidence

### EVD-001 Evidence Schema

### EVD-002 Evidence Pack Builder

### EVD-003 Evidence Card UI

### EVD-004 Source Conflict UI

**AC：** 医生一键看到来源、版本和定位。

---

## SAF — Safety

### SAF-001 Rule Registry

### SAF-002 Allergy Rules

### SAF-003 Interaction Rules

### SAF-004 Duplicate Therapy

### SAF-005 Dose Validation

### SAF-006 Special Population

### SAF-007 TCM Contraindications

### SAF-008 Red Flag Rules

### SAF-009 Missing Data Rules

### SAF-010 Override Workflow

**AC：** 每次命中保存规则版本、输入快照、医生处理结果。

---

## RX — Prescription

### RX-001 Prescription Draft

### RX-002 AI Candidate Import

### RX-003 Safety Check Gate

### RX-004 Doctor Signature

### RX-005 Cancel/Revoke

### RX-006 MedicationRequest → ERP Dispense Order

**AC：** AI API 永远不能直接调用“签署正式处方”动作。

---

## INV — Inventory

### INV-001 Drug Master

### INV-002 Location Cabinet/Shelf/Bin

### INV-003 Batch/Expiry

### INV-004 Purchase Receipt

### INV-005 Inspection State

### INV-006 Dispense Confirmation

### INV-007 FEFO Suggestion

### INV-008 Stock Count

### INV-009 Quarantine

### INV-010 Recall Trace

### INV-011 Stock Alerts

### INV-012 Replenishment Suggestion

### INV-013 Initial Import

**AC：** 任何库存数量变化均有 Stock Movement/ERP Ledger 依据。

---

## FIN — Finance

### FIN-001 Fee Items

### FIN-002 Invoice

### FIN-003 Multi-method Payment

### FIN-004 Receivable

### FIN-005 Expense

### FIN-006 Refund

### FIN-007 Refund + Return Workflow

### FIN-008 Daily Close

### FIN-009 Simple Dashboard

---

## MSG — Messaging

### MSG-001 Secure Thread

### MSG-002 Attachments

### MSG-003 Clinic Reply

### MSG-004 AI Reply Draft

### MSG-005 Follow-up Link

### MSG-006 Non-emergency Guardrail

---

## PATAPP — Patient MiniApp

### PATAPP-001 Login / Identity

### PATAPP-002 Signed Records

### PATAPP-003 Prescription Instructions

### PATAPP-004 Medication Reminder

### PATAPP-005 Follow-up

### PATAPP-006 Consent Center

### PATAPP-007 Messaging

---

## MAP — Clinic Directory

### MAP-001 Public Clinic Profile

### MAP-002 Capability Verification

### MAP-003 Map Search

### MAP-004 Filters / Ranking Explanation

### MAP-005 Review Submission

### MAP-006 Privacy & Content Moderation

### MAP-007 Anti-fraud

### MAP-008 Complaint / Appeal

### MAP-009 Sponsored Label

---

# 28. Definition of Done

任何功能完成必须同时满足：

```text
[ ] Product Spec
[ ] User Flow
[ ] UI
[ ] API Contract
[ ] Data Ownership
[ ] Permission
[ ] Audit
[ ] Validation
[ ] State Machine（需要时）
[ ] Error Handling
[ ] Manual Fallback（AI相关）
[ ] Unit Test
[ ] Integration Test
[ ] E2E Test
[ ] Security Review
[ ] Clinical Safety Review（临床相关）
[ ] Migration
[ ] Observability
[ ] Documentation
```

---

# 29. 第一批端到端验收场景

## E2E-01 老患者直接接诊

老患者到店 → 30 秒内搜索 → 人工确认 → Encounter → Workspace。

## E2E-02 新患者最小建档

姓名/性别/年龄或生日/联系方式 → 建档 → Encounter，不要求预约。

## E2E-03 语音病历

授权 → 10 分钟医患对话 → 说话人区分 → 病历草稿 → 低置信提示 → 医生修改 → 签署。

## E2E-04 历史冲突

本次陈述与既往病史冲突 → 不覆盖 → 提示医生核实。

## E2E-05 过敏风险

患者有已确认过敏 → 处方相关药物 → HIGH/BLOCKER（按批准规则）→ 不可无痕继续。

## E2E-06 剂量信息不足

缺体重/肾功能且规则需要 → AI 不猜 → 明确要求补充。

## E2E-07 药品入库

采购到货 → 待验收 → 批号效期 → 库位 → 验收通过 → 可用库存。

## E2E-08 过期/召回药品

批次状态异常 → 正常发药被阻止 → 可查看历史发放关联。

## E2E-09 FEFO 发药

同药多个批次 → 默认建议最近合规效期 → 实际发药确认 → 库存扣减。

## E2E-10 退药退款

已收费 + 已发药 → 选择部分退 → 检查退回实物 → 库存/隔离 → 退款 → 日结一致。

## E2E-11 AI 故障

关闭 AI/ASR/Knowledge → 医生仍可完整看病、开方、收费、发药。

## E2E-12 SOLO

只有 DOCTOR 账号完成建档 → 接诊 → 收费 → 发药 → 支出 → 日结。

## E2E-13 MICRO

护士建档/生命体征 → 医生病历/处方签署 → 护士收费/发药。

## E2E-14 患者小程序

患者只能看到本人、已签署、已发布内容；AI 草稿不可见。

## E2E-15 地图隐私

地图服务无法通过 Directory 权限读取任一患者病历或内部库存。

---

# 30. AI 放行评测

AI 临床功能上线前至少评估：

- Evidence Recall；
- Citation Accuracy；
- Unsupported Claim Rate；
- Hallucination Rate；
- Contraindication Recall；
- Interaction Recall；
- Dose Safety Test；
- Missing Information Detection；
- Abstention Accuracy；
- Doctor Modification Rate；
- Low-confidence ASR Clinical Error Rate。

测试集必须包含：

- 常见病；
- 老年；
- 儿童；
- 妊娠/哺乳；
- 肝肾功能异常；
- 多药并用；
- 中西药并用；
- 过敏；
- 资料不足；
- 相互冲突指南/来源；
- 中医流派与官方规范不同；
- 急危重红旗。

不能只测“回答看起来像不像医生”。

---

# 31. 当前法规/标准核验基线（2026-08-17）

本节用于产品设计基线，不替代正式法律意见或机构临床制度。

1. **互联网诊疗中的正式处方**：现行《互联网诊疗监管细则（试行）》明确处方应由接诊医师本人开具，并严禁使用人工智能等自动生成正式处方。因此产品必须把“AI 候选”与“医生签署正式处方”从权限和 API 层分开。
2. **中国药典版本**：国家药监局、国家卫生健康委已颁布 2025 年版《中国药典》，自 2025-10-01 起施行。Knowledge Engine 应保存药典版次和生效状态，而不是长期写死旧版。
3. **药品购进验收**：医疗机构购进药品需逐批验收并建立真实、完整记录；储存、养护、过期/不合格分区、召回协助和全过程追溯应体现在库存产品设计中。
4. **敏感个人信息**：医疗健康、行踪轨迹等属于敏感个人信息。录音、精确定位、患者端授权等功能需要按适用法律设计特定目的、必要性、严格保护和相应同意机制。
5. **互联网诊疗过程记录**：若产品实际用于互联网诊疗，需根据适用规则处理线上病历和过程记录的保存、质量管理、监管平台对接等要求；不能把普通医患聊天直接等同于合规互联网诊疗服务。

---

# 32. 正式生产前必须补充

- 真实试点诊所工作观察；
- 执业医师/药师临床评审；
- 属地合规确认；
- 软件是否构成医疗器械/临床决策支持相关评估；
- 网络安全与数据安全评估；
- 个人信息保护影响评估；
- 开源许可证审查；
- 知识内容版权/授权清单；
- 药品规则专业审核；
- 中医规则专业审核；
- 灾备与恢复演练；
- 安全渗透测试；
- AI 固定评测集和回归门槛；
- 机构 SOP 与人员培训。

---

# 33. 最终产品定义

AI Clinic OS 第一版最终应该让医生感受到：

> **患者坐下来以后，我只需要专心和他交流。系统帮我记住过去、整理现在、提醒遗漏、查依据、检查风险；我做最终判断。开完药我立刻知道药在哪里、是否有货、哪个批次先发；患者离开以后，收费、库存、复诊和日结都自动进入同一条可追溯链路。**

让护士感受到：

> **我不需要在患者、收费、药房、仓库之间来回切很多软件；登记、收款、找药、发药、入库、盘点和随访都是简单明确的任务。**

让患者感受到：

> **我能找到真实、已核验的诊所服务；看完病后知道医生到底让我怎么做，什么时候复诊，也能安全地和诊所保持联系。**

这才是“AI Clinic OS”，而不是传统 HIS 外面再加一个聊天框。

---

# 34. 参考资料与工程依据

## 用户提供的项目方案

- 《AI-CLINIC-OS-MASTER-DEVELOPMENT-PLAN-v1.2-SMALL-CLINIC-2026-08-12》
- 《AI-CLINIC-OS-REQUIREMENTS-OPTIMIZATION-v1.3》

## 官方法规/标准核验

1. 国家卫生健康委员会 / 国家中医药局：《互联网诊疗监管细则（试行）》  
   https://www.nhc.gov.cn/yzygj/c100068/202203/2072f0e8988249e59d942e1b2a933916.shtml

2. 国家药监局、国家卫生健康委：《关于颁布2025年版〈中华人民共和国药典〉的公告》（2025年第29号）  
   https://www.gov.cn/zhengce/zhengceku/202503/content_7015682.htm

3. 市场监管总局：《药品经营和使用质量监督管理办法》  
   https://www.samr.gov.cn/zw/zfxxgk/fdzdgknr/fgs/art/2023/art_db526cfcd7204874b8b23297fa3b02dc.html

4. 中央网信办：《中华人民共和国个人信息保护法》  
   https://www.cac.gov.cn/2021-08/20/c_1631050028355286.htm

5. 腾讯位置服务（微信小程序 WebService API，实际开发时应再次核对最新接口与隐私要求）  
   https://lbs.qq.com/service/webService/webServiceGuide/miniprogram

---

# 35. 给 Codex 的最高优先级开发规则

1. 每个新功能先回答：SOLO/MICRO 是否每天会用；
2. Encounter 是真实就诊核心，Appointment 不是强制前置；
3. Clinical Data 以 Medplum/FHIR 为主；
4. Inventory/Finance 以 ERPNext 为主；
5. AI 不能成为医疗事实主数据；
6. AI 医疗输出必须可追溯 Evidence；
7. 正式处方只能由医生权限签署；
8. Safety BLOCKER 只能来自经审核的确定性规则；
9. AI 无依据必须拒答或要求补充信息；
10. AI 病历只能先生成 Draft；
11. Patient Match 只能给候选，不自动串病历；
12. 录音默认关闭；
13. 医疗健康/定位/录音等敏感信息按最小必要设计；
14. 库存数量不可直接 UPDATE，必须有流水；
15. 药品有业务历史后禁止硬删除；
16. 过期/召回/隔离批次禁止正常发药；
17. 退款、退药、库存、日结必须可追溯联动；
18. AI/ASR/Knowledge 故障不能阻断基础门诊；
19. 高频动作两次点击内可达；
20. UI 使用统一 Design Tokens；
21. API Schema 优先；
22. DB 变更必须 Migration；
23. 跨系统写操作必须幂等；
24. 每个异常都有 correlation_id；
25. 医疗核心功能没有测试不得上线；
26. 新规则必须有版本；
27. 新 Prompt 必须有版本；
28. 新知识库发布必须经过审核状态；
29. 所有高风险动作必须有审计；
30. 不为了“更像 AI”牺牲医生确认权、可解释性和系统稳定性。
