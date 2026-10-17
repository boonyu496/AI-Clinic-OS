# 测试策略

状态：`BASELINE v0.1`。

## 层次

- Unit：纯映射、验证、单位换算、FEFO、权限与 Safety 规则；
- Integration：Medplum ↔ Integration、Integration ↔ ERPNext、AI ↔ Knowledge；
- Contract：OpenAPI、FHIR profile、ERP DocType 与事件信封；
- E2E：从患者搜索/建档到 Encounter、收费、发药、库存扣减；
- Clinical Safety：固定病例和禁止行为回归；
- Recovery：重试、重复事件、乱序事件、平台中断和恢复。

## 每个切片的最低门禁

```text
lint
typecheck
unit/integration tests
production build
contract validation (when applicable)
```

## Patient / Quick Visit 固定场景

- 精确患者号匹配；
- 同名不同人；
- 手机号缺失或重复；
- 模糊候选必须人工确认；
- 无可靠候选时创建新患者；
- 重复 Idempotency-Key 不重复建 Patient/Encounter；
- Appointment 关闭时仍可创建 Encounter；
- 跨 tenant/clinic 访问被拒绝并审计。

## 库存固定场景

覆盖同药不同批次、FEFO、盒/板/片 Decimal 换算、中药 kg/g、取消处方不扣库存、正式发药扣减、撤销/退药、盘盈盘亏、过期/隔离、负库存拦截、多库位、停用与重复导入。

## 临床安全固定场景

覆盖过敏、妊娠、儿童、老人、肝肾功能、重复用药、相互作用、剂量异常、禁忌与红旗症状。必须额外验证 AI 能拒答、AI 草稿不能自动签署、AI 不能生成正式处方或触发发药。ACI-0124 固定套件位于 `services/integration/src/domain/clinical-safety-regression.suite.test.ts`，并覆盖未签署/AI 草稿不得打印成正式处方。ACI-0126 在同一套件证明未签署/AI 草稿不得进入发药核验。ACI-0128 在同一套件证明未签署/AI 草稿不得打印发药标签。

## 当前自动化

