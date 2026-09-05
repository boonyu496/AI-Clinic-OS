# ADR-008 补充 01：临床记录更正与 Care Relationship 契约

- **状态：** Proposed — contract candidate frozen; `STOP_NO_WRITE` until clinical-safety approval and independent review
- **日期：** 2026-09-05
- **关联 Task：** ACI-0114
- **基线：** [ADR-008](./ADR-008-VITAL-SIGNS-ALLERGY-SAFETY-CONTRACT.md)
- **决策人：** `CLINICAL_SAFETY_OWNER`
- **独立复核：** 必须由非 `codex@vm` 且非 `codex@host` 的主体对本补充 exact commit 复核

## 1. 目的与不变量

本补充只冻结 ADR-008 留下的两项契约缺口：Observation / AllergyIntolerance 的 version-aware correction，以及 patient-level 读取的 care relationship 可信校验。它不授权本轮实现端点，也不改变下列不变量：

- Medplum/FHIR 仍是 Observation 与 AllergyIntolerance 的唯一临床事实源；Integration 只保存最小化审计、幂等与对账元数据。
- 更正不得物理删除资源，不得 last-write-wins，不得把 unconfirmed 事实静默提升为 confirmed，也不得覆盖原 `performer`、`recorder` 或 `recordedDate`。
- 调用方提供的 tenant、clinic、Patient、Encounter、角色、资格和版本都只是声明；服务端必须从可信 principal 与 Medplum 资源重新核验。
- 空过敏集合仍返回 `NOT_ESTABLISHED`；本补充不引入 FHIR List，也不把未知或未询问解释为 NKA。

## 2. Care relationship：载体与服务端证明

### 2.1 请求载体

下列 patient-level 端点必须携带请求头 `X-Care-Encounter-Id`：

- `GET /v1/patients/:patientId/vital-signs`
- `GET /v1/patients/:patientId/allergies`
- 本补充第 3 节定义的两条 correction endpoint

该请求头只承载一个 FHIR `id`（1–64 个 ASCII 字母、数字、`-` 或 `.`）；它是查找线索，不是授权证明。网关不得从浏览器自报的 scope header、缓存、前端角色或 `X-Care-Encounter-Id` 本身推导权限，也不得在普通日志记录该原始值。

### 2.2 可信证明条件

服务端只有在以下条件全部成立时才建立本次请求的 encounter-bound care relationship：

1. principal 来自受信任认证边界，并具有当前 tenant/clinic 的有效 membership、临床岗位、匹配的专业资格与目标 action；
2. `X-Care-Encounter-Id` 指向当前 tenant/clinic 内 `status=in-progress` 的 Encounter；
3. Encounter.subject 精确等于路由中的 Patient，且 Patient 自身也通过当前 tenant/clinic scope 校验；
4. 对生命体征更正，目标 Observation.encounter 必须精确等于该 Encounter，Observation.subject 必须精确等于该 Patient；
5. 对过敏更正，目标 AllergyIntolerance.patient 必须精确等于该 Patient，并将当前 Encounter 作为本次更正的审计上下文。

已结束、取消或 entered-in-error 的 Encounter 不建立本契约所需的 care relationship。历史病历更正、break-glass 和 Encounter 外的历史浏览属于后续独立范围；不得以放宽本门禁作为临时替代。

### 2.3 判定顺序与失败语义

服务端按固定顺序执行：认证 principal → 校验请求形状 → action/岗位/资格授权 → Encounter/Patient/resource scope → 读取或更正 → append-only 审计 → 返回。

| 情形                                                                           | HTTP / 稳定错误                     | 数据暴露规则                   |
| ------------------------------------------------------------------------------ | ----------------------------------- | ------------------------------ |
| 缺失、空白或超过长度的 `X-Care-Encounter-Id`                                   | `400 VALIDATION_ERROR`              | 不查询或返回临床资源           |
| principal 缺少 action、临床岗位或资格                                          | `403 PERMISSION_DENIED`             | 在资源查询前拒绝               |
| Encounter/Patient/resource 不存在、跨范围、不匹配或 Encounter 非 `in-progress` | `404 CLINICAL_RESOURCE_NOT_FOUND`   | 不区分具体原因，避免存在性泄露 |
| Medplum 不可用                                                                 | `503 CLINICAL_PLATFORM_UNAVAILABLE` | 不返回缓存或部分临床数据       |
| 敏感读取审计不可用                                                             | `503 CLINICAL_AUDIT_UNAVAILABLE`    | 审计成功前不得返回读取结果     |

