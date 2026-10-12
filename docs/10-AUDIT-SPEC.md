# 审计规范

状态：`BASELINE v0.1`。

## 审计事件

```text
audit_id
occurred_at
tenant_id
clinic_id
actor_type
actor_id
actor_role
action
resource_type
resource_id
patient_id (when applicable)
encounter_id (when applicable)
result
reason
correlation_id
source_ip
user_agent
before_hash / before_snapshot_ref
after_hash / after_snapshot_ref
metadata
```

审计覆盖读取敏感病历、创建/修改/签署、患者匹配确认、导出、录音授权与播放、处方确认、发药、库存变更、付款/退款/支出、权限变更和 AI 调用。

Doctor Workspace 的历史读取使用 `DOCTOR_WORKSPACE_HISTORY_VIEWED`。该事件记录 actor、actor role、tenant、clinic、当前 patient/Encounter 标识、correlation ID、历史 Encounter 引用哈希与时间；不得写入患者姓名、FHIR 原文或病历草稿正文。

接诊摘要读取使用 `ENCOUNTER_SUMMARY_VIEWED`。该事件记录 actor、actor role、tenant、clinic、patient、encounter 标识、correlation ID 与引用哈希，保存在 `workspace_access_audit_event` 中；不得记录患者姓名、FHIR 原文或病历正文。审计未配置或写入失败时，读取接口必须返回 503 失败关闭，严禁向客户端返回接诊数据。

患者人工确认使用两个 append-only 事件：`PATIENT_CONFIRMATION_RECORDED` 与 `PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST`。二者记录 actor、role、tenant、clinic、patient、confirmation、correlation ID 与引用哈希；不记录姓名、电话、搜索条件、FHIR JSON、病历正文或原始幂等键。绑定审计失败时必须在 Medplum Encounter 写入前失败关闭。

ACI-0114 事件为 `VITAL_SIGNS_VIEWED`、`VITAL_SIGN_WRITE_INTENT`、`VITAL_SIGN_RECORDED`、`VITAL_SIGN_CORRECTED`、`ALLERGY_HISTORY_VIEWED`、`ALLERGY_WRITE_INTENT`、`ALLERGY_RECORDED_UNCONFIRMED`、`ALLERGY_VERIFIED`、`ALLERGY_REFUTED`、`ALLERGY_NKA_CONFIRMED`、`ALLERGY_CORRECTED` 与 `CLINICAL_WRITE_RECONCILED`。本段与 [ADR-008](./adr/ADR-008-VITAL-SIGNS-ALLERGY-SAFETY-CONTRACT.md) 已获批准；当前部分实现候选使用迁移 `0009` 的 `clinical_access_audit_event`、`clinical_write_intent` 与 append-only `clinical_write_audit_event`，不保存临床正文。

ACI-0116 读取事件为 `CLINICAL_HISTORY_VIEWED`。该事件复用 `clinical_access_audit_event`，记录 actor、role、tenant、clinic、patient、encounter、correlation ID 与已返回资源 ID 的引用哈希；不得写入过敏物质、生命体征数值、病史正文、FHIR 原文或患者姓名。审计失败时历史读取必须 503 失败关闭。

ACI-0117 使用独立 append-only `clinical_scribe_audit_event`，事件为 `SESSION_STARTED`、`SESSION_VIEWED`、`SESSION_PAUSED`、`SESSION_RESUMED`、`SESSION_STOPPED`、`CONSENT_WITHDRAWN`、`SESSION_EXPIRED`、`STORAGE_DELETED`、`STORAGE_DELETE_FAILED`。ACI-0119 在同一审计表追加 `TRANSCRIPT_INGESTED`、`TRANSCRIPT_VIEWED`、`SPEAKER_LABELED`、`SPAN_REVISED`、`NOTE_DRAFT_GENERATED`、`NOTE_DRAFT_VIEWED`。事件只保存 actor/role、tenant、clinic、Encounter、session、correlation ID、幂等键哈希、引用哈希、结果与稳定 failure code；不得保存患者姓名、同意全文、原始音频、转写正文、病历草稿正文、对象存储密钥或原始幂等键。启动审计失败时 session 与已分配容器必须补偿清理；撤回或到期删除失败必须记录 `DELETION_PENDING` 并进入人工对账。草稿生成或转写失败不得阻断手工病历。