- Doctor Web：临床平台 readiness、未配置门禁、既有 Patient 人工确认、无匹配时最小建档 + Direct Encounter；
- Integration API：liveness/readiness、correlation ID、scope/header 验证、幂等键和未配置 fail-closed；
- Patient confirmation：跨 tenant、跨 actor、跨 patient 回执冒用，五分钟超时、跨 Encounter 请求重放、缺失回执与绑定审计故障均在 Encounter 写入前失败关闭；
- Encounter read access audit：GET /v1/encounters/:encounterId 读取时记录 `ENCOUNTER_SUMMARY_VIEWED`；审计仓储未配置或写入失败时返回 503 失败关闭且不向客户端泄露接诊数据；
- ACI-0114 contract gate（部分实现候选）：固定 LOINC/UCUM 全组合、非法/自由文本单位、NaN/Infinity、血压缺项、服务端 performer、未来时间与 provider DTO 校验已有定向测试；真实 FHIR Profile 验证待 Medplum 集成环境；
- ACI-0114 permission/audit（部分实现候选）：NURSE verify 拒绝、岗位与临床资格精确配对、`PractitionerRole` 缺失拒绝、读审计失败零泄露、intent 失败零 Medplum 调用、outcome unknown 与运行时周期对账已有测试；care relationship 候选已冻结为服务端校验 `X-Care-Encounter-Id` 指向同 scope/Patient 的 `in-progress` Encounter，尚待批准、实现及真实 OIDC/Medplum 回归；
- ACI-0117（实现候选）：覆盖 consent material schema/hash/失效、attestation version/hash/时间窗、录音状态机、陈旧 version、启动幂等、仅 DOCTOR + PHYSICIAN、审计失败补偿、AES-256-GCM 测试容器、撤回删除/删除失败、到期批量 claim/delete、公开 DTO 最小化，以及 Doctor Web 未配置降级、主动勾选和状态文字。测试 fixture 不构成隐私批准；真实 PostgreSQL/OIDC/对象存储/KMS、麦克风/音频、生产调度器、ASR 和生产 E2E 仍待后续独立验证。
- ACI-0199 T-02 软件切片：旧诊所写入口已关闭；诊所 GET 只回显脱敏能力状态。护士 403。真实 ASR、生产告知全文、KMS/对象存储与生产 E2E 仍 NOT_RUN。
- ACI-0211 / ADR-031 运行时候选：`PLATFORM_ADMIN` 可分别保管讯飞 ASR 与境内大模型密钥；`CLINIC_ADMIN` / 医生 / 护士对写 API 403；旧 `POST /v1/clinic-admin/provider-secrets` 为 `403 PROVIDER_SECRET_CLINIC_WRITE_FORBIDDEN`；状态 API 永不回显密钥；平台管理员读取患者 403；审计失败 503。讯飞 LFASR 与 OpenAI 兼容草稿生成器仅 mock HTTP 单测，默认运行时仍 fail-closed。不得标为 `INTEGRATION-VERIFIED` 或 `PRODUCTION-READY`。独立复核延后到统一复核。
- ACI-0224 / ADR-033：覆盖诊所开通初态、外部绑定核验后激活、非法状态跃迁、可恢复停用、非 ACTIVE 业务写阻断、平台密钥按目标诊所分配、服务端解封与 LLM 合成 HTTP 契约、密钥不回显及管理员页面。真实讯飞/LLM 账号、真实麦克风浏览器 E2E、迁移实验室和生产 KMS 仍须独立验证；默认测试不得提升为 `INTEGRATION-VERIFIED`。
- ACI-0225：增加音频上传幂等与事务审计失败回滚、转写 replay 不二次调用 ASR 且收敛删除、retention pending 重试/数据库 lease、音频及平台密钥 AAD scope 篡改、endpoint 精确 allowlist/private DNS/redirect、legacy `LEGACY_UNVERIFIED` provenance、平台 header 伪造/跨目标授权、业务 operational guard 与 rollback precheck。PostgreSQL 实验须从 `template0` 空库执行 0001–0039、ledger 重放和故意失败事务回滚；本地 fake、实验室或 implementer 自验均不构成独立验收、真实 Provider `INTEGRATION-VERIFIED` 或生产就绪。
- ACI-0226：单元层覆盖设备离线阈值、命令确认状态机、真实活动时长单调、30 分钟/1MiB/64MiB 上限、分片 SHA-256、连续性和 PCM/WAV 合并；仓储层覆盖同医生单设备/单活动 run、跨 tenant/clinic/doctor/device 拒绝、命令与分片重放、不同内容冲突、AES-GCM AAD scope 篡改及审计失败回滚。路由合成测试使用两个独立身份上下文模拟电脑与手机，完成 arm→START ack→分片→STOP→尾片→finalize→`DRAFT_AI_GENERATED`，并证明 finalize 重放不产生第二草稿。故障矩阵覆盖隐藏页、三次心跳失败、刷新重启、命令超时、尾片失败、缺片、Provider 超时、同意撤回及手工病历持续可用。真实 Android Edge 当前稳定版和前一主版本、HTTPS 权限、Wake Lock、前台 30 分钟录音属于独立验收，未执行时必须明确 `NOT TESTED`；fake/实施者自验不得提升为真实 Provider 或 E2E 验证。
- ACI-0118（实现候选）：通过 Provider seam 测试覆盖 runtime-locked 默认失败、SYNTHETIC_TEST_ONLY fake 防御性复制、时间戳/置信度/uncertainty 保留，以及空白文本、非法置信度、负数/反向/重叠/乱序/超时长时间戳、稳定 Provider 失败、未知敏感错误脱敏和非法 scope 输入。该套件不调用网络、不处理音频字节，也不证明任何真实 ASR Provider 集成；D-03 与运行时门禁仍待完成。
- ACI-0119（实现候选）：覆盖默认 UNKNOWN 说话人、手工标注、修订保留 originalText/uncertainty、runtime-locked ASR/草稿生成 fail-closed、SYNTHETIC_TEST_ONLY 草稿仅 `DRAFT_AI_GENERATED`、审计不含转写正文、Nurse 拒绝走既有 CONTROL 权限，以及 Doctor Web 在转写不可用时继续手工病历。fake 与 locked adapter 不证明真实 LLM/ASR 集成。
- ACI-0114 allergy safety：空集合返回 `NOT_ESTABLISHED`、具体过敏只创建 unconfirmed、NKA 与 active 过敏冲突、version-aware verify 已覆盖；ACI-0140 进一步要求真实 Medplum 风格的 opaque `meta.versionId` 经公开 route 原样传递，并拒绝空白、控制字符、引号、反斜杠及超长 token；更正继续要求严格 action payload、`If-Match`、状态感知权限、保留原 recorder、禁止 correction 承担 verification transition；
- ACI-0114 correction/care relationship（待实现）：覆盖缺失/伪造/mismatch/cross-scope/closed Encounter、岗位资格错配、读审计失败零数据、AMEND/ENTERED_IN_ERROR strict schema、原 performer/recorder 保留、NKA 与 verification-transition 旁路、If-Match 缺失/非法/陈旧、幂等冲突、intent/outcome 故障和对账；单元 fake 不替代真实 PostgreSQL/Medplum/OIDC 验证；
- ACI-0114 recovery（部分实现候选）：重复 key payload 冲突、成功/PENDING 重放、timeout-after-success、outcome 审计失败与同一散列引用周期对账已有端口/仓储测试；单个失败候选不会阻塞同批后续候选。重复/乱序 outcome 的真实 PostgreSQL 并发与 Medplum 5xx 注入待集成环境；
- ACI-0187 T-09 第一候选：`pnpm --filter @ai-clinic/integration test:t09-reliability` 汇总正式病历、Condition、Encounter 完成、签方、发药、库存和收费的 11 个默认合成契约套件。新增红绿回归证明收款/退款 timeout-after-success 与同 key 并发复用同一 ERP 操作身份、`OUTCOME_UNKNOWN` 不会被迟到失败移出对账集合、签方成功审计失败后同 key 返回既有签署且不二次同步 MedicationRequest。默认矩阵仍使用受控边界 fake；Docker/实验室不可用时，真实 PostgreSQL 并发、Medplum 5xx/断网和 ERPNext timeout 注入必须保持 `NOT_RUN`，不得提升为 `INTEGRATION-VERIFIED` 或 T-09 完成。
- ACI-0206 T-09 live 注入切片：`test:live-reliability` 证明仍缺的真实边界注入目录、同一幂等键冲突失败关闭、禁止自动修复、live PostgreSQL/Medplum/ERPNext 保持 WITHHELD。不重写 ACI-0187，不构成 `INTEGRATION-VERIFIED` 或 T-09 完成。
- ACI-0116 clinical history：空集合不得解释为 NKA/无疾病、护士拒绝 `CLINICAL_HISTORY_READ`、审计失败零泄露、Encounter 绑定 Patient 推导、未确认记录不得提升为已确认事实；默认测试使用 fake/contract。合成 Medplum live 套件在 `ACI0139_LIVE_INTEGRATION=true` 时覆盖确认后历史投影与跨范围 404；不得把 fake 标为第三方运行时通过。ACI-0171 回归：`Practitioner/` 资格前缀必须 403，`PractitionerRole/` 才允许读取；cloud-test 种子不得再写入 `Practitioner/`。
- ACI-0121 drug dose profile：十进制强度字符串、禁止浮点/`UNKNOWN` 单位、缺失规格省略字段、不完整规格失败关闭、`0004`/`0005` 文件名保持目录与库存快照、`0014` 剂量规格表为空且不写入处方。
- ACI-0122 Safety Engine：空规则包全族弃答且不得 PASS；过敏未建立不得视为 NKA；过敏/禁忌/相互作用/重复/剂量/年龄/妊娠/肝肾/途径/频次/疗程/专业权限/红旗固定场景；单位不一致弃答不做换算；护士拒绝评估；审计失败 503 且不返回结果。合成夹具 `SYNTHETIC_TEST_ONLY` 不构成商业药典或生产临床正确性。
- ACI-0155 第一方 P0 核心规则包：签名 JSON 哈希强校验；目录内常用药无冲突 `PASS`；青霉素/头孢交叉过敏、华法林+阿司匹林、NSAID 重复、喹诺酮 <18 岁、ACEI 妊娠、单次/日极量 `BLOCKED`；目录外 `DRUG_NOT_COVERED` 弃答；对乙酰氨基酚不得编入 NSAID 重复组。不构成 PRODUCTION-READY 或法定说明书版权转载。
- ACI-0200 T-03 规则治理切片：生产针脚拒绝同一 version 原地改写、跨版本复用旧 hash、无诊所医生确认的新包；新 version+新 hash 只记为待会签候选，不得自动加载。已会签 v1 上阿莫西林儿科/妊娠/肝肾受损未写入规则必须 `ABSTAINED`；喹诺酮 <18 与 ACEI 妊娠仍 `BLOCKED`；成人口服阿莫西林与无 maxAge 的老年路径仍 `PASS`。不改 `clinic-p0-core-v1.json`，不构成 T-03 完成或 PRODUCTION-READY。
- ACI-0123 处方草稿与显式签方：`PUT` 保存永不签方；护士可写草稿但签方 403；无医师资格/管理员 403；`BLOCKED` 不可覆盖；`ABSTAINED` 须 `SAFETY_INCOMPLETE_ACKNOWLEDGED`；审计失败 503 不返回签方结果；正式 MedicationRequest 同步未配置 503。不覆盖打印或发药。
- ACI-0213 R3 安全事实快照：草稿评估拒绝客户端 `patientContext`；年龄从 `birthDate` 计算；空过敏史不是 NKA；NKA 与活动过敏冲突；不完整检查族不得 PASS 且 UI 不得显示「核心安全规则已覆盖」；事实变化后旧 snapshot hash 失效。不改 `clinic-p0-core-v1.json`。不构成 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
- ACI-0237 当前用药安全事实快照（P1-A）：服务端安全事实快照中的当前在用药（`CURRENT_MEDICATION`）读取租户范围内活动 `MedicationRequest`（`status=active`）；活动用药缺少编码（`drugCode` 为空）或列表查询达单页上限截断（`CLINICAL_RECORD_PAGE_OVERFLOW`）时必须失败关闭，检查族判定为 `NOT_ESTABLISHED`，不得视为无在用药；安全引擎对未建立在用药状态必须对重复治疗和药物相互作用产生双重 `ABSTAIN`；处方草稿评估与 L4 用药候选路由在遇到活动在用药发生 `DUPLICATE_THERAPY_DRUG` 或 `INTERACTION_MATCH` 时返回 `BLOCKED` 且阻断签方/应用。
- ACI-0214 R4 快速处方录入：医生用中文/拼音/商品名检索 `GET /v1/drugs`；处方行必须绑定本诊所目录 `catalogItemId` 与已建立的 `clinicalCode`；途径/频次/单位/总量无隐藏 `oral/once/1` 默认值；服务端盖章中文用法标签；打印候选 `d05-rx-print-v2`。空临床编码、目录外药品或不完整用法失败关闭。不建立临床-ERP 映射（R5）。不改已会签规则包。不构成云目录回填或 `E2E-VERIFIED`。
- ACI-0215 R5 临床-ERP 映射：唯一 ACTIVE 映射只读展示 ERP 商品/规格/发药单位；无映射、歧义、停用、跨诊所或编码不一致不得库存发药，且不得查询 ERP 库存。诊所管理员人工确认；医生护士不能写映射。核验记录盖章 mapping version。不按药名自动绑定。不实现 FEFO 选批（R6）。不改已会签规则包。不构成 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
- ACI-0216 R6 FEFO 发药候选：已签处方 + UNIQUE 映射后 `GET dispense-verification` 自动返回 FEFO 推荐批次/效期/可用量/分配量；默认最早有效期可用批次；核验与过账 payload 绑定 allocation identity；快照版本变化 `409 FEFO_SNAPSHOT_STALE`。过期/隔离/召回/不足/换算缺失/ERP 不可用阻断。普通流程不得手填批次、效期或库存主数据。护士不扩大 `INVENTORY_STATUS_READ`。核验、扣库、打印标签仍分离。FEFO 不影响开方或 Safety Engine。不改已会签规则包。不构成 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
- ACI-0217 R7 医生端收口：首页主入口为直接接诊与继续接诊（含患者姓名和阶段）；建档后直进工作区；五步可点击定位；普通视图隐藏 Encounter UUID / clinic-local；操作者显示服务端姓名与角色；正式病历确认仅在草稿已保存、版本明确且未改时启用；收费列表展示中文名称、单价、数量、小计、付款方式和欠款，内部 Item ID 进详情。不猜测医保/自费。不合并签方、发药核验、库存过账、收费过账或付款。不改已会签规则包。不构成 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
- ACI-0218 R8 知识来源与合成契约：`GET /v1/knowledge/sources` 空目录/过期/冲突/出处不足返回结构化弃答，不编造药典或指南正文；医生可一键展开出处；说明书摘要带同一出处字段；讯飞转写 confidence `<0.2` 为 `AMBIGUOUS`、`<0.6` 为 `LOW_CONFIDENCE`。合成 P0 契约测试核对 `cloud-full-workflow.spec.ts` 仍覆盖直接接诊→正式病历→诊断→安全检查→签方→发药核验→库存扣减→收费→完成接诊。知识/ASR 不可用不得阻断手工路径。不接真实 ASR/药典供应商。不改已会签规则包。不构成云 E2E 或 `PRODUCTION-READY`。
- ACI-0167 durable 临床写仓储组成：`DATABASE_URL` 齐全时装配 Postgres 病历草稿、处方草稿、本地药品目录与 Lite 库存状态；无数据库保持 unconfigured。不覆盖签方规则或云部署。
- ACI-0168 durable 患者确认回执：`DATABASE_URL` 齐全时装配 Postgres 五分钟回执；跨范围/过期/已绑定失败关闭；幂等键只存哈希；健康检查 `patientConfirmation` 不把内存门算作生产路径。不覆盖签名 JWT 或云部署。
- ACI-0172 工作台身份确认显示：Encounter 创建后尽最大努力写回 `encounter_id`；工作台按 Encounter 查找覆盖 `recorded`/`not-recorded`；查找失败保持 `not-recorded` 且不 503；Doctor Web 按字段展示，不硬编码未记录，不返回回执 UUID。历史 `encounter_id IS NULL` 保持未记录。不把确认写成 Patient 临床事实。
- ACI-0173 工作台正式病历确认：保存继续 `PUT /note-draft`，不得 `POST /note-confirm`；未保存草稿点确认只报错；显式「确认正式病历」带 `Idempotency-Key` 调用既有 ACI-0115 端点；确认后只读且与草稿可区分。不覆盖补正/作废。
- ACI-0174 工作台处方签方状态：保存继续 `PUT /prescription-draft`，不得 `POST /prescription-sign`；加载已签署草稿不得再 POST 签方；显式「签署正式处方」带 `Idempotency-Key` 调用既有 ACI-0123 端点；任务行区分无草稿/草稿未签署/已签署。空过敏不得视为 NKA。不覆盖诊断确认或收费发药任务行。
- ACI-0175 工作台收费/发药任务行：收费状态只按当前 Encounter 绑定的普通就诊收费单聚合，其他 Encounter 与期初应收不进入；接口不返回金额或收费行；未配置/失败不得显示已收费。Doctor Web 新建收费单必须携带当前 Encounter ID。发药状态只复用既有处方、二次核验与库存过账事实，区分待签方、待核验、已核验未扣库、已扣库、部分发药、退药、撤销、待对账与失败。两条任务行均不得自动收费、自动发药、自动扣库或自动结束 Encounter；诊断确认仍不在本切片。
- ACI-0176 工作台诊断确认状态：仅 confirmed + active 且 `Condition.encounter` 精确等于当前 Encounter 的既有 FHIR 事实可点亮任务行；历史 Encounter 与无 Encounter 引用的 Condition 均不得提升当前状态。空集合必须显示“未记录且不代表无疾病”；部分数据、读取错误和响应 Encounter 不匹配必须显式失败关闭。读取投影不在前端建立第二事实源；ACI-0179 后续增加受控正式 Condition 写端点。
- ACI-0179 复核修复：正式 Condition 只接受 active + confirmed，覆盖护士/管理员/AI/无资格拒绝、Patient/Encounter/PractitionerRole/idempotency/scope/status/coding 响应 mismatch、intent 与 outcome 的 `resourceType=Condition`、timeout-after-success 精确 Encounter 恢复；Doctor Web 只把当前 Encounter confirmed + active 的标准 coding 传给 RX-01，排除历史、未绑定、provisional/differential/inactive 与摘要文本。云 E2E 必须无硬编码凭据、关键步骤强断言收费/付款/发药/扣库/显式完成；无凭据只允许运行未授权负向回调并显式跳过认证型用例。fake/skip 不构成真实外部系统 `E2E-VERIFIED`。
- ACI-0180 合成云验收：配置测试覆盖 legacy 或 split credential mode、拒绝部分分离和两种模式混用；transport 回归必须证明 inventory 与 billing 请求发送不同 Authorization identity。认证 `cloud-full-workflow` 必须无 skip，并附不含 secret 的 runMarker/Patient/Encounter/stock posting/ERP document/billing charge 最小对账键。随后在 Medplum、Integration PostgreSQL 与 ERPNext 只读核对 exact identity、docstatus、库存结果、收费结清及 Encounter finished；任何一侧未知不得报告全链路 PASS。
- ACI-0124 正式打印与固定临床安全回归：未签署/AI 草稿/缺字段不得打印成正式处方；弃答横幅不得写成安全通过；护士可打印、管理员不可打印；打印审计失败 503 不返回 HTML；固定套件覆盖过敏/妊娠/儿童/老人/肝肾/相互作用/重复/剂量/禁忌/红旗/弃答。不覆盖发药、收费或专用打印设备。
- ACI-0125 ERP 批次/FEFO/单位换算：两个合成 Item 分别使用不同的盒→片、板→片比例，固定证明比例按 Item 隔离且不做全局或链式推断；覆盖精确 Decimal、缺失/冲突/跨 Item/未生效或过期换算表、诊所本地日期、FEFO 稳定排序、过期/隔离/召回/零库存/单位不一致排除、库存不足、陈旧快照、跨 tenant 拒绝、Provider schema/scope 校验和错误脱敏。当前无真实 ERPNext transport，不属于 Integration-verified 或 E2E-verified。
- ACI-0126 发药核验状态机：仅 SIGNED 可核验；DRAFT/AI/DECLINED 拒绝；医生二次核验 `SELF_DISPENSE_VERIFIED`；护士 `NURSE_DISPENSE_VERIFIED` 且签方仍 403；单独管理员/AI 403；过期/隔离/召回/不足阻断；审计失败 503 不返回成功；幂等重放同一结果；核验本身 `stockMutated: false`。
- ACI-0127 库存扣减与过账 seam：仅已核验处方可扣库；全额/部分扣减、退药、撤销剩余；同一幂等键不二次扣减；超时后查询 ERP；未知结果 `PENDING_RECONCILIATION`；FHIR 失败补偿 ERP；负库存/未核验/管理员/AI 拒绝；审计失败 503。内存 writer 与合成夹具不是真实 ERPNext/Medplum 集成验证。
- ACI-0128 发药标签与说明书：未签署/AI 草稿/未核验/未扣库/零净发/待对账不得打印标签；过期/隔离/召回阻断；缺字段不编造；护士可打管理员/AI 不可打；说明书未许可则弃答且 `isPatientRecord: false`；审计失败 503 不返回 HTML/说明书。合成 ERP 快照与合成说明书包不是真实 ERP 或法定说明书集成验证。
- ACI-0129 收费单据与付款：ERP Item Price 快照；调用方自报价拒绝；缺价/非精确最小货币单位 fail-closed；仅 POSTED 可付款；全额/部分/欠款；禁止超收；CASH/EXTERNAL_CONFIRMED；AI 403；审计失败 503。合成价目不是真实 ERP 集成验证。
- ACI-0130 作废/退款/冲正与日结：作废须原因且保留原单；有净收款须先退款；退款不得超过净已收；日结显示已过账/实收/欠款/退款/按支付方式/差异且不自动调账；护士可退款但不能作废或读日结；AI 403；审计失败 503。合成数据不是真实 ERP 集成验证。
- ACI-0131 今日任务板投影：按营业日聚合待接诊/待签病历/待签方/待收费/待发药/异常的最小引用；关闭项与跨诊所行不进入今日板；严格 schema 拒绝病历正文/金额/药品名；医生/护士/管理员可读，AI 403；审计失败 503。ACI-0170 在 `DATABASE_URL` 存在时装配 Postgres 投影与读审计；无数据库时仍未配置。ACI-0183 覆盖当日到期 `requested` 随访叠加、模块关闭/网关失败 best-effort 跳过、板面不含姓名/备注、契约 `aci0183-today-board-v2`。内存投影、叠加 fake 与未配置 Provider 不是真实 Medplum/ERP 集成验证。
- ACI-0132 扫码/打印重试、设备映射与期初应收：拒绝厂商 SDK；打印重试保持同一 sourceId 且 `mutatesSource=false`；扫码未识别可重试且 `autoDispense/autoCharge=false`；期初应收按来源标识幂等导入 POSTED+UNPAID，普通就诊收费仍要求 Item Price；医生/护士/管理员权限分立，AI 403；审计失败 503。内存 adapter 与未配置 Provider 不是打印机/扫码枪 E2E，也不是真实 ERP 集成验证，且不关闭 D-06B。
- ACI-0182 员工随访：覆盖 Encounter/Patient 不一致、跨 tenant/clinic、管理员只读/取消但不能创建完成、AI/平台管理员拒绝、审计失败写前关闭、受控代码、过去/过远时间、FHIR 响应 scope/引用/状态/版本/tag 防御、幂等重放、陈旧版本冲突、显式完成/取消与模块关闭降级。Fake transport 与组件测试不等于真实 Medplum/OIDC、PostgreSQL 迁移或浏览器 E2E。
- ACI-0184 库存效期提醒：覆盖近效期/过期在库/隔离三类、零数量排除、跨诊所快照丢弃、空清单 `UNCONFIGURED_ITEM_LIST`、单项 ERP 失败跳过、医生/护士/管理员可读、AI 403、审计失败 503、响应无数量。内存 Reader 不是真实 ERPNext 集成验证，也不得声称影响 Safety Engine。
- ACI-0142 审计覆盖与敏感日志扫描：覆盖目录核对既有事件源文件与 fail-closed 测试；运营日志脱敏且 best-effort；`pnpm scan:sensitive-logs` 对含合成 PHI 的夹具失败、对当前第一方生产源通过。本切片不是 TLS/备份/端口扫描，也不是 INTEGRATION-VERIFIED。
- ACI-0134 TLS/secret/恢复：`validate:deployment-security` 证明 TLS 最低版本、运行时 secret 文件、私钥不得入库、secret 生命周期、Compose loopback 发布和负向夹具；`test:recovery-drill` 证明 AES-256-GCM 备份包可往返且 RPO/RTO 超限会失败；实际 Docker 演练须生成不含 secret 的独立恢复证据并完成清理。loopback 端口扫描和合成 PostgreSQL 恢复不能替代生产证书续期、互联网边界、Medplum/ERPNext/对象存储恢复或人类结果接受。
- ACI-0202 T-05 异地隔离恢复切片：`test:offsite-restore` 证明成都主运行/上海备份针脚、三套事实源分系统恢复、隔离只读、对账失败关闭、纸质未对账不得恢复写入、禁止 last-write-wins、生产 COS/KMS 与生产 RPO 宣称 WITHHELD。不构成上海备份已装配或 T-05 完成。
- ACI-0203 T-06 生产平台装配切片：`test:production-platform` 证明成都 Compose 物料清单、clinic/company/warehouse/customer 映射失败关闭、实验室 fixture 不得当生产映射、凭据只登记版本、真实患者导入交给 T-07、北京预览站与 Kubernetes 禁止升生产。不构成成都 CVM 已装配或 T-06 完成。
- ACI-0135 最小迁移/对账/回滚：`test:migration-lab` 证明冻结 `0004`/`0005`、空账本前滚计划、匹配账本跳过、校验和冲突失败关闭、对账报告不自动修复、单位换算不入库。实际 Docker 实验室须应用当前共享迁移、幂等重放、故意失败回滚并留下无 secret 证据。合成实验室不是 D-06A 真实数据迁移，也不是 Medplum/ERP 生产对账。
- ACI-0204 T-07 历史导入切片：`test:historical-import` 证明 D-06A 空库起步、患者/药品/库存/欠款不得导入、所有者最小集合 WITHHELD、校验和冲突失败关闭、禁止自动合并/静默覆盖/PHI 入库。不构成已授权真实迁移或 T-07 完成。
- ACI-0136 合成 P0 彩排与培训：`test:p0-rehearsal` 证明 SOLO/MICRO/降级编排、患者人工确认、AI/护士不能签方、过期批次与负库存失败关闭、打印重试不改写来源、日结不自动调账，以及培训文档包含全部步骤 ID。合成彩排不是浏览器 E2E、真实 Medplum/ERP 联调或生产启用，人类门禁「彩排通过判定」仍待接受。
- ACI-0205 T-08 现场走查切片：`test:field-walkthrough` 证明设备无关走查目录、扫码不自动发药/收费、打印重试不改写来源、16/19/22px 与 200%/320px 目录、医生签字 WITHHELD。不构成打印机 E2E 或 T-08 完成。
- ACI-0137 纸质连续性与试点监控：`test:pilot-monitor` 证明纸质单据/监控信号 ID、禁止在第 13.1 节签字前启动试点、禁止真实身份入看板、禁止纸质自动过账、恢复后只读对账。本切片不是受控真实试点，也不是 `CONTROLLED_PILOT_READY`。
- ACI-0201 T-04 运营告警切片：`test:alert-ops` 证明审计失败 / `CLINICAL_WRITE_OUTCOME_UNKNOWN` / 库存收费 UNKNOWN / 备份失败 / 磁盘与证书到期进入最小目录；双肩值守必须记停写；15 分钟后升级夜间替补且不含 L5；告警记录无 PHI；生产 webhook/短信 WITHHELD。不构成生产监控启用或 T-04 完成。
- ACI-0138 上线/回退决策包：`test:go-live-decision` 证明第 13.2 节观察周期、转生产条件、三方签字与回退动作 ID 可机检；缺少正式上线签字时 `GO_LIVE_FORBIDDEN`；不得声称 `PRODUCTION-READY`。本切片不是正式生产启用。
- ACI-0207 T-10 发布工件切片：`test:release-supply-chain` 证明镜像 digest/SBOM/许可证清单 WITHHELD、迁移文件已目录化、当前 RC `pnpm audit --prod` 为必需软件门禁。历史 ACI-0151/0152 不得顶替当前 RC。不构成 `PRODUCTION-READY` 或 T-10 完成。
- WP-MVP-04A AI Draft：synthetic-only 请求门禁、DeepSeek JSON 契约、Provider unavailable/429/timeout、无效 JSON、禁止诊断/处方/治疗/剂量字段、AI Draft 生成零 Note Draft 写入、医生拒绝、修改后审核与显式应用；
- WP-MVP-04A Atomic Apply：同一 transaction 的 Note Draft + Application Event + AI Audit 成功提交、Note Draft 保存失败 rollback、AI Audit 写入失败 rollback、已应用 Draft 的 `AI_DRAFT_ALREADY_APPLIED` 拒绝；
- Medplum adapter：诊所 scope、手机号脱敏、幂等标签散列、跨诊所 Encounter 拒绝；
- ID mapping：稳定来源 upsert 与未命中查询。

