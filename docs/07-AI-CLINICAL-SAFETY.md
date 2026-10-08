# AI Clinical Safety Policy

状态：`BASELINE v0.1`。以下红线不可通过机构配置关闭。

## 允许的输出等级

| 等级 | 能力                       | 自动化边界                |
| ---- | -------------------------- | ------------------------- |
| L0   | 信息检索                   | 可自动执行并显示来源      |
| L1   | 病历摘要                   | 可生成，医生查看          |
| L2   | 风险提醒                   | 可自动提示，不替代判断    |
| L3   | 候选建议                   | 必须有 Evidence，医生选择 |
| L4   | 具体诊疗候选               | 医生主动核对并确认        |
| L5   | 正式诊断、签名、处方、发药 | AI 严禁自动完成           |

## 强制规则

1. AI 不能签署病历、诊断或正式处方，不能自动发药。
2. AI 病历默认为 `DRAFT_AI_GENERATED`，逐项保留来源与不确定性。
3. Patient Matching 只排序候选，不自动合并或串联身份。
4. Safety Engine 是独立确定性规则层，不把过敏、禁忌、相互作用、重复用药、年龄、妊娠、肝肾功能、剂量和红旗症状检查交给 LLM 单独决定。ACI-0122 在 Integration 领域层实现该引擎；ACI-0155 加载第一方版本化 P0 核心规则快照（D-04 `FIRST_PARTY_CLINIC_AUTHORED`，`clinic.p0.core` v1）。ACI-0200 把生产针脚锁在本诊所医生已会签的 `clinic.p0.core` v1 hash `fe32095a…`：禁止原地改写同一 version；新 version 必须新 contentHash 并再请本诊所医生会签，不得要求医院药事会。已会签 JSON 正文不得在本切片修改。目录外药品必须 `DRUG_NOT_COVERED` 弃答；儿科、妊娠/哺乳、肝肾功能受损但该药品未写入对应规则时必须结构化弃答（`PEDIATRIC_RULE_UNWRITTEN` / `PREGNANCY_RULE_UNWRITTEN` / `HEPATIC_RULE_UNWRITTEN` / `RENAL_RULE_UNWRITTEN`），不得视为通过。已写入规则的 BLOCK 仍优先。商业药典与 LLM 规则未授权。空过敏状态不得解释为无已知过敏。ACI-0213：签方路径的患者事实必须来自服务端时间点快照；年龄从 Patient `birthDate` 计算；处方页下拉框不能伪造成已确认事实；缺失/冲突检查族只能 `ABSTAINED` 或 `BLOCKED`，不得显示「核心安全规则已覆盖」。评估结果不是签方，也不能自动生成 MedicationRequest。本针脚与未写入弃答不是上线，也不勾选 T-03 完成。ACI-0237：服务端患者安全事实快照中的当前在用药（`CURRENT_MEDICATION`）必须仅从租户范围内 Medplum `MedicationRequest`（状态限定 `status=active`）读取；活动用药缺编码或查询截断/不完整（如达单页上限且未完整分页）不得视为无在用药，必须失败关闭（判定为 `NOT_ESTABLISHED` 或抛出 `CLINICAL_RECORD_PAGE_OVERFLOW`），安全引擎对未建立在用药状态必须对重复治疗和药物相互作用双重弃答（`ABSTAIN`），绝不得静默放行。
5. 没有足够证据、患者信息不足、来源冲突或超出权限时必须拒答/要求补充信息。
6. AI 故障不能阻塞正常人工诊疗。

## AI 审计

每次临床 AI 运行记录模型、prompt、知识快照、证据 ID、规则版本、输入/输出哈希以及医生的 `ACCEPTED | MODIFIED | REJECTED | IGNORED` 操作。原始敏感输入不得进入普通应用日志。

### WP-MVP-04A 实施边界

当前仅实现 **L1 事实性病历整理候选** 的 synthetic-only 技术闭环，**RX-01 ACI-0122 确定性 Safety Engine 评估**，**ACI-0123 处方草稿与医生显式签方**，以及 **ACI-0124 正式门诊处方打印（D-05 `d05-rx-print-v1`）**。`AI_Run` 记录 provider/model/prompt version、hash、scope、correlation ID 与医生最终操作；L1 路径没有知识检索，知识快照与规则版本显式为 `not_applicable_l1`。处方安全评估使用独立规则包版本/哈希，不得与 L1 混称。L1 输出严格限制为 `subjective`、`objective` 与 `limitations`，不含 assessment、diagnosis、medication、dose、treatment、plan、prescription 或 recommendation。每份 AI 候选固定 `draftOnly=true`、`formalState=blocked`。Safety Engine 评估在独立评估接口上同样固定 `draftOnly=true`、`formalState=blocked`。正式签方只能由具备 PHYSICIAN 资格的医生通过显式 `prescription-sign` 完成；普通保存、安全检查、护士或 AI 都不能签方。`BLOCKED` 不可覆盖；`ABSTAINED` 签署必须知情确认且不得宣传为安全通过。正式打印只能针对已签署处方；AI 草稿与未签署草稿不能打印成正式处方，弃答签署必须打印「签署不代表安全通过」。