ACI-0120 录音主动销毁端点（`/delete-audio`）复用 `STORAGE_DELETED` 与 `STORAGE_DELETE_FAILED` 审计事件；到期自动物理销毁记录 `SESSION_EXPIRED` 与 `STORAGE_DELETED`。审计记录明确区隔操作主体（主动销毁记录医生 actorId 与 DOCTOR 角色，后台到期回收记录 SYSTEM 角色）。断网或服务不可用时显式返回降级标志（`mode: MANUAL_WORKFLOW_ONLY`, `manualDraftAllowed: true`），严禁任何音频、ASR 原文或患者信息进入普通控制台日志或未脱敏链路。

ACI-0199 诊所管理转写运行时使用独立 append-only `clinic_scribe_runtime_audit_event`。事件为 `PROVIDER_SECRET_CONFIGURED` 与 `SCRIBE_CONSENT_MATERIAL_REGISTERED`。只保存 actor/role、tenant、clinic、密钥种类或告知版本、correlation ID 与引用哈希；不得保存密钥明文、封装密钥、告知全文、音频、转写或患者对象。密钥审计失败必须回滚配置并 503 失败关闭。

ACI-0211 平台密钥审计：`PROVIDER_SECRET_CONFIGURED` 的 actor_role 必须是 `PLATFORM_ADMIN`。同一表追加 `CLINIC_CAPABILITY_ASSIGNED` 与 `PLATFORM_CLINIC_DIRECTORY_VIEWED`。记录租户/诊所、kind、version、结果与引用哈希；不得保存 secret bytes、测试输入或患者对象。审计失败时写操作必须回滚并 503。平台管理员查看诊所目录不是临床敏感读，但仍须记录 `PLATFORM_CLINIC_DIRECTORY_VIEWED` 且不得带患者标识。

ACI-0224 平台诊所生命周期使用 append-only `platform_clinic_lifecycle_audit_event`，事件至少包括 `TENANT_PRIMARY_CLINIC_CREATED`、`CLINIC_EXTERNAL_BINDINGS_RECORDED`、`CLINIC_EXTERNAL_BINDINGS_VERIFIED`、`CLINIC_ACTIVATE`、`CLINIC_SUSPEND`、`CLINIC_RESTORE` 与 `PLATFORM_CLINIC_DIRECTORY_VIEWED`。停用/恢复原因和核验说明只保存哈希引用，不写密钥、外部凭据、患者或经营明细。能力停用/恢复继续写 `clinic_scribe_runtime_audit_event` 的 `CLINIC_CAPABILITY_DISABLED` / `CLINIC_CAPABILITY_RESTORED`；运行时解封只写 `PROVIDER_SECRET_RUNTIME_RESOLVED` 的 kind/version 引用，不写 secret bytes。任一必需审计失败时事务回滚并 503。

ACI-0225 追加 `SESSION_AUDIO_UPLOADED`、`STORAGE_DELETE_RETRY_CLAIMED` 与 `CLINIC_LEGACY_BACKFILLED`。音频上传密文更新和成功审计必须同一 transaction；失败不得留下未审计音频。删除失败先写 `DELETION_PENDING`，后续 worker claim/retry 仍只记录稳定 failure code、汇总计数与 correlation ID。0039 把 0038 legacy 行改为 `LEGACY_UNVERIFIED`、清空伪造核验时间并追加迁移审计；不得把迁移回填表示成人工核验。

ACI-0226 在 `clinical_scribe_audit_event` 追加 `CAPTURE_DEVICE_ARMED`、`CAPTURE_DEVICE_REARMED`、`CAPTURE_START_REQUESTED`、`CAPTURE_PAUSE_REQUESTED`、`CAPTURE_RESUME_REQUESTED`、`CAPTURE_STOP_REQUESTED`、`CAPTURE_WITHDRAW_CONSENT_REQUESTED`、`CAPTURE_INTERRUPTED`、`CAPTURE_AUDIO_CHUNK_STORED`、`AUDIO_SEALED`、`DRAFTING_STARTED`、`DRAFT_READY` 与 `CAPTURE_FAILED`。心跳续租本身不逐条审计；命令确认也只在状态变化或中断时记录。事件不得包含音频字节、分片明文、哈希以外的内容证据、患者姓名、转写或草稿正文。设备待命、命令排入、分片持久化和状态收敛的必需审计与业务写同事务；审计失败必须回滚。分片审计可按 session/sequence 引用哈希，普通日志只允许稳定错误码和 correlation ID。

ACI-0298-R1 采音分片删除复用录音会话的 `DELETION_PENDING` claim。后台以 SYSTEM 身份和 correlation ID 在同一事务中锁定会话及采音 run、终止未完成 run、删除其分片并追加 `CAPTURE_CHUNKS_DELETED`；审计失败则整笔分片删除回滚，会话保留待重试。随后沿用 `STORAGE_DELETED` / `STORAGE_DELETE_FAILED` 收敛封存对象与会话状态。该链路由现有保留清理器调用；测试或静态检查不代表真实 PostgreSQL、对象副本/备份删除或现场 24 小时保留验证。