ACI-0139 本机合成联调（`infra/docker/compose.integration-lab.yml`，环境变量 `ACI0139_LIVE_INTEGRATION=true`）：在隔离 PostgreSQL 实跑迁移 0008/0009/0010 前滚/回滚与幂等重入；对合成 Medplum 跑生命体征/过敏史读写、care relationship、跨范围 404、护士 verify 拒绝、以及 outcome 审计失败的 `503 CLINICAL_WRITE_OUTCOME_UNKNOWN`。默认 `pnpm test` 不启动该实验室。未配置身份域仓储时，`production_verified` OIDC principal 解析必须继续 fail-closed，不得把 Medplum discovery 或开发期注入 principal 标注为真实 OIDC 通过。浏览器 Doctor Web E2E 与 ERPNext 不在本切片。

尚未完成的是连接真实 Medplum/ERPNext 的 contract/integration 测试；现有默认 Medplum 测试使用端口级 fake，不得标注为第三方运行时通过。WP-MVP-04A 已在临时 server secret 进程完成一次真实 DeepSeek synthetic-only Adapter 调用，也已在空 PostgreSQL 16 实例执行 0001–0006 migration 与结构验证；但 Atomic Apply 的 failure-recovery 当前为受控 transactional executor 测试，尚未达到真实 PostgreSQL failure-injection `E2E-VERIFIED`。无论何种 fake/contract 测试都不得标注为生产验证通过。

