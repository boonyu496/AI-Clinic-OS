# Integration Contract

状态：`BASELINE v0.1`。

## HTTP 基线

- 公开 API 经过网关；平台适配接口仅供内部网络使用。
- 请求接受 `x-correlation-id`；缺失时服务生成 UUID，并在响应头和日志中返回。
- 普通运营日志必须脱敏，不得写入完整病历、证件号、访问令牌、密钥、处方原文、长转写或未脱敏患者对象。审计写入失败仍按既有 fail-closed 处理；运营日志失败不得阻断请求。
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

## ACI-0117 问诊录音控制 API

- `GET /v1/encounters/:encounterId/clinical-scribe/capability`：返回 `READY`、`UNAVAILABLE_CONSENT_MATERIAL`、`UNAVAILABLE_STORAGE` 或 `UNAVAILABLE_PROVIDER_SECRET`；只有 `READY` 携带版本化展示全文和 SHA-256。
- `GET /v1/encounters/:encounterId/clinical-scribe/session`：返回当前会话最小 DTO 或 `null`，不返回 Patient、对象存储引用、音频、密钥或同意全文。当前会话优先进行中（`RECORDING`/`PAUSED`），否则取该就诊最近一次会话；转写成功后音频已销毁的会话仍可作为当前会话，不得被更早仍持有音频的停止会话抢占。
- `POST /v1/encounters/:encounterId/clinical-scribe/sessions`：要求 `Idempotency-Key` 和与当前材料完全匹配的显式 consent attestation。同一就诊在 `RECORDING`/`PAUSED` 时仍互斥；已停止、已销毁或已撤回的会话不再阻止再次开始录音。每次开始仍须重新勾选告知。
- `POST /v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/actions`：只接受 `PAUSE`、`RESUME`、`STOP`、`WITHDRAW_CONSENT` 与正整数 `expectedVersion`。会话状态 UPDATE 必须给复用的 `$n` 加 `::varchar` / `::timestamptz`，否则 Postgres 会 `42P08`，被包成 `503 CLINICAL_SCRIBE_DEPENDENCY_UNAVAILABLE`（开始录音的 INSERT 不受影响）。医生工作台「结束录音并生成草稿」是对既有 `STOP`、转写与 `note-draft` 端点的客户端编排，不新增服务端合并动作。

上述端点只建立 session/control 契约，不接收真实音频。缺少准确批准材料、可信身份、Encounter、仓储、审计或加密存储时失败关闭；`WITHDRAW_CONSENT` 删除失败返回 `CLINICAL_SCRIBE_DELETION_PENDING` 并保留人工对账状态。手工问诊和病历编辑不得依赖这些端点成功。

## ACI-0118 批量转写 Provider seam

- `AsrBatchTranscriptionProvider` 是单方法内部 port；输入只含 tenant/clinic/Encounter scope、受控临时音频对象引用、时长、音频 MIME、可选语言提示和 `correlation_id`，不接收原始音频字节、患者对象或临床正文。
- Provider 无关结果固定为 provider/model/version、语言及有序片段；每段保留毫秒时间戳、原文、`0..1` 置信度和显式 uncertainty（`NONE`、`LOW_CONFIDENCE`、`UNRECOGNIZED`、`AMBIGUOUS`）。供应商特有字段不得越过 seam。
- 验证 adapter 将输入和 Provider 结果视为不可信数据；空白文本、非法/越界置信度、负数/反向/重叠/乱序/超出音频时长的时间戳或非法 uncertainty 均返回 `ASR_INVALID_RESPONSE`，不得自动补全。
- 稳定失败只暴露 `ASR_UNAVAILABLE`、`ASR_TIMEOUT`、`ASR_INVALID_RESPONSE` 或 `ASR_REJECTED`，统一要求调用方继续 `MANUAL_WORKFLOW`，不得回显 Provider 原始错误或敏感内容。
- 讯飞 LFASR v2：鉴权查询参数名按官方示例只使用 `appId`；不得添加未证实的 `appid` 别名。upload 音频体为 `application/octet-stream`。`duration` 传毫秒。浏览器麦克风采集先转成 16kHz/16bit/单声道 WAV 再上传。句子时间戳按官方文档为毫秒，不得再乘 10 帧。转写时长优先读 WAV 头。上游业务错误只保留经过校验的数字错误码，不记录原始 `descInfo`。医生文案使用「语音转写」，不暴露「批量/LFASR」实现名。
- 当前生产默认仅有 `RuntimeLockedAsrBatchTranscriptionProvider`，始终 fail-closed 且不发起网络调用；预览站在已保管并分配 `ASR_TRANSCRIPTION` 时走讯飞适配器。`SyntheticFakeAsrBatchTranscriptionProvider` 仅用于合成契约测试。

## ACI-0119 手工说话人标注、修订与 working-layer 病历草稿

- `POST /v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/transcript`：仅已停止会话可调用批量转写 seam。要求 `Idempotency-Key`；同一会话的转写键由 `sessionId` 稳定派生，刷新或重新进入页面后重试仍复用该键，不得每次新生成。失败返回 `ASR_*` 并要求继续手工病历，不得回显供应商原文。
- `GET .../transcript`：返回当前转写最小 DTO；默认 speaker 为 `UNKNOWN`，不猜测医生或患者。
- `POST .../transcript/spans/:spanId/speaker`：仅授权医生手工标注 `DOCTOR`、`PATIENT` 或 `UNKNOWN`。路径中的 `sessionId` 是转写所属会话，即使该会话音频已按策略销毁、或同一就诊已「再录一段」，也不得改用 encounter 当前会话指针。
- `POST .../transcript/spans/:spanId/revision`：修订 `revisedText`，保留 `originalText`、时间戳、ASR 置信度和 uncertainty。
- `POST/GET .../note-draft`：生成或读取 AI working layer 草稿，`formalState` 固定为 `DRAFT_AI_GENERATED`；通用保存不得转为正式病历。`POST` 要求 `Idempotency-Key`；同一会话的草稿键由 `sessionId` 稳定派生，卸载、刷新或重新进入后重试仍复用该键。医生工作台打开同一次就诊时读取已有工作层草稿并展示为待确认；仅当医生点击「确认采用到病历草稿」后，才把空白主诉/查体写入 Encounter Note Draft 并保存为未确认草稿，不覆盖医生已写内容，也不自动 `CLINICIAN_CONFIRMED`。日常医生页不再展示合成测试叙述或「生成 AI 候选」。有诊所分配的保管 LLM 时走 OpenAI 兼容 `chat/completions`（优先 `response_format=json_object`；DeepSeek 先关闭 thinking。HTTP 400 时再去掉 json_object/temperature，必要时回退默认模型）；未分配或供应商失败保持手工病历。草稿绑定路径中的 `sessionId`，不要求该会话仍是 encounter 当前录音。
- 公开 DTO 不返回 Patient、对象存储引用、音频、密钥或审计正文。`SyntheticFakeScribeNoteDraftGenerator` 仅用于合成测试。

## ACI-0120 录音保留策略、主动销毁与断网离线降级

- `GET /v1/encounters/:encounterId/clinical-scribe/capability`：显式返回 `mode`（`NORMAL` 或 `MANUAL_WORKFLOW_ONLY`）与 `manualDraftAllowed: true`。无论知情同意或底层存储处于何种未就绪/离线状态，均显式降级为手工模式，绝不阻断接诊及病历填写。
- 音频默认保留期为 24 小时（上限 7 天）；过期自动由定时回收任务物理删除底层容器，并记录 `SESSION_EXPIRED` 审计。
- `POST /v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/delete-audio`：
  - 动作绑定 `CLINICAL_SCRIBE_CONTROL`，要求调用方具备当前诊所激活的医生角色与医师资格。
  - 仅允许对已结束的录音（`STOPPED` 或 `CONSENT_WITHDRAWN`）执行主动物理删除；录音进行中（`RECORDING` / `PAUSED`）调用将被拒绝（409 `AUDIO_DELETION_NOT_ALLOWED`）。
  - 执行物理删除存储容器，将 `storageState` 更新为 `DELETED` 并记录 `STORAGE_DELETED` 审计事件；调用具有幂等性（对已删除音频再次请求直接返回 200）。
  - 若底层物理删除失败，状态更新为 `DELETION_PENDING`，返回 503 `CLINICAL_SCRIBE_STORAGE_DELETE_FAILED` 并记录 `STORAGE_DELETE_FAILED` 审计事件，保留人工介入对账路径。
- 隐私与脱敏规则：响应体、普通运行日志与审计日志中严格禁止包含原始音频二进制、转写全文或患者明文标识。

## ACI-0199 诊所管理转写运行时（T-02 软件切片）

- `GET /v1/clinic-admin/scribe-runtime` 与 `GET /v1/clinic-admin/provider-capability-status`：`PROVIDER_CAPABILITY_STATUS_READ`。返回脱敏能力状态 `AVAILABLE / UNAVAILABLE / DEGRADED / DISABLED`、供应商显示名、版本、更新时间，以及 `consentApproved`、`processingRegion: "CN"`、`runtimeLocked`。不得回显密钥或告知全文。
- `POST /v1/clinic-admin/provider-secrets`：已退役。任何已认证主体均返回 `403 PROVIDER_SECRET_CLINIC_WRITE_FORBIDDEN`，不能作为兼容后门。
- `POST /v1/clinic-admin/scribe-consent-material`：`SCRIBE_CONSENT_MATERIAL_REGISTER`（`DOCTOR + PHYSICIAN`）。请求体须 `clinicDoctorConfirmed: true`。服务端计算 SHA-256；HTTP 路径 `syntheticTestOnly=false`。系统不得代写生产告知全文。
- 当 `providerSecretCustody` 已装配且 ASR 能力未分配到当前诊所时，问诊录音 capability 为 `UNAVAILABLE_PROVIDER_SECRET`，启动返回 `503 CLINICAL_SCRIBE_PROVIDER_SECRET_UNCONFIGURED`。
- 成功转写后删除加密录音容器；ASR 失败不得删除。删除失败返回 `503 CLINICAL_SCRIBE_STORAGE_DELETE_FAILED` 并保持手工病历。
- 当前生产默认 ASR 仍为 `RuntimeLockedAsrBatchTranscriptionProvider`，默认病历草稿生成器仍为 `RuntimeLockedScribeNoteDraftGenerator`。本切片提供讯飞 LFASR 与 OpenAI 兼容大模型适配器，但不接真实账号、不写生产告知全文、不装配生产 KMS/对象存储。

## ACI-0211 / ADR-031 平台管理员密钥（运行时候选）

- `POST /v1/platform-admin/provider-secrets`：`PROVIDER_SECRET_PLATFORM_MANAGE`。语音转写 `kind=ASR_TRANSCRIPTION` 只接受 `vendor=IFLYTEK` 与 AppID + 接口密钥（控制台 SecretKey/APIKey）。录音文件转写（ifasr_new）没有 APISecret，该字段可选；HMAC `signa` 优先用接口密钥。默认境内 `https://raasr.xfyun.cn`。大模型 `kind=LLM_NOTE_DRAFT` 只接受 `DEEPSEEK` 或 `OPENAI_COMPATIBLE` 与 API Key。DeepSeek 不属于境外服务：官方 `https://api.deepseek.com/v1` 允许，省略 endpoint 时使用该默认值。`OPENAI_COMPATIBLE` 仍须提供境内 endpoint；`openai.com` 等境外主机返回 `409 OVERSEAS_PROCESSING_FORBIDDEN`。成功响应只含 kind/vendor/configured/version/assigned/displayName。审计失败 503 并回滚。平台管理员页按「核验诊所 → 保管配置 → 分配或停用能力」分步展示；保管与分配仍是独立 POST，停用不删除已保管配置，密钥不回显。
- `POST /v1/platform-admin/clinics/:clinicId/capabilities`：`CLINIC_CAPABILITY_ASSIGN`。保存密钥引用，不复制明文。
- `GET /v1/platform-admin/clinics`：运营健康目录（启停、能力状态、密钥版本）。禁止患者、病历、处方、录音或收费明细字段。
- 未配置或 Provider 失败时，医生端 capability 继续 fail-closed 为手工病历。不得把本切片标为已接通真实 ASR/LLM 或 `PRODUCTION-READY`。

## ACI-0224 / ADR-033 平台诊所生命周期与 Provider 运行时

- `GET /v1/platform-admin/tenants` 与 `POST /v1/platform-admin/tenants`：平台管理员读取运营目录，或以 `Idempotency-Key` 创建 `PENDING_CONFIGURATION` 的新租户和首家诊所。目标 tenant/clinic 来自受验证 body，不作为授权来源。
- `POST /v1/platform-admin/tenants/:tenantId/clinics/:clinicId/bindings` 与 `/bindings/verify`：登记 Medplum Organization 与 ERPNext Company 引用，并由平台管理员追加核验说明。新诊所未核验不得激活。已运行但绑定出处为 `LEGACY_UNVERIFIED` 或 `PLATFORM_MANAGED_UNVERIFIED` 的诊所，允许在保持 `ACTIVE` 的前提下补登记或核验绑定；密钥页也可提交同一核验接口。核验后才能保管并分配供应商密钥。已 `PLATFORM_VERIFIED` 的运行中诊所不得借此改写绑定。Postgres 更新须限定 `clinic.status_version`，避免与租户表同名列冲突。
- `/activate`、`/suspend`、`/restore` 要求 `expectedVersion` 和原因；状态为 `PENDING_CONFIGURATION -> ACTIVE <-> SUSPENDED`，禁止硬删除。非 ACTIVE 诊所的业务写入统一返回 `423 CLINIC_NOT_OPERATIONAL`，合规只读与审计仍可用。
- `/capabilities` 支持读取、按引用分配、停用和恢复 ASR/LLM 能力。平台密钥写入可指定 `targetTenantId` 与 `assignClinicId`，但明文只在服务端运行时短暂解封。
- 录音停止后，浏览器将音频写入独立 AES-256-GCM 加密对象；讯飞 LFASR 与境内兼容 LLM 按当前 tenant/clinic 动态解析分配。无分配、解封失败、音频缺失或 Provider 失败均显式降级为手工病历；AI 结果仍为 `DRAFT_AI_GENERATED`。