ACI-0212 会话恢复：`SESSION_ISSUED` 与 `SELF_LOGOUT` 既有身份生命周期审计保持 append-only。恢复 cookie 只保存令牌哈希。普通日志不得记录 Cookie 值、access token 或 refresh token。

ACI-0213 处方安全事实快照：草稿评估仍写既有处方安全评估审计（`requestHash` 为草稿 content hash，`resultHash` 为评估结果 hash）。快照只作为签方证据绑定在 `prescription_draft`；审计不得写入过敏物质、出生日期原文、诊断编码列表、快照 JSON 或评估 findings 正文。安全审计失败必须 `503 PRESCRIPTION_SAFETY_AUDIT_FAILED` 且不绑定可用于签方的结果。

ACI-0214 快速处方录入：保存草稿仍不单独新增审计事件；目录检索走既有药品目录读取授权。服务端盖章的药品显示名、用法标签与 `catalogItemId` 进入草稿 JSON/`contentHash`，因此改任一用法字段会使旧安全评估失效。审计仍不得写入药名、剂量或目录原文。签方、拒绝与打印审计口径不变。目录未配置或绑定失败不得保存可签方草稿。

ACI-0123 处方签方与拒绝签署复用 append-only `clinical_write_audit_event`，事件为 `PRESCRIPTION_SIGN` 与 `PRESCRIPTION_DECLINE`。记录 actor、role、tenant、clinic、patient、encounter、`MedicationRequest` 标识（若已同步）、correlation ID、幂等引用哈希与结果；不得写入药名、剂量、安全评估正文、拒绝说明原文或 FHIR JSON。签方或拒绝的审计失败必须 503 失败关闭，且不得向客户端返回已签方结果。

ACI-0124 正式处方预览与打印追加 `PRESCRIPTION_PRINT_PREVIEW` 与 `PRESCRIPTION_PRINT`。记录 actor、role、tenant、clinic、patient、encounter、`MedicationRequest` 标识与结果；不得写入打印 HTML、药名、剂量或患者姓名。审计失败必须 503 失败关闭，且不得返回打印件。打印失败不回滚已签署处方。

ACI-0126 发药核验追加 `DISPENSE_VERIFY`。记录 actor、role、tenant、clinic、patient、encounter、`MedicationRequest` 标识、幂等引用与结果；医生成功对应业务码 `SELF_DISPENSE_VERIFIED`，护士对应 `NURSE_DISPENSE_VERIFIED`。不得写入药名、剂量、批次号原文或库存余额。审计失败必须 503 失败关闭，且不得返回核验成功。本事件不是库存扣减或 `MedicationDispense` 事实。ACI-0216 把 FEFO allocation identity 盖章进核验 payload hash；审计仍不得写批号或数量原文。

ACI-0127 库存过账追加 `DISPENSE_STOCK_POST`、`DISPENSE_STOCK_RETURN` 与 `DISPENSE_STOCK_CANCEL`。记录 actor、role、tenant、clinic、patient、encounter、`MedicationDispense` 标识（若已同步）、幂等引用、source event 与结果。不得写入药名、批次号原文、数量余额或 ERP JSON。未知外部结果记录 `OUTCOME_UNKNOWN` 并保持 `PENDING_RECONCILIATION`。审计失败必须 503 失败关闭，且不得把扣库/退药标为成功。

ACI-0128 发药标签与说明书追加 `DISPENSE_LABEL_PREVIEW`、`DISPENSE_LABEL_PRINT` 与 `DISPENSE_LEAFLET_VIEW`。记录 actor、role、tenant、clinic、patient、encounter、`MedicationDispense`/`MedicationRequest` 标识与结果；不得写入标签 HTML、药名、批号、说明书正文或患者姓名。审计失败必须 503 失败关闭，且不得返回打印件或说明书。打印失败不回滚库存过账。

读取事件必须在返回患者数据前成功写入。写入必须先持久化 durable intent/outbox，再调用 Medplum，最后追加 outcome；intent 失败时不得调用 Medplum。timeout-after-success 或 outcome 失败时记录可恢复状态并返回 `CLINICAL_WRITE_OUTCOME_UNKNOWN`，由同一幂等引用对账，不能把不确定结果伪装成失败后重新创建。

