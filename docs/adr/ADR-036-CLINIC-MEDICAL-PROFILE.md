# ADR-036：诊所医学类型配置（软件切片）

- **状态：** `Accepted` — 仅软件切片；未授权生产、未合入 `main`、未部署
- **日期：** 2026-09-18
- **关联工作包：** Knowledge Phase 4 WP-4.1（ACI-0234）；衔接 ADR-002 / ADR-011 / ADR-035 / `docs/implementation_plan.md` §8
- **决策人：** 项目所有者（软件切片）。生产会签仍未齐。
- **前置条件：** 所有者 2026-09-18 指令「继续执行 Phase 4」。Phase 1 曾把 `platform.clinic_medical_profile` 标为延后另批；本 ADR 仅接受 WP-4.1 软件切片，不自动批准 WP-4.2。

## 背景与问题

医生工作台诊断编码写死 ICD-10；知识检索默认 `clinic.p0.combined-default.v1`；L4 与针灸卡对所有诊所同样展示。西医/中医/中西医结合诊所需要可配置差异，但不能让管理员发明规则包、不能把未会签中药包标生产钉扎、不能把 UI 隐藏当作授权。

## 已接受决策（软件切片）

1. **表与主键：** Integration 拥有 `clinic_medical_profile`。主键为 `(tenant_id, clinic_id)`，外键指向 `platform_clinic_registry`。计划草稿中仅 `clinic_id UUID PK` 的 SQL **不得**使用。
2. **唯一写入字段：** 平台管理员只提交冻结 `medicine_type`：`WESTERN | TCM | INTEGRATED`。`rx_modes`、`knowledge_domains`、`safety_rule_packs`、`knowledge_profile_id`、`diagnosis_systems` 由领域预设派生，请求体不得携带这些 JSON。
3. **未配置诊所：** 不猜测中医病证系统。诊断仍走既有 `http://hl7.org/fhir/sid/icd-10`，并返回「医学类型未配置」横幅。L4/针灸展示保持当前行为。
4. **诊断系统：** 西医允许 FHIR ICD-10 SID 与 `urn:ai-clinic:nhc-icd10-clinical:2.0`。中医允许列出 `urn:cn:gb-t-15657:2021`，中西医结合两者都列出。这不是国标已导入。`CONDITION_CONFIRM` 必须校验 **system + code + 受控现行目录**；合成夹具系统为 `urn:ai-clinic:synthetic-gbt-15657:test`，不得写入正式 Condition。正式 GB/T 目录未就绪时该系统签署入口明确不可用（`DIAGNOSIS_CATALOG_UNAVAILABLE`），不得把 TCM 改回 ICD-10，也不得把 `SYN-*` 标成国标编码。UI 隐藏不是授权。
5. **知识权重：** 西医 `clinic.p0.western-default.v1`（中医经典权重 0）；中医 `clinic.p0.tcm-default.v1`（西药说明书权重 0）；结合沿用 `clinic.p0.combined-default.v1`。已配置诊所忽略/拒绝客户端自报的其他 `profileId`。
6. **安全包：** 西医绑定已会签 `clinic.p0.core`。中医列出未会签 `clinic.p0.tcm-core` 且 `signed=false`、`productionPinned=false`。`clinic.p0.cross-check` **未授权**，不得写入预设。L4 安全引擎检查不因本切片而放宽。
7. **处方模式：** 已配置诊所按派生 `rx_modes` 过滤 L4 候选种类并隐藏针灸诚实不可用卡（西医）。`WESTERN_DRUG` 只在 `WESTERN_RX` 启用时放行。`TCM_PATENT_RX` 本切片未接线，不得凭药种类别推断中成药；TCM-only 必须拒绝普通西药候选的生成与 apply。未配置不隐藏。点选禁用模式 `409 RX_MODE_NOT_ENABLED`。
8. **权限：** `CLINIC_MEDICAL_PROFILE_READ` 为同范围医生/护士/诊所管理员读取。`CLINIC_MEDICAL_PROFILE_MANAGE` 仅 `PLATFORM_ADMIN`，走 `authorizePlatformRequest`。诊所员工不能写。前端隐藏按钮不是安全边界。
9. **审计、回执与未决写闸：** 成功 PUT 必须写入 `CLINIC_MEDICAL_PROFILE_UPDATED` 以及按原幂等键保存的操作回执。已知事务内审计失败 `503 CLINIC_MEDICAL_PROFILE_AUDIT_FAILED` 且不保存，并释放本键 `IN_PROGRESS` 意图。写入前必须先提交诊所级 `(tenant_id, clinic_id)` 写意图；该闸覆盖不同操作键与管理员。`COMMIT` 回执不明 `503 CLINIC_MEDICAL_PROFILE_OUTCOME_UNKNOWN`，不得宣称未保存，不得换新键。未知回执插入失败时意图仍为 `IN_PROGRESS`，不得吞异常后当作首写。意图预登记失败 `503 CLINIC_MEDICAL_PROFILE_INTENT_UNAVAILABLE` 且不得尝试保存。其他键/actor `409 CLINIC_MEDICAL_PROFILE_WRITE_PENDING`。普通 GET、当前 profile 等于预期、或管理员点击不得解闸。调和只凭可核实的 `clinic_medical_profile_audit_event` 与事务证据：审计存在则保留 SUCCEEDED 回执并删除意图；审计不存在且版本/correlation 未变则删除意图；证据不足则保持锁定。本切片不提供 HTTP 解闸。
10. **首写锁：** 同一事务内先 `SELECT … FOR UPDATE` 平台目录父行，再读取 profile、核对 expectedVersion 与原操作回执；更新用受锁版本检查。不得把并发冲突说成审计失败。
11. **明确不做：** WP-4.2 诊所医生改药品信息、诊所级规则扩展/会签、自有方剂录入；正式 GB/T 15657 导入；针灸 Procedure 写路径；merge/push/deploy；把未会签中药包或本切片标为 `PRODUCTION-READY`。
12. **平台 UI：** 按请求发起时的 tenant/clinic 与请求代次隔离 GET/PUT 响应。A 的在途保存不得写入 B 的表单。切走、卸载或重载必须从服务端恢复未决状态与原操作键；不得把旧键历史成功回执渲染为当前配置。