### ACI-0225 部署阻断修复

- `POST .../sessions/:sessionId/audio` 强制 `Idempotency-Key`；服务端在同一 PostgreSQL transaction 内锁定 session、写密文并追加 `SESSION_AUDIO_UPLOADED`。审计失败不得留下新的密文。
- 转写已落库后的首次请求和 replay 都执行音频删除收敛；成功写 `DELETED`，失败写 `DELETION_PENDING`。已有 transcript 的 replay 不得再次调用 ASR。启动时及每 5 分钟运行 retention worker；claim 使用数据库 lease。
- 音频 AES-GCM AAD 固定绑定 tenant/clinic/Encounter/session/object-ref/context-version；平台密钥 AAD 固定绑定 tenant/kind/vendor/version/context-version。scope、版本或密文被改动时解封失败关闭。
- Provider endpoint 由服务端策略决定：生产默认仅讯飞 `raasr.xfyun.cn` 与 DeepSeek `api.deepseek.com`；兼容 endpoint 必须精确命中服务端 allowlist。运行时拒绝 literal/private/link-local/metadata 解析，HTTP redirect 固定禁止。测试主机仅在 development/test 显式开关下允许。
- 平台动作只由服务端可信、有效的全局 `PLATFORM_ADMIN` principal 授权；目标 tenant/clinic 来自 URL/body，`x-tenant-id` 与 `x-clinic-id` 不能授予平台权限。平台密钥 body 必须显式给出 `targetTenantId` 和 `assignClinicId`。

## 同步状态

```text
PENDING -> PROCESSING -> SUCCEEDED
                    \-> RETRY_SCHEDULED -> PROCESSING
                    \-> DEAD_LETTER -> MANUAL_REVIEW
```

重试只用于瞬时错误。校验错误、权限错误和无法可靠匹配患者进入人工处理，不做无限重试。

## 当前端点

- `GET /health/live`：进程存活；
- `GET /health/ready`：真实探测 Medplum OAuth/FHIR；未配置或不可达返回 `503`。另报 `erpPlatform`、`clinicErpHttp`、`clinicalWriteStores` 与 `patientConfirmation` 为 `configured|unconfigured`；后几项未配置不阻断临床就绪。ACI-0167：`DATABASE_URL` 齐全时装配 Postgres 病历草稿、处方草稿、本地药品目录与 Lite 库存状态，与 `DEVELOPMENT_CLINICAL_WRITES` 无关。ACI-0168：同一 `DATABASE_URL` 再装配 durable 患者确认回执与确认审计；内存确认门不得作为生产 HTTP 路径。缺数据库仍 `unconfigured`。
- `GET /v1/patients/search`：仅在服务端授权允许后，按当前 tenant/clinic 的姓名、手机号或患者号搜索并返回脱敏候选；
- `POST /v1/patients`：仅在服务端授权允许后执行最小 Patient conditional create；
- `POST /v1/patients/:patientId/confirm`：仅在可信 principal、服务端授权和当前 tenant/clinic Patient scope 均通过后签发五分钟有效的人工确认 receipt，并写最小化确认审计；浏览器本地点击状态不是确认凭据。ACI-0168 在 `DATABASE_URL` 存在时装配 durable `PostgresPatientConfirmationGate`；缺数据库返回 `503 PATIENT_CONFIRMATION_GATE_UNCONFIGURED`。内存门不得作为生产 HTTP 路径。回执不是 Patient 临床事实。
- `POST /v1/encounters`：请求体必须包含 `patientId` 与 `confirmationId`。服务端先校验 receipt 的 tenant/clinic/actor/patient 与单一 Encounter 幂等请求绑定并写绑定审计，再创建 `in-progress` Encounter；不要求 Appointment。缺失、过期、跨范围或重放 receipt 均失败关闭。
- `GET /v1/encounters/:encounterId`：仅在服务端 `ENCOUNTER_READ` 授权允许后，在当前 tenant/clinic 范围内读取 EncounterSummary 接诊摘要；读取必须写入 `ENCOUNTER_SUMMARY_VIEWED` 最小化敏感访问审计，审计未配置或写入失败时返回 `503` fail-closed 且严禁向客户端返回接诊数据；接诊记录不存在或跨诊所范围返回 `404`。
- `GET /v1/encounters/:encounterId/note-draft` 与 `PUT /v1/encounters/:encounterId/note-draft`：仅在服务端授权允许后读取或保存当前范围内的工作层病历草稿；草稿若已被正式确认（`CLINICIAN_CONFIRMED`）或误录作废（`ENTERED_IN_ERROR`），`PUT` 保存直接拒绝并返回 `409 NOTE_ALREADY_CONFIRMED`，严禁通过草稿保存旁路篡改已确认内容；修改必须经由 `/note-corrections` 端点留痕提交。ACI-0167 在 `DATABASE_URL` 存在时装配 durable `PostgresEncounterNoteRepository`，`production_verified` 不再要求 `DEVELOPMENT_CLINICAL_WRITES`。缺数据库返回 `503 CLINICAL_NOTE_WORKFLOW_UNCONFIGURED`。
- `POST /v1/encounters/:encounterId/note-confirm`：仅具备 DOCTOR 角色且具备有效 PHYSICIAN 资格的执业医生显式执行确认；草稿正式状态推进为 `CLINICIAN_CONFIRMED`，生成不可变的 revision 0 原稿快照并向 Medplum FHIR 同步 `DocumentReference`（`status: current, docStatus: final`）；正式病历同步能力未配置时必须在本地状态变更前返回 `503 CLINICAL_FORMAL_NOTE_SYNC_UNCONFIGURED`。全链路审计覆盖（ATTEMPTED -> SUCCEEDED/FAILED），审计写入失败必须 fail-closed（503）。已确认病历重复确认返回 `409 NOTE_ALREADY_CONFIRMED`，误录作废病历确认返回 `409 NOTE_ALREADY_VOIDED`。
- `POST /v1/encounters/:encounterId/note-corrections`：仅具备 DOCTOR 角色且具备有效 PHYSICIAN 资格的执业医生执行补正；强制提交 `reasonCode` 与 `reasonDetail`；原稿与前驱修订链物理不可变，以追加方式分配递增 `revision_no` 并锁定 `predecessor_revision_id`；乐观并发冲突返回 `409 NOTE_VERSION_CONFLICT`；未确认病历补正返回 `409 NOTE_NOT_CONFIRMED`；正式病历同步能力未配置时必须在本地状态变更前返回 `503 CLINICAL_FORMAL_NOTE_SYNC_UNCONFIGURED`。支持 `ENTERED_IN_ERROR` 误录作废状态，将正式状态推进为 `ENTERED_IN_ERROR`，同步 Medplum FHIR `DocumentReference`（`status: entered-in-error, docStatus: entered-in-error`），并永久阻断后续再次补正或确认（返回 `409 NOTE_ALREADY_VOIDED`）。
- `GET /v1/encounters/:encounterId/note-revisions`：按 `revision_no` 升序返回原稿快照（revision 0）与全部补正修订历史，包含结构化更正原因、详情及审计元数据，严禁做任何伪装合并。

病历确认、补正或作废的本地事务已提交而 Medplum 同步失败时，接口返回平台错误；客户端必须使用原 `Idempotency-Key` 重试。仓储重放不得跳过 Medplum 同步：适配器以相同幂等标签重试缺失的创建或更新；若 FHIR 已存在该标签，则返回既有 `DocumentReference`，不得创建重复临床事实或无意义的新版本。只有 Medplum 同步成功后，接口才返回成功并追加 `SUCCEEDED` 结果审计。