成功读取时，`VITAL_SIGNS_VIEWED` / `ALLERGY_HISTORY_VIEWED` 必须记录经服务端校验的 `encounter_id`。既有迁移 `0009` 不得改写；实现阶段用新增迁移补齐 access-audit 的 Encounter 引用及必要索引。

## 3. Version-aware correction endpoint

### 3.1 路径、请求头与公共载荷

- `POST /v1/patients/:patientId/vital-signs/:observationId/corrections`
- `POST /v1/patients/:patientId/allergies/:allergyId/corrections`

两条端点都必须携带：

- `Idempotency-Key`：同一逻辑更正始终复用同一个 key；结果未知时不得换 key 重试；
- `If-Match: W/"<versionId>"`：必须由最近一次受控读取 DTO 的 `version` 原样构造单一弱 ETag；`versionId` 按 FHIR `id` 校验而不假定为十进制数字。缺失、多个 ETag、通配符或格式错误返回 `400 VALIDATION_ERROR`；
- `X-Care-Encounter-Id`：按第 2 节建立 care relationship。

公共字段如下。请求体使用 strict schema，未知字段一律拒绝：

```json
{
  "action": "AMEND",
  "reasonCode": "DATA_ENTRY_ERROR",
  "reasonText": "受控临床更正说明",
  "replacement": {}
}
```

- `action` 仅允许 `AMEND` 或 `ENTERED_IN_ERROR`。
- `reasonCode` 必填，只允许 `DATA_ENTRY_ERROR`、`DEVICE_ERROR`、`PATIENT_CLARIFICATION`、`DUPLICATE_RECORD`、`OTHER`。
- `reasonText` 为去除首尾空白后的 1–512 字符；`OTHER` 时必填，其余 reasonCode 可省略。
- `AMEND` 必须提交 `replacement`；`ENTERED_IN_ERROR` 禁止提交 `replacement`。
- Integration 审计只保存 `reasonCode` 与 `reasonText` 的 SHA-256；如提交 `reasonText`，服务端将其作为新的 `Annotation` 追加到目标 FHIR 资源的 `note`，不得覆盖已有 note。原文不进入普通日志、幂等表或 Integration 临床事实副本。

### 3.2 Observation 更正载荷与行为

`AMEND.replacement` 必须是 ADR-008 已批准的完整 `VitalSignInput` discriminated union；不得部分 PATCH、自由文本单位或隐式换算。更新后：

- 资源 `status=amended`；`subject`、`encounter`、原 `performer` 与资源 ID 保持不变；
- 新测量内容必须重新通过固定 LOINC/UCUM、有限数值、血压成对和时间校验；
- 更正 actor 只写入 append-only 审计，不替换原测量者；
- `ENTERED_IN_ERROR` 只把现有资源状态变为 `entered-in-error` 并附加更正理由，不清空或硬删除原数据。

权限为 `VITAL_SIGN_CORRECT`：有效 `DOCTOR + PHYSICIAN` 或 `NURSE + REGISTERED_NURSE`；`CLINIC_ADMIN` 只有同时持有上述临床岗位与资格时才可执行。当前版本已是 `entered-in-error` 时拒绝再次更正并返回 `409 CLINICAL_STATE_CONFLICT`。

### 3.3 AllergyIntolerance 更正载荷与行为

`AMEND.replacement` 复用 ADR-008 的完整受控 Allergy 记录字段，但不得包含 NKA 编码 `716186003`。更新时：

- `patient`、原 `recorder`、`recordedDate`、资源 ID、当前 `clinicalStatus` 与 `verificationStatus` 保持不变；
- correction endpoint 不得执行 confirm、refute、confirm-NKA 或任何 verification transition；这些动作仍只能走已批准的 verify endpoint；
- `ENTERED_IN_ERROR` 将 `verificationStatus` 变为 `entered-in-error`，移除 `clinicalStatus`，保留原事实于 FHIR version history；
- 当前状态已经是 `entered-in-error` 时返回 `409 CLINICAL_STATE_CONFLICT`。

权限为 `ALLERGY_CORRECT`：

