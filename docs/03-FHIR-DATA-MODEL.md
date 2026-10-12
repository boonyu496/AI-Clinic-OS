# P0 FHIR 数据模型

状态：`DRAFT v0.2`。Patient/Encounter 适配器已按 Medplum `v5.1.29` 客户端契约实现；最终 profile、扩展 URL 和服务端行为仍须在自托管运行时验证。

## P0 资源

| 业务     | FHIR 资源                         | 关键约束                                                  |
| -------- | --------------------------------- | --------------------------------------------------------- |
| 患者     | `Patient`                         | 机构内患者号使用 `identifier`；手机号不得作为唯一身份关联 |
| 就诊     | `Encounter`                       | Quick Visit 可直接创建，不依赖 `Appointment`              |
| 生命体征 | `Observation`                     | 使用标准 code/unit；保留记录者和时间                      |
| 过敏     | `AllergyIntolerance`              | 未知与明确“无过敏”不能混为同一状态                        |
| 诊断     | `Condition`                       | 正式诊断只能由有权限的医生确认                            |
| 药品映射 | `Medication`                      | 引用 ERP Item ID，不复制库存账                            |
| 处方     | `MedicationRequest`               | 正式状态必须来自医生确认；AI 只能产生候选草稿             |
| 发药     | `MedicationDispense`              | 由已完成的 ERP 发药事实生成                               |
| 随访     | `Task` / `CarePlan`               | 与 Patient、Encounter 显式关联                            |
| 病历     | `Composition`/`DocumentReference` | 模板在真实工作流验证后冻结                                |

## Quick Visit

最小 Patient 输入：姓名必填；手机号、性别、出生日期/年龄推荐。搜索结果返回脱敏候选和可解释的匹配字段，不返回“自动确认”。

确认既有患者或创建新患者后，员工必须通过服务端确认端点取得短生命周期 receipt；创建 `Encounter(status=in-progress)` 时必须提交该 receipt。服务端将 receipt 绑定到 tenant、clinic、可信 actor、Patient 与单一 Encounter 幂等请求，校验和绑定审计都在 Medplum 写 Encounter 前完成。Appointment reference 可选。

receipt 是 Integration 的短期工作流门禁，不写入 FHIR Patient，也不构成新的患者身份或临床事实。当前进程内实现仅用于 development/test 建设验证；真实 Medplum 生产运行所需的持久化、撤销与恢复语义尚未验证。

当前实现给 Patient 与 Encounter 写入两个 `meta.tag`：

- clinic scope：`tenant_id:clinic_id`，所有搜索和读取都必须匹配；
- idempotency：由操作名、scope 与 `Idempotency-Key` 做 SHA-256，不在 FHIR 中保存原始幂等键。

患者创建与 Encounter 创建均使用 FHIR conditional create。手机号只作为搜索信号，跨系统身份关联必须使用显式 ID mapping。

## ACI-0114 生命体征与过敏史候选契约

状态：`APPROVED CORE CONTRACT / PROPOSED ADDENDUM / PARTIAL IMPLEMENTATION CANDIDATE`。核心决策见 [ADR-008](./adr/ADR-008-VITAL-SIGNS-ALLERGY-SAFETY-CONTRACT.md)，更正与 care relationship 候选见 [ADR-008 补充 01](./adr/ADR-008-ADDENDUM-01-CORRECTION-AND-CARE-RELATIONSHIP.md)。`NOT_ESTABLISHED` 方案和核心契约已获批准；补充契约、当前业务代码候选仍须各自独立复核，且不等于真实 Medplum 集成验证。

生命体征按 FHIR R4 Vital Signs Profile 使用固定 LOINC/UCUM registry。P0 仅接受呼吸频率 `9279-1 /min`、心率 `8867-4 /min`、血氧 `2708-6 %`、体温 `8310-5 Cel`、身高 `8302-2 cm`、体重 `29463-7 kg`，以及血压 panel `85354-9` 下的收缩压 `8480-6 mm[Hg]` 与舒张压 `8462-4 mm[Hg]`。不接受自由文本单位或隐式换算；performer 必须由服务端可信 `PractitionerRole` 派生。