上述事件可保存 actor、role、tenant、clinic、patient/encounter/FHIR resource 标识、操作类型、FHIR version、correlation ID、幂等引用哈希、before/after hash、结果和关联旧事件 ID；不得保存生命体征数值、过敏物质或反应文本、FHIR 原文、患者姓名或原始幂等键。审计/对账表是操作证据，不是第二套临床事实源。

ADR-008 补充 01 要求 patient-level 读取事件保存经服务端验证的 care `encounter_id`；不得保存原始 `X-Care-Encounter-Id` header。既有迁移 `0009` 不改写，后续以新迁移补齐字段与索引。`VITAL_SIGN_CORRECTED` / `ALLERGY_CORRECTED` 还保存 expected/before/after version、before/after hash、`reasonCode` 与 `reasonText` SHA-256；原始 `reasonText` 和 replacement 临床正文只进入 Medplum/FHIR，不进入 Integration 审计、幂等表或普通日志。该补充在临床安全批准与独立复核前保持 `STOP_NO_WRITE`。

收费与付款写入使用 `BILLING_CHARGE_CREATE`、`BILLING_CHARGE_POST` 与 `BILLING_PAYMENT_RECORD`。作废、退款与日结读取使用 `BILLING_CHARGE_VOID`、`BILLING_REFUND_RECORD` 与 `BILLING_DAILY_SUMMARY_READ`。事件记录 actor、role、tenant、clinic、charge/payment/refund 标识、correlation ID、操作结果与失败码；不得记录金额原文、价目名称、患者姓名、退款原因原文或原始幂等键。审计未配置或写入失败时，过账、付款、作废、退款与日结读取必须 `503` fail-closed，严禁向客户端返回成功收费单或日结。

ACI-0253：`GET /v1/encounters/:encounterId/billing-status` 继续使用 `BILLING_CHARGE_READ` 的 `ATTEMPTED` / `SUCCEEDED` / `FAILED` 事件，保存 actor、当前 tenant/clinic、Encounter 引用、correlation ID 与结果，不保存金额、收费行或患者正文。读取审计失败必须 503，且不得返回聚合状态；ERP 写入映射尚未对齐时，该只读聚合仍只能访问当前 tenant/clinic 的本地持久化记录，不产生 ERP 调用或经营写入。

今日任务板读取使用 `TODAY_BOARD_READ`。事件记录 actor、role、tenant、clinic、营业日、correlation ID 与操作结果；不得记录患者姓名、病历正文、处方行、金额或库存数量。审计未配置或写入失败时必须 `503` fail-closed，严禁向客户端返回待办。ACI-0183 读取时叠加随访引用仍记入该 `TODAY_BOARD_READ` 事件，不得为看板再写 `FOLLOW_UP_LIST`；正式随访列表仍走 `/v1/follow-ups` 的 fail-closed 审计。

库存效期提醒读取使用 `INVENTORY_REMINDER_READ`。事件记录 actor、role、tenant、clinic、营业日、correlation ID 与操作结果；不得记录数量、药品名、批次号或库位正文。审计未配置或写入失败时必须 `503` fail-closed，严禁返回提醒列表。

设备映射、打印重试与扫码使用 `DEVICE_MAP_READ`、`DEVICE_MAP_WRITE`、`PRINT_RETRY` 与 `BARCODE_SCAN`。事件记录 actor、role、tenant、clinic、可选 job/scan 标识、correlation ID 与操作结果；不得记录条码原文、药品名、金额或打印 HTML。审计未配置或写入失败时必须 `503` fail-closed。

ACI-0215 临床药品与 ERP 商品映射确认/停用使用 `CLINICAL_DRUG_ERP_MAPPING_WRITE`。事件记录 actor、role、tenant、clinic、mapping 标识、目录药品 ID、ERP 商品编码、mapping version、correlation ID 与结果；不得记录药名长文本、处方或患者对象。审计失败必须 `503` fail-closed，且不得保存或停用映射。医生只读解析不另开敏感审计。已核验发药记录保留当时 mapping version。

ACI-0218 `GET /v1/knowledge/sources` 是诊所范围知识出处只读。当前覆盖记为 `KNOWLEDGE_SOURCE_CATALOG_VIEWED` 文档缺口：尚未写入 append-only 查看事件。不得把该 GET 做成审计失败即阻断接诊的 fail-closed 路径。不得记录药典/指南正文、患者对象或来源全文。许可说明书读取仍走既有 `DISPENSE_LEAFLET_VIEW` 失败关闭。

