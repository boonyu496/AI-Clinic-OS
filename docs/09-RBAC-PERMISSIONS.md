# RBAC / ABAC 权限基线

状态：`DRAFT v0.1`。P0 UI 以 SOLO/MICRO 为中心，但服务端始终按权限执行，不信任前端隐藏按钮。

## P0 角色

| 能力                         | DOCTOR |      NURSE       |          CLINIC_ADMIN          |
| ---------------------------- | :----: | :--------------: | :----------------------------: |
| 搜索/创建患者                |  允许  |       允许       |              允许              |
| 创建 Quick Visit / Encounter |  允许  |       允许       |              允许              |
| 读取生命体征/过敏史          |  允许  |       允许       |      仅本人具备临床资格时      |
| 录入生命体征                 |  允许  |       允许       |      仅本人兼具医护资格时      |
| 记录未确认过敏史             |  允许  |       允许       |      仅本人兼具医护资格时      |
| 确认/否定过敏或确认 NKA      |  允许  |       禁止       |      仅本人具备医师资格时      |
| 编辑病历草稿                 |  允许  |    限机构策略    |      仅本人具备医师资格时      |
| 确认诊断/正式病历            |  允许  |       禁止       |      仅本人具备医师资格时      |
| 确认正式处方                 |  允许  |       禁止       |      仅本人具备医师资格时      |
| 发药核验（不扣库存）         |  允许  |       允许       |              禁止              |
| 发药/库存/采购入库/盘点      |  允许  |       允许       |              允许              |
| 收费、退款、支出             |  允许  |       允许       |              允许              |
| 临床 AI                      |  允许  | 仅非诊疗辅助范围 |         按本人专业角色         |
| 问诊录音读取与控制           |  允许  |       禁止       | 仅本人兼具医生角色与医师资格时 |
| 用户与机构设置               |  限定  |       禁止       |              允许              |
| 本人界面字体档位             |  允许  |       允许       |              允许              |

`PLATFORM_ADMIN` 不是上表日常临床角色。ACI-0109 仅允许其读取平台管理员空骨架；默认不得查看患者临床内容，不得自授医师资格，也不得通过员工邀请创建该角色。ACI-0210 / ADR-031 允许其管理供应商密钥引用、查看诊所目录与能力健康、并把能力按引用分配给指定 tenant/clinic；**仍禁止**读取患者、病历、处方、录音或收费明细。ACI-0211 已实施该运行时拆分（候选，待统一复核）。

SOLO 模式允许 DOCTOR 完成全部 P0 日常操作；这不意味着医生确认权限可以委托给非医师角色。上表「发药/库存/采购入库/盘点」草稿曾允许单独管理员发药；ACI-0126 发药核验对该动作取更严解释：单独 `CLINIC_ADMIN` 禁止。

Doctor Web（ACI-0156）把 P0 界面拆成四个工作台外壳：医生接诊、护士、诊所管理员、平台管理员。正式员工会话的 `workspaceRole` 由服务器从当前诊所有效角色分配推导；前端不得在缺失时默认医生外壳。SOLO 医生在顶栏切换【临床接诊】/【发药与库存】/【诊所经营】只是视角，不授予额外权限。护士生命体征走既有 `VITAL_SIGN_READ` / `VITAL_SIGN_WRITE`，不使用医生专属临床历史读取。开发/非生产可用本地角色切换器走查外壳；`import.meta.env.PROD` 下必须保持 OIDC fail-closed，禁止把本地视角当成服务器身份。

## 访问条件

除角色外，服务端至少验证：

- `tenant_id` 与 `clinic_id`；
- 用户是否在有效 PractitionerRole/员工关系中；
- Patient/Encounter 是否属于允许范围；
- 动作、资源状态和时间窗口；
- 高风险导出、冲销或管理员操作是否需要加强认证。

患者端角色只访问本人的授权资源，不复用员工端权限。知识编辑与知识审核分离，不能由同一动作直接从上传进入发布。

## ACI-0114 权限（已批准，部分实现候选）