具体过敏/不耐受与医生确认的“无已知过敏”使用 `AllergyIntolerance`。NKA 使用 SNOMED CT `716186003`，空集合不得解释为 NKA。临床安全负责人已批准 P0 `NOT_ESTABLISHED` 方案：缺少过敏资源只返回 `NOT_ESTABLISHED`，不得伪造 `UNKNOWN`、`NOT_ASKED` 或 NKA 临床事实；持久化区分留待后续受控 `List` 范围扩展。

两类资源均禁止硬删除；更正采用 FHIR version-aware update、`If-Match` 并发检查与 append-only 审计。FHIR `meta.versionId` 是不透明字符串而非整数：API 只接受 `[A-Za-z0-9.-]{1,64}` 的受控 token，必须逐字比较和传递，禁止数值运算、规范化或 last-write-wins。Observation 更正保留原 subject/encounter/performer；AllergyIntolerance 更正保留原 patient/recorder/recordedDate，且不得借 correction 改变 verification 状态。`entered-in-error` AllergyIntolerance 必须移除 `clinicalStatus`；可选更正说明作为新 Annotation 追加到 FHIR `note`，不覆盖既有 note。

临床历史只读视图从 Medplum 聚合当前患者的 `AllergyIntolerance`、`Condition` 与闭集终态 `Observation`。Integration 不保存这些临床正文；空 Condition 集合是“未建立已确认病史”，不是“无疾病”。

ACI-0176 在上述只读投影中保留可选的 `Condition.encounter` 引用，仅用于判断已有的 confirmed + active Condition 是否精确绑定当前 Encounter。历史 Encounter 或缺少 Encounter 引用的 Condition 不得把当前接诊标记为已确认；读取不完整、不可用或空集合均保持失败关闭。ACI-0179 在独立受控契约中补入正式诊断确认写入，且不改变 ACI-0176 的只读、失败关闭语义。

## ACI-0179 正式诊断确认

- 只有精确 tenant/clinic 范围内具备有效 `DOCTOR + PHYSICIAN`、active membership 与服务端可信 `PractitionerRole` 的医生，才能显式创建当前 Encounter 的正式 `Condition`；AI、护士、管理员和普通保存不得代签。
- 正式写入固定为 `clinicalStatus=active`、`verificationStatus=confirmed`，调用方不能选择 provisional、differential、inactive 或其他状态。`subject`、`encounter` 与 `asserter` 分别绑定服务端已核验的 Patient、当前 Encounter 与 PractitionerRole。
- `Condition.code.coding` 必须使用结构化 system/code/display；处方安全评估只接收当前 Encounter 中 confirmed + active Condition 的标准 `coding.code`，不得用摘要或展示文本冒充编码。
- Medplum conditional create 使用 clinic scope 与散列幂等 tag。返回资源必须重新校验 scope、Patient、Encounter、asserter、幂等 tag、状态和全部请求 coding；不可信响应返回 `CLINICAL_PLATFORM_INVALID_RESPONSE`，不得记为成功。
- durable intent、结果审计和 timeout-after-success 对账均以 `resource_type=Condition` 记录；恢复查询必须再次核验精确 Encounter，不能按 AllergyIntolerance 或患者级模糊命中恢复。

## AI 草稿

ScribeSession、TranscriptSegment、ClinicalFact 和 DraftClinicalNote 属于辅助工作数据，不取代 FHIR 临床资源。草稿状态必须区分：

- `DRAFT_AI_GENERATED`；
- `CLINICIAN_CONFIRMED`；
- `REJECTED`。

只有医生确认的字段才能转换为正式 FHIR 内容；转换过程记录来源 segment、模型版本、确认人和确认时间。

## ACI-0178 Encounter 完成