ACI-0230 知识参考批次审核/发布写入 `knowledge_ingestion_audit`：新写入成功分别为 `KNOWLEDGE_RELEASE_APPROVED`、`KNOWLEDGE_RELEASE_REJECTED` 与 `KNOWLEDGE_RELEASE_ACTIVATED`（0048/0049 历史 `KNOWLEDGE_RELEASE_REVIEWED` 仍合法，0050 起不再作为无结论成功事件使用）；失败为 `KNOWLEDGE_RELEASE_REVIEW_FAILED` 与 `KNOWLEDGE_RELEASE_ACTIVATE_FAILED`。事件记录 actor、role、tenant、clinic、release 标识、dataset、content hash、行数、correlation ID 与失败码；不得记录古籍原文、说明书正文或患者对象。明确审计插入失败必须 `503` fail-closed，且不得改变批次状态。`COMMIT` 已执行但回执丢失时返回 `KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN` / `KNOWLEDGE_PUBLISH_OUTCOME_UNKNOWN`，用原 `auditId`/`releaseId` 只读核对，不得声称未改变，不得用同一 `auditId` 补失败事件。Doctor Web 必须展示原操作 ID 并锁住新写入，不得在不明结果后换新键盲重试。清单 GET 不是正式动作，不得因查看审计阻断接诊。

ACI-0242 知识参考批次撤回写入同一 `knowledge_ingestion_audit`：成功 `KNOWLEDGE_RELEASE_REVOKED`，明确失败 `KNOWLEDGE_RELEASE_REVOKE_FAILED`（0061 允许该失败码）。权限复用 `KNOWLEDGE_RELEASE_PUBLISH`。成功后按原 `auditId` 重放必须返回既有成功结果且不得追加审计或失败事件。同一 `auditId` 绑定不同 release、actor 或操作时稳定 `409 KNOWLEDGE_ID_CONFLICT`，不得改状态。明确审计失败 `503 KNOWLEDGE_REVOKE_AUDIT_FAILED` 且不得改变批次状态。`COMMIT` 不明 `503 KNOWLEDGE_REVOKE_OUTCOME_UNKNOWN`，保留原键只读核对，不得换新键盲重试。撤回审计不得记录说明书正文或患者对象。

ACI-0235 诊所自有方剂录入写入同一 `knowledge_ingestion_audit`：成功 `KNOWLEDGE_CLINIC_FORMULA_AUTHORED`，失败 `KNOWLEDGE_CLINIC_FORMULA_AUTHOR_FAILED`，原键未知回滚对账 `KNOWLEDGE_CLINIC_FORMULA_RECONCILED`。事件记录 actor、role、tenant、clinic、release、dataset、content hash、行数、correlation ID 与失败码；不得记录方剂主治正文、古籍原文或患者对象。明确审计失败 `503 KNOWLEDGE_CLINIC_FORMULA_AUDIT_FAILED` 且不保存。`COMMIT` 不明 `503 KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN`，按原 `auditId`/`releaseId`/`payloadHash` 核对操作回执，不得换新键，不得凭旧 GET/404 解锁。同键同载荷重放不得追加失败审计；改绑 releaseId 亦不得追加失败审计。受控对账仅在无批次/成功审计时把回执标为 `CONFIRMED_ABSENT`。这不是签方审计。`0056` 回执表与 `0057` catalog 锁不是患者记录。

ACI-0231 `POST /v1/knowledge/search` 是诊所范围 L0 知识检索。当前覆盖记为 `KNOWLEDGE_RETRIEVAL_VIEWED` 文档缺口：尚未写入 append-only 查看事件。不得把该检索做成审计失败即阻断接诊的 fail-closed 路径。不得记录检索词全文、古籍原文、说明书正文或患者对象。索引写入不是正式临床动作；缺少 embedding 提供方时关键词检索仍可用。

ACI-0232 `POST /v1/encounters/:encounterId/medication-candidates` 是 L4 用药候选生成。成功必须写入 `L4_MEDICATION_CANDIDATE_GENERATED`；审计失败 `503` fail-closed 且不返回候选。事件记录 actor、role、tenant、clinic、encounter、correlation ID、规则包/提出器版本与输入输出哈希；不得记录处方全文、剂量猜测、长证据原文或患者对象。点选写入草稿不是签方。L4 结果查看事件 `L4_MEDICATION_CANDIDATE_VIEWED` 为文档缺口，不得因该缺口阻断手工开方。