- `VITAL_SIGN_READ`、`ALLERGY_READ`：需要有效 tenant/clinic membership、Patient scope、当前临床资格，并由服务端核验 `X-Care-Encounter-Id` 指向同 scope、同 Patient、`in-progress` 的 Encounter；该 header 本身不授予权限。读取审计失败时不得返回数据。
- `VITAL_SIGN_WRITE`：DOCTOR 或 NURSE；CLINIC_ADMIN 只有在同时具备有效 DOCTOR/NURSE 临床角色和资格时允许。角色名称本身不授权。
- `ALLERGY_RECORD_UNCONFIRMED`：DOCTOR 或 NURSE 可记录 `unconfirmed`；不得确认或自动提升状态。
- `ALLERGY_VERIFY`、`ALLERGY_REFUTE`、`ALLERGY_CONFIRM_NKA`：仅具备 PHYSICIAN 资格的 DOCTOR。SOLO 模式不改变此专业边界。
- `VITAL_SIGN_CORRECT`：仅 `DOCTOR + PHYSICIAN` 或 `NURSE + REGISTERED_NURSE`，并须满足 encounter-bound care relationship、`If-Match`、幂等键与更正理由；不得覆盖原 performer。
- `ALLERGY_CORRECT`：unconfirmed 非 NKA 允许上述医师或护士组合；confirmed、refuted 或 NKA 仅允许 `DOCTOR + PHYSICIAN`；entered-in-error 禁止再次更正。更正不得承担 verification transition，也不得覆盖原 recorder/recordedDate。
- 所有权限由服务端 AuthorizationService 基于 actor、action、tenant、clinic、Patient、Encounter、resource state 与 qualification 判定。未知动作、属性缺失、跨范围或审计不可用均默认拒绝；前端隐藏、浏览器 storage 与 scope header 不能替代授权。

## ACI-0116 临床历史权限

- `CLINICAL_HISTORY_READ`：仅同范围 `DOCTOR + PHYSICIAN + membership`。护士、管理员与 AI 默认拒绝。Patient 必须由当前 Encounter 服务端推导，调用方不得自报患者身份来读取历史。
- 读取审计失败时不得返回任何临床历史数据。空结果不得授权前端显示“无过敏”或“无疾病”。

## ACI-0123 处方草稿与签方权限