后续功能不得删除门禁来“让测试通过”；应补齐依赖或显式更新契约。

- ACI-0178 Encounter Complete：覆盖医生显式确认、同范围资格与 PractitionerRole、身份回执、正式病历、当前 Encounter confirmed + active 诊断、处方签署/拒绝、收费已过账/欠款/作废、发药完整过账/退回/取消剩余、部分未决与待对账阻断；覆盖 `If-Match` 冲突、幂等键重用、timeout-after-success、成功审计失败及后台对账。UI 测试只证明显式按钮与错误呈现；fake Medplum/仓储不是第三方集成或浏览器 E2E。
- ACI-0181 P1 Appointment：覆盖默认关闭仍保留 Direct Visit、创建前人工 Patient receipt、同 actor/patient/scope 绑定、跨范围拒绝、审计失败零写入/零泄露、日期范围、FHIR 响应防御校验、到诊/取消状态机、`If-Match` 冲突和同幂等键重放；Doctor Web 覆盖文本状态、键盘可操作按钮与到诊不会自动创建 Encounter。端口 fake、jsdom 和本地 PostgreSQL schema 检查均不等于真实 Medplum/OIDC/PostgreSQL 集成或浏览器 E2E。
- ACI-0212 会话恢复：覆盖 HttpOnly 恢复 cookie 不回显 token、无 Bearer 时凭 cookie 重建 principal、撤销会话拒绝恢复、Doctor Web 启动 GET current、localStorage/sessionStorage 不含 access token。浏览器硬刷新与真实 Dex 会话不是本切片的 E2E-VERIFIED。
- ACI-0238 结构化说明书与审核策略：覆盖导入/审核/查询各端点鉴权矩阵；覆盖 P1-1 生效说明书 GET 无身份解析/无授权 403 负例（包括无 resolver、护士、管理员、跨诊所医生）；覆盖 P1-2 审核状态与审计在同一事务中的原子性，审计失败时回滚为 DRAFT、对外 503 且仓储状态保持 DRAFT；覆盖 P1-3 审核路径绑定 URL releaseId（跨批次 404）与非 DRAFT 状态不可审（409）；覆盖 P1-4 仅 STAGED+DRAFT 批次可导入说明书，ACTIVE 批次追加 409；覆盖 P1-5 无生效说明书时明确 `NOT_ESTABLISHED`、说明书缺 minDurationDays 时严禁伪造 `"3"` 天疗程、未建立疗程西药点选草稿拒绝写入（409）；覆盖 P2-6 导入写入鉴权 `KNOWLEDGE_RELEASE_REVIEW`、强校验 UUID `auditId`、导入者自审隔离 403 拦截、无 `any` 转换与真实哈希。证据上限为 mock/simulation `TESTED`，物理 Postgres 迁移 0059 与浏览器 E2E 为 `UNVERIFIED`，绝非 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。
- ACI-0239 V1 0059 真库与合成说明书纵向：隔离 `postgres:17-alpine` 空库迁移链含 0059（表与唯一约束存在、幂等重放、清理 fail-closed）；同一隔离库上 HTTP 导入保持 DRAFT、非医师审核 403、未发布不可 apply；医师审核 + 发布后 L4 候选 apply 到 `prescription_draft`。跨诊所用例必须把另一诊所置为 APPROVED+ACTIVE 后再断言本诊所为 null。当时候选 run/audit 仍为内存仓储；ACI-0241 在隔离候选上关闭该 R1 缺口（不等待 merge）。浏览器 E2E 为 `NOT_TESTED`。不是 K1 真实知识发布，不是 `PRODUCTION-READY`。
- ACI-0240 S1 剩余患者事实与 apply 整方重评：`listSafetyObservations` 经既有 FHIR 适配器进入快照；空 Observation / 读取失败不得视为肝肾正常或非妊娠；Condition 与 Observation 对立编码为 `CONFLICT`。肝肾/妊娠 Observation 仅接受 SNOMED 码表且须有可解析 `effectiveDateTime`（缺失/非法/超出 ADR-008 五分钟时钟偏差为 `EXPIRED`）。已确认诊断须在批准的 ICD-10 体系下匹配说明书 `indications[].icd10Code`。在用药进入 `currentMedicationCodes`，不得当作本次处方行做剂量必填。apply 对草稿行 + 本次候选整方重评并结合在用药代码，`BLOCKED` 不写入。Observation `_count=100` 截断 fail closed。证据上限 mock/simulation `TESTED`；浏览器 E2E `NOT_TESTED`；不是 R1 持久回执、不是 K1、不是 `PRODUCTION-READY`。
- ACI-0241 R1 候选 run/audit 持久回执与并发：加法迁移 0060（`medication_candidate_run` / `_audit` / `_apply_receipt`）；`DATABASE_URL` 时 `PostgresMedicationCandidateStore` 实现既有端口，缺库 503 而非静默内存。同键同载荷重放、同键异载荷 409、`OUTCOME_UNKNOWN` 保留原键；apply 客户端 `expectedVersion` 与草稿 version CAS 同事务；审计失败回滚草稿。隔离 Postgres 空库 0001–0060 重启后 `findCandidate` 仍可用，证据上限 persist/restart `INTEGRATION-VERIFIED`。知识导入/审核/发布保留既有 `*_OUTCOME_UNKNOWN`；西药 ingest/batch publish 的 actor+idempotency_key 原键重放记 `BLOCKED`，不改写知识路径。说明书 Evidence 内容哈希完整性（§11.4）仍 `BLOCKED`。浏览器 E2E `NOT_TESTED`。不是 K1、不是 `E2E-VERIFIED`、不是 `PRODUCTION-READY`。
- ACI-0242 K1 首批真实许可西药：许可入口 `FIRST_PARTY_LICENSED` 与合成/官方身份分道；运行时必须注入经校验的 `wp21-licensed-import-allowlist.json`，当前该工件无许可包、无产品行，导入失败关闭。`POST /v1/knowledge/releases/:releaseId/revoke` 将 `ACTIVE+APPROVED` 标 `REVOKED`；原 `auditId` 成功重放返回既有结果且仅一条成功审计，同键异操作 `409`。隔离 Postgres 0001–0061 证明无包失败关闭、手工探针撤回与原键重放；实际发布清单 `BLOCKED`（所有者未提供许可包与药品清单）。西药 ingest 原键重放仍 `BLOCKED`。浏览器 E2E `NOT_TESTED`。不是 794 种已填充，不是 `PRODUCTION-READY`。
- ACI-0243 E1 综合合成临床闭环：用 `SYNTHETIC_TEST_ONLY` 已审核知识跑通显式候选请求→证据→apply 仅 `prescription_draft`→医生 `prescription-sign` 才同步正式 `MedicationRequest`。apply 不调用收费/发药/库存。无安全规则包 `SAFETY_ENGINE_UNAVAILABLE`；无确认诊断 `NO_CONFIRMED_DIAGNOSIS`；知识不可用时手工草稿仍可显式签方。跨租户/诊所 L4 generate/apply `403`。库存 Reader 与价格不得改变候选结论。隔离 Postgres 合成闭环 `INTEGRATION-VERIFIED`；领域/路由 `TESTED`；P0 rehearsal 与既有 billing/dispense/encounters 套件分开报告为既有 P0，不是本单 L4 已闭环。K1 发布清单仍 `BLOCKED`。浏览器 E2E `NOT_TESTED`。不是 `PRODUCTION-READY`。
- ACI-0244 T1 中药会签与完整方剂建模：已发布方剂经默认提出器与真实候选路由绑定组成后展开为领域/路由 `TESTED`。非法 `amountG`、未知炮制、规则未覆盖与撤回/跨诊所弃答已补负例。中药会签门无人类记录保持 `BLOCKED`，`l4SafetyPassed` 仍为 false。西药 `clinic.p0.core` v1 哈希不变。跨药种仍 `CROSS_FORMULARY_UNAVAILABLE`。真库与浏览器 E2E `NOT_TESTED`。不是 `PRODUCTION-READY`。
- ACI-0245 X1 跨药种成分级混合检查：备选西药与中药不当同服、不再整次清空；活动西药医嘱 + 默认提出器已发布方剂、以及草稿饮片行 + 西药候选，均按成分混合弃答为领域/路由 `TESTED`。未识别编码、空白码、跨系统同码、草稿仓储缺失/抛错/跨范围、以及 `COVERED`+空 pairwise，均失败关闭。中成药无组成 `CROSS_FORMULARY_INGREDIENT_UNEXPANDED`。`inputHash` 随 `knowledgeDrugType`、知识版本/哈希与 cross-check 包身份变化。未会签 `clinic.p0.cross-check` 空 pairwise 且 `NOT_COVERED`，软件旗标不能 `productionPinned`，`l4SafetyPassed` 仍为 false。INTEGRATED 只列 unsigned/unpinned 包；signed/pinned 拒绝。西药 `clinic.p0.core` v1 哈希不变。apply 仍草稿。真库与浏览器 E2E `NOT_TESTED`。医师会签 `BLOCKED`。不是 `PRODUCTION-READY`。
- ACI-0246 P1 现场与生产准入：治理台账对照交付计划 T-01～T-10 与第 13.1/13.2 节；总状态 `SOFTWARE_SLICE_TESTED / PRODUCTION_ENABLEMENT_WITHHELD`。本单只跑治理四检。真库、浏览器 E2E、现场走查、生产 IAM 为 `NOT_TESTED`/`WITHHELD`。不是 `PRODUCTION-READY`。
- ACI-0303 返修回归：处方保存/签署总量与药品规格、病历过敏文本与结构化事实冲突、病历变更导致安全快照失效、医师姓名缺失、看板批量头读取及审计失败关闭、TOTP 六位输入和 Dex 生产模板物料均须覆盖。单元/契约测试与静态物料校验不替代真实 PostgreSQL、Medplum/Dex、浏览器 E2E 或独立验证。