| 当前资源状态                  | 允许主体                                           |
| ----------------------------- | -------------------------------------------------- |
| `unconfirmed` 且非 NKA        | `DOCTOR + PHYSICIAN` 或 `NURSE + REGISTERED_NURSE` |
| `confirmed`、`refuted` 或 NKA | 仅 `DOCTOR + PHYSICIAN`                            |
| `entered-in-error`            | 无；拒绝再次更正                                   |

该权限矩阵防止护士通过“更正”旁路医生专属的确认、否定或 NKA 权限。

### 3.4 并发、幂等、审计与响应

授权与校验通过后固定执行：durable write intent → Medplum conditional update with `If-Match` → append-only outcome。intent 必须绑定 action、patient、care Encounter、resource ID、expected version、reasonCode、replacement hash、actor、scope、correlation ID 与幂等引用；不得保存 replacement 或 reasonText 原文。

- Medplum 的 `412 Precondition Failed` 或等价版本不匹配统一映射为 `409 CLINICAL_VERSION_CONFLICT`，不得重试覆盖新版本；客户端必须重新读取后由临床人员决定。
- 同一 idempotency key、同一规范化请求返回原结果；同 key 不同请求返回 `409 IDEMPOTENCY_CONFLICT`。
- timeout-after-success 或 outcome 审计失败返回 `503 CLINICAL_WRITE_OUTCOME_UNKNOWN`；对账器必须按相同幂等引用和目标 resource/version 收敛。
- 明确成功返回 `200` 与更新后的最小 DTO；不得在响应中返回 FHIR 原文或审计内部字段。
- 成功 outcome 分别为 `VITAL_SIGN_CORRECTED` 或 `ALLERGY_CORRECTED`，包含 before/after version 与 hash、actor、scope、care Encounter、reasonCode、reasonText hash、correlation ID；审计不保存临床正文。

## 4. 拒绝的替代方案

| 方案                                               | 结论 | 原因                                                                  |
| -------------------------------------------------- | ---- | --------------------------------------------------------------------- |
| 仅凭 `X-Care-Encounter-Id` 授权                    | 拒绝 | 调用方可伪造；必须由服务端核验 Encounter、Patient、scope 与 principal |
| 只校验 clinic membership 即允许 patient-level 读取 | 拒绝 | 授权范围过宽，不能证明当前照护关系                                    |
| `PATCH`/`DELETE` 或省略 `If-Match`                 | 拒绝 | 易产生部分语义、硬删除或 last-write-wins                              |
| 更正时覆盖原 performer/recorder                    | 拒绝 | 破坏原始记录归属与可追溯性                                            |
| 让护士更正确认态 Allergy 并保留 confirmed          | 拒绝 | 可旁路医师确认边界                                                    |
| 在 Integration 保存更正前后临床正文                | 拒绝 | 形成第二套临床事实源并扩大泄露面                                      |

## 5. 实施门禁与最低验证

本补充在 `CLINICAL_SAFETY_OWNER` 明确批准并由独立主体对 exact commit 签发 PASS 前保持 `STOP_NO_WRITE`。后续实施必须单独提交，不得把本文档提交描述成 endpoint 已实现。

最低验证包括：缺失/伪造/mismatch/cross-scope/closed Encounter；角色与资格错配；读审计失败零数据；两种 correction action 的 strict payload；NKA 与 verification-transition 旁路；原 performer/recorder 保留；If-Match 缺失/非法/陈旧；同 key 重放与冲突；intent 失败零 Medplum 调用；timeout-after-success/outcome failure/reconciliation；真实 PostgreSQL migration、Medplum 409/5xx 与 OIDC principal 验证。fake 或单元测试不得升级为集成或 E2E 结论。

## 规范依据

- HL7 FHIR R4 HTTP：version-aware update、ETag / If-Match 与 `412 Precondition Failed`：<https://hl7.org/fhir/R4/http.html>
- HL7 FHIR R4 Observation：`amended`、`entered-in-error`、Encounter 与 performer：<https://hl7.org/fhir/R4/observation.html>
- HL7 FHIR R4 AllergyIntolerance：verification/clinical status 约束与 negated allergy 调和：<https://hl7.org/fhir/R4/allergyintolerance.html>
- HL7 FHIR R4 Encounter：`in-progress` 等状态语义：<https://hl7.org/fhir/R4/encounter.html>