- `PRESCRIPTION_DRAFT_READ` / `PRESCRIPTION_DRAFT_WRITE`：同范围 `DOCTOR` 或 `NURSE`。护士可维护草稿，不能签方。ACI-0214：写草稿须绑定本诊所目录项；目录检索仍走既有 `DRUG_CATALOG_READ`。不得用前端药表或手填英文内部编码绕过目录。
- `PRESCRIPTION_SAFETY_EVALUATE`、`FORMAL_PRESCRIPTION_SIGN`、`PRESCRIPTION_DRAFT_DECLINE`：仅同范围 `DOCTOR + PHYSICIAN`。护士、单独管理员、无医师资格或 AI 默认拒绝。ACI-0213 草稿评估只读取服务端临床事实快照，调用方不能提交过敏/年龄/妊娠等 `patientContext`。缺少目录绑定或完整用法时签方门为 `DRAFT_INCOMPLETE`。
- `FORMAL_PRESCRIPTION_PRINT`：同范围 `DOCTOR` 或 `NURSE` 可打印已签署正式处方；单独 `CLINIC_ADMIN` 与 AI 默认拒绝。打印不是签方。
- `DISPENSE_VERIFY`：同范围 `DOCTOR` 或 `NURSE` 可对已签署处方做发药二次核验，读取 Encounter 范围 FEFO 预览，并在核验后执行库存扣减、部分发药、退药与撤销未发剩余。SOLO 医生成功核验写入 `SELF_DISPENSE_VERIFIED`；护士写入 `NURSE_DISPENSE_VERIFIED`。单独 `CLINIC_ADMIN` 与 AI 默认拒绝；普通管理员设置不得打开该能力。签方、保存、安全检查或核验不能代替库存过账。护士仍不得签方。ACI-0216 不把护士纳入 `INVENTORY_STATUS_READ`；发药 FEFO 只经本动作。
- `DISPENSE_LABEL_PRINT`：同范围 `DOCTOR` 或 `NURSE` 可打印已核验且净发数量大于零的发药标签；单独管理员与 AI 默认拒绝。打印不是签方、核验或扣库。
- `DISPENSE_LEAFLET_READ`：同范围 `DOCTOR` 或 `NURSE` 可查看许可说明书摘要；单独管理员与 AI 默认拒绝。说明书不是患者病历。
- `KNOWLEDGE_SOURCE_READ`：同范围 `DOCTOR` 或 `NURSE` 可读取本诊所知识来源清单与出处字段。单独 `CLINIC_ADMIN` 与 AI 默认拒绝，避免把诊所管理后台当成临床知识目录。该授权不授予写知识、签方、发药或复制药典正文。
- `KNOWLEDGE_RELEASE_READ` / `KNOWLEDGE_RELEASE_REVIEW` / `KNOWLEDGE_RELEASE_PUBLISH`：仅同范围 `DOCTOR + PHYSICIAN` 可读取、审核或把本诊所知识参考批次发布为诊所范围 `ACTIVE`。`KNOWLEDGE_RELEASE_PUBLISH` 同时授权 `POST /v1/knowledge/releases/:releaseId/revoke`，把本诊所 `ACTIVE + APPROVED` 标为 `REVOKED`；不新增 RBAC 动作。护士、单独管理员与 AI 默认拒绝。第三方导入者不得审核、发布或撤回自己导入的批次。诊所自撰（`INTERNAL` + `FIRST_PARTY_CLINIC_AUTHORED`）允许同一医师两次显式审核与发布。不得从 `DRAFT` 直接 `ACTIVE`。该授权不授予 L4 推荐、签方、发药或平台公共知识发布。
- `KNOWLEDGE_CLINIC_FORMULA_AUTHOR`：ACI-0235 / WP-4.2 仅同范围 `DOCTOR + PHYSICIAN` 可把本诊所经验方写入 `DRAFT + STAGED`。仅已配置 `TCM` 或 `INTEGRATED` 诊所可写。组成必须引用本诊所已发布 `APPROVED` 且非空正式编码的饮片精确来源。护士、诊所管理员、平台管理员与 AI 默认拒绝。该授权不授予签方、直接 `ACTIVE`、药品信息修正或安全规则会签。未核实写闸对同诊所医师可见且阻新写；已成功回执仅原操作者可恢复。对账 `CONFIRMED_ABSENT` 仅原 actor 按原键执行。
- `KNOWLEDGE_RETRIEVAL_READ` / `KNOWLEDGE_RETRIEVAL_INDEX`：仅同范围 `DOCTOR + PHYSICIAN` 可检索本诊所已发布知识出处，或为现行身份行建立检索索引。护士、单独管理员与 AI 默认拒绝。该授权不授予 L4 推荐、签方、发药，也不允许把患者语料写入知识索引。
- `MEDICATION_CANDIDATE_REQUEST`：ACI-0232 / WP-3.2 仅同范围 `DOCTOR + PHYSICIAN` 可对当前进行中 Encounter **显式请求** L4 用药候选，或将非 `BLOCKED` 条目写入处方草稿。护士、诊所管理员与 AI 默认拒绝。该授权不授予签方、收费或发药；`BLOCKED` 不可点选。
- `BILLING_SERVICE_ITEM_READ` / `BILLING_CHARGE_CREATE` / `BILLING_CHARGE_READ` / `BILLING_CHARGE_POST` / `BILLING_PAYMENT_RECORD` / `BILLING_REFUND_RECORD`：同范围 `DOCTOR`、`NURSE` 或 `CLINIC_ADMIN` 可读取价目、创建收费单、过账、登记现金或外部已确认付款，以及在净已收范围内退款。AI 默认拒绝。护士可收款和退款，仍不得签方，也不得作废收费单或读取日结。
- ACI-0253：SOLO 医生同时持有 `DOCTOR` 与 `CLINIC_ADMIN` 时，`GET /v1/encounters/:encounterId/billing-status` 仍按当前 tenant/clinic 的 `DOCTOR` 身份执行 `BILLING_CHARGE_READ` 并记录读取审计；双角色不扩大权限。错误 tenant/clinic、无有效 membership 或非员工主体在调用 BillingProvider 前返回 403。ERP 写入映射不影响该只读、按诊所隔离的 Encounter 状态聚合，也不得借此绕过收费写入映射。
- `BILLING_CHARGE_VOID` / `BILLING_DAILY_SUMMARY_READ`：同范围 `DOCTOR` 或 `CLINIC_ADMIN` 可对草稿或净已收为零的过账单作废，并读取日结聚合。护士与 AI 默认拒绝。日结差异只显示，不得作为改账授权。
- `TODAY_BOARD_READ`：同范围 `DOCTOR`、`NURSE` 或 `CLINIC_ADMIN` 可读取今日任务板工作视图，含 ACI-0183 读取时叠加的待随访引用。AI 默认拒绝。读取授权不得把投影或随访叠加提升为病历、收费、库存或 Task 事实源；护士仍不得签方。叠加失败不得扩大授权面。
- `INVENTORY_REMINDER_READ`：同范围 `DOCTOR`、`NURSE` 或 `CLINIC_ADMIN` 可读取只读库存效期提醒。AI 默认拒绝。不得扩大医生专用的 `INVENTORY_STATUS_READ`。该授权不授予发药、签方或 Safety Engine 覆盖。
- `DEVICE_MAP_READ`：同范围 `DOCTOR`、`NURSE` 或 `CLINIC_ADMIN` 可读取设备角色到通用打印/HID 通道的映射。AI 默认拒绝。
- `DEVICE_MAP_WRITE`：仅同范围 `CLINIC_ADMIN` 可写入设备映射。医生、护士与 AI 默认拒绝。不得登记厂商 SDK 或具体型号。
- `CLINICAL_DRUG_ERP_MAPPING_READ`：同范围 `DOCTOR`、`NURSE` 或 `CLINIC_ADMIN` 可读取本诊所临床药品与 ERP 商品映射结果。AI 默认拒绝。跨诊所映射视为不存在。
- `CLINICAL_DRUG_ERP_MAPPING_WRITE`：仅同范围 `CLINIC_ADMIN` 可确认或停用映射。必须人工确认，不得按药名自动绑定。写映射不授予签方或发药。平台管理员映射页后置。ACI-0215：`DRUG_CATALOG_READ` 同时允许同范围 `CLINIC_ADMIN` 检索目录以便确认映射，仍不得签方。
- `PRINT_RETRY` / `BARCODE_SCAN`：同范围 `DOCTOR` 或 `NURSE` 可记录/重试打印并提交 HID 扫码查找。单独管理员与 AI 默认拒绝。打印重试不是签方；扫码不是发药或收费。
- `BILLING_OPENING_RECEIVABLE_IMPORT`：同范围 `DOCTOR` 或 `CLINIC_ADMIN` 可导入期初应收。护士与 AI 默认拒绝。该授权不得用于绕过普通就诊收费的 ERP Item Price。
- `DISPLAY_PREFERENCES_READ` / `DISPLAY_PREFERENCES_WRITE`：同范围 `DOCTOR`、`NURSE` 或 `CLINIC_ADMIN` 可读取或更新本人界面字体档位。AI 默认拒绝。不得读写其他 principal，不得把该偏好提升为患者、病历或打印模板事实。
- `PLATFORM_ADMIN_WORKSPACE_READ`：仅 `PLATFORM_ADMIN` 可读取平台管理员工作台。产品范围含诊所目录、能力状态、密钥版本/轮换状态和诊所能力分配；仍不授予患者临床内容读取，不得自授医师资格。单独医生、护士、诊所管理员与 AI 默认拒绝。
- `CLINIC_ADMIN_WORKSPACE_READ`：仅同范围 `CLINIC_ADMIN` 可读取诊所管理员空骨架。该授权不授予签病历、诊断或处方。
- `NURSE_WORKSPACE_READ`：仅同范围 `NURSE` 可读取护士空骨架；进入空骨架不要求 `REGISTERED_NURSE`。护士仍不得签诊断、正式病历或处方。
- 医生空骨架复用既有 `DOCTOR_WORKSPACE_READ`（同范围 `DOCTOR + PHYSICIAN`）。护士、诊所管理员、平台系统管理员与无医师资格医生默认拒绝。
- 四类内部工作台互相排斥：前端隐藏路由或 `x-role` 不能替代服务端拒绝。员工邀请仍只允许 `DOCTOR`、`NURSE`、`CLINIC_ADMIN`。