- `POST /v1/encounters/:encounterId/ai-drafts`：仅在 `AI_DRAFT_GENERATE`、有效 Doctor + Physician、精确 tenant/clinic/Encounter scope 通过后，接受以 `Synthetic test only:` 开头的合成叙述并生成事实整理候选。本地 development/test 仍可用 `AI_SYNTHETIC_PROVIDER_ENABLED=true` 与环境 `DEEPSEEK_API_KEY`。`production_verified` 预览/运行时则从平台保管的 `LLM_NOTE_DRAFT` 分配解析供应商，不把供应商密钥写入 Integration 环境变量。Provider 不可用、限流、超时、密钥未分配或输出不安全时返回稳定错误，不创建候选且不影响手工草稿。
- `GET /v1/encounters/:encounterId/ai-drafts/pending`：工作层仓储在 `DATABASE_URL` 与病历草稿运行时存在时装配；不再要求合成 Provider 开关。未配置 Provider 时仍可返回空候选，不得把页面加载变成阻断错误。
- `GET /v1/encounters/:encounterId/ai-drafts/:aiDraftId`：仅在 `AI_DRAFT_READ` 通过后，按 tenant/clinic/patient/Encounter 四元范围返回工作层 AI Draft；DTO 始终声明 `draftOnly: true` 和 `formalState: "blocked"`，不返回原始 provider request/response、prompt 或密钥。
- `POST /v1/encounters/:encounterId/ai-drafts/:aiDraftId/review`：仅在 `AI_DRAFT_REVIEW`、版本与幂等键校验通过后，追加医生 `ACCEPTED`、`MODIFIED` 或 `REJECTED` 审核事件。审核不会写 Note Draft、FHIR 或正式病历。
- `POST /v1/encounters/:encounterId/ai-drafts/:aiDraftId/apply-to-note-draft`：仅在 `AI_DRAFT_APPLY_TO_NOTE`、Draft 已接受、版本与幂等键校验通过后，由医生显式提交既有 Note Draft 字段。工作层 Note Draft、`APPLIED_TO_NOTE_DRAFT` Review Event 与 AI Audit 必须在同一 PostgreSQL transaction 内提交；任一写入失败则全部 rollback。若 Draft 已存在 application event，返回 `409 AI_DRAFT_ALREADY_APPLIED`，且不写 Note/Audit。该端点不是正式记录写入，也不存在生成时自动应用路径。
- `GET /v1/encounters/:encounterId/workspace`：仅在服务端授权允许后返回当前患者最小安全头、当前 Encounter、当前患者范围内的历史 Encounter 与工作层草稿状态；读取先写入最小化访问审计。
- `POST /v1/doctor-workspace/visit-headers`：ACI-0303 看板批量读取，提交 `{ encounterIds: string[] }`（1～30 个）并在服务端按可信身份与 tenant/clinic 授权逐项读取。响应只含同范围、患者与 Encounter 身份一致的最小 `patient`/`encounter` 头；越界或不存在项不返回。每个成功读取均须完成访问审计，任一审计失败则整次响应失败且不返回患者数据。此接口只缩减浏览器往返次数，不作为新的患者事实源；旧单项工作台读取保留用于降级回退。
- `GET /v1/drugs`：仅在服务端授权允许后，在当前 tenant/clinic 的 `LOCAL_MVP` 药品目录读模型中搜索药品；按 `name` / `generic_name` / `brand_name` / `search_terms` ILIKE 检索（拼音应写入 `search_terms`，不另加拼音库）。返回来源、更新时间、可选 `clinicalCode`（临床安全编码；空则省略，不得从中文名猜测）和可选临床剂量规格（`doseProfile`）。无剂量规格时省略该字段，不得发明 `UNKNOWN`。不返回库存数量、处方、发药或临床建议。Doctor Web 处方检索把查询原样交给本端点：方向键移动候选、Enter 只选择当前活动项、IME 组字中的 Enter 不选药也不签方；晚到响应不得覆盖更新的查询；空结果不得编造药品。总量建议仅在单次量与发药单位相同且频次为固定每日次数时给出，须医生确认后才写入总量，不得按包装改成整盒，也不得自动填写剂量、频次或疗程。
- `GET /v1/drugs/:drugId`：仅在服务端授权允许后返回当前 tenant/clinic 范围内的药品目录详情，同样可附带只读 `clinicalCode` 与 `doseProfile`；未找到时返回稳定的 `DRUG_NOT_FOUND` 错误。剂量规格不是处方、签方或 Safety Engine 输入。空 `clinicalCode` 在开方绑定时失败关闭。
- `GET /v1/drugs/:drugId/erp-item-mapping`：ACI-0215 只读解析本诊所临床目录药品与 ERP 商品映射。`CLINICAL_DRUG_ERP_MAPPING_READ` 允许同范围 `DOCTOR` / `NURSE` / `CLINIC_ADMIN`。结果为 `UNIQUE` / `NOT_MAPPED` / `INACTIVE` / `AMBIGUOUS`；不得按药名猜测。未配置仓储 `503 DRUG_ERP_MAPPING_UNCONFIGURED`。
- `GET /v1/clinic-admin/drug-erp-mappings`、`PUT /v1/clinic-admin/drug-erp-mappings`、`POST /v1/clinic-admin/drug-erp-mappings/:mappingId/deactivate`：诊所管理员维护映射。`PUT` 必须 `humanConfirmedUniqueMapping: true` 且显式提交目录 UUID 与 ERP 编码；不得带中文名自动匹配。同诊所一对一 ACTIVE。审计失败 `503 DRUG_ERP_MAPPING_AUDIT_FAILED`。写映射不授予签方。平台管理员映射页后置。
- `POST /v1/prescription-safety/evaluate`：仅在 `PRESCRIPTION_SAFETY_EVALUATE`、有效 DOCTOR + PHYSICIAN 与精确 tenant/clinic scope 通过后，用当前诊所第一方版本化规则快照对处方候选做确定性评估。返回 `overallOutcome`（`PASS`/`BLOCKED`/`ABSTAINED`）、各检查族 findings、规则包版本/哈希，并固定 `draftOnly: true`、`formalState: "blocked"`。ACI-0155 生产默认加载已签名 `clinic.p0.core` v1：目录内无冲突可为 `PASS`；禁忌/超量 `BLOCKED`；目录外 `DRUG_NOT_COVERED` → `ABSTAINED`。ACI-0200：儿科、妊娠/哺乳或肝肾功能受损但该药品未写入对应规则时，引擎必须弃答，不得把空规则数组当成已通过；已会签 v1 禁止原地改写，扩充须新 version/hash 并再请本诊所医生会签。空规则包或未覆盖检查族只能弃答，不得视为通过。空过敏状态不得解释为无已知过敏。审计写入失败返回 `503 PRESCRIPTION_SAFETY_AUDIT_FAILED` 且不返回评估结果。该端点不创建处方、不签方、不发药，也不接受调用方提交的规则包。启动时规则包哈希/版本不符则 fail-closed 拒载。
- `GET /v1/encounters/:encounterId/prescription-draft` 与 `PUT /v1/encounters/:encounterId/prescription-draft`：工作层处方草稿；`PUT` 保存永不签方，提交完整 `lines[]`（1～20 行）并整体替换该就诊草稿，不得用单行覆盖其余药品。护士可读写草稿。已签署草稿 `PUT` 返回 `409 PRESCRIPTION_ALREADY_SIGNED`。可选 `expectedVersion` 与当前草稿版本不一致时 `409 PRESCRIPTION_VERSION_CONFLICT`。ACI-0214：每行必须带本诊所 `catalogItemId`、完整用法（剂量、单位、途径、频次、疗程、总量、发药单位）；服务端按目录 `clinicalCode` 盖章药品显示名与中文用法标签，不采信客户端标签，不手填英文内部编码。目录未配置 `503 DRUG_CATALOG_UNCONFIGURED`。不在目录、已停用、无临床安全编码或编码不一致 `409`。缺少用法字段不得保存。ACI-0167 在 `DATABASE_URL` 存在时装配 durable `PostgresPrescriptionDraftRepository`；缺数据库仍 `503 PRESCRIPTION_WORKFLOW_UNCONFIGURED`。不得把内存仓储作为生产 HTTP 处方路径。ACI-0168 在同一 `DATABASE_URL` 下装配 durable 患者确认回执；`FixedDevelopmentPrincipalResolver` 仍只在 `DEVELOPMENT_CLINICAL_WRITES` 接线。`InMemoryPatientConfirmationGate` 不得进入生产 HTTP。Doctor Web 可对同一患者历史 Encounter 只读 `GET` 已签署草稿，复制为当前就诊待审核新行（新 `lineId`，不带旧签名/旧检查）；常用药只填目录身份。`PUT` 可选 `copiedFrom: { encounterId, prescriptionId, version }` 把本患者已签署处方记为当前工作层草稿来源，经 `GET` 的 `provenance.copiedFrom` 回传；`copiedFrom: null` 明确清除来源；省略该字段时保留已存来源。一份工作层草稿只追溯一个来源，不得把多份历史处方混成无法对应的标量来源。来源不是当前就诊、不是 `SIGNED`、或 id/version 不一致时 `409 PRESCRIPTION_COPY_SOURCE_INVALID`。来源按当前 `patient_id` 查找，不得变成第二套正式处方库或诊所共享模板。受控诊所共享模板尚未发布，不得内置治疗套餐或把历史处方当跨患者方案。未保存病历/处方离开接诊须明确确认，且不得写入长期浏览器存储。
- `POST /v1/encounters/:encounterId/prescription-draft/evaluate`：仅 `PRESCRIPTION_SAFETY_EVALUATE`（DOCTOR + PHYSICIAN）对当前草稿绑定 Safety Engine 结果。护士拒绝。ACI-0213：请求体不得携带 `patientContext`；服务端从 Medplum 支持的临床事实与 Patient `birthDate` 生成只读、时间点固定的 evaluation snapshot（签方证据，不是第二套病历）。空过敏史不得解释为 NKA。不完整检查族不得 `PASS`，页面不得显示「核心安全规则已覆盖」。草稿 `contentHash` 与 snapshot `inputHash` 绑定；事实变化后旧评估失效。临床事实读取未配置 `503 CLINICAL_HISTORY_UNCONFIGURED`。审计失败 `503 PRESCRIPTION_SAFETY_AUDIT_FAILED` 且不绑定结果。独立 `POST /v1/prescription-safety/evaluate` 仍是引擎夹具，不能单独用于签方绑定。Doctor Web 处方页按 UI 状态矩阵展示结论（未检查 / 有未保存修改 / 通过 / 阻断 / 弃答或事实缺失 / 服务不可用）；阻断不提供覆盖；过敏等临床缺项在主安全条可见，快照哈希等追踪标识放入详情。页面文案不是授权边界，不改变服务端 outcome、signGate 或审计。
- `POST /v1/encounters/:encounterId/prescription-sign`：仅 `FORMAL_PRESCRIPTION_SIGN`（DOCTOR + PHYSICIAN）显式签方。必须绑定当前 `contentHash` 的安全评估。请求体可选 `expectedVersion`；一旦提供，必须等于当前草稿版本，且该比对发生在同步 Medplum `MedicationRequest` 之前，版本冲突返回 `409 PRESCRIPTION_VERSION_CONFLICT` 且不得写出正式医嘱。医生工作台签署必须提交该字段。若评估已绑定 snapshot hash，签方前须用现场临床事实重算并比对；不一致返回 `409 SAFETY_EVALUATION_MISSING_OR_STALE`。`BLOCKED` 不得签署且不可覆盖。`ABSTAINED` 必须提交 `SAFETY_INCOMPLETE_ACKNOWLEDGED` 与说明。成功后同步 Medplum `MedicationRequest`。审计失败 `503 PRESCRIPTION_AUDIT_FAILED` 且不返回已签方结果。正式同步未配置返回 `503 PRESCRIPTION_FORMAL_SYNC_UNCONFIGURED`。护士/管理员/无医师资格返回 `403 PRESCRIPTION_SIGN_FORBIDDEN`。
- `POST /v1/encounters/:encounterId/prescription-draft/decline`：医生拒绝签署，关闭清单理由码；`OTHER_REQUIRES_TEXT` 必须附说明。
- `GET /v1/encounters/:encounterId/prescription-print` 与 `POST /v1/encounters/:encounterId/prescription-print`：仅已签署正式处方可生成打印件。D-05 冻结清单仍是 `d05-rx-print-v1`；ACI-0214 运行时候选改为 `d05-rx-print-v2`（增加总量、发药单位与中文剂量单位，待本诊所医生确认后才能替换冻结口径）。`POST` 要求 `Idempotency-Key` 并记录打印审计。未签署、AI 草稿、已拒绝或缺少必填字段返回 `409`。管理员/AI 返回 `403 PRESCRIPTION_PRINT_FORBIDDEN`。审计失败 `503 PRESCRIPTION_AUDIT_FAILED` 且不返回 HTML。打印失败不回滚 `MedicationRequest`。当前只输出浏览器/OS 通用打印 HTML，不绑定具体打印机。
- `GET /v1/encounters/:encounterId/dispense-verification` 与 `POST /v1/encounters/:encounterId/dispense-verification`：仅 `DISPENSE_VERIFY`（同范围 `DOCTOR` 或 `NURSE`）可对已签署未取消处方做发药二次核验。医生工作台处方步骤、独立「处方签署」入口只使用草稿/检查/签署/打印；发药步骤、独立发药入口与护士发药复核才挂载核验、批次预览、过账、标签与说明书。页面隐藏不是授权边界。ACI-0215：库存核验必须绑定当时 UNIQUE 映射的 ERP Item，并把 `mappingId` / `mappingVersion` 盖章到核验记录；无映射 / 歧义 / 停用 / 编码不一致 `409`，且不得查询 ERP 库存。ACI-0216：`GET` 在已签署且 UNIQUE 映射后返回与 `/fefo-preview` 相同的只读 FEFO 读模型（推荐批次、效期、可用基础数量、分配数量、排除原因）；护士走本端点而不是 `INVENTORY_STATUS_READ`。`POST` 必须提交与当前完整单批次 FEFO 推荐一致的 `fefoAllocationIdentity`，该 identity 进入 payload hash。ACI-0262：`validUntil` 仍作为提交载荷中的快照 TTL/追溯字段，但不参与稳定分配身份相等比较；`POST` 必须重新读取经验证的 ERP 快照，并严格比对 `sourceVersion`、`asOfDate`、批次 ID/号、库位、效期、分配基础数量、基础单位与换算表版本。只有 `validUntil` 因重读时钟变化不得报 `FEFO_ALLOCATION_MISMATCH`；实时快照失效、读取失败或任一业务身份字段变化仍失败关闭。过期/隔离/召回/不足/换算缺失/快照过期 `409`；ERP 不可用不得编造批次。`POST` 还要求 `Idempotency-Key`、患者/药品复述以及 `secondVerificationAcknowledged: true`。医生成功写入 `SELF_DISPENSE_VERIFIED`，护士写入 `NURSE_DISPENSE_VERIFIED`。单独管理员与 AI 返回 `403 DISPENSE_ACCESS_FORBIDDEN`。未签署/AI 草稿/已拒绝返回 `409`。审计失败 `503 DISPENSE_AUDIT_FAILED` 且不返回核验成功。核验成功固定 `stockPostingStatus: NOT_POSTED`、`stockMutated: false`；核验本身不扣库存。ACI-0166 在 ERP REST、诊所映射与 `DATABASE_URL` 同时齐全时装配 durable `PostgresDispenseVerificationRepository` 与经验证的 ERP 批次 Reader；缺任一项仍返回 `503 DISPENSE_WORKFLOW_UNCONFIGURED` 或 `ERPNEXT_INVENTORY_UNCONFIGURED`。映射仓储未装配 `503 DRUG_ERP_MAPPING_UNCONFIGURED`。不得把内存仓储作为生产 HTTP 发药路径。
- `GET /v1/encounters/:encounterId/stock-postings` 与 `POST /v1/encounters/:encounterId/stock-postings`：仅 `DISPENSE_VERIFY` 可对已核验处方做库存过账。`POST` 要求 `Idempotency-Key` 与 `acknowledged: true`，`operation` 为 `DEDUCT`、`RETURN` 或 `CANCEL_REMAINDER`。`DEDUCT` 需 `postingKind=FULL|PARTIAL`；部分发药、退药与撤销剩余必须带原因码；退药必须 `relatedPostingId`。ACI-0216：过账行必须携带与核验盖章一致的 FEFO allocation identity；过账前重新读取 ERP 快照，`sourceVersion` 或推荐批次变化返回 `409 FEFO_SNAPSHOT_STALE`，须刷新预览，不得用过期分配扣库。同一幂等键协调 ERP 库存事务与 `MedicationDispense`；ERP 未知时先查询，不得盲目二次扣减。ACI-0146 REST writer 将 `DEDUCT`/`RETURN` 映射为 `Material Issue`/`Material Receipt`，只有精确 tenant/clinic identity、payload hash 与 `docstatus=1` 均确认后才返回 `POSTED`；相同 identity 改变 payload 返回 `409 STOCK_POSTING_IDEMPOTENCY_CONFLICT`。超时或无法确认返回 `503 STOCK_POSTING_OUTCOME_UNKNOWN` 且状态为 `PENDING_RECONCILIATION`，后续只读 `queryMovement` 对账。FHIR 失败必须补偿 ERP。负库存 `409 NEGATIVE_STOCK_FORBIDDEN`。未核验 `409 NOT_VERIFIED`。管理员/AI `403`。审计失败 `503`。未配置过账仓储 `503 STOCK_POSTING_UNCONFIGURED`。ACI-0164 在 ERP REST 环境变量齐全时把 `ErpNextRestInventoryWriter` 写入 Integration 组成（默认走 `127.0.0.1:8104` 且 `Host: lab.localhost`）；未配置时保持失败关闭。ACI-0165 在映射与 `DATABASE_URL` 齐全时装配 durable `PostgresStockPostingRepository`。ACI-0166 在同一组成门禁下装配 ERP 批次 Reader 与 durable 发药核验仓储；缺任一项时 HTTP 过账仍 `503 ERPNEXT_INVENTORY_UNCONFIGURED` 或 `DISPENSE_WORKFLOW_UNCONFIGURED`。不得把 `clinic.boonai.cn` 当作 ERP 站点。
- `GET /v1/encounters/:encounterId/dispense-labels` 与 `POST /v1/encounters/:encounterId/dispense-labels`：仅 `DISPENSE_LABEL_PRINT`（同范围 `DOCTOR` 或 `NURSE`）可对已核验且净发数量大于零的处方生成 `d05-dispense-label-v1` 标签。`POST` 要求 `Idempotency-Key`。未签署/未核验/未扣库/全部退药/待对账/过期/隔离/召回或缺字段返回 `409`。管理员/AI `403 DISPENSE_LABEL_FORBIDDEN`。审计失败 `503 DISPENSE_AUDIT_FAILED` 且不返回 HTML。打印失败不回滚库存过账。当前只输出浏览器/OS 通用打印 HTML。合成 ERP 快照不是真实 ERPNext 集成验证。
- `GET /v1/encounters/:encounterId/dispense-leaflets`：仅 `DISPENSE_LEAFLET_READ` 可读取已签署处方药品的许可说明书摘要。结果固定 `isPatientRecord: false`。摘要须带发布机构、版本、适用范围、发布日期、链接或存档、章节/页码与复核人；未许可来源返回结构化弃答，不编造正文。未签署/AI 草稿 `409`。管理员/AI `403`。审计失败 `503` 且不返回说明书。未配置 provider `503 LEAFLET_PROVIDER_UNCONFIGURED`。
- `GET /v1/knowledge/sources`：ACI-0218 诊所范围知识来源清单，仅 `KNOWLEDGE_SOURCE_READ`（同范围 `DOCTOR` 或 `NURSE`）。返回 provenance 元数据（发布机构、文档名称、版本/日期、适用范围、许可、链接或存档、章节/页码、复核人），不返回药典/指南正文，`isPatientRecord` 固定 `false`。空目录 `not-configured`；无现行 PUBLISHED `stale`；缺必填出处 `insufficient`；同域两份现行官方来源 checksum 冲突 `conflict`；仓储未接线 `unavailable`。以上均为 HTTP 200 结构化弃答，不得编造来源。诊所管理员 `403`。本读取不得因审计失败阻断手工病历、开方、收费或发药。不得把 WP-2.3 诊所范围 `ACTIVE` 知识参考批次自动投影进本清单。
- `GET /v1/knowledge/releases` 与 `GET /v1/knowledge/releases/:releaseId`：ACI-0230 / WP-2.3 诊所医生知识审核清单。仅 `KNOWLEDGE_RELEASE_READ`（同范围 `DOCTOR + PHYSICIAN`）。返回批次身份、`STAGED|ACTIVE` 与 `DRAFT|APPROVED|REJECTED`，以及编码/名称身份行；不返回古籍原文、说明书正文或患者对象。`isL4` 固定 `false`。护士、诊所管理员与 AI `403`。`DATABASE_URL` 齐全时装配 Postgres 知识参考仓储；否则 `503`，不得编造批次。本读取不得阻断手工病历或开方。
- `POST /v1/knowledge/releases/:releaseId/review`：仅 `KNOWLEDGE_RELEASE_REVIEW`。请求 `{ decision: APPROVE|REJECT, auditId }`。第三方导入者不得审核自己导入的批次。诊所自撰允许同一医师显式审核。只有 `STAGED + DRAFT` 可审核，成功后仍为 `STAGED`。空批次、跨诊所或状态非法 `409`；无医师资格 `403`。成功审计分别为 `KNOWLEDGE_RELEASE_APPROVED` 与 `KNOWLEDGE_RELEASE_REJECTED`，不得写成同一无结论事件。明确审计插入失败 `503 KNOWLEDGE_REVIEW_AUDIT_FAILED` 且不得改变批次状态。`COMMIT` 回执丢失时不得声称未改变；只读核对 `auditId`/`releaseId` 后返回成功或 `503 KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN`，且不得用同一 `auditId` 补失败事件。Doctor Web 在 `OUTCOME_UNKNOWN` 或写后网络响应丢失时必须展示原 `auditId`、锁住新写入，并提供同范围医师只读核对；确认未见提交或已对账前不得换新 UUID 盲重试。
- `POST /v1/knowledge/releases/:releaseId/publish`：仅 `KNOWLEDGE_RELEASE_PUBLISH`。请求 `{ auditId }`。必须先审核为 `APPROVED`，不得从 `DRAFT` 直接发布。成功将本诊所批次标为 `ACTIVE`（本诊所参考，不是平台公共租户，不是 L4）。同一 `(tenant,clinic,dataset)` 已有 `ACTIVE` 时失败关闭，不自动 supersede。第三方导入者不得发布自己导入的批次。诊所自撰（`INTERNAL` + `FIRST_PARTY_CLINIC_AUTHORED`）允许同一医师在 `APPROVED` 后执行第二次显式发布。明确发布审计失败 `503 KNOWLEDGE_PUBLISH_AUDIT_FAILED` 且不得激活。`COMMIT` 回执丢失时不得声称未激活；只读核对后返回成功或 `503 KNOWLEDGE_PUBLISH_OUTCOME_UNKNOWN`，且不得用同一 `auditId` 补失败事件。Doctor Web 对发布同样保留原操作 ID、阻止新键盲重试，并走只读核对或人工确认未见提交后再操作。
- `POST /v1/knowledge/releases/:releaseId/revoke`：ACI-0242。仅 `KNOWLEDGE_RELEASE_PUBLISH`（同范围 `DOCTOR + PHYSICIAN`）。请求 `{ auditId }`。只有 `ACTIVE + APPROVED` 可撤回为 `REVOKED`；检索与生效说明书随后不得命中。第三方导入者不得撤回自己导入的批次。护士/管理员/AI `403`。成功审计 `KNOWLEDGE_RELEASE_REVOKED`。明确审计失败 `503 KNOWLEDGE_REVOKE_AUDIT_FAILED` 且不得改变状态。`COMMIT` 不明 `503 KNOWLEDGE_REVOKE_OUTCOME_UNKNOWN`，保留原 `auditId`。同一 `auditId` 且同一操作已成功时重放返回既有 `REVOKED` 结果且不得追加审计；同一 `auditId` 绑定不同 release/actor/操作时 `409 KNOWLEDGE_ID_CONFLICT`，不得改状态。许可西药导入必须把经 schema 校验的 `wp21-licensed-import-allowlist.json` 注入 importer；无许可包 `KNOWLEDGE_LICENSE_PACK_REQUIRED`，不得把合成夹具标成 K1 已关闭。
- `GET /v1/knowledge/clinic-formulas/herb-identities`：ACI-0235 只读本诊所 `ACTIVE + APPROVED` 且带非空正式编码的饮片身份，含 `sourceReleaseId` / `sourceRowId` / `sourceVersionLabel`。同码不等价身份分别列出并标记 `ambiguousCode`。仅 `KNOWLEDGE_RELEASE_READ`。不返回药性正文或患者对象。空 `nedl_code` 不得用名称冒充编码。
- `GET /v1/knowledge/clinic-formulas/pending-write`：同范围医师读取本诊所未核实的自有方剂写闸。返回 `pendingWrite`（仅 intent 或 `OUTCOME_UNKNOWN`）、`isOwn` 与 `ownLatestReceipt`。已成功回执只给原 actor 恢复，不得当作其他医师的 pending。只读。不得凭此解锁。
- `GET /v1/knowledge/clinic-formulas/operations/:auditId?releaseId&payloadHash`：同范围、同 actor 按原 `auditId + releaseId + payloadHash` 只读核对操作回执，状态为 `SUCCEEDED`、`OUTCOME_UNKNOWN` 或 `CONFIRMED_ABSENT`。GET 未见、404、超时或异常都不得当作未提交。
- `POST /v1/knowledge/clinic-formulas/operations/:auditId/reconcile`：仅原 actor 按原键把仍为 `OUTCOME_UNKNOWN` 且无批次/成功审计的写入对账为 `CONFIRMED_ABSENT`，并追加 `KNOWLEDGE_CLINIC_FORMULA_RECONCILED`。他人未决 `409 KNOWLEDGE_CLINIC_FORMULA_WRITE_PENDING`。不得用 GET/404 或未审计点击解锁。
- `POST /v1/knowledge/clinic-formulas`：仅 `KNOWLEDGE_CLINIC_FORMULA_AUTHOR`。必须携带与 body `auditId` 一致的 `Idempotency-Key`。请求 `{ releaseId, auditId, formulaCode, formulaName, composition }`，组成含精确饮片来源；`amountG` 与炮制标记可选，缺省时不得回填默认剂量。固定写入 `INTERNAL` / `FIRST_PARTY_CLINIC_AUTHORED` / `source_type=CLINIC` 的 `DRAFT + STAGED` 方剂。仅已配置 `TCM` 或 `INTEGRATED` 诊所可写；西医与未配置 `409 KNOWLEDGE_CLINIC_FORMULA_NOT_ENABLED`。组成必须引用本诊所已发布饮片精确身份，否则 `409 KNOWLEDGE_CLINIC_FORMULA_HERB_NOT_APPROVED`；同码歧义 `409 KNOWLEDGE_AMBIGUOUS_IDENTITY`。操作键为 `auditId + releaseId + payloadHash`（payloadHash 不含 releaseId）；完全相同只读重放原回执；任一字段改绑 `409 KNOWLEDGE_CLINIC_FORMULA_IDEMPOTENCY_CONFLICT` 且不得新写或追加失败审计。未核实写闸存在时换新键 `409 KNOWLEDGE_CLINIC_FORMULA_WRITE_PENDING`。保存事务与饮片审核/发布共用诊所 catalog 锁，并在事务内重查该编码全部 `ACTIVE+APPROVED` 身份。不得携带 functions/indications/古籍原文。不得直接 `ACTIVE` 或创建 MedicationRequest。明确审计失败 `503 KNOWLEDGE_CLINIC_FORMULA_AUDIT_FAILED` 且不保存。`COMMIT` 不明 `503 KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN`，须按原键核对回执，不得换新键。护士/管理员 `403`。
- `POST /v1/knowledge/search`：ACI-0231 / WP-3.1 诊所范围 L0 知识检索。仅 `KNOWLEDGE_RETRIEVAL_READ`（同范围 `DOCTOR + PHYSICIAN`）。请求 `{ query, profileId?, domain? }`。只检索本诊所 `ACTIVE + APPROVED` 发布批次中的 **子行 `review_status=APPROVED`** 身份编码/名称，不得因批次已发布而带出 DRAFT/REJECTED 子行。按 Knowledge Profile 加权，输出 Evidence Pack（域、证据 ID、chunk、文档版本、`sourceKind`、编码/名称片段）。合成、开放或未核验来源映射 `KB-SYNTHETIC-TEST`，不得显示为「药品说明书/药典标准」或占用官方权重。`isL4` / `isL4Candidate` 固定 `false`，`assistanceOnly` 固定 `true`。无现行发布 `empty`；无命中或向量弱相似 `insufficient`；均为 HTTP 200 结构化弃答，不得编造出处。护士、诊所管理员与 AI `403`。仓储未接线 `503`，不得阻断手工病历或开方。缺少 embedding 提供方、提供方失败、或查询命中患者/证件/手机号门控时仅关键词检索并标明 `KEYWORD_ONLY`，不得把该查询送入向量适配器。本读取不得因审计失败阻断接诊。不得把结果投影为用药候选或替换医生工作台硬编码「推荐用药」。
- `POST /v1/knowledge/retrieval/index`：仅 `KNOWLEDGE_RETRIEVAL_INDEX`。对现行发布身份行生成合成或适配器 embedding，写入诊所范围 `knowledge_retrieval_chunk`。没有 embedding 提供方时 `503 KNOWLEDGE_EMBEDDING_UNAVAILABLE`，关键词检索仍可用。不是 L4，不是患者向量库。
- `POST /v1/encounters/:encounterId/medication-candidates`：ACI-0232 / WP-3.2 L4 软件切片；ACI-0233 / WP-3.3 医生工作台用该接口替换硬编码推荐卡片。仅 `MEDICATION_CANDIDATE_REQUEST`（同范围 `DOCTOR + PHYSICIAN`）。无请求体。只用当前 Encounter 的 confirmed+active Condition 与服务端 `SafetyFactSnapshot`；检索本诊所 `ACTIVE+APPROVED` 知识身份为 Evidence Pack；默认合成确定性提出器最多 4 条药名/方名。每条先跑西药 `evaluatePrescriptionSafety`（`clinic.p0.core` v1）或中药 `evaluateTcmPrescriptionSafety`（未会签 `clinic.p0.tcm-core`）。中药引擎 `PASS` 时 L4 `l4SafetyPassed` 仍为 false。默认路由必须按本诊所 `ACTIVE+APPROVED` 精确 `releaseId + formulaCode` 绑定已发布方剂组成后再展开；缺组成、非法/缺失 `amountG`、未知或未覆盖炮制、撤回或版本不匹配弃答（`TCM_FORMULA_COMPOSITION_UNEXPANDED` / `TCM_AMOUNT_NOT_ESTABLISHED` / `TCM_PROCESSING_NOT_ESTABLISHED` / `TCM_FORMULA_RELEASE_NOT_CURRENT` / `TCM_FORMULA_VERSION_MISMATCH`），不得填默认 `9g`，不得把任意非空炮制字符串当成检查通过。中西药并用按「FHIR 活动在用药 ∪ 本 Encounter 处方草稿行 ∪ 该条候选展开后的成分」逐条识别；提案菜单同时有西药与中药备选不当同服，不得整次清空。未会签 `clinic.p0.cross-check`（空 pairwise、`NOT_COVERED`、`signed=false`、`productionPinned=false`）或缺覆盖/无法展开/未知编码时该条 HTTP 200 结构化弃答 `CROSS_FORMULARY_UNAVAILABLE` / `CROSS_FORMULARY_INGREDIENT_UNEXPANDED`，不得 `l4SafetyPassed: true`。不编造中西药相互作用表。无合格诊断 `NO_CONFIRMED_DIAGNOSIS`。知识失败显式降级且不得阻断手工开方。`draftOnly=true`、`formalState=blocked`、`assistanceOnly=true`。生成审计失败 `503 L4_MEDICATION_CANDIDATE_AUDIT_FAILED`。护士/管理员/AI `403`。库存与价格不得进入本接口。UI 不得把候选标为已通过。ACI-0241：`DATABASE_URL` 存在时 Postgres 持久化候选 run 与生成审计；缺库 `503 L4_MEDICATION_CANDIDATE_AUDIT_UNCONFIGURED` / `L4_MEDICATION_CANDIDATE_RUN_UNCONFIGURED`，不得静默内存仓储。合成提出器仍不是临床已验证。 ACI-0244：中药包会签仍为诊所医生人类门禁，软件不得钉扎生产。ACI-0245：assemble 前读取本 Encounter 草稿与已确认在用药编码，逐条成分级混合检查。
- `POST /v1/encounters/:encounterId/medication-candidates/:candidateId/apply`：同一权限。将非 `BLOCKED` 候选写入既有 `prescription-draft`（`sourceType=AI_GENERATED`）。`BLOCKED` 返回 `409 MEDICATION_CANDIDATE_BLOCKED`。不创建 MedicationRequest、不签方。要求 `Idempotency-Key` 与 JSON `{ expectedVersion }`（无草稿为 0）。目录未绑定 `409`。同键同载荷重放首次终态；同键异载荷 `409 MEDICATION_CANDIDATE_APPLY_IDEMPOTENCY_CONFLICT`；`COMMIT` 回执不明 `503 MEDICATION_CANDIDATE_APPLY_OUTCOME_UNKNOWN`，保留原键。草稿 `UPDATE` 带 `version = expectedVersion` CAS；冲突 `409 PRESCRIPTION_VERSION_CONFLICT`。点选、草稿与 apply 审计同一事务；审计失败不得普通成功。Doctor Web 对 apply 与手工 `PUT .../prescription-draft` 共用同一 Encounter 写门禁：请求发送前同步占用；仅合同证明的写前 400/401/403/404/409 代码（如 `MEDICATION_CANDIDATE_BLOCKED` / `CATALOG_UNBOUND` / `ACCESS_FORBIDDEN`）可清锁；5xx、429、模糊 409（含版本冲突）、无效/缺失错误体、传输/解析异常与 `*_OUTCOME_UNKNOWN` 保留原操作键，不得换键重发。成功须运行时校验 `data` 为对象、`signed===false`、`draftOnly===true`、`formalState==="blocked"` 且含处方身份/版本；`200 {data:null}` 或 `signed:true` 不算成功。未知结果展示纸质连续性与 `LIVE/RECOVERY BLOCKED`，只读 `GET /v1/encounters/:encounterId/medication-candidate-apply-operations/:idempotencyKey` 按 actor 对账，不得凭草稿 GET 或主观勾选解锁。缺库不得静默内存。跨标签互斥仍靠写门禁与版本 CAS，不是生产级自动恢复。
- `GET /v1/encounters/:encounterId/medication-candidate-apply-operations/:idempotencyKey`：同一 `MEDICATION_CANDIDATE_REQUEST` 权限。仅返回当前 actor 在本 tenant/clinic 下该键的 apply 回执（`SUCCEEDED` / `OUTCOME_UNKNOWN`）与当时草稿快照引用。护士/管理员/跨租户/其他医师 `403` 或 `404`。不得用该读取解除写门禁。
- ACI-0243 E1 综合合成临床闭环：用明确标识的 `SYNTHETIC_TEST_ONLY` 已审核知识验证显式 `POST .../medication-candidates` → Evidence Pack → apply 只写 `prescription_draft`。正式 `MedicationRequest` 只能由随后的医生 `POST .../prescription-sign` 创建。apply 不得调用收费、发药或扣库存。无 `safetyRulePackProvider` 时 HTTP 200 `SAFETY_ENGINE_UNAVAILABLE`，不得默认 `PASS`。跨租户/跨诊所 generate/apply `403 MEDICATION_CANDIDATE_ACCESS_FORBIDDEN`。库存 Reader 与价格字段不得进入候选路由。知识不可用时手工 `PUT .../prescription-draft` 仍可显式签方。合成知识不得冒充 K1；K1 发布清单仍 `BLOCKED`。浏览器 E2E `NOT_TESTED`。不是 `PRODUCTION-READY`。
- ACI-0244 T1 中药会签与完整方剂建模：默认 `POST .../medication-candidates` 按本诊所 `ACTIVE+APPROVED` 精确 `releaseId + formulaCode` 绑定已发布方剂组成后再展开，不得由提出器编造剂量。`amountG` 必须是大于 0 的正十进制克数，非法或历史脏值结构化 `TCM_AMOUNT_NOT_ESTABLISHED`，不得默认 `9g`、不得变成 500/`KNOWLEDGE_UNAVAILABLE`。炮制仅接受受控身份 `RAW`/`PREPARED` 并进入未会签中药引擎 `TCM_PROCESSING` 族；未知、未覆盖、来源版本不一致或字段缺失弃答，不得把非空字符串当成炮制检查通过。撤回/跨诊所/版本不匹配弃答。`clinic.p0.tcm-core` 仍未会签、`productionPinned=false`；中药引擎 `PASS` 仍不得变成 L4 `l4SafetyPassed`。无诊所医生会签记录时会签门 `BLOCKED`。不改写 `clinic.p0.core` v1；跨药种仍 `CROSS_FORMULARY_UNAVAILABLE`。apply 仍只写草稿。浏览器 E2E `NOT_TESTED`。真库路径未因 composition JSON 加法而另跑，记 `NOT_TESTED`。不是 `PRODUCTION-READY`。
- ACI-0245 X1 跨药种成分级混合检查：默认 `POST .../medication-candidates` 在 assemble 前必须接线 `findDraft`；缺失仓储、读取抛错或草稿跨患者/跨 Encounter 失败关闭为 `CROSS_FORMULARY_INGREDIENT_UNEXPANDED`，只有可信读取到 `undefined/null` 才表示无草稿。活动 `MedicationRequest` 与草稿行编码只按已发布精确身份分类：西药码 → WESTERN，饮片码 → TCM；中成药/方剂必须可展开，否则 `CROSS_FORMULARY_INGREDIENT_UNEXPANDED`。未识别、空白、外院、跨系统同码、未发布/已撤回编码不得反推为西药。每条候选用「在用药 ∪ 本 Encounter 草稿行 ∪ 该候选展开成分」判断混合；备选候选不当同服。`inputHash` 绑定候选 `knowledgeDrugType`、知识发布/版本/哈希、`clinic.p0.cross-check` 包身份与 `cross-formulary-mix-v1` 引擎版本。未会签并行包空 pairwise 且覆盖为 `NOT_COVERED`，加载器拒绝 `COVERED` + 空 pairwise，软件不能 `productionPinned`。INTEGRATED 预设可列出 `{ packId: clinic.p0.cross-check, signed: false, productionPinned: false }`，这是 X1 软件切片、覆盖 ADR-036「不得写入预设」中的未授权/钉扎前提，不是会签；signed/pinned 仍拒绝。WESTERN/TCM 预设不钉扎该包。不编造相互作用表。不改写 `clinic.p0.core` v1。apply 仍只写草稿。`l4SafetyPassed` 仍为 false。浏览器 E2E 与无 schema 变更的真库 `NOT_TESTED`。不是 `PRODUCTION-READY`。
- `GET /v1/drugs/:drugId/inventory-status`：仅在服务端 `INVENTORY_STATUS_READ` 授权允许且药品仍在当前 tenant/clinic 目录范围内时，返回 Lite 库存状态摘要（`IN_STOCK`、`OUT_OF_STOCK`、`NOT_TRACKED` 或 `UNAVAILABLE`）、状态来源、源数据更新时间与有效期；不返回数量、库存流水、批次、效期、库位、采购、处方或发药信息。未配置 Reader 返回稳定的 `INVENTORY_STATUS_UNCONFIGURED`；来源不可确认或状态过期时以 `UNAVAILABLE` 显式降级，不将其解释为缺货。
- `GET /v1/inventory/erp-items/:erpItemCode/fefo-preview`：在 `INVENTORY_STATUS_READ`、可信 principal 和精确 tenant/clinic scope 通过后，读取经验证的 ERPNext/Marley 批次快照并返回只读 FEFO 分配预览。`requestedQuantity` 为正十进制字符串，`requestedUnit` 由 Item 级版本化表直接换算到基础库存单位，`unitRole` 只允许 `PURCHASE` 或 `DISPENSE`。诊所时区、Reader、有效快照或唯一换算缺失时失败关闭；不预留、不扣库存、不发药。ACI-0166 在诊所 ERP HTTP 组成齐全时装配 `ErpNextRestInventoryReader`（经 `ValidatedErpNextInventoryReader` 校验 scope/schema）；请求 tenant/clinic 必须命中映射，否则不读取 ERP。合成测试不是第三方集成验证。
- `GET /v1/billing/service-items`、`POST /v1/billing/charges`、`GET /v1/billing/charges/:chargeId`、`POST /v1/billing/charges/:chargeId/post`、`POST /v1/billing/charges/:chargeId/payments`、`POST /v1/billing/charges/:chargeId/refunds`、`POST /v1/billing/charges/:chargeId/void`、`GET /v1/billing/daily-summary`：ACI-0129/ACI-0130 在服务端 Billing action 与 tenant/clinic scope 通过后，从 ERP Item Price 快照创建收费单、显式过账，登记现金或外部已确认付款/退款，并按营业日聚合日结。创建请求不得携带单价。缺价、停用、币种不一致或无法精确到最小货币单位返回 `409 PRICE_SOURCE_NOT_ESTABLISHED` / `BILLING_LINE_AMOUNT_NOT_EXACT`。草稿收款 `409 BILLING_DRAFT_CANNOT_PAY`；超收 `409 BILLING_OVERPAY_FORBIDDEN`。仍有净收款时作废 `409 BILLING_VOID_REQUIRES_FULL_REFUND`；超退 `409 BILLING_REFUND_EXCEEDS_PAID`。日结差异只显示，`varianceAdjusted` 恒为 false。AI `403`。护士可退款，不能作废或读取日结。写侧与收费单/日结读取要求审计，失败 `503 BILLING_AUDIT_FAILED` 且不返回成功结果。未配置 Provider 仍返回 `503 BILLING_PROVIDER_UNCONFIGURED`。写侧要求 `Idempotency-Key`。合成价目不是真实 ERP 集成验证，也不是第二套账。ACI-0147 REST writer 将已快照的收费行映射为 ERPNext `Sales Invoice`，将现金收款映射为已分配的 `Payment Entry`；只有精确 tenant/clinic identity、payload hash 与 `docstatus=1` 均确认后才返回 `POSTED`。相同 identity 改变 payload 返回 `IDEMPOTENCY_CONFLICT`；超收返回 `OVERPAY_FORBIDDEN`；超时或无法确认返回 `UNKNOWN`，后续只读 `queryInvoice` / `queryPayment` 对账。金额只使用整数最小货币单位与十进制字符串。ACI-0148 将现金退款映射为 `Payment Entry`（`payment_type=Pay`），操作散列 kind 为 `PAYMENT_REFUND`；超退返回 `OVER_REFUND_FORBIDDEN`。净已收为零时对原发票 identity 执行 `cancel`，确认 `docstatus=2` 后才报告作废 `POSTED`；仍有净收款返回 `VOID_REQUIRES_FULL_REFUND`。超时返回 `UNKNOWN`，后续只读 `queryRefund` 或重放 `voidInvoice` 对账。ACI-0149 增加只读 `queryDailyClose`：按 tenant/clinic 与发票 `posting_date` 聚合已过账收费、净已收、欠款、退款、按支付方式汇总和差异；`varianceAdjusted` 恒为 false，不写 GL、不锁账。超时或无法精确解析金额返回 `UNKNOWN`。ACI-0164 在 ERP REST 环境变量齐全时把 `ErpNextRestBillingWriter` 写入 Integration 组成（同样走 loopback + `Host: lab.localhost`）。ACI-0165 在 ERP REST、诊所→ERP 映射、`DATABASE_URL` 同时齐全时装配 HTTP `DurableErpBillingProvider`、Postgres 收费视图/审计与 durable `StockPostingRepository`；请求 tenant/clinic 必须命中映射，否则 `403 CLINIC_ERP_MAPPING_SCOPE_MISMATCH`。现金才写 ERP 收款/退款；外部已确认付款 `409 BILLING_ERP_CASH_ONLY`。ERP 过账结果 `UNKNOWN` 时不把收费单标为成功。缺映射或数据库时收费路由继续 `503 BILLING_PROVIDER_UNCONFIGURED`。不实现日结自动调账。不得把 `clinic.boonai.cn` 当作 ERP 站点。
- ACI-0293 返修边界：正式 ERP 支出凭证与双口径日结尚无可验证实现，`DurableErpBillingProvider` 的支出创建、查询、作废和日结返回 `503 BILLING_EXPENSE_LEDGER_UNAVAILABLE`。写操作已执行而终态审计失败时返回 `503 BILLING_WRITE_OUTCOME_UNKNOWN`；该响应不证明回滚，调用者必须保留原 `Idempotency-Key`，只读核对，不得换新键盲重试。持久未决锁与恢复接口尚待实现，因此当前接口不得作为完整财务闭环放行。
- `GET /v1/encounters/:encounterId/billing-status`：ACI-0175 在 `BILLING_CHARGE_READ`、tenant/clinic scope 与读取审计通过后，仅聚合 Integration 已持久化且按 tenant/clinic 隔离的当前 Encounter 收费事务记录，返回 `NOT_STARTED`、`DRAFT`、`PAYMENT_DUE`、`PAID` 或 `VOIDED` 及单据数量；不返回金额、收费行或 Patient/临床正文。ACI-0253 明确该只读聚合不调用 ERP，也不要求当前诊所先匹配 ERP 写入映射；这不授予创建、过账、付款、退款或其它 ERP 动作，所有经营写入仍须通过精确诊所映射。Doctor Web 创建收费单时带入当前 Encounter ID，使刷新后仍可恢复任务行状态。Provider 未配置、读取或审计失败时不得把状态解释为已收费；收费状态也不得自动触发付款、发药、库存过账或结束 Encounter。
- ACI-0187 收款/退款恢复约束：ERP `sourceEventId` 与 `idempotencyKey` 由 tenant、clinic、收费单和调用方业务幂等键稳定派生。timeout-after-success、断线重试或同 key 并发不得生成新的 Payment Entry 身份；只有 ERP 精确查询确认后才可把本地经营视图收敛为成功。
- ACI-0180 ERP credential contract：库存 Reader/Writer 只使用 inventory credential pair；价目 Reader 与 Billing Writer 只使用 billing credential pair。四个分离变量必须同时存在；分离模式与 legacy 共享 credential pair 混用时 Integration 启动失败。该分离不改变 tenant/clinic mapping、幂等、审计或 ERPNext 数据归属。
- `GET /v1/encounters/:encounterId/clinical-history`：ACI-0176 复用 ACI-0116 的 `CLINICAL_HISTORY_READ`、精确 tenant/clinic/patient/Encounter scope 与读审计，只在 confirmed + active Condition DTO 中保留可选的 `encounterId`。Doctor Web 仅当该值等于当前 Encounter 时显示“已记录本接诊确认诊断”；历史或未绑定 Condition、空集合、部分数据、读取失败均不得提升为本接诊已确认或“无疾病”。ACI-0179 增加的正式写端点不改变本读取投影的失败关闭边界。
- `POST /v1/encounters/:encounterId/conditions`：ACI-0179 正式诊断确认。要求 `Idempotency-Key`、同范围 `DOCTOR + PHYSICIAN`、active membership、服务端绑定的 PractitionerRole 与当前 Encounter/Patient。请求只接受结构化 `coding` 与可选说明；状态固定为 `active + confirmed`，拒绝 provisional、differential、inactive 或调用方覆盖状态。Medplum conditional create 后必须验证返回 Condition 的 scope、Patient、Encounter、asserter、幂等 tag、状态及全部 coding；任何 mismatch 返回 `502 CLINICAL_PLATFORM_INVALID_RESPONSE`。durable intent/outcome/reconciliation 的 `resourceType` 必须为 `Condition`，timeout-after-success 只按相同散列幂等引用及精确 Encounter 恢复。
- `GET /v1/ops/today-board`：ACI-0131 在服务端 `TODAY_BOARD_READ` 与 tenant/clinic scope 通过后，返回当日工作视图投影。聚合待接诊、待签病历、待签方、待收费、待发药与异常引用；`sourceOfTruth` 固定 `PROJECTION_NOT_SYSTEM_OF_RECORD`。响应只含 encounter/patient/source 最小引用与可选异常码，不含病历正文、处方行、金额、库存数量或患者姓名。关闭项不进入今日板。ACI-0259 将仍为 `OPEN` 且营业日不晚于看板日的接诊进度任务（`WAITING_INTAKE`、`NOTE_UNSIGNED`、`RX_UNSIGNED`、`CHARGE_PENDING`、`DISPENSE_PENDING`）结转到今日板，使跨日未完成接诊可从今日板恢复；`FOLLOW_UP` 与 `EXCEPTION` 仍只展示看板当日，未来营业日不进入。医生、护士与管理员可读取；AI `403 TODAY_BOARD_ACCESS_FORBIDDEN`。审计失败 `503 TODAY_BOARD_AUDIT_FAILED` 且不返回待办。未配置 Provider 返回 `503 TODAY_BOARD_UNCONFIGURED`。ACI-0170 在 `DATABASE_URL` 存在时装配 Postgres 投影与读审计；无数据库时仍失败关闭。ACI-0183 在 `FOLLOW_UP_MODULE_ENABLED` 时于读取时叠加当日到期且 `requested` 的 FHIR Task 为 `FOLLOW_UP` 桶；契约版本 `aci0183-today-board-v2`。叠加失败、模块关闭或网关缺失时跳过随访桶，不得拖垮整板或阻断接诊。随访仍以 Medplum Task 为事实源，不得写入 `ops_today_task_projection`。合成投影不是真实 Medplum/ERP 集成验证，也不是第二临床或经营事实源。
- `GET /v1/ops/inventory-reminders`：ACI-0184 在服务端 `INVENTORY_REMINDER_READ` 与 tenant/clinic scope 通过后，返回只读效期提醒。种类限于近效期（诊所日 `Asia/Shanghai` 起 30 个日历日，运营默认）、过期在库与隔离；响应只含 item/batch/expiry 标识，不含数量。ERPNext 仍是库存事实源。`INVENTORY_REMINDER_ERP_ITEM_CODES` 为空时 `catalogStatus=UNCONFIGURED_ITEM_LIST` 且列表为空；Reader 未装配 `503 INVENTORY_REMINDERS_UNCONFIGURED`。单项 ERP 读取失败跳过该编码。医生、护士与管理员可读取；AI `403 INVENTORY_REMINDER_ACCESS_FORBIDDEN`。审计失败 `503 INVENTORY_REMINDERS_AUDIT_FAILED` 且不返回提醒。本接口不得影响 Safety Engine、签方或发药。合成 Reader 不是真实 ERP 集成验证。
- `GET /v1/ops/device-map` 与 `PUT /v1/ops/device-map`：ACI-0132 登记诊所逻辑设备角色到许可通道。只允许 `BROWSER_OS_PRINT` 与 `HID_KEYBOARD_WEDGE`；厂商 SDK 返回 `409 DEVICE_CHANNEL_NOT_LICENSED`。`inventoryStrategy` 固定 `DEVICE_AGNOSTIC`，`d06bClosed` 固定 `false`。医生、护士与管理员可读；仅管理员可写。AI `403`。`PUT` 要求 `Idempotency-Key`。审计失败 `503 CLINIC_OPS_AUDIT_FAILED`。未配置 `503 DEVICE_MAP_UNCONFIGURED`。本切片不关闭 D-06B，也不是打印机/扫码枪 E2E。
- `GET /v1/ops/print-jobs`、`POST /v1/ops/print-jobs` 与 `POST /v1/ops/print-jobs/:jobId/retry`：记录打印尝试并针对同一 `sourceId` 重试。`mutatesSource` 恒为 `false`，不得改写已签处方、库存或收费。医生与护士可操作；管理员与 AI `403`。写侧要求 `Idempotency-Key`。角色未映射 `409 DEVICE_ROLE_UNMAPPED`。
- `POST /v1/ops/barcode-scans`：HID 键盘仿真查找药品/批次候选。`autoDispense` 与 `autoCharge` 恒为 `false`。未识别可重试。医生与护士可操作；管理员与 AI `403`。审计不记录条码原文或药品名。
- `POST /v1/billing/opening-receivables`：按 `sourceSystem` + `sourceId` 幂等导入期初应收，创建 `POSTED` + `UNPAID` 经营视图，`origin=OPENING_RECEIVABLE`，`priceSource=OPENING_RECEIVABLE_IMPORT`。普通就诊收费仍走 `POST /v1/billing/charges` 且必须来自 ERP Item Price。医生与管理员可导入；护士与 AI `403`。要求 `Idempotency-Key`。审计失败 `503` 且不返回成功结果。不是第二套账。
- `GET /v1/clinic-admin/profile`：仅在 `CLINIC_PROFILE_READ`、有效 `CLINIC_ADMIN` 岗位、有效成员关系和精确 tenant/clinic scope 同时满足后，返回只读 ClinicProfile 状态；03A 的默认读取器返回 `not-configured`，不创建或伪造资料。
- `GET /v1/clinic/medical-profile`：ACI-0234 / WP-4.1。`CLINIC_MEDICAL_PROFILE_READ`（同范围 `DOCTOR`、`NURSE`、`CLINIC_ADMIN`）。未配置返回 `configured=false`、既有 ICD-10 诊断系统与「医学类型未配置」横幅，不猜测中医病证。已配置返回由 `medicine_type` 派生的 `rx_modes` / 知识域 / 规则包绑定 / 知识权重 ID / 诊断系统；`clinic.p0.tcm-core` 固定 `signed=false`；INTEGRATED 可列出未会签未钉扎 `clinic.p0.cross-check`（X1 软件切片，覆盖 ADR-036 未授权钉扎前提，不是会签）；WESTERN/TCM 不列出该包，signed/pinned 仍拒绝。读取不因审计失败阻断接诊。读取失败不得在 UI 上假称该诊所为西医 ICD-10。
- `GET/PUT /v1/platform-admin/tenants/:tenantId/clinics/:clinicId/medical-profile`：仅 `CLINIC_MEDICAL_PROFILE_MANAGE`（`PLATFORM_ADMIN`）。`PUT` 只接受 `{ medicineType, expectedVersion }` 与 `Idempotency-Key`。派生字段不可由客户端发明。目标诊所必须已在平台目录。已知事务内审计失败 `503 CLINIC_MEDICAL_PROFILE_AUDIT_FAILED` 且不保存。`COMMIT` 回执不明 `503 CLINIC_MEDICAL_PROFILE_OUTCOME_UNKNOWN`，不得宣称未保存，须用原键核对。诊所级写意图覆盖不同操作键与管理员；新键 `409 CLINIC_MEDICAL_PROFILE_WRITE_PENDING`。平台 GET 返回 `pendingWrite`（含原操作键），普通 GET 不解闸。历史成功回执可重放但同时返回 `currentProfile` 与 `historical=true`，不得当作当前配置。诊所员工 `403`。UI 隐藏不是授权。
- `GET /v1/platform-admin/tenants/:tenantId/clinics/:clinicId/medical-profile/operations/:idempotencyKey`：只读核对原操作键回执（tenant/clinic/key + payload hash）。同键同载荷精确重放；同键异载荷 `409 CLINIC_MEDICAL_PROFILE_IDEMPOTENCY_CONFLICT`。后续版本不会擦除旧键回执。成功回执附带 `currentProfile` 与 `historical=true`，不是当前配置。
- `POST /v1/encounters/:encounterId/conditions`：在 ACI-0179 基础上，服务端按诊所医学类型允许清单核验 `coding.system`，并按受控现行目录核验 `system + code`。未启用系统 `409 DIAGNOSIS_SYSTEM_NOT_ENABLED`。合成码/`SYN-*` `409 DIAGNOSIS_CODE_NOT_IN_CATALOG`。GB/T 正式目录未导入 `409 DIAGNOSIS_CATALOG_UNAVAILABLE`，不得把合成夹具写成 Condition。未配置诊所仍只允许受控 ICD-10 现行编码。
- `GET /v1/clinic-admin/staff`：仅在 `CLINIC_STAFF_ROSTER_READ`、有效 `CLINIC_ADMIN` 岗位、有效成员关系和精确 tenant/clinic scope 同时满足后，返回 StaffRosterView；它只聚合既有 ClinicMembership、RoleAssignment 与 QualificationProjection。缺少可信 Reader 时返回 `503 STAFF_ROSTER_READER_UNCONFIGURED`，不以空名单掩盖来源不可用。
- `GET /v1/clinic-admin/capability-scope`：仅在 `CLINIC_WORKSPACE_CAPABILITY_SCOPE_READ`、有效 `CLINIC_ADMIN` 岗位、有效成员关系和精确 tenant/clinic scope 同时满足后，返回固定 UI 范围；03A 默认返回 `implicit-default` 和全部隐藏。该范围不参与 AuthorizationService、临床资格、AI 安全、审计或人工确认决策，且没有写入端点。