ACI-0234 诊所医学类型 `PUT` 成功必须写入 `CLINIC_MEDICAL_PROFILE_UPDATED`，并按 tenant/clinic/actor/原幂等键持久保存操作回执。写入前必须先提交诊所级写意图。已知事务内审计失败 `503 CLINIC_MEDICAL_PROFILE_AUDIT_FAILED` fail-closed 且不保存 `medicine_type`。`COMMIT` 回执不明 `503 CLINIC_MEDICAL_PROFILE_OUTCOME_UNKNOWN`，不得宣称未保存；未知回执保存失败不得解除诊所闸。其他键或管理员 `409 CLINIC_MEDICAL_PROFILE_WRITE_PENDING`。事件记录 actor、role、tenant、clinic、类型、版本、correlation ID 与资源哈希；不得记录患者对象或规则包正文。读取不审计、不得因查看失败阻断接诊，也不得用 GET 解闸。回执只读核对本身走平台管理授权。调和只凭可核实审计/事务证据，不提供 HTTP 解闸。

期初应收导入使用 `BILLING_OPENING_RECEIVABLE_IMPORT`。事件记录 actor、role、tenant、clinic、charge 标识、correlation ID 与操作结果；不得记录金额原文、来源系统自由文本以外的患者姓名或欠款明细。审计失败必须 `503` fail-closed，严禁返回成功导入结果。

ACI-0110 显示偏好更新使用 `DISPLAY_PREFERENCE_UPDATED`。事件记录 actor、role、tenant、clinic、principal 标识、字体档位、版本、correlation ID 与引用哈希；不得记录患者标识、病历、打印正文或原始幂等键。读取默认档位不审计。更新时偏好行与审计必须同事务写入；审计失败 `503` 且不得保存新档位。这不是临床或财务正式动作。

ACI-0198 身份开通与密钥轮换复用 `authentication_audit_event`，事件为 `CLINIC_ONBOARDED`、`QUALIFICATION_VERIFIED` 与 `CREDENTIAL_ROTATED`。记录 actor、role、tenant、clinic、主体引用、correlation ID 与引用哈希；不得记录 TOTP 密钥、OIDC client secret、数据库口令、执业证扫描件、电话号码或患者数据。审计失败必须 503 失败关闭。这不是生产 Dex 已装配。

## 约束

- 审计与应用日志分离；普通日志不得记录完整病历、证件号、密钥或原始音频；
- 时间使用 UTC 存储，UI 按诊所时区显示；
- 已提交审计为 append-only；纠错以新事件关联旧事件；
- 敏感 before/after 内容可存加密对象并在审计中保存哈希与引用；
- 审计写入失败时，高风险正式动作必须失败并向用户明确提示；
- 查询和导出审计本身也产生审计事件。
- ACI-0201 运营告警记录是值班证据，不是第二套临床/收费账。只保存告警 ID、级别、动作、主体、correlation ID、结果码和时间；append-only，默认 365 天。审计失败与 `CLINICAL_WRITE_OUTCOME_UNKNOWN` / 库存收费 UNKNOWN 必须进入该目录并 fail-closed，不得改写正式审计历史。

## SEC-01 / ACI-0142 覆盖汇总

状态：development/test 覆盖目录。可测试源见 `services/integration/src/domain/audit-coverage-catalog.ts`。本目录是覆盖证据，不是第二套审计存储。不得把本段解读为 `INTEGRATION-VERIFIED` 或生产安全签字。

- 已实现家族：IAM、工作区/接诊读取、患者确认、生命体征/过敏/历史、病历草稿与确认、录音/转写、AI 草稿、签方/打印、发药核验/过账/标签、收费/日结、任务板、设备映射/扫码、临床-ERP 药品映射、员工显示偏好、诊所知识参考审核/发布。
- 缺口：`AUDIT_QUERY_OR_EXPORT` 尚未实现。在落地前不得提供审计查询/导出 API。知识检索查看事件 `KNOWLEDGE_RETRIEVAL_VIEWED` 为文档缺口，不得因该缺口阻断接诊。
- 普通日志：Pino redaction + `pnpm scan:sensitive-logs`。运营日志失败不得阻断诊疗，也不得替代审计 fail-closed。
- CHK-06/CHK-10：本切片关闭审计覆盖汇总与敏感日志扫描遗留。TLS/备份/端口扫描仍为 ACI-0134；迁移回滚仍为 ACI-0135。

## AI 专项

保存 `ai_run_id`、model/provider/version、prompt version、knowledge snapshot、evidence IDs、rule version、input/output hash 和医生最终操作。不得仅保存最终文本而丢失生成条件。
ACI-0178 接诊完成复用 `clinical_write_intent` / `clinical_write_audit_event`，记录 `ENCOUNTER_COMPLETION_WRITE_INTENT`、`ENCOUNTER_COMPLETED` 与必要的 `CLINICAL_WRITE_RECONCILED`。只保存 actor/role、tenant/clinic、patient/encounter 标识、correlation ID、散列幂等引用、FHIR version、结果和稳定失败码；不得保存病历、诊断、处方行、金额、库存数量或原始幂等键。intent 不可写时不得读取其余前置事实或更新 FHIR；结果未知必须保留为可对账状态。