## ACI-0198 T-01 身份开通与资格核验

- `verifyQualification` 是 IdentityAndAccess 的具名 API。`DOCTOR` 角色本身不能签病历或签方；必须有同范围已审核、有效的 `PHYSICIAN` 投影，且 `practitionerReference` 为 `PractitionerRole/*`。
- `QUALIFICATION_VERIFY`：同范围 `DOCTOR` 或 `CLINIC_ADMIN` 可提交核验请求；激活 `PHYSICIAN` 仍要求操作者本人已有 `PHYSICIAN`。护士不得把医师资格授给自己或他人。
- `CLINIC_ONBOARD`：同范围 `CLINIC_ADMIN` 可按 D-01 复制 1 医 + 可选护士。空诊所首次开通仅在服务器 `IDENTITY_ONBOARDING_BOOTSTRAP_ENABLED` 且已验证 OIDC issuer/subject 与医师锚点一致时允许。姓名、电话、Practitioner 资源 id 不能当身份锚点。
- `CREDENTIAL_ROTATE`：仅同范围 `CLINIC_ADMIN` 可登记 MFA 加密密钥、OIDC client secret 或 Postgres 口令的版本递增。请求体不得携带密钥材料。本动作不是成都生产 Dex 装配授权。
- 实验室 Dex 与 `clinic-preview.boonai.cn` 不得当作生产 IdP。