- `GET /v1/workspaces/platform-admin`、`GET /v1/workspaces/clinic-admin`、`GET /v1/workspaces/doctor`、`GET /v1/workspaces/nurse`：ACI-0109 返回四类内部工作台受保护空骨架。响应固定 `status=PROTECTED_SHELL`、`businessPagesReady=false`、`containsPatientData=false`、`sourceOfTruth=NOT_SYSTEM_OF_RECORD`，并列出该工作台禁止动作。骨架不是病历、经营或身份事实源，也不创建前端 `/doctor`、`/nurse` 页面。身份只来自服务端 `principalResolver`；`x-role` 或调用方自报角色不能提权。缺身份或授权配置返回 `503 WORKSPACE_IDENTITY_UNCONFIGURED` / `WORKSPACE_AUTHORIZATION_UNCONFIGURED`。跨租户/跨诊所、非对应角色、未激活岗位或成员关系、无医师资格进入医生骨架、AI 空角色均返回 `403 WORKSPACE_ACCESS_FORBIDDEN`。平台系统管理员不得进入医生/护士/诊所管理员骨架，也不得借此读取临床内容或自授医师资格。员工邀请枚举仍为 `DOCTOR|NURSE|CLINIC_ADMIN`，不得通过邀请创建 `PLATFORM_ADMIN`。既有 `GET /v1/encounters/:encounterId/workspace` 临床工作台读取保持不变，本切片不改写。
- `POST /v1/staff-identity/sessions` 与 `GET /v1/staff-identity/sessions/current`：ACI-0156 在既有员工会话上增加服务器推导的 `workspaceRole`（`DOCTOR` / `NURSE` / `CLINIC_ADMIN` / `PLATFORM_ADMIN` 或 `null`）。取值只来自当前 tenant/clinic 的有效角色分配，优先级为医生 > 护士 > 诊所管理员 > 平台管理员，使 SOLO 医生仍进入医生外壳并使用顶栏视角。`STAFF_SESSION_CREATE` / `STAFF_SESSION_SELF_REVOKE` 允许精确范围内的平台管理员建立和撤销自己的会话，以便进入平台工作台；该授权不授予患者、病历、处方、收费或代管他人会话权限。前端不得在缺失或无法识别时默认医生工作台，也不得用本地 Role Switcher 覆盖正式会话角色。该字段不是权限证明，服务端授权仍 fail-closed。ACI-0212 在 `POST` 成功时额外设置 `HttpOnly; Path=/; SameSite=Lax` 的 `clinic_staff_session` 恢复 cookie（仅存不透明令牌哈希对照，响应不回显 token）。`GET current` 可凭该 cookie 恢复会话；过期、撤销或 MFA 缺口失败关闭。响应增加 `tenantId`/`clinicId`。ACI-0217 在身份域已有审阅过的 `displayName` 时额外返回 `operatorDisplayName`；缺失时省略该字段，前端显示「姓名未建立」加角色，不得用诊所内部标识或硬编码「陈医生」顶替。硬刷新不得把 access token、refresh token、病历或患者对象写入 `localStorage`。
- `GET /v1/display-preferences` 与 `PUT /v1/display-preferences`：ACI-0110 仅读写当前可信 principal 在精确 tenant/clinic 范围内的非临床界面字体档位。只允许 `standard`（16px / 1）、`large`（19px / 1.1875）、`extra-large`（22px / 1.375）。`principalId` 由服务端身份导出，调用方不得自报。医生、护士与管理员可读写本人偏好；AI 与跨诊所 `403 DISPLAY_PREFERENCES_FORBIDDEN`。`PUT` 要求 `Idempotency-Key` 与 `expectedVersion`；默认未存储时返回 `source=default` 且 `version=0`。同键同载荷重放保持幂等；同键不同档位 `409 DISPLAY_PREFERENCE_IDEMPOTENCY_CONFLICT`；版本冲突 `409 DISPLAY_PREFERENCE_VERSION_CONFLICT`。更新审计失败 `503 DISPLAY_PREFERENCE_AUDIT_FAILED` 且不保存。未配置仓储 `503 DISPLAY_PREFERENCES_UNCONFIGURED`。响应不含患者数据。打印模板不得继承界面 `--font-scale`。ACI-0111 登录页未登录时只把 `font-scale` 档位写入浏览器本地存储（键 `ai-clinic.display.font-scale`），不得写入令牌、患者数据或特权凭据；登录后以本 API 为同一 principal 的权威来源，同步失败时保留本机档位并显式降级，不阻断登录或患者搜索。ACI-0157 把三档控件提至工作台顶栏显著常驻位置（高对比度、`--clinic-touch-min` 点击靶区），并支持 `Ctrl+Alt++` / `Ctrl+Alt+-`；Doctor Web 排版随 `--font-scale` 相对缩放，22px 下接诊卡片、药品拼音下拉与处方明细不得用 ellipsis 截断正文。

