# ADR-008：生命体征与过敏史临床安全契约

- **状态：** Accepted — `NOT_ESTABLISHED` 方案已获临床安全负责人批准；业务实现候选仍须独立复核
- **日期：** 2026-09-05
- **关联 Task：** ACI-0114
- **决策人：** `CLINICAL_SAFETY_OWNER`；契约候选已由非 `codex@vm` 主体独立复核，业务代码候选仍须独立复核

## 背景与问题

ACI-0114 需要在不建立第二套临床事实源的前提下，提供生命体征与过敏史的最小读写能力。过敏状态会进入后续处方安全上下文；错误地把空结果解释为“无过敏”、自动换算测量单位、信任调用方提供的记录者或在审计失败后继续写入，均可能造成临床伤害。

本 ADR 已由临床安全负责人批准并完成契约独立复核。它授权在受控 TaskRequest 范围内形成业务实现候选，但不代表业务代码已经独立验收，也不代表真实 Medplum/OIDC/PostgreSQL 已联调。

版本感知更正与 patient-level 读取 care relationship 的精确契约见 [ADR-008 补充 01](./ADR-008-ADDENDUM-01-CORRECTION-AND-CARE-RELATIONSHIP.md)。该补充当前是已落盘的候选，尚未获得临床安全批准与独立复核，因此其中新增端点继续 `STOP_NO_WRITE`。

## 候选决策

### 1. 数据所有权与范围

- Medplum/FHIR 是 `Observation` 与 `AllergyIntolerance` 的唯一临床事实源。Integration 只保存幂等/对账状态与最小化 append-only 审计，不复制生命体征数值、过敏物质或反应正文。
- 本工单不创建 `Condition`、`Composition`、`MedicationRequest` 或 AI 自动确认路径。
- 所有调用必须由服务端可信 principal 派生 tenant、clinic、actor 与资格，并在目标 Patient/Encounter 上重新校验 scope；跨范围统一按 not-found 处理，不泄露存在性。

### 2. Observation 生命体征

P0 写入仅接受以下 FHIR R4 Vital Signs Profile 组合。调用方必须提交数值和下列唯一 canonical UCUM unit；本工单不接受自由文本单位，不做隐式换算。

| 项目       | FHIR 表示             | LOINC     | UCUM       |
| ---------- | --------------------- | --------- | ---------- |
| 呼吸频率   | `Observation.code`    | `9279-1`  | `/min`     |
| 心率       | `Observation.code`    | `8867-4`  | `/min`     |
| 血氧饱和度 | `Observation.code`    | `2708-6`  | `%`        |
| 体温       | `Observation.code`    | `8310-5`  | `Cel`      |
| 身高       | `Observation.code`    | `8302-2`  | `cm`       |
| 体重       | `Observation.code`    | `29463-7` | `kg`       |
| 血压       | `Observation.code`    | `85354-9` | 无顶层数值 |
| 收缩压     | 血压 `component.code` | `8480-6`  | `mm[Hg]`   |
| 舒张压     | 血压 `component.code` | `8462-4`  | `mm[Hg]`   |

- `status=final`、`category=vital-signs`、Patient、Encounter 与 `effectiveDateTime` 必填。血压必须同时包含收缩压和舒张压数值；本 P0 API 不接受 `dataAbsentReason` 作为部分血压写入。
- 数值必须是有限十进制数。未经批准的“正常范围”不得用于拒绝、修正或自动补全真实测量；临床异常提示需要后续独立 Safety 规则，不在本 ADR 中臆造阈值。
- `effectiveDateTime` 不得晚于服务端当前时间加五分钟；超过门限返回 validation error，服务端不得静默改写时间。
- `performer` 由可信 principal 对应的 `PractitionerRole` 生成，调用方不得覆盖。写入前须验证该角色在当前 tenant/clinic 有效且具备当前临床资格。
- 更正不硬删除资源：使用 FHIR version-aware update 与 `If-Match`，将状态变为 `amended` 或 `entered-in-error`，并追加关联原版本的审计事件。并发版本冲突返回 `409`，不得 last-write-wins。

### 3. AllergyIntolerance 过敏史

- 新增具体过敏/不耐受由具备当前临床资格的 DOCTOR 或 NURSE 记录为 `verificationStatus=unconfirmed`；只有具备 PHYSICIAN 资格的 DOCTOR 可变更为 `confirmed`、`refuted` 或确认“无已知过敏”。
- 非 `entered-in-error` 资源必须有 `clinicalStatus`；`entered-in-error` 不得携带 `clinicalStatus`。`patient`、`recordedDate`、服务端派生的 `recorder` 与至少一个受控 `code.coding` 必填。
- “明确无已知过敏”使用 SNOMED CT `716186003`（No known allergy），并要求 `clinicalStatus=active`、`verificationStatus=confirmed`。确认前必须读取并调和当前 active、negated 与 refuted 记录；若仍存在 active 具体过敏，拒绝创建矛盾的 NKA 记录。
- 空查询结果、未配置读取器、调用失败、患者未回答或尚未询问，均不得解释成“无已知过敏”。
- 更正使用 FHIR version-aware update 和追加审计；禁止硬删除。新增具体过敏时，必须先使冲突的 NKA 记录进入 `refuted`，且两个动作共享同一受控操作/对账链。