- 前端隐藏「签署正式处方」不能替代服务端拒绝。Feature flag 不得关闭签方资格或 Safety Engine 阻断。

## ACI-0117 问诊录音权限

- `CLINICAL_SCRIBE_READ` 与 `CLINICAL_SCRIBE_CONTROL` 均要求同范围 `DOCTOR + PHYSICIAN + active membership`。转写读取走 READ；说话人标注、修订、转写生成与 working-layer 草稿生成走 CONTROL。当前不向 NURSE、单独 CLINIC_ADMIN、AI 或患者端开放。
- Encounter 必须由服务端临床 gateway 在 tenant/clinic scope 内读取，Patient 由 Encounter 派生。跨范围、无资格、无 membership 或调用方自报身份均不能授权。
- 获得权限不等于获得同意：每次启动还必须验证当前 `APPROVED` consent material 的 version/hash 与主动确认。暂停、停止、撤回和手工病历能力不得被 feature flag 绕过。

## ACI-0199 录音/转写运行时权限

- `PROVIDER_SECRET_MANAGE`：已退役。`allowedRoles` 为空，任何角色默认拒绝。
- `SCRIBE_CONSENT_MATERIAL_REGISTER` 仅允许同范围 `DOCTOR + PHYSICIAN` 登记已批准告知全文。诊所管理员不能代签。
- 配密钥或登记告知不等于录音已启用：问诊录音仍须服务端核对已分配能力、批准材料、加密存储与运行时 ASR。Feature flag 不得关闭这些门禁。

## ACI-0226 远程采音设备权限

- `/scribe-capture`、设备待命、心跳、命令确认、分片上传和 finalize 全部复用 `CLINICAL_SCRIBE_READ/CONTROL`，要求可信 principal 在精确 tenant/clinic 中同时具有 active `DOCTOR`、active membership 和 `PHYSICIAN`。NURSE、CLINIC_ADMIN、PLATFORM_ADMIN、AI、跨诊所或浏览器自报角色默认拒绝。
- 设备 ID 不是权限凭据。每次读取或写入必须同时匹配 tenant、clinic、doctor、Encounter、session 和 device；同一医生的另一设备不能接管进行中会话。
- 手机页面不获得患者姓名、病历正文、转写或草稿。电脑端完成本次患者核对和版本化录音同意；手机的首次麦克风授权不能代替每次同意。
- 录音拒绝、撤回、断线、Provider 故障或手机页面被系统回收不得撤销手工病历权限，也不得授予自动诊断、病历确认、签方、收费或发药权限。