ACI-0179 正式诊断确认同属 L5 人类正式医疗行为：只能由合格医生显式执行，写入固定为当前 Encounter 的 confirmed + active Condition，AI 与普通保存均不能触发。RX-01 获取诊断输入时只使用临床历史响应中精确绑定当前 Encounter、confirmed + active 的 `Condition.code.coding.code`；不得把摘要、display 或自由文本作为诊断代码，也不得混入历史 Encounter、provisional/differential/inactive Condition。缺少合格标准编码时保持缺失/弃答语义，不能猜测或从展示文本反推。

中药安全是**并行确定性引擎**（`evaluateTcmPrescriptionSafety`）与第一方候选包 `clinic.p0.tcm-core` v1：覆盖十八反、十九畏、妊娠禁忌/慎用、毒性极量、剂量范围、同物异名重复、受控炮制身份与执业资格。加载边界与领域评估都必须重算正文哈希；`COVERED` 但空规则族、伪造哈希、适用性冲突必须失败关闭。目录内未写入剂量/毒性/妊娠/炮制规则必须 `ABSTAIN`，只有显式 `NOT_APPLICABLE` 才允许豁免。同物异名用于重复与累计剂量；十八反/十九畏配伍组不得把不同药材当成同一药品。它不改写已会签 `clinic.p0.core` v1，也不替换生产规则钉扎。未写入妊娠规则、妊娠状态未建立或目录外饮片必须弃答；`BLOCKED` 不可覆盖。该候选包未经诊所医生会签前不得标生产就绪。中药引擎 overall `PASS` **不能**单独构成 L4 安全结论。ACI-0244：默认候选路由必须绑定本诊所已发布方剂组成后再展开；缺用量或炮制依据、非法 `amountG`、未知炮制或规则未覆盖均弃答，不得编造 `9g`，不得把字段非空当成炮制检查通过。会签仍为人类门禁，软件不得 `productionPinned`。

ACI-0245 X1：跨药种检查改为成分级。多个 L4 备选候选不是同时服用。对每一条候选，用 FHIR 活动在用药、本 Encounter 处方草稿行与该候选展开后的成分判断中西混合。未识别在用药/草稿编码、空白码、外院码、跨系统同码、未发布或已撤回身份、以及中成药/方剂无法展开，一律 `CROSS_FORMULARY_INGREDIENT_UNEXPANDED`，不得把未知码默认成西药。草稿仓储缺失、读取失败或跨范围绑定失败关闭，不得当成空草稿。未会签 `clinic.p0.cross-check` 为空 pairwise 且 `NOT_COVERED` 并行包，加载器拒绝 `COVERED`+空 pairwise，软件不能钉扎；缺覆盖、成分无法展开或在用药未建立则该条弃答，不得 `l4SafetyPassed: true`。`inputHash` 绑定分类、知识版本/哈希、cross-check 包身份与跨药种引擎版本。不编造中西药相互作用表。INTEGRATED 预设可列出 unsigned/unpinned 该包，覆盖 ADR-036「不得写入预设」中的未授权钉扎前提，不是会签。

L4 用药方案候选见 [ADR-035](./adr/ADR-035-L4-MEDICATION-CANDIDATES.md)，已于 2026-09-17 接受为**软件切片**（ACI-0232 / WP-3.2；ACI-0233 / WP-3.3 前端替换）。实现仅限显式医师请求、最多 4 条草稿候选、Safety Engine 先评与 Evidence Pack；`draftOnly=true`、`formalState=blocked`。中药包 `clinic.p0.tcm-core` 未会签，其 overall `PASS` 不能构成 L4 安全通过；中西药并用按在用药、草稿行与单条候选成分识别，未会签/无覆盖/未展开时必须弃答。不得声称 `PRODUCTION-READY`。医生工作台不再展示硬编码头孢克肟/蒲地蓝「推荐用药」；L4 卡片不得标为已通过。工作台可见处方表只读显示正式草稿，删除与改行走既有处方签署页；L4 `/apply` 与手工草稿 PUT 共用同一 Encounter 写门禁，发送前占用。模糊 503、无效 200 体与传输丢失保留原操作键，不得换键重发，也不得凭一次旧 GET 恢复绿色「已同步」。未知结果时提供纸质/口头连续性与对账升级路径，并如实标 `LIVE/RECOVERY BLOCKED`。ACI-0241 在 `DATABASE_URL` 存在时把 L4 候选 run/audit 与 apply 操作回执接到 Postgres（加法迁移 0060）：同键同载荷重放终态，同键异载荷 409，`COMMIT` 回执不明保持 `OUTCOME_UNKNOWN` 且不得换新键；apply JSON 必须带客户端 `expectedVersion`（无草稿为 0），草稿 `UPDATE` 带 version CAS。缺数据库时 L4 持久路径 503，不得静默内存。跨标签互斥仍靠 Encounter 写门禁与版本冲突，不是生产级自动恢复；不得声称 `PRODUCTION-READY`。针灸/艾灸正式操作仍属 Medplum Procedure，本切片未接线写路径。ACI-0243 E1 用 `SYNTHETIC_TEST_ONLY` 已审核知识证明候选→草稿→医生显式签方闭环；apply 不创建正式医嘱、收费或发药。无安全引擎时弃答 `SAFETY_ENGINE_UNAVAILABLE`，缺确认诊断或知识不可用不得默认 `PASS`。合成知识不能关闭 K1。浏览器 E2E `NOT_TESTED`。