ACI-0179 正式诊断确认复用 `clinical_write_intent` / `clinical_write_audit_event`，事件为 `CONDITION_CONFIRM` / `CONDITION_CONFIRMED` 与必要的 `CLINICAL_WRITE_RECONCILED`，所有 intent、outcome 与恢复记录的 `resource_type` 必须为 `Condition`。仅记录 actor/role、tenant/clinic、patient/encounter、Condition 标识、correlation ID、散列幂等引用、结果和稳定失败码；不得记录诊断名称、编码列表、说明原文、FHIR JSON 或原始幂等键。intent 失败不得调用 Medplum；响应校验失败不得写成功 outcome；timeout-after-success 只能按相同幂等引用与精确 Encounter 对账。

敏感日志扫描把第一方 `e2e` 测试纳入凭据回退专项规则：密码、secret、token 或 API key 环境变量不得带字符串字面量回退。测试账号凭据只能由运行时环境注入，缺失时认证型 E2E 必须显式跳过或失败关闭，不得把可用凭据提交到代码。

## ACI-0181 Appointment 审计

- Patient confirmation 追加 `PATIENT_CONFIRMATION_BOUND_TO_APPOINTMENT`，只保存 tenant/clinic、actor/role、Patient、confirmation、correlation ID 与预约幂等键散列；不保存姓名、手机号或预约原因正文。
- Appointment 读取与状态写入记录 `APPOINTMENT_LIST`、`APPOINTMENT_CREATE`、`APPOINTMENT_ARRIVE`、`APPOINTMENT_CANCEL` 的 `ATTEMPTED` / `SUCCEEDED` / `FAILED` 结果，以及最小 Patient/Appointment 引用、稳定错误码和资源散列。
- 必需审计失败时不得调用 Medplum 写入或向客户端返回读取/写入成功。普通运营日志不得包含 Patient DTO、FHIR Appointment JSON、确认回执或原始幂等键。

## ACI-0182 Follow-up 审计

- Follow-up 读取与写入记录 `FOLLOW_UP_LIST`、`FOLLOW_UP_CREATE`、`FOLLOW_UP_COMPLETE`、`FOLLOW_UP_CANCEL` 的 `ATTEMPTED` / `SUCCEEDED` / `FAILED`，以及最小 Patient/Encounter/Task 引用、correlation ID、稳定失败码与资源散列。
- 审计表不保存患者人口学、Task JSON、自由文本、医疗建议或原始幂等键。审计未配置或写入失败时不得读取敏感列表、调用 Medplum 写入或返回成功。
- 取消/完成追加新 FHIR 版本与审计事件，不删除或改写既有 Task/审计历史。

## ACI-0187 T-09 恢复审计

- 临床写 intent 一旦进入 `OUTCOME_UNKNOWN`，迟到的普通失败不得把它改成 `FAILED` 或移出待对账集合；只允许精确外部事实追加成功/对账事件。
- 正式处方本体已签署而 `SUCCEEDED` 审计失败时，请求保持 503 失败关闭；同一签方幂等键重试可重新追加 `ATTEMPTED` / `SUCCEEDED` 并返回既有签署结果，不再次写 MedicationRequest。不同 key 仍冲突。
- 收款和退款 timeout-after-success 的业务重试复用相同 ERP 操作身份；审计和普通日志不得记录原始业务幂等键、患者内容、ERP 凭据或远端异常正文。

## ACI-0278 临床成功审计重放

`clinical_record_audit_event` 的 `SUCCEEDED` 终态按 `operation_id + event_type` 去重。只有原审计事件的 tenant、clinic、actor、role、patient、encounter、resource type 与 resource ID 与重试完全一致时，重复的成功写入可视为已记录；任一不符、查不到原事件或审计库不可用均失败关闭。重放 `ATTEMPTED` 可作为追加的尝试记录，不得因此生成第二份 `SUCCEEDED` 或新的临床/库存事实。不能把 503 审计失败响应标记成幂等成功；首次写入与未知结果恢复仍遵循原审计与对账门禁。

`FAILED` 和 `OUTCOME_UNKNOWN` 是每次尝试的追加记录，允许同一 `operation_id + event_type` 出现多次；唯一索引仅覆盖 `SUCCEEDED`。不得通过去重失败事件将实际业务 409 改写为审计 503。迁移 `0063` 保留历史行；应用运行前需完成迁移，且审计数据库不可用时仍按原规则失败关闭。

## ACI-0292 发药扫码与核验审计