## ACI-0211 Provider 密钥所有权（运行时候选）

2026-09-13 所有者修正：供应商密钥只由平台管理员配置。ACI-0211 已把运行时拆分如下；独立复核延后到统一复核，不得自我最终验收。

- `PROVIDER_SECRET_PLATFORM_MANAGE`：仅 `PLATFORM_ADMIN` 可提交供应商密钥。语音转写供应商固定为科大讯飞；大模型供应商为 `DEEPSEEK` 或 `OPENAI_COMPATIBLE`，二者不得混用。`CLINIC_ADMIN`、医生、护士、跨 tenant/clinic、AI 与客户端自报角色默认拒绝。响应不得回显密钥。
- `PROVIDER_CAPABILITY_STATUS_READ`：仅本诊所 active `CLINIC_ADMIN` 可读取脱敏能力状态（`AVAILABLE / UNAVAILABLE / DEGRADED / DISABLED`、供应商显示名、版本、更新时间）。不得返回密钥、密钥片段或测试材料。
- `CLINIC_CAPABILITY_ASSIGN`：仅 `PLATFORM_ADMIN` 可按引用把已配置能力分配给指定 tenant/clinic。不得复制明文。医生端只消费分配结果。
- 旧 `POST /v1/clinic-admin/provider-secrets` 稳定拒绝 `403 PROVIDER_SECRET_CLINIC_WRITE_FORBIDDEN`。
- `PLATFORM_ADMIN` 获得密钥管理权不等于获得 `ENCOUNTER` / `PATIENT` / 收费明细读取权。跨诊所页面只显示运营健康。
- Feature flag 不得把密钥写权限交回诊所管理员，也不得关闭审计失败关闭。

ACI-0224 / ADR-033 增加平台运营动作：

- `PLATFORM_TENANT_PROVISION`：仅服务端可信身份中的 active 全局 `PLATFORM_ADMIN` 可创建新租户与首家诊所，初态固定为 `PENDING_CONFIGURATION`。
- `PLATFORM_CLINIC_DIRECTORY_READ`：仅平台管理员读取不含患者、病历、处方、录音正文或收费明细的运营目录。
- `PLATFORM_CLINIC_LIFECYCLE_MANAGE`：仅平台管理员登记/核验外部引用并执行激活、停用、恢复。目标 tenant/clinic 参数不能作为权限证明。已运行但未核验（含 `LEGACY_UNVERIFIED`）的诊所可在保持 `ACTIVE` 时补核验；不得把未核验诊所的密钥保存按钮做成仅前端可点、服务端仍 409 的假通路。
- `PENDING_CONFIGURATION` 或 `SUSPENDED` 诊所的临床、库存、财务和一般运营写入由服务端统一阻断；前端隐藏按钮不构成安全边界。
- ACI-0225：`PLATFORM_OPERATIONS` 使用独立 `authorizePlatformRequest`。它不要求目标诊所 membership，也不读取 `x-tenant-id` / `x-clinic-id` 作为授权输入；URL/body 只标识目标资源。无 active `PLATFORM_ADMIN`、身份解析失败或授权组件未配置均失败关闭。该全局角色仍不获得任何患者、Encounter、收费或库存明细权限。
- ACI-0234：`CLINIC_MEDICAL_PROFILE_READ` 允许同范围 `DOCTOR`、`NURSE`、`CLINIC_ADMIN` 读取派生医学类型。`CLINIC_MEDICAL_PROFILE_MANAGE` 仅 `PLATFORM_ADMIN` 可写入冻结 `medicine_type`。诊所员工、护士、医生、AI 不能改类型。Feature flag 不得关闭该服务端门禁，也不得把 UI 隐藏当作授权。未配置诊所不得被猜成中医系统。

## ACI-0212 会话恢复