Patient 路由要求 `x-tenant-id`、`x-clinic-id`；Patient 建档、人工确认与 Encounter 创建三个写入路由还要求 `Idempotency-Key`。这些 scope header 目前只服务本地开发路由，**不是身份认证**；接入真实用户前必须由认证网关从受信任会话派生，不能信任浏览器自报值。

当前端点仍是开发契约，Medplum 运行时验证和认证网关完成前不得公开到生产网络。受保护临床端点仅接受由服务端可信 principal 导出的决策：当前最小策略要求目标资源范围内的有效 `CLINICIAN` 角色分配、有效诊所成员关系和有效临床资格同时存在。`x-tenant-id`、`x-clinic-id`、浏览器状态或前端权限标记均不能作为授权依据；未知动作和任一属性缺失或不匹配均默认拒绝。

## ACI-0226 / ADR-034 远程 H5 采音契约

- `POST /v1/clinical-scribe/capture-devices/arm` 只接受服务器可信的同范围 `DOCTOR + PHYSICIAN`，登记一个 UUID 设备标识；同一 tenant/clinic/doctor 仅允许一个未撤销设备。响应只有设备 ID、`READY|BUSY|OFFLINE|REVOKED` 和心跳时间，不含患者正文。
- `GET /v1/clinical-scribe/capture-devices/current` 返回当前医生设备最小状态。`POST /v1/clinical-scribe/capture-devices/:deviceId/heartbeat` 每秒续租并确认命令版本；命令只含动作和不透明 Encounter/session ID。重复确认不得回退活动时长，页面隐藏或连续三次失败由手机本地暂停，恢复后仅响应新的明确 `RESUME` 或 `STOP`。
- `GET /v1/clinical-scribe/capture-runs/current` 返回受信任医生在当前 tenant/clinic 下仍占用采音槽的最小会话 DTO，敏感读取先写审计；跨就诊页面不得将别的会话当成本次录音。`POST /v1/clinical-scribe/capture-runs/stale-empty/release` 只接受 `{sessionId}`，要求同范围医生、原 session 已 `STOPPED`、run 停在 `UPLOADING` 超过 60 秒且服务端加密分片数为零；在同一事务内将 run 记为 `FAILED/CAPTURE_AUDIO_INCOMPLETE`、释放设备并追加失败审计。任一条件不满足均返回 409，不自动丢弃已上传音频。医生需显式确认并重新核对患者、取得本次同意后才能再录。
- 既有 session 创建请求在远程协调运行时必须携带 `captureDeviceId`。设备需为同范围 `READY`，Encounter、当前批准同意材料和 `DOCTOR + PHYSICIAN` 门禁保持不变。会话建立后先为 `STARTING`；手机确认前电脑不得显示 `RECORDING`。
- 既有 actions 仍要求 `expectedVersion` 与 `Idempotency-Key`，但 `PAUSE|RESUME|STOP|WITHDRAW_CONSENT` 会排入版本化远程命令。`INTERRUPTED` 恢复时临床 session 可保持 `RECORDING`，服务端仅排入新 `RESUME`，不得伪造一次无效临床状态跃迁。
- `PUT /v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/audio-chunks/:sequence` 接受 `deviceId`、时长、SHA-256 和 base64 PCM/WAV。每片上限 1MiB，总量 64MiB；服务端验证 16kHz、16-bit、单声道、序号、哈希与 scope，并用绑定 tenant/clinic/Encounter/session/device/sequence/version 的 AES-256-GCM AAD 保存。
- `POST .../audio/finalize` 仅在手机确认 `UPLOADING` 后执行。服务端先验证从 0 开始且连续的全部分片、活动时长不超过 30 分钟，再封存完整 WAV。缺片、篡改或越限返回 `CAPTURE_AUDIO_INCOMPLETE` / `CAPTURE_LIMIT_REACHED`，不得调用 ASR 或生成草稿。
- 处理状态依次为 `TRANSCRIBING → DRAFTING → DRAFT_READY`。同一 session 的音频封存、转写和草稿键稳定派生；重试复用既有 transcript/draft，不二次调用 ASR。短分片在完整 WAV 封存后删除；既有转写后音频删除收敛与 24 小时上限继续适用。
- 上游明确不可重试的 `ASR_REJECTED` / `ASR_INVALID_RESPONSE` 应将 capture run 记为 `FAILED` 并释放设备；仍返回转写错误与手工病历降级，不得生成草稿。可重试的超时或不可用维持原处理状态供受控重试。配置项仅存在并不证明上游鉴权有效，真实转写须单独验收。
- 草稿字段闭集为主诉、现病史、既往史、过敏史、用药史和查体。响应保留来源片段和不确定性，不允许诊断、处方或治疗计划。Doctor Web 只把医生显式采纳的内容安全合并到空白病历草稿字段，仍不得自动确认正式病历。