## 药品导入受控返修验证（2026-10-07）

`services/integration/src/testing/live/drug-import.live.test.ts` 覆盖原生收货、金额确认、提交后超时、原键重放、零价、商品/单位/范围拒绝；`drug-import-postgres.live.test.ts` 覆盖真实事务、原生 ERP、不可变审计、scoped FK、草稿版本、并发与最终审计失败恢复。两套必须专用 synthetic site/database 配置；未设置变量默认 skip，不能把 skip 当通过。样本可由 DRUG_IMPORT_SAMPLE_MATRIX 引入仓库外矩阵，不提交银行页脚或原文件。

浏览器专用入口 `apps/doctor-web/testing/drug-import/` 使用真实业务组件和 API，但 synthetic principal 不代表生产 OIDC。实际走查 Excel 15 行/548.28、照片纠错/155、重复文件返回原收货单；图片 OCR 网络禁出仍可工作。不存在对所有供应商/手写/模糊照片的保证。最后恢复编辑回归及原生库存账实测见 [实施报告](governance/DRUG-IMPORT-IMPLEMENTATION-2026-10-07.md)。保持其他 AI 独立复核、真实现场与生产准入分离。

### 2026-10-07 收货修正与多页识别增量证据

专用 PG+原生ERP 8项通过：含155改120的同单修订、PUT成功后GET故障按原单恢复144、重复提交同单同SLE且首次入库时间不变、已提交编辑拒绝、原并发/范围/审计故障测试。原生ERP5项（含唯一真实供应商样本）通过。首轮并行实验室访问出现读取不可用及重试刷新时间失败，保留原日志；修复时间后按资源受限专用站点串行执行12项通过，并单跑样本5项通过。没有弱化断言。

