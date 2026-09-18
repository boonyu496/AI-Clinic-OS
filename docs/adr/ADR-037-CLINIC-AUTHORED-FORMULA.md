# ADR-037：诊所自有方剂录入（软件切片）

- **状态：** `Accepted` — 仅软件切片；未授权生产、未合入 `main`、未部署
- **日期：** 2026-09-18
- **关联工作包：** Knowledge Phase 4 WP-4.2（ACI-0235）；衔接 ADR-002 / ADR-036 / ACI-0230 / `docs/implementation_plan.md` §9
- **决策人：** 项目所有者（软件切片）。生产会签仍未齐。
- **前置条件：** 所有者 2026-09-18 指令「继续执行4.2」。WP-4.1 / ADR-036 已合入。本 ADR 只接受诊所自有方剂录入，不自动批准药品信息修正或诊所级安全规则扩展/会签。

## 背景与问题

Phase 4 工作包 4.2 列出三项：药品信息补充/修正、诊所级安全规则扩展与会签、诊所自有方剂录入。P0 小诊所需要把本诊所经验方写成可审核参考，但不能把知识层做成第二套病历或 ERP 药品账，不能把古籍全文或说明书正文写进方剂行，也不能让西医/未配置诊所被猜成中医。

## 已接受决策（软件切片）

1. **本切片只做方剂录入。** 药品信息修正仍属 ERP 运营目录/知识导入路径，不在此打开医生改药界面。诊所级 Safety Engine 规则扩展与会签另批；`clinic.p0.tcm-core` 保持 `signed=false`、`productionPinned=false`；`clinic.p0.cross-check` 仍未授权。
2. **数据归属：** 自有方剂写入既有 0048 `knowledge_ingestion_release` + `knowledge_tcm_formula`。`source_kind=INTERNAL`，`license_kind=FIRST_PARTY_CLINIC_AUTHORED`，`source_type=CLINIC`。这是诊所范围知识参考，不是 Patient、Encounter、MedicationRequest，不是 ERP 库存或价目。
3. **医学类型门禁：** 仅已配置 `TCM` 或 `INTEGRATED` 诊所可录入。西医诊所与未配置诊所服务端拒绝，不得猜测中医。UI 隐藏不是授权。
4. **组成约束：** 每味药必须引用本诊所 `ACTIVE + APPROVED` 的 `TCM_HERB` **非空正式身份编码**，并保存精确 `sourceReleaseId` / `sourceRowId` / 版本。同码指向不等价有效身份时失败关闭或要求选择具体来源，不得静默取第一条。空 `nedl_code` 不得用名称冒充编码。角色只允许 `JUN | CHEN | ZUO | SHI`。不得写入 functions/indications/古籍原文。
5. **生命周期：** 录入固定 `review_status=DRAFT` 且 `status=STAGED`。不得从录入直接 `ACTIVE`。发布复用 ACI-0230：先显式审核为 `APPROVED`，再显式发布为本诊所参考。不是平台公共知识，不是 L4，不是签方。
6. **SOLO 自撰例外：** 第三方导入者仍不得审核或发布自己导入的批次。诊所自撰（`INTERNAL` + `FIRST_PARTY_CLINIC_AUTHORED`）允许同一具备医师资格的医生执行审核与发布，但必须是两次独立显式动作，页面保存不得静默升格。
7. **权限：** `KNOWLEDGE_CLINIC_FORMULA_AUTHOR` 仅同范围 `DOCTOR + PHYSICIAN`。护士、诊所管理员、平台管理员、AI 默认拒绝。审核/发布仍用既有 `KNOWLEDGE_RELEASE_REVIEW` / `KNOWLEDGE_RELEASE_PUBLISH`。
8. **审计与回执：** 成功写入 `KNOWLEDGE_CLINIC_FORMULA_AUTHORED`。已知审计失败 `503 KNOWLEDGE_CLINIC_FORMULA_AUDIT_FAILED` 且不保存。`COMMIT` 回执不明 `503 KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN`，不得宣称未保存，不得换新 `auditId` 盲重试。操作键为 `auditId + releaseId + payloadHash`；完全相同只读重放，任一字段不同 409。诊所未决写闸对同诊所医师可见；已成功回执仅原 actor 可恢复。未知且实际回滚须经原键 `CONFIRMED_ABSENT` 对账并写 `KNOWLEDGE_CLINIC_FORMULA_RECONCILED`。医学类型与饮片有效身份在提交事务内锁定复核，并与饮片审核/发布共用 catalog 锁。
9. **明确不做：** 药品信息修正 UI；诊所级规则包扩展/会签；merge/push/deploy；把未会签中药包或本切片标为 `PRODUCTION-READY`。

## 备选方案与取舍

| 方案                         | 结论 | 原因                                 |
| ---------------------------- | ---- | ------------------------------------ |
| 一次录入即 ACTIVE            | 拒绝 | 跳过医生审核，把草稿当成现行知识     |
| 西医诊所也可录中药方         | 拒绝 | 与 ADR-036 派生处方模式冲突          |
| 组成允许自由文本药名         | 拒绝 | 身份不确定，无法追溯饮片编码         |
| 第三方导入者也可自审         | 拒绝 | 保持 ACI-0230 导入/审核分离          |
| 诊所自撰仍强制第二名医师审核 | 拒绝 | P0 为 SOLO，会让本诊所经验方无法启用 |

## 数据、权限、临床安全与运营影响

患者与正式处方仍属 Medplum；库存财务仍属 ERPNext。方剂行不是已签发处方。评估与签方权限不放宽。证据等级最多 `TESTED`（内存仓储）。

## 迁移、回滚与验证

- 迁移 `0055_knowledge_clinic_formula_author_audit.sql` 仅为审计事件补 CHECK。`0056_knowledge_clinic_formula_operation.sql` 增加原键操作回执与诊所写闸。`0057_knowledge_clinic_formula_catalog_lock.sql` 增加诊所 catalog 锁、`CONFIRMED_ABSENT` 与对账事件。共享环境接受前可删除 0057 锁表、还原 0056 回执 CHECK、删除 0056 表并还原 0050 的事件集合。
- 回滚：不接线录入路由即诊所无法新增自有方剂；既有手工开方不受影响。
- 验证必须包含：未配置/西医拒绝；INTEGRATED/TCM 可录入 DRAFT；缺失/空码/歧义饮片失败关闭；原键同载荷重放与改绑 releaseId 409；事务内医学类型与饮片全码身份复核；未知写须按原回执核对且不得凭旧 GET/404 解锁；他人成功回执不得当作 pending；未知回滚可审计对账为未见提交；第三方导入仍不得自审；诊所自撰可自审但不得从 DRAFT 直接发布；审计失败不保存。真实 PostgreSQL 在无 `TEST_DATABASE_URL` 时保持 `UNVERIFIED`。
