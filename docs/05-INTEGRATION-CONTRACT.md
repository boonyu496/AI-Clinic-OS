# Integration Contract

状态：`BASELINE v0.1`。

## HTTP 基线

- 公开 API 经过网关；平台适配接口仅供内部网络使用。
- 请求接受 `x-correlation-id`；缺失时服务生成 UUID，并在响应头和日志中返回。
- 产生副作用的请求必须接受 `Idempotency-Key`。
- 错误使用稳定机器码，不把平台密钥、患者敏感字段或原始堆栈暴露给客户端。

错误信封：

```json
{
  "error": {
    "code": "PATIENT_SYNC_FAILED",
    "message": "患者同步暂未完成，请稍后重试。",
    "correlationId": "uuid",
    "retryable": true
  }
}
```

## 事件信封

```json
{
  "eventId": "uuid",
  "eventType": "patient.created",
  "eventVersion": 1,
  "occurredAt": "2026-08-13T00:00:00Z",
  "tenantId": "tenant-id",
  "clinicId": "clinic-id",
  "source": "medplum",
  "subject": "Patient/id",
  "correlationId": "uuid",
  "causationId": "uuid-or-null",
  "payload": {}
}
```

事件表中的 `eventId` 全局唯一。消费者在本地保存处理结果，同一事件重复投递不得重复创建业务事实。

## 同步状态

```text
PENDING -> PROCESSING -> SUCCEEDED
                    \-> RETRY_SCHEDULED -> PROCESSING
                    \-> DEAD_LETTER -> MANUAL_REVIEW
```

重试只用于瞬时错误。校验错误、权限错误和无法可靠匹配患者进入人工处理，不做无限重试。

## 当前端点