Doctor Web59文件306项通过，Integration定向4文件51项通过；多图片编排3项为mock OCR单测，仅证明顺序、失败不漏页及输入限额。真实浏览器两页PDF在阻断外部网络下渲染/OCR、逐页查看，解析只得到两条药品，无表头伪条目；OCR药名字/单位有错误，必须核对，不宣称识别准确。专用真实组件/API/PG/ERP浏览器原单纠错另见实施报告；非生产IAM、非真实诊所现场验收。

## ACI-0316 W02 发布门禁后继入口

W02/B0新增受控入口 node infra/operations/release/release-production.mjs，合同见 infra/operations/release/README.md 与 docs/governance/ACI-0316-IMMUTABLE-RELEASE-GATE.md。使用 build/deploy/verify 分离阶段；正式发布必须绑定 exact 清洁候选、接受包含、签名批准、备份/停写/回滚与运行字节。旧镜像说明不能代替本入口。当前仅实施候选，未真实 Docker/远端 CI/生产验证，GO_LIVE_WITHHELD 不解除。

## 2026-10-08 ACI-0317软件后继

W03隔离真实PG27场景、合成签名TLS IdP/模拟Compose与1795后端PASS；40环境skip不代表真实Dex/MFA/E2E。

## ACI-0319 W07 回归矩阵（候选）