- Medplum/FHIR `Encounter` 仍是接诊状态唯一事实源。医生显式完成时仅允许把同 tenant/clinic、当前 `in-progress` 的资源条件更新为 `finished`，并写入服务器 UTC `period.end`；不得由收费、发药或前端状态自动完成。
- 更新使用当前 `meta.versionId` 的 `If-Match`，并附加散列幂等引用 tag。版本冲突返回 `ENCOUNTER_VERSION_CONFLICT`；已结束但不属于同一幂等结果的 Encounter 不得重放为成功。
- 完成前必须重新核验患者确认、正式病历、当前 Encounter 的 confirmed + active `Condition`、处方决策、收费过账与发药/库存终态。Integration 仅保存最小审计/对账引用，不成为第二套 Encounter 状态源。

## ACI-0181 P1 员工预约与到诊

- `Appointment` 是可选 P1 入口，唯一事实源仍为 Medplum/FHIR。Quick Visit 与 `Encounter` 创建不得依赖 Appointment 存在或已到诊。
- 首阶段只允许员工为既有 Patient 创建 `booked` 预约，并显式转换为 `arrived` 或 `cancelled`；不自动匹配/合并 Patient，不自动创建 Encounter，不硬删除取消记录。
- Patient participant、clinic scope、预约类型、起止时间和取消原因使用结构化字段。创建与状态转换写入散列幂等 tag；原始幂等键不得进入 FHIR。
- 状态转换必须提交当前 `meta.versionId` 并通过 `If-Match`。同一幂等请求的超时重放可返回已写结果；其他陈旧或并发请求返回版本冲突。
- 患者人工确认 receipt 绑定 Appointment 的过程由 Integration 持久化为短生命周期工作流门禁，不构成 Patient 或预约的第二事实源。

## ACI-0182 员工随访 Task

- 员工随访以 Medplum/FHIR `Task` 为唯一事实源；Integration 只保留最小 append-only 审计，不持久化第二份随访主档。
- 首阶段只允许从服务端重新核验过的 Encounter/Patient 对显式创建 `requested` Task，并由员工显式转换为 `completed` 或 `cancelled`；不得由 AI、Encounter 完成、收费或发药状态自动创建或完成。
- `Task.for` 精确引用 Patient，`Task.encounter` 精确引用 Encounter，`restriction.period.end` 保存带 offset 的到期时间；`code` 和取消原因只使用受控代码，不写自由文本医疗建议。
- 创建与状态转换附加散列幂等 tag；状态更新使用不透明 `meta.versionId` 的 `If-Match`。FHIR 返回的 scope、Patient、Encounter、状态、代码、到期时间、版本或幂等 tag 不一致时失败关闭。

## ACI-0324 W04来源预览子项

NHC临床2.0来源DRAFT预览与WHO ICD-10正式目录分开；主码/附加码/附加专用条目/停用关系保留。DRAFT来源不成为Condition编码事实，2021原件不冒充2022现行汇总。来源纳入及current接线、医师确认/FHIR回读需后续受控切片，现有正式签署合同不改。详见governance/ACI-0324-W04-DIAGNOSIS-SOURCE-PREVIEW.md。

## ACI-0325 W04原确认结果回读软件后继

原成功Condition仅按原意图幂等引用与resource ID/version、精确scope/Patient/Encounter及完整system+code恢复；失败不再写，敏感读取必需审计失败关闭。页面保留原键/请求，普通路径显示阻断与恢复，切就诊/配置丢弃旧响应。受控组件/HTTP和固定安全回归不代表真实FHIR/E2E。详见[ACI-0325](./governance/ACI-0325-W04-DIAGNOSIS-READBACK.md)。


ACI-0368后继：Condition input的system/code/display及顶层闭集执行strict校验；未知来源字段拒绝且不建立写意图/调用FHIR。旧确认事实/精确回读与幂等合同不变，STAGED不可转正式。


ACI-0369 DRAFT后继：正式2022选择须exact catalogSelection；Integration服务端核版本/来源/行/代码/名称和两种实际材料门禁后显式确认，FHIR Condition保留Coding.version和受控来源extension。旧无选择的六码路径保持，临床事实不写目录库；未启用真实新目录，UI/真实FHIR仍待。