## ACI-0114 端点（部分实现候选）

本节核心契约已获临床安全负责人批准。当前隔离分支已实现下列五个既有端点；业务代码候选仍须独立复核和真实 Medplum/OIDC/PostgreSQL 验证。更正与 care relationship 的精确补充已形成候选，见 [ADR-008 补充 01](./adr/ADR-008-ADDENDUM-01-CORRECTION-AND-CARE-RELATIONSHIP.md)，但在临床安全批准与独立复核前仍为 `STOP_NO_WRITE`。

- `GET /v1/patients/:patientId/vital-signs`：授权、Patient scope 与 `VITAL_SIGNS_VIEWED` 审计全部成功后，返回受控 registry 的最小生命体征 DTO；审计失败返回 503 且不返回数据。
- `POST /v1/encounters/:encounterId/vital-signs`：要求 `Idempotency-Key`、当前 Encounter/Patient scope、临床资格、固定 LOINC/UCUM、有限十进制值、服务端 performer 与允许的 effective time。血压必须一次提交成对的收缩压/舒张压。
- `GET /v1/patients/:patientId/allergies`：审计成功后返回当前、refuted 与 entered-in-error 状态的最小可辨识 DTO；空集合只返回 `NOT_ESTABLISHED`，不得解释为 NKA。
- `POST /v1/patients/:patientId/allergies`：DOCTOR 或 NURSE 仅创建 `unconfirmed` 记录；调用方不得自报 recorder。要求 `Idempotency-Key`。
- `POST /v1/patients/:patientId/allergies/:allergyId/verify`：仅具备 PHYSICIAN 资格的 DOCTOR 可确认、refute 或确认 NKA；必须提交目标 FHIR `meta.versionId`。version 是 `[A-Za-z0-9.-]{1,64}` 的不透明并发令牌，服务端逐字比较并原样用于 `If-Match`，不得做数值转换或规范化；冲突返回 409。
- patient-level 读取与更正必须携带 `X-Care-Encounter-Id`，但该值只是不可信定位符；服务端须核验可信 principal、当前 tenant/clinic、`in-progress` Encounter、路由 Patient 与资源引用后才建立 encounter-bound care relationship。
- 更正使用 `POST /v1/patients/:patientId/vital-signs/:observationId/corrections` 与 `POST /v1/patients/:patientId/allergies/:allergyId/corrections`；必须同时提供 `Idempotency-Key`、`If-Match: W/"<versionId>"` 与 `X-Care-Encounter-Id`。严格载荷、权限矩阵、状态冲突、审计字段与迁移约束以 ADR-008 补充 01 为准。