真实隔离PG验证0077 fresh/legacy/重放/保留值、身份数据库到受保护会话显示；IdP及session repository为受控夹具，不能提升为实际Dex/FHIR E2E。今日板覆盖145任务5批、部分失败只重试失败组、旧响应/切换、患者绑定与恢复/重登显示。定向198、后端1834/43环境skip、前端347通过，另3项真实PG通过；最初并发超时日志保留，降至2 workers后不改测试通过。见[W07修复](./governance/ACI-0319-STAFF-DISPLAY-AND-TODAY-BOARD.md)。

## ACI-0320 W11 数据库后继回归（候选）

ACI0320_TEST_DATABASE_URL仅指定独立测试数据库；clinical-scribe-capture-binding.postgres.test.ts默认环境缺失时明确SKIP，绝不降级fake当真实DB。真实PG10及采音/安全/包含153、前端35 PASS；实体手机/麦克风/实际ASR仍NOT_RUN。详见[矩阵](./governance/ACI-0320-SCRIBE-BINDING-SUCCESSOR.md)。

## ACI-0321 / W11 停止确认与完整音频边界

受控组件回归：真实 stop 事件前不应答；延迟转换/上传/PAUSE 不拖住 STOP ack；前序与尾片未结束、空音频、失败尾片、STOP ack 拒绝均不 finalize。覆盖 PAUSE stop 延迟时 STOP 抢先的竞态和旧会话回调隔离。该证据不替代实体手机、网络/后台、真实 ASR、隐私删除与运行版本对账；累计数据库后继仍需新独立 PG 复验。