### 4. 未询问与未知状态的阻塞决策

FHIR R4 指定“尚未询问”由 `List.emptyReason=notasked` 表示；当前 ACI-0114 又明确只允许 `Observation` 与 `AllergyIntolerance`。`AllergyIntolerance` 空集合无法可靠区分“未知”和“未询问”，审计日志也不得变成第二套临床事实源。

因此采用失败关闭方案：ACI-0114 只持久化具体过敏/不耐受和经医生确认的 NKA；没有这些资源时只返回 `NOT_ESTABLISHED`，不得声称 NKA。临床安全负责人已选择下列方案 1：

1. P0 仅返回 `NOT_ESTABLISHED`，把 `UNKNOWN` 与 `NOT_ASKED` 的持久化区分移至后续扩展；
2. 如后续需要持久化区分，通过独立范围变更引入受控 FHIR `List` 契约并重新评审数据模型、API、权限和测试。

不得用自定义 AllergyIntolerance code 或普通审计字段绕过该决策。

### 5. API、权限与审计顺序

- 读端点：`GET /v1/patients/:patientId/vital-signs`、`GET /v1/patients/:patientId/allergies`。只有在服务端授权、Patient scope 校验及 `*_VIEWED` 审计成功后才返回最小 DTO；任何审计失败返回 `503` 且不泄露数据。
- 写端点：`POST /v1/encounters/:encounterId/vital-signs`、`POST /v1/patients/:patientId/allergies`、`POST /v1/patients/:patientId/allergies/:allergyId/verify` 与 version-aware correction endpoint。全部要求 `Idempotency-Key`，并将 Encounter/Patient、actor 与 scope 绑定到服务器端 SHA-256 引用。
- FHIR `meta.versionId` 按不透明并发令牌处理，不假设为纯数字。入口与 `If-Match` 统一只接受 `[A-Za-z0-9.-]{1,64}`，逐字比较并原样传递；禁止数值化、大小比较、静默规范化或 last-write-wins。
- 高风险写入顺序为：授权与 scope → schema/FHIR contract → durable audit intent/outbox → Medplum conditional/versioned write → append-only outcome event。intent 不可持久化时不得调用 Medplum。
- timeout-after-success 或 outcome 审计失败时返回 `503 CLINICAL_WRITE_OUTCOME_UNKNOWN`，保留同一幂等键并由对账器按 Medplum identifier/version 查询；客户端不得换新 key 盲重试。重复、乱序和部分成功必须收敛到同一 FHIR 事实与完整审计链。
- 普通日志只记录 operation、稳定 error code、correlation ID 及必要的安全 scope；不得记录生命体征数值、过敏物质/反应、FHIR 原文、患者身份或原始幂等键。

## 备选方案与取舍

| 方案                                                            | 结论     | 原因                                                   |
| --------------------------------------------------------------- | -------- | ------------------------------------------------------ |
| 任意 LOINC/单位并在服务端自动换算                               | 拒绝     | 扩大输入面并引入未经批准的换算和精度风险。             |
| 空集合等同 NKA                                                  | 拒绝     | 混淆未询问、未知与明确否定，直接削弱处方安全。         |
| 用 Integration 数据库保存过敏正文                               | 拒绝     | 建立 Medplum 之外的第二套临床事实源。                  |
| 写 Medplum 后再尝试普通日志                                     | 拒绝     | 审计失败后无法安全失败关闭，且普通日志不具备审计语义。 |
| 固定 P0 registry + FHIR version history + durable intent/outbox | 候选接受 | 输入面最小、可重放、可对账且不复制临床事实。           |

## 迁移、回滚与验证

实现阶段如需新的幂等/对账/审计表，必须新增 `0009` 迁移，不得改写 0001–0008；表中不得保存临床正文。回滚应先关闭 ACI-0114 写路由，保留 FHIR 版本历史和 append-only 审计，再以新迁移纠正，不得删除已生效迁移或临床历史。

最低验证包括 FHIR mapping contract、全部 code/unit 组合、非有限值/非法单位/未来时间、血压缺项、服务端 performer、跨 tenant/clinic/patient/Encounter、护士与医生确认差异、NKA 冲突调和、并发 ETag、重复 key、timeout-after-success、审计 intent/outcome 故障、Medplum 404/409/5xx、手工降级，以及真实 Medplum/OIDC/PostgreSQL 的后续集成验证。

## 规范依据

- HL7 FHIR R4 Vital Signs Profile: <https://hl7.org/fhir/R4/observation-vitalsigns.html>
- HL7 FHIR R4 AllergyIntolerance: <https://hl7.org/fhir/R4/allergyintolerance.html>
- HL7 Terminology R4 AllergyIntolerance Verification Status: <https://terminology.hl7.org/4.0.0/CodeSystem-allergyintolerance-verification.html>