发药核验/FEFO 预览读取、成功扫码都写入 append-only 临床审计；必需审计失败时不向客户端返回处方行或扫码成功凭据。核验记录与 `DISPENSE_VERIFY:SUCCEEDED` 终态审计在同一 PostgreSQL 事务提交，终态事件的 `resource_id` 指向核验记录，`resource_hash` 绑定核验人、角色、处方版本、每行扫码及 FEFO 明细等不可变结构化证据；后续库存状态变化不改变该摘要。提交结果不明保留原幂等键并只读核对，不得把未知结果记录成确定失败。按原键核对时，记录不属于当前 actor、Encounter 或 patient 的读取记 `DISPENSE_VERIFICATION_READ` / `FAILED` / `IDEMPOTENCY_KEY_REUSE`，且不得把他人核验记录返回给调用方；该审计写入失败同样不返回核验体。模拟测试不能替代物理 PostgreSQL 故障注入。

## 药品建档与采购收货候选（2026-10-07）

0069–0072 保留建档、供应商、草稿修改、货位变更、收货尝试和终态审计，append-only 触发器禁止改删。事件包括 actor/当前诊所授权角色、tenant/clinic、correlation、原 operation identity、版本、保护的 before/after 快照或哈希、原生收货凭证及库存账证据。写前尝试审计不可用则不调用原生高风险写入；原生提交成功后本地终态审计故障，事务回滚本地成功状态并保留原键待对账，不造失败补偿单或换键重复提交。原图不上传/持久化，源文件哈希和识别文本在受保护草稿内；普通日志禁止源图、模型二进制、原始供应商清单和敏感正文。迁移保留历史不一致行，范围外键 NOT VALID 须先只读核对再验证。详见 [实施报告](governance/DRUG-IMPORT-IMPLEMENTATION-2026-10-07.md)。

### 2026-10-07 未提交原单修改审计

0073 revision_from_json 是协调操作恢复快照，不是第二份库存账；原修改 before/after 继续存于 append-only DRAFT_CORRECTED 事件。已知未提交预览允许修订；原 ERP 操作、首次载荷与 correlation 不改，当前修订哈希须由服务端生成并重读。更新原单后回读/终态审计故障保留恢复依据，不清除未知状态或创建新凭证。修改后必须重新人工确认金额。已提交单据不可用此入口改写。

## 2026-10-08 ACI-0317软件后继

W03 bootstrap用原操作UUID绑定同事务authentication_audit_event；响应丢失只读核对，未知保留恢复材料。

## ACI-0319 W07 姓名恢复（候选）

只重试既有受审计接诊摘要读取；保持每患者读取审计及失败关闭，无新增正式医疗/经营动作或绕过审计的姓名接口。员工显示名与患者名不写普通日志或浏览器持久存储。

## ACI-0325 W04原确认结果回读软件后继

原成功Condition仅按原意图幂等引用与resource ID/version、精确scope/Patient/Encounter及完整system+code恢复；失败不再写，敏感读取必需审计失败关闭。页面保留原键/请求，普通路径显示阻断与恢复，切就诊/配置丢弃旧响应。受控组件/HTTP和固定安全回归不代表真实FHIR/E2E。详见[ACI-0325](./governance/ACI-0325-W04-DIAGNOSIS-READBACK.md)。

## ACI-0327 软件后继（DRAFT，待独立复核）

说明书导入审计绑定完整规范化payload hash；审核绑定resource_id、scope、actor及决定。同事务失败回滚，丢提交回执须原键对账；不记录正文到普通日志。见 [来源返修合同](./governance/ACI-0327-KNOWLEDGE-PROVENANCE-REPAIR.md)。


## ACI-0367 W04范围暂存与审核后继（DRAFT）

新增scoped_diagnosis_catalog_audit记录actor/role/tenant/clinic/correlation及hash/version结果，审计append-only；stage/review同事务失败关闭，读审计成功才返回。原key收据用于unknown提交核对，replayed是原结果不是当前状态。 完整合同见[ACI-0367](governance/ACI-0367-W04-SCOPED-STAGING.md)。批准仍STAGED/不可正式诊断，无患者或FHIR/ERP写入；独立验收、真实资料和医师会签、正式启用/E2E待证，GO_LIVE_WITHHELD。

ACI0373 DRAFT：0080材料工作层与append-only审计；SUBMITTED/READ/REPLAYED同事务，读写审计失败关闭。保护本账户历史，记录actor/role/scope/correlation/time/source与payload fingerprint，普通日志不含材料正文/证件。原成功按原key/body审计回读，unknown无确证保留原操作。