## W04 / ACI-0324 来源预览回归

Python9个受控输入/输出保护反例；实际XLS两次全量byte/digest一致。ACI0324_TEST_PREVIEW_PATH仅指仓库外的真实官方DRAFT extract，preview/catalog/profile31项必须0 SKIP，临床service/routes/固定安全/包含80项回归。未给外部路径时SKIP不算全量验证；不等于当前目录、真实FHIR或临床签署验收。

## ACI-0325 W04原确认结果回读软件后继

原成功Condition仅按原意图幂等引用与resource ID/version、精确scope/Patient/Encounter及完整system+code恢复；失败不再写，敏感读取必需审计失败关闭。页面保留原键/请求，普通路径显示阻断与恢复，切就诊/配置丢弃旧响应。受控组件/HTTP和固定安全回归不代表真实FHIR/E2E。详见[ACI-0325](./governance/ACI-0325-W04-DIAGNOSIS-READBACK.md)。

## ACI-0327 软件后继（DRAFT，待独立复核）

原F01-F04探针保持不可变，新增来源/许可/产品/独立审核/旧向量回归及真实隔离PostgreSQL迁移、审计失败、原键提交回执丢失测试；合成知识不冒作临床/生产验收。见 [来源返修合同](./governance/ACI-0327-KNOWLEDGE-PROVENANCE-REPAIR.md)。

## ACI-0329接受清单回归

版本2合同用临时Git和显式合成AP/VR验证合法后继与漏项、未知迁移、未授权scope、raw/tag/控制漂移和缺激活拒绝；原70项门禁回归保留。真实候选source-only核对与build拒绝为本地源/入口证据，无Docker、远端CI或生产验证。

## ACI-0332 F01来源原件回归

新增Linux/root真实POSIX/Git合同测试：干净源码+外部事后AP/VR红→绿、签名/主体/SHA/tree/raw/self/路径/软硬链/权限/祖先/缺文件/脏树/IO和超时拒绝；AP/VR/签名/工件明确合成。原96门禁保持；新控制未接受实际source gate必须拒绝旧AP。无真实deploy/Docker/provider/临床验收，独立主体复核后才接受。

## ACI-0333控制版本链回归

150合同测试（原96/F01 POSIX39/新15）覆盖后继继承、漏/重复项、旧AP冒用、registry/控制/业务/原件/tag漂移与缺freeze；显式合成AP/VR/tag和真实Git/POSIX。新合同实际未接受保持RELEASE_CONTROL_AWAITING_ACCEPTANCE，远端CI/生产未验证。

## ACI-0347 W11录音到期删除真实PG回归

ACI0347_TEST_DATABASE_URL只指定独立本地合成PG；未设置时17项明确SKIP、不称真实DB通过。clinical-scribe-retention.postgres.test.ts执行现有10份完整迁移和真实session/capture/audio仓储/SqlDatabase/应用清理入口。覆盖到期/并发claim、scope错配、审计真实回滚、删除失败租约重试、终态/切就诊run保留和晚到分片拒绝，原红测8失败/9通过、最小SQL绑定修复后17+原绑定10 PASS/0skip。临床网关禁止调用，非手机/ASR/生产验收。复核人使用新独立schema/数据库重跑；仅删除测试生成schema并停止本任务集群，不触碰Clinic环境。

## ACI-0365完整2022来源校验

真实源测试需设置ACI0365_TEST_WORKBOOK_PATH；2021回归设置ACI0324_TEST_PREVIEW_PATH。除目录单测外逐行与另一阅读器openpyxl核对35867条，覆盖新增/改名、源hash、缺表/重复/源行/重hash篡改、DRAFT抬级、CLI覆盖/激活参数拒绝。实施者交叉阅读器不是独立验收；不替代真实FHIR/E2E。执行回执见work-items/evidence/ACI-0365/checks.json。

## ACI-0367 W04范围暂存与审核后继（DRAFT）

新35项含10真实私有PG与实际app端点，原件35867行全量保真/隔离/并发/幂等/immutable/审计fail与unknown commit；现行146项全执行通过。PGsuite明确要求DIAGNOSIS_CATALOG_TEST_DATABASE_URL及DIAGNOSIS_CATALOG_TEST_WORKBOOK_PATH；2021/2022回归设置既有ACI0324_TEST_PREVIEW_PATH与ACI0365_TEST_WORKBOOK_PATH，源码材料Git外。 完整合同见[ACI-0367](governance/ACI-0367-W04-SCOPED-STAGING.md)。批准仍STAGED/不可正式诊断，无患者或FHIR/ERP写入；独立验收、真实资料和医师会签、正式启用/E2E待证，GO_LIVE_WITHHELD。

ACI-0368后继：12个未知来源字段反例覆盖顶层、coding和后续coding及应用直调；最终174项含真实原件解析全通过0skip。mock gateway的HTTP/应用证据不是FHIR E2E，PG历史证据不冒充本次新测试。

ACI-0369 DRAFT后继：实际buildApp检索到Condition合同及Medplum transport反例验证同版和来源，合成资格/会签/用途仅测试fixture。原件复用不再下载；私有真PG证明目录存储/审核/用途回执和读审计边界，不能当真实医师/许可或FHIR/browser临床验收。

ACI-0371：64前端+344相关后端=408项/27文件0skip，实际本地组件typed-client/合成HTTP浏览器桌面手机PASS；本次不是PG/真实FHIR/临床E2E，前驱PG证据不复用为本次实测。

ACI-0372准备：现有准入/HTTP合同3文件52/0skip，仅准备与只读观察；Medplum/PG/真实浏览器NOT_RUN，旧ACI0139 live app未接新版catalogSelection，不能冒充同版目录真实验证。

ACI0373新软件自测：465/33files/0skip含22本次真PG，材料浏览器实际PG/buildApp+合成身份，临床浏览器mock非FHIR；三档字号/桌面手机/状态/键盘，源Doc只读及真实签署未验证不升格。

## ACI-0412 整体测试版本与历史录音API恢复（DRAFT）

整体测试从同一个完整source/tree与干净候选执行，入口见testing/overall/README.md；七组证据分别记录NOT_RUN/skip，默认单测或unconfigured浏览器不代表真实PG/OIDC/FHIR/ERP/实体采音。类型夹具检查进入verify。录音当前查看/陈旧空段释放按既有05合同恢复，保留0362所有UI与现场原件，新增并发/审计/跨范围复验。软件实施自测不等于正式独立验收。

## ACI-0413 质量门禁受控后继（DRAFT）

六文档/模板在新版本做纯格式返修，旧原件/引用保留；四证据JS采用单独技术保管记录，复用0340全扫描与raw/诊断守卫，不改旧基线或测试。新错误、原件/诊断/manifest/规则漂移仍阻断。实际统一verify、skip与独立结论分别记录；详见governance/ACI-0413-QUALITY-SUCCESSOR.md和工单证据，不升级为真实全链或临床验收。