- `STAFF_SESSION_CREATE` 与 `STAFF_SESSION_SELF_REVOKE` 允许当前 tenant/clinic 的 active `DOCTOR`、`NURSE`、`CLINIC_ADMIN` 或 `PLATFORM_ADMIN`。成功后服务器设置 HttpOnly 恢复 cookie。平台管理员可进入自己的工作台，仍不得创建诊所员工邀请、代管他人会话、读取患者或签署处方。
- `GET /v1/staff-identity/sessions/current` 可用恢复 cookie 重建 principal；不得凭浏览器自报角色或 localStorage 令牌进入工作台。
- 过期、撤销、MFA 未完成或诊所范围不匹配必须退出临床页。Cookie 不是临床读取授权的额外扩大。

本节核心权限与 [ADR-008](./adr/ADR-008-VITAL-SIGNS-ALLERGY-SAFETY-CONTRACT.md) 已获临床安全批准；新增的 care relationship 与 correction 权限细节来自 [ADR-008 补充 01](./adr/ADR-008-ADDENDUM-01-CORRECTION-AND-CARE-RELATIONSHIP.md)，当前仍待临床安全批准和独立复核。真实身份系统和 care relationship 仍未集成验证。密钥所有权以 [ADR-031](./adr/ADR-031-PLATFORM-ADMIN-PROVIDER-SECRETS-AND-CLINIC-CAPABILITY.md) 为准。该 ADR 已获所有者授权实施 ACI-0211 开发/测试范围；独立复核延后到统一复核，不得写成 `PRODUCTION-READY` 或 Accepted 生产决策。

## ACI-0178 接诊完成权限

- `ENCOUNTER_COMPLETE` 仅允许精确 tenant/clinic 范围内具有有效 `DOCTOR` 岗位、`PHYSICIAN` 资格、active membership 与 `PractitionerRole/*` 绑定的本人执行。护士、诊所管理员、平台管理员、AI、跨范围或资格过期主体均默认拒绝。
- 权限通过不代表前置项通过；服务端仍必须核验身份、正式临床事实、收费与发药/库存状态。前端按钮可见性或本地任务行状态不能授权或替代服务端判断。

## ACI-0179 正式诊断确认权限

- `CONDITION_CONFIRM` 仅允许精确 tenant/clinic、Patient、当前 Encounter 范围内具有有效 `DOCTOR` 岗位、`PHYSICIAN` 资格、active membership 与服务端可信 `PractitionerRole/*` 绑定的医生本人执行。
- 护士、诊所管理员、平台管理员、AI、跨范围、资格过期或缺少 PractitionerRole 的主体默认拒绝。SOLO 模式不放宽此边界。
- 客户端不能授权、代签或选择较低确认状态；服务端固定正式资源为 active + confirmed，并重新核验 Encounter/Patient scope。前端隐藏按钮、展示状态或调用方提交的 actor/scope 字段均不能代替服务端授权。

## ACI-0181 员工预约权限

- `APPOINTMENT_READ`、`APPOINTMENT_CREATE`、`APPOINTMENT_ARRIVE`、`APPOINTMENT_CANCEL` 仅允许当前 tenant/clinic 的 active `DOCTOR`、`NURSE` 或 `CLINIC_ADMIN` 员工；`PLATFORM_ADMIN`、AI、跨范围或失效 membership 默认拒绝。
- 创建 Appointment 还必须提交由同一可信 actor 对同一 Patient 执行人工确认所得的有效 receipt。角色授权、前端候选选择或手机号相似均不能代替患者确认。
- 到诊与取消权限不授予临床确认权；`arrived` 不代表已开始 Encounter。开始接诊时仍须走 Quick Visit 的患者人工确认和独立服务端门禁。

## ACI-0182 员工随访权限