- `GET /health/live`：进程存活；
- `GET /health/ready`：真实探测 Medplum OAuth/FHIR；未配置或不可达返回 `503`；
- `GET /v1/patients/search`：仅在服务端授权允许后，按当前 tenant/clinic 的姓名、手机号或患者号搜索并返回脱敏候选；
- `POST /v1/patients`：仅在服务端授权允许后执行最小 Patient conditional create；
- `POST /v1/patients/:patientId/confirm`：仅在 `PATIENT_CONFIRM_EXISTING`、可信 principal 与精确 tenant/clinic scope 允许后，服务端读取并验证范围内患者，写入最小确认审计并签发短生命周期、actor/scope/patient 绑定的 workflow receipt；它不创建 FHIR 临床事实、不证明真实身份且仅用于已批准的 synthetic development/test 演练。
- `POST /v1/encounters`：仅在 `ENCOUNTER_CREATE`、Patient scope、有效 confirmation receipt、receipt 的 actor/scope/patient 绑定及绑定审计均通过后才创建 `in-progress` Encounter，不要求 Appointment。receipt 缺失、过期、错 scope/actor/patient、被不同 encounter `Idempotency-Key` 重用，或 confirmation gate/audit 未配置时均 fail closed，且不会调用临床网关写入。
- `GET /v1/encounters/:encounterId/note-draft` 与 `PUT /v1/encounters/:encounterId/note-draft`：仅在服务端授权允许后读取或保存当前范围内的工作层病历草稿；不执行正式病历确认。
- `POST /v1/encounters/:encounterId/ai-drafts`：仅在 `AI_DRAFT_GENERATE`、有效 Doctor + Physician、精确 tenant/clinic/Encounter scope 及 development/test 的 `AI_SYNTHETIC_PROVIDER_ENABLED=true` 同时满足时，接受以 `Synthetic test only:` 开头的合成叙述并通过服务端 DeepSeek Adapter 生成事实整理候选。Provider 不可用、限流、超时或输出不安全时返回稳定错误，不创建候选且不影响手工草稿。
- `GET /v1/encounters/:encounterId/ai-drafts/:aiDraftId`：仅在 `AI_DRAFT_READ` 通过后，按 tenant/clinic/patient/Encounter 四元范围返回工作层 AI Draft；DTO 始终声明 `draftOnly: true` 和 `formalState: "blocked"`，不返回原始 provider request/response、prompt 或密钥。
- `POST /v1/encounters/:encounterId/ai-drafts/:aiDraftId/review`：仅在 `AI_DRAFT_REVIEW`、版本与幂等键校验通过后，追加医生 `ACCEPTED`、`MODIFIED` 或 `REJECTED` 审核事件。审核不会写 Note Draft、FHIR 或正式病历。
- `POST /v1/encounters/:encounterId/ai-drafts/:aiDraftId/apply-to-note-draft`：仅在 `AI_DRAFT_APPLY_TO_NOTE`、Draft 已接受、版本与幂等键校验通过后，由医生显式提交既有 Note Draft 字段。工作层 Note Draft、`APPLIED_TO_NOTE_DRAFT` Review Event 与 AI Audit 必须在同一 PostgreSQL transaction 内提交；任一写入失败则全部 rollback。若 Draft 已存在 application event，返回 `409 AI_DRAFT_ALREADY_APPLIED`，且不写 Note/Audit。该端点不是正式记录写入，也不存在生成时自动应用路径。
- `GET /v1/encounters/:encounterId/workspace`：仅在服务端授权允许后返回当前患者最小安全头、当前 Encounter、当前患者范围内的历史 Encounter 与工作层草稿状态；读取先写入最小化访问审计。
- `GET /v1/drugs`：仅在服务端授权允许后，在当前 tenant/clinic 的 `LOCAL_MVP` 药品目录读模型中搜索药品；返回来源和更新时间，不返回库存、处方、发药或临床建议。
- `GET /v1/drugs/:drugId`：仅在服务端授权允许后返回当前 tenant/clinic 范围内的药品目录详情；未找到时返回稳定的 `DRUG_NOT_FOUND` 错误。
- `GET /v1/drugs/:drugId/inventory-status`：仅在服务端 `INVENTORY_STATUS_READ` 授权允许且药品仍在当前 tenant/clinic 目录范围内时，返回 Lite 库存状态摘要（`IN_STOCK`、`OUT_OF_STOCK`、`NOT_TRACKED` 或 `UNAVAILABLE`）、状态来源、源数据更新时间与有效期；不返回数量、库存流水、批次、效期、库位、采购、处方或发药信息。未配置 Reader 返回稳定的 `INVENTORY_STATUS_UNCONFIGURED`；来源不可确认或状态过期时以 `UNAVAILABLE` 显式降级，不将其解释为缺货。
- `GET /v1/billing/service-items`、`POST /v1/billing/charges`、`GET /v1/billing/charges/:chargeId`、`POST /v1/billing/charges/:chargeId/post`、`POST /v1/billing/charges/:chargeId/void` 与 `GET /v1/billing/daily-summary`：均先执行独立 Billing action、有效成员关系和 tenant/clinic scope 校验。02A 仅定义 Provider 无关契约和受保护路由；当前 `UnconfiguredBillingProvider` 对任何调用返回稳定 `503 BILLING_PROVIDER_UNCONFIGURED`，不返回服务项目、收费记录或日报数字。写侧契约要求 `Idempotency-Key`；它不是支付、收入、会计、处方、发药或库存 API。
- `GET /v1/clinic-admin/profile`：仅在 `CLINIC_PROFILE_READ`、有效 `CLINIC_ADMIN` 岗位、有效成员关系和精确 tenant/clinic scope 同时满足后，返回只读 ClinicProfile 状态；03A 的默认读取器返回 `not-configured`，不创建或伪造资料。
- `GET /v1/clinic-admin/staff`：仅在 `CLINIC_STAFF_ROSTER_READ`、有效 `CLINIC_ADMIN` 岗位、有效成员关系和精确 tenant/clinic scope 同时满足后，返回 StaffRosterView；它只聚合既有 ClinicMembership、RoleAssignment 与 QualificationProjection。缺少可信 Reader 时返回 `503 STAFF_ROSTER_READER_UNCONFIGURED`，不以空名单掩盖来源不可用。
- `GET /v1/clinic-admin/capability-scope`：仅在 `CLINIC_WORKSPACE_CAPABILITY_SCOPE_READ`、有效 `CLINIC_ADMIN` 岗位、有效成员关系和精确 tenant/clinic scope 同时满足后，返回固定 UI 范围；03A 默认返回 `implicit-default` 和全部隐藏。该范围不参与 AuthorizationService、临床资格、AI 安全、审计或人工确认决策，且没有写入端点。

Patient 路由要求 `x-tenant-id`、`x-clinic-id`；`POST /v1/patients`、`POST /v1/patients/:patientId/confirm` 与 `POST /v1/encounters` 还要求 `Idempotency-Key`。这些 scope header 目前只服务本地开发路由，**不是身份认证**；接入真实用户前必须由认证网关从受信任会话派生，不能信任浏览器自报值。confirmation receipt 是进程生命周期内的 synthetic gate，不得作为云部署、生产 IAM 或真实患者工作流的持久凭证。

当前端点仍是开发契约，Medplum 运行时验证和认证网关完成前不得公开到生产网络。受保护临床端点仅接受由服务端可信 principal 导出的决策：当前最小策略要求目标资源范围内的有效 `CLINICIAN` 角色分配、有效诊所成员关系和有效临床资格同时存在。`x-tenant-id`、`x-clinic-id`、浏览器状态或前端权限标记均不能作为授权依据；未知动作和任一属性缺失或不匹配均默认拒绝。
