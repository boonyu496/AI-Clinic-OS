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

## AI 草稿

ScribeSession、TranscriptSegment、ClinicalFact 和 DraftClinicalNote 属于辅助工作数据，不取代 FHIR 临床资源。草稿状态必须区分：

- `DRAFT_AI_GENERATED`；
- `CLINICIAN_CONFIRMED`；
- `REJECTED`。

只有医生确认的字段才能转换为正式 FHIR 内容；转换过程记录来源 segment、模型版本、确认人和确认时间。