- `FOLLOW_UP_READ` 允许当前 tenant/clinic 的 active `DOCTOR`、`NURSE`、`CLINIC_ADMIN`；`FOLLOW_UP_CREATE` 与 `FOLLOW_UP_COMPLETE` 只允许同范围 `DOCTOR`、`NURSE`；`FOLLOW_UP_CANCEL` 允许医生、护士或诊所管理员纠正/终止任务。
- `PLATFORM_ADMIN`、AI、跨范围、失效 membership 与调用方自报 role/scope 默认拒绝。创建时还必须重读 Encounter 并确认其 Patient 与请求一致。
- 随访权限不授予诊断、病历确认、签方、收费、发药或患者消息权限；SOLO 复合角色仍需执行独立显式动作。
- ACI-0183 今日任务板待随访桶复用既有 `TODAY_BOARD_READ`，不另开随访写权限；读取叠加不得调用 `FOLLOW_UP_LIST` 写审计以免拖垮整板。正式随访读写仍走 `/v1/follow-ups` 与 `FOLLOW_UP_*`。

## ACI-0283 平台身份自身 MFA（候选返修）

`MFA_TOTP_MANAGE` 包含 `PLATFORM_ADMIN` 的自身设置与确认；目标身份由已验证 principal.id 决定，仍须精确 tenant/clinic membership。不得按调用者指定的身份管理他人 MFA，不授予临床访问或资格。TOTP 加密、确认、会话强制验证与审计失败关闭保持原合同。此角色遗漏修复的本地测试不等于云端实测或最终验收。

## 药品导入权限候选（2026-10-07）

药品资料与供应商登记复用 `DRUG_CATALOG_WRITE`（现有授权目录中的 CLINIC_ADMIN 或 PLATFORM_ADMIN，且必须具备当前诊所有效 membership）；进货核对/草稿更新/确认收货复用 `DRUG_INTAKE_WRITE`（NURSE 或 CLINIC_ADMIN）；货位维护复用 `DRUG_SHELF_LOCATION_WRITE`。所有接口核验可信 principal、active tenant/clinic membership、当前资源与状态；调用方自报角色不授权。SOLO 医生采用既有复合角色配置，不自动授予权限。审计角色取当前范围的实际允许角色，不能取另一诊所首个 assignment。建档/经营候选不自动生成临床药品映射，独立人工映射遵循 ADR-032；库存收货不授予处方签署权。见 [实施报告](governance/DRUG-IMPORT-IMPLEMENTATION-2026-10-07.md)。

2026-10-07 原单修订复用 DRUG_INTAKE_WRITE，仍受 tenant/clinic、草稿版本、单据状态、持久操作租约约束；不能因此扩大已提交记录修改或财务权限。供货公司选择和金额再次确认由操作者进行；不新增发票/应付/付款权限。实验室 API 只允许原生未提交 Purchase Receipt 更新，正式发布仍需生产字段和最小权限独立验证。

## 2026-10-08 ACI-0317软件后继

W03继续保留专属GLOBAL平台角色；本人MFA复用现有服务端授权，不授予患者/签方权。

## ACI-0319 W07 员工显示投影（候选）

0077可空display_name及数据库mapper只用于显示；权限、本人会话、MFA、租户/诊所和FHIR资格投影判定保持。名字不授予医师权限，原病例文本和OIDC自报name不得替代执业事实。真实Dex/FHIR核对仍待授权验证。详见[W07修复](./governance/ACI-0319-STAFF-DISPLAY-AND-TODAY-BOARD.md)。


## ACI-0367 W04范围暂存与审核后继（DRAFT）

新增DIAGNOSIS_CATALOG_STAGE允许诊所DOCTOR/CLINIC_ADMIN；READ/REVIEW要求同scope active DOCTOR+PHYSICIAN+membership。服务端principal和应用服务双层核验。caller proof不授权，SOLO医师技术导入与显式审核分开。 完整合同见[ACI-0367](governance/ACI-0367-W04-SCOPED-STAGING.md)。批准仍STAGED/不可正式诊断，无患者或FHIR/ERP写入；独立验收、真实资料和医师会签、正式启用/E2E待证，GO_LIVE_WITHHELD。

ACI0373 DRAFT：材料暂存/本人历史按DIAGNOSIS_CATALOG_STAGE，医师适用性额外DIAGNOSIS_CATALOG_REVIEW及有效当前scope PHYSICIAN/PractitionerRole；actor/scope从可信身份，预期账户/诊所仅做相等校验不授权。草稿永不生效资格/用途/会签。