ACI-0231 / WP-3.1 增加诊所范围 **L0 知识检索**：只展示已审核发布知识参考的出处与身份片段，固定 `assistanceOnly=true`、`isL4=false`。子行必须 `APPROVED`；合成夹具不得显示为官方说明书。查询含患者上下文时不得进入 embedding。它不填写处方、不经过 Safety Engine 输出用药候选，也不得替换医生工作台硬编码「推荐用药」。检索失败必须结构化弃答并清除界面上次出处，且不得阻断手工病历、开方、收费或发药。

ACI-0234 / WP-4.1 诊所医学类型只改变已启用的诊断编码系统、知识权重与 L4 处方模式过滤。它不放宽 Safety Engine、不签署中药包。ACI-0245 允许 INTEGRATED 列出未会签未钉扎 `clinic.p0.cross-check`，不得把它当成会签或 pairwise 覆盖；signed/pinned 仍拒绝。也不能让 UI 隐藏替代服务端 `DIAGNOSIS_SYSTEM_NOT_ENABLED` / `DIAGNOSIS_CODE_NOT_IN_CATALOG` / `DIAGNOSIS_CATALOG_UNAVAILABLE` / `RX_MODE_NOT_ENABLED`。未配置诊所保持既有受控 ICD-10 路径。GB/T 15657 系统可以出现在中医/中西医结合预设中，但正式目录未导入前该系统签署入口必须停用；合成夹具不得写成 Condition。`TCM_PATENT_RX` 未接线，不得把普通 `WESTERN_DRUG` 推断为中成药。

ACI-0238：西药说明书参考目录为 L4 用药候选提供结构化成人用法用量与出处证据。严禁在无生效说明书时向医生推荐伪造剂量；当药品未建立生效说明书（或说明书未激活）时，候选生成必须显式标记 `instructionStatus: "NOT_ESTABLISHED"`，出处证据包中不得伪造说明书条目。生效说明书缺少最小疗程天数（`minDurationDays`）时，系统严禁兜底硬编码填充（如 `durationDays: "3"`），处方草稿点选写入（`/apply`）端点必须对未建立疗程天数的西药候选拒绝写入（409），促使医生手工指定疗程，严禁将未经验证的默认疗程写入处方草稿。

真实 DeepSeek 调用只被授权用于 development/test 的合成、非患者数据验证。真实患者数据外发、生产诊所启用、自动诊疗与任何 L3–L5 能力均需要独立批准，不能由本开关、Provider、Prompt 或 UI 绕过。

正式生产前需要独立的临床安全、隐私、网络安全、医疗器械软件属性和法律合规评估；本政策不能替代专业意见。

ACI-0302 合成演练中，医生工作台的安全事实确认逐项默认不选；只有医生显式勾选并提交的阴性事实才可作为 Medplum 临床事实。未知或阳性事实不得由按钮、走查脚本或缺失记录推断成阴性；未建立或冲突仍由确定性 Safety Engine 弃答或阻断。处方 `SIGNED`、库存 `POSTED` 与接诊 `FINISHED` 分别以服务端正式状态、ERP 事务回执和 Encounter 终态核对，前端文案不能单独解除安全门禁。安全通过面板只有在覆盖完整且没有阻断或弃答时才写出这句话。正式签方只认服务端 `SIGNED` 和可见正式处方表。用药候选区在签方后只说明本次接诊已有正式处方、下方候选仍未生效，不得把未请求、未点选或已阻断的候选写成已签署。此段记录实施候选约束，不表示独立验收或上线许可。

ACI-0303 返修候选：保存处方时按目录规格核对可计算的单次剂量 × 每日次数 × 疗程与发药总量，不一致拒绝保存；签署前重新读取目录并对不一致或不可核验单位换算失败关闭。服务端安全快照读取同诊所同 Encounter 的病历自由文本；出现过敏表述且结构化事实缺失或声明无已知过敏时标记 `CONFLICT`，病历文本变化使既有快照失效。仅提及药名不等同过敏事实。签署仍要求有效医师资格与非空身份姓名；这些提示和浏览器端预检均不能替代服务端门禁。本段只记录软件返修行为，不表示独立复核通过或生产放行。


## 2026-10-08 ACI-0318软件后继

W05/ACI-0318软件后继按完整子句识别有限的明确否认，保留未知/历史/双重否定/混合冲突。文本不能确认NKA，已会签规则包和正式签署守卫不改。