## 备选方案与取舍

| 方案                            | 结论 | 原因                     |
| ------------------------------- | ---- | ------------------------ |
| 客户端提交 rx_modes/规则包 JSON | 拒绝 | 可发明未授权规则包       |
| 未配置时猜测中医病证            | 拒绝 | 改变既有 ICD-10 临床路径 |
| INTEGRATED 启用 cross-check     | 拒绝 | 该包尚未授权实现         |
| 仅前端按类型藏按钮              | 拒绝 | UI 隐藏不是授权          |

## 数据、权限、临床安全与运营影响

患者与正式诊断仍属 Medplum；库存财务仍属 ERPNext；本表不是病历、不是知识正文。评估与签方权限不放宽。证据等级最多 `TESTED`（内存仓储）。

## 迁移、回滚与验证

- 迁移 `0052_clinic_medical_profile.sql`、`0053_clinic_medical_profile_operation_receipt.sql` 与 `0054_clinic_medical_profile_write_intent.sql`。共享环境接受前可 `DROP TABLE`。
- 回滚：不接线仓储即全部诊所回到未配置 ICD-10 路径；手工开方不受影响。
- 验证必须包含：未配置横幅 + 受控 ICD-10；西医拒绝 GB/T；合成码不能确认；TCM 目录未导入时签署关闭；TCM-only 拒绝 WESTERN_DRUG 生成/apply；派生字段不可由客户端发明；已知审计失败不保存；COMMIT 不明不得宣称未保存；未知后新键/其他管理员拒绝；页面 A→B→A 与在途响应隔离；中药包仍显示未会签。真实 PostgreSQL 首写交错在无 `TEST_DATABASE_URL` 时保持 `UNVERIFIED`。