高风险写入统一执行：授权与 scope → 输入/FHIR 校验 → durable audit intent/outbox → Medplum conditional/versioned write → append-only outcome。intent 失败时不调用 Medplum；timeout-after-success 或 outcome 写入失败返回 `503 CLINICAL_WRITE_OUTCOME_UNKNOWN`，客户端必须使用原幂等键等待对账，不得换 key 盲重试。Integration 运行时按同一散列幂等引用周期查询 Medplum 并追加 `CLINICAL_WRITE_RECONCILED`；单个候选失败不得阻塞同批其他候选，日志只记录计数、correlation ID 与稳定错误码。稳定错误至少区分 `VALIDATION_ERROR`、`PERMISSION_DENIED`、`CLINICAL_RESOURCE_NOT_FOUND`、`CLINICAL_VERSION_CONFLICT`、`CLINICAL_STATE_CONFLICT`、`IDEMPOTENCY_CONFLICT`、`CLINICAL_PLATFORM_UNAVAILABLE`、`CLINICAL_AUDIT_UNAVAILABLE` 与 `CLINICAL_WRITE_OUTCOME_UNKNOWN`。

ACI-0187 将 intent 终态转换限定为单调状态：只有 `PENDING` 可被写为 `FAILED` 或 `OUTCOME_UNKNOWN`；`OUTCOME_UNKNOWN` 不得被迟到失败覆盖，仍须留在有界对账集合中，直到精确外部事实允许 `recordSuccess` 收敛。正式处方已经本地签署、但成功审计写入失败时，同一签方幂等键可调用仓储重放既有 `SIGNED` 结果；不得再次同步 MedicationRequest，不同 key 仍由 durable 仓储拒绝。

## ACI-0116 临床历史（只读聚合）

- `GET /v1/encounters/:encounterId/clinical-history`：Patient 由当前受信 Encounter 推导。仅 `CLINICAL_HISTORY_READ`（同范围 `DOCTOR + PHYSICIAN`）允许。返回 AllergyIntolerance、Condition 与 ADR-008 闭集终态 Observation 的已确认事实投影，以及每段可用性 `CONFIRMED_FACT` / `NO_CONFIRMED_RECORD` / `NOT_AVAILABLE` / `PARTIAL_DATA`。
- 空集合是 `NO_CONFIRMED_RECORD`，不得解释为无已知过敏或无疾病。未确认记录不得提升为已确认事实。
- 成功返回前必须写入 `CLINICAL_HISTORY_VIEWED`；审计失败返回 `503 CLINICAL_AUDIT_UNAVAILABLE` 且不返回数据。跨范围 Encounter 按 404 隐藏存在性。
- 本端点不写入 FHIR，不建立第二套临床库，不返回 AI 摘要、MedicationRequest 或正式文书。

## ACI-0178 接诊完成

- `POST /v1/encounters/:encounterId/complete` 要求可信同范围 `DOCTOR + PHYSICIAN + PractitionerRole`、`Idempotency-Key` 与 `{ "acknowledged": true }`。该端点是唯一显式完成动作；任何任务行状态都不会自动调用它。医生工作台把六步里程碑收敛为四个工作区（病历与诊断 / 处方 / 收费与发药 / 完成）；进入收费子页即展示当前结算内容，不再额外点开。完成页可按工作台已读状态预览阻断并定位到对应工作区，但预览不是授权，不得用前端跳过、假处方或假账单完成接诊。拒绝签署处方不表示免收费；无费用须先有收费契约中的明确结算状态。
- 服务端先写 `ENCOUNTER_COMPLETION_WRITE_INTENT`，再重新读取患者确认、正式病历、当前 Encounter 的 confirmed + active 诊断、处方签署/拒绝、收费状态和发药/库存账本。收费 `PAYMENT_DUE` 表示已形成应收，可完成；`NOT_STARTED`/`DRAFT` 阻断。签署处方必须已完整过账、全部退回或明确取消未发剩余；任何待对账状态阻断。
- 前置项不全返回 `409 ENCOUNTER_COMPLETION_BLOCKED` 且不写 FHIR。成功以 `If-Match` 把 FHIR Encounter 更新为 `finished` + `period.end`。超时后成功或结果审计失败返回 `503 CLINICAL_WRITE_OUTCOME_UNKNOWN`，同一幂等引用由重试/后台对账查询 FHIR tag 后追加 `CLINICAL_WRITE_RECONCILED`，不得换 key 盲写。

## ACI-0181 P1 员工预约 API

- `GET /v1/appointments?date=YYYY-MM-DD`：按 `Asia/Shanghai` 营业日列出当前 tenant/clinic 的 Appointment 最小 DTO。成功返回前必须完成敏感读取审计；模块或审计未配置时失败关闭。
- `POST /v1/appointments`：要求 `Idempotency-Key`、既有 `Patient`、五分钟内且与同 actor/patient/scope 绑定的人工确认 `confirmationId`、带时区的 `scheduledStart`、受控 `durationMinutes` 和 `reasonCode`。receipt 先绑定到单一预约幂等请求并完成审计，再执行 Medplum conditional create。
- `POST /v1/appointments/:appointmentId/arrive` 与 `/cancel`：要求 `Idempotency-Key` 和 `expectedVersion`；取消另需受控 `cancellationCode`。服务端重读 scope 与当前状态，使用 FHIR `If-Match` 更新，并验证返回的 Patient、状态、原因和散列幂等 tag。
- 允许状态仅为 `booked -> arrived`、`booked -> cancelled`。相同幂等键可安全重放；不同请求不能把陈旧版本当成功。所有读取与写入均从可信 principal 派生 tenant/clinic，浏览器不能提交权威 scope。
- `APPOINTMENT_MODULE_ENABLED` 默认关闭。关闭或外部依赖失败不得影响 Patient search/create、Quick Visit 或手工 Encounter 路径；到诊仅进入候诊视图，不触发 Encounter、收费、发药或库存动作。

## ACI-0182 员工随访 API

- `GET /v1/follow-ups?date=YYYY-MM-DD`：按 `Asia/Shanghai` 到期日列出当前 tenant/clinic 的 FHIR Task 最小 DTO；读取前后写 `ATTEMPTED`/`SUCCEEDED` 审计，失败时不得返回列表。
- `POST /v1/follow-ups`：要求 `Idempotency-Key`、`patientId`、`encounterId`、带 offset 的 `dueAt` 与受控 `reasonCode`。服务端先写尝试审计，再重读同范围 Encounter 并核验其 Patient，随后执行 conditional create。
- `POST /v1/follow-ups/:followUpId/complete` 与 `/cancel`：要求 `Idempotency-Key`、不透明 `expectedVersion`；取消另需受控 `cancellationCode`。仅允许 `requested -> completed|cancelled`，精确重放可返回原结果，其他重复或陈旧版本返回冲突。
- `FOLLOW_UP_MODULE_ENABLED` 默认关闭。关闭、审计或 Medplum 不可用时只关闭随访能力，不阻断接诊、病历、签方、收费或发药；本阶段不发送短信/患者消息、不生成医疗建议、不自动创建 Task。

## ACI-0237 患者安全事实快照当前在用药契约

- 服务端安全事实快照中的当前在用药事实（`CURRENT_MEDICATION`）必须仅从租户范围内 Medplum `MedicationRequest` 读取，查询强制附加 `status=active` 过滤。
- 查询结果若达到单页最大数量限制（如 `_count=100`）且未获取后续完整页，必须抛出 `502 CLINICAL_RECORD_PAGE_OVERFLOW` 失败关闭，禁止将截断页当成完整阴性事实。
- 若存在 `status=active` 但缺少正式药品编码（`drugCode` 为空或仅存在无法识别的引用）的活动医嘱，必须将 `CURRENT_MEDICATION` 族状态置为 `NOT_ESTABLISHED`，禁止标为 `CONFIRMED`（未见活动在用药）。
- 当 `CURRENT_MEDICATION` 为 `NOT_ESTABLISHED` 时，安全引擎对重复治疗（`DUPLICATE_THERAPY`）与药物相互作用（`INTERACTION`）必须双重派发 `ABSTAIN` 判定，绝不静默放行。

## ACI-0238 结构化西药说明书参考目录与审核契约

- 路由与鉴权：
  - `POST /v1/knowledge/releases/:releaseId/drug-instructions`：动作 `KNOWLEDGE_RELEASE_REVIEW`。仅允许在处于 `status=STAGED && reviewStatus=DRAFT` 的批次下导入说明书；已生效（`ACTIVE`）或已归档批次拒绝追加（409 `KNOWLEDGE_RELEASE_NOT_STAGED`）。导入说明书初始状态强制为 `DRAFT`。请求体必须提供 `auditId: z.string().uuid()` 与说明书条目数组。
  - `POST /v1/knowledge/releases/:releaseId/drug-instructions/review`：动作 `KNOWLEDGE_RELEASE_REVIEW`（同范围 `DOCTOR + PHYSICIAN`）。严格禁止导入者自审（`release.importedBy === principal.id` 拦截 403 `KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN`）。审核更新与审计写入在同一事务中失败关闭；若审计持久化失败，说明书回滚为 `DRAFT`，对外返回 503 `KNOWLEDGE_REVIEW_AUDIT_FAILED`。审核路径强制校验说明书归属批次（`instruction.releaseId === releaseId`，跨批次报 404），且仅草稿状态可审核（非草稿报 409 `KNOWLEDGE_DRUG_INSTRUCTION_NOT_DRAFT`）。
  - `GET /v1/knowledge/drugs/:drugCode/instruction`：生效说明书查询端点必须解析请求主体并执行 `KNOWLEDGE_RELEASE_READ` 授权（同范围 `DOCTOR + PHYSICIAN`）。无主体、护士、管理员或跨诊所请求一律 403 `KNOWLEDGE_REVIEW_ACCESS_FORBIDDEN`。仅当批次处于 `ACTIVE + APPROVED` 且说明书处于 `APPROVED` 时才对外可见，否则 404。
  - `GET /v1/knowledge/releases/:releaseId/drug-instructions`：列表读取要求 `KNOWLEDGE_RELEASE_READ`。
- L4 用药候选富集与处方草稿写入：
  - 若查询到生效说明书，为候选注入出处证据并标记 `instructionStatus: "CONFIRMED"`；证据哈希 `contentSha256` 严禁空串；说明书缺少 `minDurationDays` 时不得伪造疗程。
  - 若未查询到生效说明书，显式标记 `instructionStatus: "NOT_ESTABLISHED"`；严禁在无生效说明书时向医生推荐伪造剂量。
  - 点选候选写入处方草稿（`apply` 端点）：若候选未建立标准疗程（缺少 `durationDays`），安全引擎判定阻断且端点拒绝写入（409），绝不将硬编码的 `durationDays: "3"` 写入处方草稿。

## ACI-0278 同键临床重放返修约束

`POST /v1/encounters/:encounterId/note-confirm` 与 `POST /v1/encounters/:encounterId/prescription-sign` 在同一受权医生、tenant/clinic、患者、就诊及原 `Idempotency-Key` 下，须返回原不可变资源和 `replayed: true`（HTTP 200）。不同医生或签方确认内容改变时返回 `409 IDEMPOTENCY_KEY_REUSED`；不同键对既有确认或签署状态仍由状态门禁拒绝。病历本地确认后 Medplum 同步失败时，原键重试仍须补同步，不得只读本地状态后提前成功。成功审计重放只可复用同一 operation、actor、scope、resource 的原终态事件；首次必需审计失败仍返回 503。归档中的两项 503 回放维持失败证据，直至新合成实机回执完成 5/5 成功重放与独立对账。

处方正式同步前，Integration 必须在本地草稿事务中预留同一操作键、签方人、草稿版本/内容哈希、安全结果/快照哈希和确认内容。存在未对账预留时，草稿修改、安全重绑、拒签及不同键签署返回 409；原键同载荷可恢复。每条正式 `MedicationRequest` 使用带稳定 line index 的条件创建与读回校验；部分成功只能补缺行，返回的正式资源数必须与当前草稿行数完全一致，否则保留待签署状态。条件创建、真实 Medplum 写后超时及并发行为仍需在独立运行环境核验。

## ACI-0302 合成演练安全事实写入契约

`POST /v1/encounters/:encounterId/safety-observations` 仅接受受权且具备医师资格的操作者，在当前 tenant/clinic/Encounter 范围内显式提交已核实的安全事实。`facts` 可包含已核实的妊娠或哺乳阴性、肝肾功能未见受损及无红旗风险；`noKnownAllergy: true` 是独立的无已知过敏确认。两者至少提交一项，空提交拒绝。临床事实写入 Medplum `Observation`/`AllergyIntolerance`，空记录及未勾选项目保持未建立，不因页面操作自动补为阴性。该软件切片仍待 exact-SHA 独立复核与合成云机重放，不构成整套 G3 或生产准入。

## 基层诊所表格/照片进货合同候选（2026-10-07）

- POST `/v1/clinic-admin/drugs/import-draft` 仅解析；POST `/drugs/import-confirm` 按人工核对结果逐行建档并返回 created/existing/failedRows，部分成功原行保留。
- POST `/v1/clinic-admin/inventory/intake-parse-draft` 接受表格 matrix 或识别文本；POST `/intake-draft` 保存可未齐全草稿；PUT `/intake-drafts/:draftId` 必须 expectedVersion，变更保留原/新快照审计。
- GET `/intake-options` 只返回本诊所可信仓库、供应商和商品候选；POST `/suppliers` 需要完整名称、humanVerified 及主数据管理授权。
- POST `/intake-post` 使用原草稿/操作 identity；先返回原生收货单 preview 金额，核对后再 submit。单位/过期/商品错误仅在尚无原生单据时可修改草稿；未知结果或已有单据必须保留原键对账。已 POSTED 重放返回原库存证据，同键异载荷拒绝。

服务器校验行事实与保存草稿一致、库存商品身份/单位/批次/效期、可信 company/warehouse、供应商范围、原生字段唯一约束。审计或外部依赖失败返回有 correlation_id 的类型化错误，不伪造库存。表格文件哈希+工作表重放找回原单，不重新增加库存。限额、迁移、受控测试和剩余准入见 [实施报告](governance/DRUG-IMPORT-IMPLEMENTATION-2026-10-07.md)。

2026-10-07 功能核对补充：GET `/v1/clinic-admin/inventory/intake-drafts` 增加可选 limit（1–100，默认20）和 offset（0–1000000，默认0），保持原 drafts 数组响应；按 created_at/id 倒序稳定分页，tenant/clinic过滤不变。采购收货每页20项，额外读1项确定更早记录入口，不影响库存写入。

### 2026-10-07 原单修正与多页输入

现有草稿更新接口允许已知 REVIEW_REQUIRED、无活动租约/未知错误的未提交原单修订；服务端在 0073 revision_from_json 保存旧输入，客户端不能提交 revisionFrom。写前追加版本/修改审计，清除旧金额确认；原 native 单据按旧快照核对后 PUT，重读新载荷并返回 REVIEW_REQUIRED，再次确认后才提交。回读失败保留旧快照和原操作身份，仅按原单恢复，不能继续编辑或换键再入库。重复核对已 POSTED 记录保留第一次记录的入库时间。无新增 HTTP 端点或财务接口。

照片/PDF在浏览器同源识别，最多10份/10页、单份8 MB、总24 MB；有序原文件哈希防止同文件组合重复导入。多页不同表头分段解析；不能省略失败页后宣称完整。仅识别文本/源哈希进入受保护草稿，原图不上传；模糊、加密、损坏文件提示照片或手工输入。

## ACI-0319 W07 显示契约后继（候选）

沿既有员工session可选operatorDisplayName返回受保护身份数据库的已审核投影；不是执业身份、资格或签署者事实。visit-headers的POST/30条、鉴权/审计与响应契约保持；客户端仅对失败组重读并核对Encounter/Patient。详见[W07修复](./governance/ACI-0319-STAFF-DISPLAY-AND-TODAY-BOARD.md)。

## ACI-0325 W04原确认结果回读软件后继

原成功Condition仅按原意图幂等引用与resource ID/version、精确scope/Patient/Encounter及完整system+code恢复；失败不再写，敏感读取必需审计失败关闭。页面保留原键/请求，普通路径显示阻断与恢复，切就诊/配置丢弃旧响应。受控组件/HTTP和固定安全回归不代表真实FHIR/E2E。详见[ACI-0325](./governance/ACI-0325-W04-DIAGNOSIS-READBACK.md)。

## ACI-0327 软件后继（DRAFT，待独立复核）

KnowledgeReleaseProvenance及说明书原件/厂家/审核元数据为加法字段。409来源/产品冲突、503 KNOWLEDGE_INSTRUCTION_OUTCOME_UNKNOWN保留原auditId；官方身份不是说明书。见 [来源返修合同](./governance/ACI-0327-KNOWLEDGE-PROVENANCE-REPAIR.md)。

### ACI-0361 前端受控补正入口（候选）

既有note-corrections/revisions合同不变；Doctor Web新增明确理由/当前修订/医生提交入口，已确认或作废不能借AI回填或保存草稿覆盖。补正回执有30秒截止；不明结果保留原key/payload并阻断新补正，刷新只保存非正文操作元数据，需同范围正式修订读取与医生明确核对。采音心跳另设5秒截止和10秒租约降级，恢复连接不自动录音。此说明为ACI-0361候选客户端落地，不改变服务端权限/审计/Medplum归属或既有BASELINE确认政策。

### ACI-0362 空提炼失败与原文核对（候选）

现有note-draft/finalize接口保存前拒绝空/空白字段、无有效来源及畸形Provider结果；未知说话人保持UNKNOWN和不确定性。提炼失败进入FAILED并附CAPTURE_DRAFT_EMPTY/INVALID/UNAVAILABLE，CAPTURE_FAILED审计结果FAILED，并释放录音占位；只允许这些失败显式finalize从原转写重试，不重新ASR或抢占新的活跃槽。旧段完成/失败的设备释放必须确认无其他活跃run，不得释放新段BUSY；并发重试只保存一份草稿和生成审计，撤回同意后的晚草稿拒绝，成功清除失败码。既有GET transcript复用医师资格、scope与读取审计，电脑端仅显式显示原文/修订，切换/撤回/关闭清除，不自动采纳。历史空草稿不覆盖或伪造新版本；无迁移、无新端点，无同意/保留/正式确认政策变化。

## ACI-0367 W04范围暂存与审核后继（DRAFT）

四类/v1/diagnosis-catalog/releases端点分别做scoped暂存、版本列表、q预览、显式review；固定原件、严格body、原Idempotency-Key、version冲突、unknown outcome均有typed失败。实际server/runtime组装。 完整合同见[ACI-0367](governance/ACI-0367-W04-SCOPED-STAGING.md)。批准仍STAGED/不可正式诊断，无患者或FHIR/ERP写入；独立验收、真实资料和医师会签、正式启用/E2E待证，GO_LIVE_WITHHELD。

ACI-0368后继：Condition确认仅接受既有顶层及coding闭集字段，未知目录/来源/授权字段返回400 VALIDATION_ERROR，不能静默剥离后按旧6码写入；HTTP/应用共用schema，正式2022同版接线仍待准入。

ACI-0369 DRAFT后继：GET /v1/diagnosis-catalog/releases/:releaseId/formal-codes?q=返回获准单一PRIMARY码及catalogSelection；现有Condition POST可携此strict选择，服务端用同一正式准入解析复核。请求不能传使用/会签授权；缺材料/错版/过期/跨clinic拒绝，原成功精确回读及unknown原键恢复保留。新收据配置只经受控发布，正式接口候选未启用。

ACI-0371 DRAFT客户端：只调用scoped releases/formal-codes，保留完整catalogSelection确认；Coding.version、exact selection/原始display回读核验失败保留原键。不改变服务端API/权限或材料准入，工作台选中不自动签署；刷新/切人清选择。

ACI0373 DRAFT加法端点GET/POST /v1/diagnosis-catalog/material-drafts：GET给当前actor/scope/source/allowedKinds及本人DRAFT历史，POST严格五字段和Idempotency-Key，预期actor/tenant/clinic头必须匹配可信请求主体。只持久化草稿，state=DRAFT_ONLY、usableForFormalDiagnosis=false；权限/冲突/未配置/审计失败/unknown typed拒绝，无临床或ERP写入。

## ACI-0394 可信单位依据与映射漂移软件后继（DRAFT）

本后继待独立审核/owner/受控发布，不宣称现站已接入。GET /v1/clinic-admin/drug-erp-mappings/unit-basis 使用现有 CLINICAL_DRUG_ERP_MAPPING_WRITE 权限和真实scope，在ACTIVE catalog/doseProfile及现有scoped ERP快照上返回 baseStockUnit/dispensingUnit/unitConversionVersion/sourceUnit/factorToBase/confirmationRequired=true/correlationId；不返回批次/库存/患者，也不确认映射。query只有catalogItemId UUID、erpItemCode。

原PUT body/schema和humanConfirmedUniqueMapping=true保持；保存前重新读当前ERP，schema/scope/item/有效期/新内容版本/基础单位/临床profile与枚举或既有label确切转换均须一致。不再接受任意版本名；缺reader或依赖故障返回503/502，单位问题409，无repository写入；正式确认仍受原append-only审计失败关闭约束。

发药preview/confirm再次核mapping与当前table版本/base，一致才继续原FEFO；有行block则overall NOT_READY，typed block与错误保留。只读doctor/nurse映射、手工病历/处方路径不改。错误和兼容/真实ERP库存迁移边界见ACI-0394治理文档；旧静态v1不会被新reader自动映射到v2，须经管理员当前依据复核，不后台改旧mapping。
