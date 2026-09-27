# 最终生产系统逐项范围账本（全分母核验、全量ADR映射与证据对账第5版 R5）

> **版本状态**：`DRAFT_UNDER_REVIEW`（修订版 5.0.0）<br>
> **关联工单**：`ACI-0280`（工作包：`REL-01 / G0-01`）<br>
> **编制身份**：`antigravity@host` ｜ **独立复核历史**：[VR-028001 (cursor@host)](../../.agents/work-items/validation-reports/ACI-0280-VR-028001.md) ｜ [VR-028002 (copilot@host)](../../.agents/work-items/validation-reports/ACI-0280-VR-028002.md) ｜ [VR-028003 (codex@host)](../../.agents/work-items/validation-reports/ACI-0280-VR-028003.md) ｜ [VR-028004 (codex@host)](../../.agents/work-items/validation-reports/ACI-0280-VR-028004.md)<br>
> **基准 SHA**：`44cb9740c5e0f15ce5a17dfadcea084cc9cc2b74`<br>
> **创建时间**：2026-09-27T09:15:00+08:00

## 1. 范围与证据等级汇总统计（57项严格枚举）

| 统计维度 | 指标数值 | 统计说明 |
| :--- | :--- | :--- |
| **全系统范围分母总数** | **57** 项 | 包含 48 项生产必交功能条目 + 9 项合法排除项 |
| 最终生产必交功能项 | 48 项 | 涵盖所有者要求的 12 大能力域及新增进货/位置必交项 |
| 明确排除范围项（EXCL） | 9 项 | 宪法与交付计划明确裁定的外部或重型架构排除 |
| **已完全交付（DELIVERED）** | **0** 项 | 当前工作树存在脏文件且缺口待实测，**实事求是归零** |
| 软件已实现待投产（IMPLEMENTED） | 3 项 | 软件已实现，待生成最终候选镜像验证 |
| 部分实现（PARTIALLY_IMPLEMENTED） | 38 项 | 存在部分能力缺失、待替换过渡适配器或待联调 |
| 未实现（NOT_IMPLEMENTED） | 6 项 | 包含中药规则会签、中西药配伍、期初应收、HID扫码、表格进货与拍照进货 |
| 状态阻断（BLOCKED） | 1 项 | 讯飞 ASR 云端调用 26601/26610 接口阻断 |
| **真实集成已验证** | **0** 项 | 当前未提交工作树严格不主张集成已验证 |
| 本地/接口已测试（TESTED） | 3 项 | 具有独立受控证据回执支持的已测试项（SCOPE-IAM-01/03、SCOPE-PLAT-02） |
| 现场核验已确认（FIELD_VERIFIED） | 0 项 | 按 VRF-028003-04 实事求是归零（无独立可核验原件档案） |
| 来源未验证/未开始（UNVERIFIED） | 45 项 | 仅有源码/测试文件但无独立执行回执、或缺口待验证的范围项 |
| 不适用（NOT_APPLICABLE） | 9 项 | 9 项明确排除条款 |
| **阻断演练项（blocking_rehearsal）** | **40** 项 | 包含核心功能缺口与安全验证未完成项，**未完成前严禁开启 G3 上线演练** |
| 不阻断演练项 | 17 项 | 8 项基线非阻断项 + 9 项排除项 |
| **生产就绪项（PRODUCTION-READY）** | **0** 项 | 当前严格为 0，严禁虚报 |
| 核心政策/技术阻断缺口 | 7 项 | 讯飞ASR、中药会签、中西药禁忌、合成提出器、平台管理、RPO、五日门禁 |
| **ADR 决策架构映射总数** | **38** 项 | ADR-001 至 ADR-038 完整 100% 逐项映射，0 遗漏 |

## 2. 核心政策与架构阻断缺口（7大缺口）

1. **讯飞云端 ASR 调用 26601 / 26610 阻断**：真实转写接口返回应用信息/权限错误（26601）或探测异常（26610），移动端采音代码滞留未提交工作树，转写链路完全阻断。
2. **中医方剂规则未完成医师药师双人会签**：所有者要求中药必交；当前 `docs/31` 第 10 节仍处于允许关闭口径，中药规则包尚未经临床医师与药师双人会签。
3. **中西药联合使用配伍禁忌规则引擎未实现**：所有者要求必交中西药配伍审查；当前规则尚未开发，以弃答代替必交能力不符合交付标准。
4. **合成提出器代码残留**：工作树仍残留 `synthetic-medication-candidate-proposer.ts`，属于开发过渡代码，严禁打入正式镜像。
5. **缺少受控 PLATFORM_ADMIN 生产初始化账号**：`docs/15` 记录公网 80/443 已通过反向代理开放，但当前测试环境缺少 PLATFORM_ADMIN 账号与凭据托管。
6. **持续灾备恢复 RPO/RTO 未在异地实测**：数据备份虽有脚本，但持续 RPO 恢复演练尚未在异地实测通过，维持 WITHHELD。
7. **现行五日观察期门禁（`GL-OBS-5DAY`）仍然有效**：`go-live-decision-policy.json` 保持有效，`goLiveAuthorized=false`，在 G0-02 批准替代证据前绝对不可绕过。

## 3. 57 项生产范围逐项对照账本

| ID | 类别 | 条目标题 | 实现状态 | 证据等级 | 阻断演练 | 存在证据路径（相对链接） | 已知缺口说明 |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| **SCOPE-IAM-01** | 身份与访问控制<br>员工邀请与登录 | **员工邀请制开户、全员 MFA 与公开自注册禁用** | `PARTIALLY_IMPLEMENTED` | `TESTED` | 🔴 **是** | [`ACI-0279-iam-mfa-scope-e2e.md`](../../.agents/work-items/evidence/ACI-0279-iam-mfa-scope-e2e.md)<br>[`verify-iam-mfa-scope-e2e.mjs`](../../infra/operations/pre-pilot-gates/verify-iam-mfa-scope-e2e.mjs) | 端到端测试已覆盖邀请与 TOTP 验证，但真实诊所医护工作机全员 MFA 尚未实机配置，医护原件签署仍处于 WITHHELD 状态。 |
| **SCOPE-IAM-02** | 身份与访问控制<br>平台管理边界 | **平台管理、租户开通与公网安全边界** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`15-SYNTHETIC-CLOUD-TEST-HOSTS.md`](../15-SYNTHETIC-CLOUD-TEST-HOSTS.md)<br>[`platform-admin.test.ts`](../../services/integration/src/routes/platform-admin.test.ts) | docs/15 记录公网 80/443 已开放反代，但生产环境尚缺少 PLATFORM_ADMIN 独立初始化账号与生产安全凭据托管机制。 |
| **SCOPE-IAM-03** | 身份与访问控制<br>两权分立 | **处方开立与药品调剂职能硬性两权分立** | `PARTIALLY_IMPLEMENTED` | `TESTED` | 🔴 **是** | [`ACI-0261-remaining-p0-success.md`](../../.agents/work-items/evidence/ACI-0261-remaining-p0-success.md)<br>[`authorization-guard.test.ts`](../../services/integration/src/routes/authorization-guard.test.ts) | 两权分立逻辑已通过单元与路由防护测试，但在包含真实医护人员的端到端场景中尚未完成实机演练。 |
| **SCOPE-CLIN-01** | 临床工作台与就诊闭环<br>患者身份识别 | **患者唯一识别、同名冲突消歧与人工确认存根** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`patients.test.ts`](../../services/integration/src/routes/patients.test.ts)<br>[`ADR-029-DURABLE-PATIENT-CONFIRMATION-RECEIPT.md`](../adr/ADR-029-DURABLE-PATIENT-CONFIRMATION-RECEIPT.md) | 消歧算法与存根持久化已通过自动化测试，但同名患者高并发门诊场景下的人工确认流程需现场走查与真实演练。 |
| **SCOPE-CLIN-02** | 临床工作台与就诊闭环<br>快速接诊 | **快速接诊工作流与就诊记录闭环** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`ACI-0250-browser-login-stop.md`](../../.agents/work-items/evidence/ACI-0250-browser-login-stop.md)<br>[`ACI-0264-encounter-completion-success.md`](../../.agents/work-items/evidence/ACI-0264-encounter-completion-success.md) | 快速接诊全流程在历史构建中跑通，但当前工作树包含未提交工作台代码，尚未打包为干净候选镜像进行真机复测。 |
| **SCOPE-CLIN-03** | 临床工作台与就诊闭环<br>诊断确认联锁 | **医生确诊意图捕获与未确诊安全弃答联锁** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`medication-candidates.test.ts`](../../services/integration/src/routes/medication-candidates.test.ts)<br>[`ADR-035-L4-MEDICATION-CANDIDATES.md`](../adr/ADR-035-L4-MEDICATION-CANDIDATES.md) | 未确诊弃答逻辑已单元测试，但代码中仍残留开发过渡用 synthetic-proposer，且真实确诊诊断代码库联动尚未完成。 |
| **SCOPE-CLIN-04** | 临床工作台与就诊闭环<br>病历确认与补正 | **正式病历补正追加机制（DRAFT_* → CLINICIAN_CONFIRMED → AMENDED，版本追加不覆盖）** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`clinical-records.test.ts`](../../services/integration/src/routes/clinical-records.test.ts)<br>[`clinical-notes.test.ts`](../../services/integration/src/routes/clinical-notes.test.ts) | 补正追加状态机已通过接口测试，但门诊补正多版本追溯的前端界面呈现与医生签署补正流程待现场演练。 |
| **SCOPE-CLIN-05** | 临床工作台与就诊闭环<br>体征与过敏史 | **生命体征、既往病史与过敏史结构化记录与更正** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`ADR-008-VITAL-SIGNS-ALLERGY-SAFETY-CONTRACT.md`](../adr/ADR-008-VITAL-SIGNS-ALLERGY-SAFETY-CONTRACT.md)<br>[`ADR-008-ADDENDUM-01-CORRECTION-AND-CARE-RELATIONSHIP.md`](../adr/ADR-008-ADDENDUM-01-CORRECTION-AND-CARE-RELATIONSHIP.md) | FHIR 合约与更正规范已定义，但医生工作台前端录入组件与后端生命体征存储服务待全流程贯通，无独立自动化测试覆盖，按 VRF-028003-04 实事求是降为 UNVERIFIED。 |
| **SCOPE-CLIN-06** | 临床工作台与就诊闭环<br>接诊优先级边界 | **员工侧预约与排队管理不得阻塞快速接诊** | `IMPLEMENTED` | `UNVERIFIED` | ⚪ 否 | [`appointments.test.ts`](../../services/integration/src/routes/appointments.test.ts)<br>[`encounters.test.ts`](../../services/integration/src/routes/encounters.test.ts) | 接口层面已验证 Direct Visit 独立性，但医生工作台在有排队患者时的抢先快速接诊体验需现场确认。 |
| **SCOPE-SCRIBE-01** | 门诊环境采音与转写<br>采音控制与知情同意 | **门诊环境采音知情同意、录音控制与 H5 扫码绑定** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`clinical-scribe-capture.test.ts`](../../services/integration/src/routes/clinical-scribe-capture.test.ts)<br>[`ADR-034-REMOTE-H5-CLINICAL-SCRIBE-CAPTURE.md`](../adr/ADR-034-REMOTE-H5-CLINICAL-SCRIBE-CAPTURE.md) | 移动端 H5 扫码采音卡片代码尚在未提交工作树中，尚未部署至测试机，知情同意状态机需实机走查。 |
| **SCOPE-SCRIBE-02** | 门诊环境采音与转写<br>商业 ASR 对接 | **商业 ASR 真实云端转写与可信度对账** | `BLOCKED` | `UNVERIFIED` | 🔴 **是** | [`clinical-scribe.test.ts`](../../services/integration/src/routes/clinical-scribe.test.ts)<br>[`ADR-009-CLINICAL-SCRIBE-CONSENT-AND-AUDIO-LIFECYCLE.md`](../adr/ADR-009-CLINICAL-SCRIBE-CONSENT-AND-AUDIO-LIFECYCLE.md) | 讯飞 ASR 在云端调用中报错 26601（应用信息/权限错误）及探测阶段见过的 26610，真实转写链路完全阻断。 |
| **SCOPE-SCRIBE-03** | 门诊环境采音与转写<br>录音数据生命周期 | **录音及文本生命周期受控删除与 24 小时兜底** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`clinical-scribe.test.ts`](../../services/integration/src/routes/clinical-scribe.test.ts)<br>[`ADR-009-CLINICAL-SCRIBE-CONSENT-AND-AUDIO-LIFECYCLE.md`](../adr/ADR-009-CLINICAL-SCRIBE-CONSENT-AND-AUDIO-LIFECYCLE.md) | 录音到期删除调度逻辑已实现单元测试，但物理存储（如 COS/本地盘）生命周期清理与删除审计仍待双机验证。 |
| **SCOPE-SCRIBE-04** | 门诊环境采音与转写<br>转写基线标准 | **语音转写 P0 底线为批量转写（流式转写与自动说话人分离不阻断试点边界）** | `IMPLEMENTED` | `UNVERIFIED` | ⚪ 否 | [`ADR-009-CLINICAL-SCRIBE-CONSENT-AND-AUDIO-LIFECYCLE.md`](../adr/ADR-009-CLINICAL-SCRIBE-CONSENT-AND-AUDIO-LIFECYCLE.md)<br>[`clinical-scribe.test.ts`](../../services/integration/src/routes/clinical-scribe.test.ts) | 批量转写契约已定义，但依赖 SCOPE-SCRIBE-02 的讯飞接口阻断修复后方可端到端跑通。 |
| **SCOPE-KNOW-01** | 医学知识与候选推荐<br>西药 L4 提出器 | **西药 L4 候选推荐与真实知识库证据追溯** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`medication-candidates.test.ts`](../../services/integration/src/routes/medication-candidates.test.ts)<br>[`ADR-035-L4-MEDICATION-CANDIDATES.md`](../adr/ADR-035-L4-MEDICATION-CANDIDATES.md) | 目前代码中仍包含 synthetic-medication-candidate-proposer.ts，需替换为真实知识库检索提出器。 |
| **SCOPE-KNOW-02** | 医学知识与候选推荐<br>中药方剂推荐 | **中医方剂候选推荐、加减逻辑与双人会签** | `NOT_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`knowledge-clinic-formulas.test.ts`](../../services/integration/src/routes/knowledge-clinic-formulas.test.ts)<br>[`ADR-037-CLINIC-AUTHORED-FORMULA.md`](../adr/ADR-037-CLINIC-AUTHORED-FORMULA.md) | docs/31 第 10 节目前标记为可关闭，所有者要求中药必交；中医专家方剂规则包尚未经临床医师与药师双人会签。 |
| **SCOPE-KNOW-03** | 医学知识与候选推荐<br>中西药合用禁忌 | **中西药联合使用配伍禁忌与安全审查** | `NOT_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`prescription-safety.test.ts`](../../services/integration/src/routes/prescription-safety.test.ts)<br>[`ADR-011-DETERMINISTIC-SAFETY-ENGINE-AND-D04-RULE-LICENSE.md`](../adr/ADR-011-DETERMINISTIC-SAFETY-ENGINE-AND-D04-RULE-LICENSE.md) | 中西药相互作用与配伍禁忌规则引擎尚未开始实现，目前仅能弃答，无法满足所有者必交要求。 |
| **SCOPE-KNOW-04** | 医学知识与候选推荐<br>医学配置与基药 | **诊所医学类型配置与国家基药目录绑定** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | ⚪ 否 | [`clinic-medical-profile.test.ts`](../../services/integration/src/routes/clinic-medical-profile.test.ts)<br>[`ADR-038-OFFICIAL-NEDL-IDENTITY-INGEST.md`](../adr/ADR-038-OFFICIAL-NEDL-IDENTITY-INGEST.md) | 诊所医学类型软件能力与国家基药目录结构已建立，但诊所自定义药理属性映射与在架目录绑定待现场配置确认。 |
| **SCOPE-SAFE-01** | 处方安全与签名<br>Safety Engine | **确定性处方安全检查引擎（过敏、禁忌、相互作用、肝肾功能不全减量、年龄/妊娠限制与缺失上下文弃答）** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`prescription-safety.test.ts`](../../services/integration/src/routes/prescription-safety.test.ts)<br>[`prescription-safety.test.ts`](../../services/integration/src/domain/prescription-safety.test.ts) | 过敏与禁忌规则已通过自动化路由测试，但肝功能、肾功能受损用药剂量阶梯折减规则、缺失肝肾生化指标时的结构化弃答联锁及真实复杂门诊安全套件尚未完成全量回归。 |
| **SCOPE-SAFE-02** | 处方安全与签名<br>处方开立与打印 | **显式双签名处方开立、作废与合规纸质打印** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`prescriptions.test.ts`](../../services/integration/src/routes/prescriptions.test.ts)<br>[`ADR-013-FORMAL-PRESCRIPTION-PRINT-AND-D05-FIELD-LIST.md`](../adr/ADR-013-FORMAL-PRESCRIPTION-PRINT-AND-D05-FIELD-LIST.md) | 处方生成与显式签名逻辑已通过测试；但诊所物理打印机走查与作废重签场景仍待现场环境演练。 |
| **SCOPE-SAFE-03** | 处方安全与签名<br>途径频次资质审查 | **L4 级用药候选生成安全联锁与依据溯源（诊断未确认或肝肾状态不明绝对弃答）** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`prescription-safety.test.ts`](../../services/integration/src/routes/prescription-safety.test.ts)<br>[`ADR-011-DETERMINISTIC-SAFETY-ENGINE-AND-D04-RULE-LICENSE.md`](../adr/ADR-011-DETERMINISTIC-SAFETY-ENGINE-AND-D04-RULE-LICENSE.md) | 诊断未确认弃答逻辑已单元测试，但代码中仍保留 synthetic-proposer 过渡实现，且肝肾状态不明时的绝对弃答联锁及真实临床证据库深度集成尚未完成。 |
| **SCOPE-SAFE-04** | 处方安全与签名<br>安全开关约束 | **功能开关严禁关闭核心安全底线（宪法强制约束）** | `IMPLEMENTED` | `UNVERIFIED` | ⚪ 否 | [`authorization-guard.test.ts`](../../services/integration/src/routes/authorization-guard.test.ts)<br>[`prescription-safety.test.ts`](../../services/integration/src/routes/prescription-safety.test.ts) | 核心安全拦截在代码中无开关直接绕过，但系统需在最终候选镜像中进行配置防篡改复测。 |
| **SCOPE-DISP-01** | 药品进销存与调剂过账<br>临床与进销存映射 | **临床药品与 ERPNext 进销存物料精确映射** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | ⚪ 否 | [`clinical-drug-erp-mapping.test.ts`](../../services/integration/src/routes/clinical-drug-erp-mapping.test.ts)<br>[`ADR-032-CLINICAL-DRUG-ERP-ITEM-MAPPING.md`](../adr/ADR-032-CLINICAL-DRUG-ERP-ITEM-MAPPING.md) | 映射机制已验证，但诊所全部在架药品尚未全部完成真实物料编码对照与双向映射绑定。 |
| **SCOPE-DISP-02** | 药品进销存与调剂过账<br>批次与效期管控 | **药品批次 FEFO 推荐、有效期拦截与负库存硬阻断** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`stock-posting.test.ts`](../../services/integration/src/routes/stock-posting.test.ts)<br>[`inventory-batches.test.ts`](../../services/integration/src/routes/inventory-batches.test.ts) | FEFO 批次推荐及过账接口已测试；过期药品阻断与负库存硬拦截仍待在 ERPNext 实机环境进行演练复测。 |
| **SCOPE-DISP-03** | 药品进销存与调剂过账<br>发药核对与过账 | **调剂双人复核（或 SOLO 医生确认）与发药过账** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`dispensing.test.ts`](../../services/integration/src/routes/dispensing.test.ts)<br>[`ADR-015-DISPENSE-VERIFICATION-AND-SOLO-NURSE-SECOND-CHECK.md`](../adr/ADR-015-DISPENSE-VERIFICATION-AND-SOLO-NURSE-SECOND-CHECK.md) | 对应 ACI-0278 材料在 VR-027817 报告中保持 sourceVerification=UNVERIFIED，拒绝认定为当前真实集成已验证。 |
| **SCOPE-DISP-04** | 药品进销存与调剂过账<br>进销存日常维护 | **药品货位与摆放位置管理（必交功能且位置为选填项，未登记不阻断进销存与调剂）** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`inventory-batch-read-model.ts`](../../services/integration/src/domain/inventory-batch-read-model.ts)<br>[`inventory-batches.test.ts`](../../services/integration/src/routes/inventory-batches.test.ts) | 后端库存读模型已支持 locationCode 为空/未登记，但前端工作台摆放位置的查看、登记、修改组件及与进货/发药流程的完整端到端贯通尚未完成。 |
| **SCOPE-DISP-05** | 药品进销存与调剂过账<br>部分发药与退药 | **部分发药、退药返库、调剂撤销与补偿事务状态机** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`ADR-016-STOCK-POSTING-AND-ERP-FHIR-IDEMPOTENT-SEAM.md`](../adr/ADR-016-STOCK-POSTING-AND-ERP-FHIR-IDEMPOTENT-SEAM.md)<br>[`stock-posting.test.ts`](../../services/integration/src/domain/stock-posting.test.ts) | 补偿与回滚状态机模型已建立，但部分发药拆单过账与退药原路返库在真实 ERPNext 实例中待专项演练。 |
| **SCOPE-DISP-06** | 药品进销存与调剂过账<br>药袋标签打印 | **发药药袋标签打印与许可用药说明书匹配** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`ADR-017-DISPENSE-LABEL-PRINT-AND-LICENSED-LEAFLET.md`](../adr/ADR-017-DISPENSE-LABEL-PRINT-AND-LICENSED-LEAFLET.md)<br>[`dispense-labels.test.ts`](../../services/integration/src/routes/dispense-labels.test.ts) | 药袋标签渲染与官方说明书接口测试已通过，但便携标签热敏打印机实物走查与现场打印排版待演练。 |
| **SCOPE-DISP-07** | 药品进销存与调剂过账<br>召回批次阻断 | **药品召回与质量隔离批次硬阻断** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`inventory-batches.test.ts`](../../services/integration/src/routes/inventory-batches.test.ts)<br>[`ADR-014-ERP-BATCH-FEFO-AND-ITEM-SCOPED-UNIT-CONVERSION.md`](../adr/ADR-014-ERP-BATCH-FEFO-AND-ITEM-SCOPED-UNIT-CONVERSION.md) | 批次状态检查接口已具备，但召回批次从 ERPNext 标记同步至处方拦截前置校验的全链路演练待完成。 |
| **SCOPE-DISP-08** | 药品进销存与调剂闭环<br>表格进货导入 | **药品采购进货表格批量导入与防重校验** | `NOT_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`DrugCatalogPage.tsx`](../../apps/doctor-web/src/pages/DrugCatalogPage.tsx)<br>[`inventory-batch-read-model.ts`](../../services/integration/src/domain/inventory-batch-read-model.ts) | 表格解析、预览匹配与 ERPNext Purchase Receipt 事务调用链路待开发，防重复导入与错误行提示界面尚未实现。 |
| **SCOPE-DISP-09** | 药品进销存与调剂闭环<br>拍照进货导入 | **药品进货拍照识别草稿提取、人工确认纠正与受控过账** | `NOT_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`DrugCatalogPage.tsx`](../../apps/doctor-web/src/pages/DrugCatalogPage.tsx)<br>[`05-INTEGRATION-CONTRACT.md`](../05-INTEGRATION-CONTRACT.md) | 拍照凭单 OCR 识别适配、草稿展示纠正界面及入库过账事务尚未实现，处于待开发状态。 |
| **SCOPE-DISP-10** | 药品进销存与调剂闭环<br>外部进货接口预留 | **药品进货第三方 API 自动化对接接口预留与安全边界（所有者后续预留）** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | ⚪ 否 | [`05-INTEGRATION-CONTRACT.md`](../05-INTEGRATION-CONTRACT.md)<br>[`inventory-batch-read-model.ts`](../../services/integration/src/domain/inventory-batch-read-model.ts) | 集成契约已规划外部供应链入库模型，但生产自动化对接接口为后续预留，当前版本不接入外部生产 API，评级为 UNVERIFIED。 |
| **SCOPE-FIN-01** | 费用记账、支付结果与对账<br>门诊收费与欠款 | **门诊收费、全额/部分付款、欠款管理与资金安全** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`billing.test.ts`](../../services/integration/src/routes/billing.test.ts)<br>[`ADR-018-BILLING-CHARGE-PAYMENT-AND-ITEM-PRICE.md`](../adr/ADR-018-BILLING-CHARGE-PAYMENT-AND-ITEM-PRICE.md) | 全额与部分付款记账已实现且禁止浮点运算，但多笔部分付款拆分演练与欠款催收对账尚未完成。 |
| **SCOPE-FIN-02** | 费用记账、支付结果与对账<br>支出与时区日结 | **门诊日常支出登记与时区日结对账单** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | ⚪ 否 | [`billing.test.ts`](../../services/integration/src/routes/billing.test.ts)<br>[`ADR-019-VOID-REFUND-REVERSAL-AND-DAILY-CLOSE.md`](../adr/ADR-019-VOID-REFUND-REVERSAL-AND-DAILY-CLOSE.md) | 日结单生成与支出记录已支持，但跨日界时间戳边界与钱箱现金盘点差异处理需现场演练。 |
| **SCOPE-FIN-03** | 财务收费与日结清算<br>期初应收导入 | **外部期初应收（Opening AR）受控导入、租户诊所幂等与手工核销（ADR-021）** | `NOT_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`ADR-021-DEVICE-AGNOSTIC-PRINT-SCAN-AND-OPENING-AR.md`](../adr/ADR-021-DEVICE-AGNOSTIC-PRINT-SCAN-AND-OPENING-AR.md)<br>[`billing.ts`](../../services/integration/src/routes/billing.ts) | ADR-021 已定义期初应收规范，但期初数据导入工具、幂等唯一性校验与手工核销界面尚未实现，目前禁止任何非授权历史数据写入。 |
| **SCOPE-OPS-01** | 运行看板与投影<br>今日待办看板 | **诊所今日看板、医护工作台日常运营与接诊看板只读投影（ADR-020）** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | ⚪ 否 | [`today-board.test.ts`](../../services/integration/src/routes/today-board.test.ts)<br>[`ADR-020-TODAY-TASK-BOARD-PROJECTION.md`](../adr/ADR-020-TODAY-TASK-BOARD-PROJECTION.md) | 今日看板核心聚合路由已测试，但接诊任务跨日结转与当日待随访（FOLLOW_UP）任务只读投影的数据联动与前端过滤组件尚未完全对齐。 |
| **SCOPE-OPS-02** | 运行看板与投影<br>运维告警目录 | **生产运维实时告警目录、脱敏通知与值守升级** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`21-OPS-ALERTING.md`](../21-OPS-ALERTING.md)<br>[`operational-logger.test.ts`](../../services/integration/src/observability/operational-logger.test.ts) | 告警目录与脱敏日志已规范化，但生产告警探针与 webhook 通知通道实机联动待完成配置与演练。 |
| **SCOPE-OPS-03** | 门诊运营与硬件交互<br>扫码枪与打印适配 | **USB/HID 硬件扫码输入适配、多条码候选人工确认与外设打印重试（ADR-021）** | `NOT_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`ADR-021-DEVICE-AGNOSTIC-PRINT-SCAN-AND-OPENING-AR.md`](../adr/ADR-021-DEVICE-AGNOSTIC-PRINT-SCAN-AND-OPENING-AR.md)<br>[`DoctorWorkspacePanel.tsx`](../../apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx) | ADR-021 已规划扫码枪监听与打印重试机制，但前端统一扫码事件拦截器、多候选消歧弹窗及打印失败状态机尚未实现。 |
| **SCOPE-A11Y-01** | 无障碍与工作流可用性<br>字体档位调节与跨设备同步 | **诊所高辨识度无障碍视觉设计、三档字体档位调节与服务端偏好同步** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`tokens.css`](../../packages/design-tokens/tokens.css)<br>[`display-preferences.test.ts`](../../services/integration/src/routes/display-preferences.test.ts) | 设计令牌与用户偏好持久化接口已完成测试，但登录页字体调节入口尚未单独适配，大字体下工作台右侧面板展开时的视觉自适应与无遮挡布局待实机走查。 |
| **SCOPE-A11Y-02** | 无障碍与工作流可用性<br>窄视口与缩放死锁防范 | **窄视口（320 CSS px）、200% 缩放无水平死锁、触控热区与关键操作按钮可见性保障** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`tokens.css`](../../packages/design-tokens/tokens.css)<br>[`DoctorWorkspacePanel.tsx`](../../apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx) | CSS 断点与流式容器已具备，但 320px 真实移动端视口、200% 浏览器缩放下的保存/签方/发药/收费按钮可见性、无重叠横向滚动尚未完成自动化视觉截图与人工走查验收，按 VRF-028003-04 降为 UNVERIFIED。 |
| **SCOPE-PLAT-01** | 部署与不可变构建<br>双机容器架构 | **真实双机独立容器化部署架构与数据卷持久化** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`beijing-dual-host-production-bom.test.ts`](../../services/integration/src/testing/beijing-dual-host-production-bom.test.ts)<br>[`15-SYNTHETIC-CLOUD-TEST-HOSTS.md`](../15-SYNTHETIC-CLOUD-TEST-HOSTS.md) | 历史构建曾完成双机验证，但当前工作树处于未提交状态且包含开发过渡适配器，尚未生成最终生产干净镜像。 |
| **SCOPE-PLAT-02** | 部署与不可变构建<br>供应链安全 | **第三方依赖安全扫描、锁定与不可变构建** | `PARTIALLY_IMPLEMENTED` | `TESTED` | 🔴 **是** | [`ACI-0265-release-supply-chain-check.md`](../../.agents/work-items/evidence/ACI-0265-release-supply-chain-check.md)<br>[`ACI-0266-quality-gates-receipt.md`](../../.agents/work-items/evidence/ACI-0266-quality-gates-receipt.md) | 历史依赖审计通过，但尚未在最终干净代码提交后重新执行全依赖审计与哈希封锁。 |
| **SCOPE-PLAT-03** | 部署与不可变构建<br>跨系统可靠通信 | **跨系统通信幂等、超时后成功、乱序与补偿处理** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`05-INTEGRATION-CONTRACT.md`](../05-INTEGRATION-CONTRACT.md)<br>[`stock-posting.test.ts`](../../services/integration/src/domain/stock-posting.test.ts) | 幂等键与防重检查已在核心过账路由实现，但模拟弱网超时与网络分区下的自动补偿演练仍需补充。 |
| **SCOPE-PLAT-04** | 平台基础、租户隔离与审计<br>数据库初始化与迁移回滚 | **数据库空库初始化、共享迁移前滚校验与只读对账回滚机制（ADR-024 / SEC-01 / MIG-01）** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`ADR-024-MINIMAL-MIGRATION-RECONCILE-AND-ROLLBACK.md`](../adr/ADR-024-MINIMAL-MIGRATION-RECONCILE-AND-ROLLBACK.md)<br>[`postgres-migrations.live.test.ts`](../../services/integration/src/testing/live/postgres-migrations.live.test.ts) | 迁移前滚与幂等已在 live 测试中验证，但 Checksum 冲突篡改注入拦截、合成失败回滚演练及跨系统只读对账报告工具尚未完成联合实测。 |
| **SCOPE-SEC-01** | 安全合规与密钥管理<br>审计与脱敏 | **安全审计日志全覆盖、失败强阻断与敏感信息脱敏** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`sensitive-log-redaction.test.ts`](../../services/integration/src/domain/sensitive-log-redaction.test.ts)<br>[`ADR-022-AUDIT-COVERAGE-AND-SENSITIVE-LOG-SCAN.md`](../adr/ADR-022-AUDIT-COVERAGE-AND-SENSITIVE-LOG-SCAN.md) | 本地日志脱敏与审计机制已单元测试，但全部高风险动作在生产双机环境下的审计写入失败熔断仍待演练。 |
| **SCOPE-SEC-02** | 安全合规与密钥管理<br>凭据与证书生命周期 | **TLS 证书、OIDC 私钥与系统凭据生命周期管理** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`ADR-023-TLS-SECRET-LIFECYCLE-AND-RECOVERY-DRILL.md`](../adr/ADR-023-TLS-SECRET-LIFECYCLE-AND-RECOVERY-DRILL.md)<br>[`15-SYNTHETIC-CLOUD-TEST-HOSTS.md`](../15-SYNTHETIC-CLOUD-TEST-HOSTS.md) | 基础日志脱敏规则与 docs/15 防火墙配置已存在，但独立的网络渗透测试、真实攻防模拟与公网端到端脱敏穿透尚未实施，按 VRF-028003-04 降为 UNVERIFIED。 |
| **SCOPE-CONT-01** | 业务连续性与培训<br>灾难恢复与备份 | **灾难恢复目标实测与数据防丢失保障 (RPO≤15m, RTO≤4h)** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`ADR-023-TLS-SECRET-LIFECYCLE-AND-RECOVERY-DRILL.md`](../adr/ADR-023-TLS-SECRET-LIFECYCLE-AND-RECOVERY-DRILL.md)<br>[`postgres-migrations.live.test.ts`](../../services/integration/src/testing/live/postgres-migrations.live.test.ts) | 备份恢复流程与脚本在 ADR-023 与 docs/15 中已定义，但 15 分钟 RPO 与 4 小时 RTO 的真实恢复演练尚未在独立异地环境实测通过，无已执行报告，按 VRF-028003-04 降为 UNVERIFIED。 |
| **SCOPE-CONT-02** | 业务连续性与培训<br>纸质应急连续性 | **离线纸质单据保障与灾后补录对账机制** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`ADR-026-PAPER-CONTINUITY-AND-PILOT-MONITOR.md`](../adr/ADR-026-PAPER-CONTINUITY-AND-PILOT-MONITOR.md)<br>[`26-N3-PRE-PILOT-GATES-FIELD-PACK.md`](../26-N3-PRE-PILOT-GATES-FIELD-PACK.md) | 诊所所有者已在现场材料中陈述纸质单据就绪，但独立可核验的现场签署原件、带哈希的受控归档与灾后手工单据补录演练记录尚未闭合，按 VRF-028003-04 实事求是归零，降为 UNVERIFIED。 |
| **SCOPE-TRAIN-01** | 业务连续性与培训<br>人员培训考核 | **诊所全员操作培训、签到存根与应急演练考核** | `PARTIALLY_IMPLEMENTED` | `UNVERIFIED` | 🔴 **是** | [`ADR-025-SYNTHETIC-P0-REHEARSAL-AND-CLINIC-TRAINING.md`](../adr/ADR-025-SYNTHETIC-P0-REHEARSAL-AND-CLINIC-TRAINING.md)<br>[`26-N3-PRE-PILOT-GATES-FIELD-PACK.md`](../26-N3-PRE-PILOT-GATES-FIELD-PACK.md) | 培训大纲与操作流程已在 ADR 与 field pack 中定义，但医护人员正式闭卷考核成绩单与带哈希的操作实测合格档案尚未生成，按 VRF-028003-04 降为 UNVERIFIED。 |
| **SCOPE-EXCL-01** | 明确排除项<br>患者移动端应用 | **患者自用移动 App / 微信小程序** | `EXPLICITLY_EXCLUDED` | `NOT_APPLICABLE` | ⚪ 否 | [`ADR-001-DATA-OWNERSHIP.md`](../adr/ADR-001-DATA-OWNERSHIP.md) | 无。经架构设计明确排除。 |
| **SCOPE-EXCL-02** | 明确排除项<br>患者在线服务与营销 | **患者端在线预约、在线缴费、病历查阅、在线续方、消息推送与自动营销系统** | `EXPLICITLY_EXCLUDED` | `NOT_APPLICABLE` | ⚪ 否 | [`ADR-001-DATA-OWNERSHIP.md`](../adr/ADR-001-DATA-OWNERSHIP.md) | 无。经产品边界与安全合规规范明确排除，自动营销已明文列入排除范围。 |
| **SCOPE-EXCL-03** | 明确排除项<br>国家医保与发票直连 | **国家医保公网直接结算与税务电子发票系统直连** | `EXPLICITLY_EXCLUDED` | `NOT_APPLICABLE` | ⚪ 否 | [`ADR-018-BILLING-CHARGE-PAYMENT-AND-ITEM-PRICE.md`](../adr/ADR-018-BILLING-CHARGE-PAYMENT-AND-ITEM-PRICE.md) | 无。直连涉及政策资质与专线硬件，经交付计划第 2.2 节明确排除。 |
| **SCOPE-EXCL-04** | 明确排除项<br>第三方支付通道 | **微信支付 / 支付宝资金清算通道直连** | `EXPLICITLY_EXCLUDED` | `NOT_APPLICABLE` | ⚪ 否 | [`ADR-018-BILLING-CHARGE-PAYMENT-AND-ITEM-PRICE.md`](../adr/ADR-018-BILLING-CHARGE-PAYMENT-AND-ITEM-PRICE.md) | 无。交付计划 §2.1(9) 明确规定 P0 只记录已确认支付结果，不直连第三方支付资金通道。 |
| **SCOPE-EXCL-05** | 明确排除项<br>多诊所跨机构共享 | **多机构云端集团 SaaS 租户打通与医联体数据共享** | `EXPLICITLY_EXCLUDED` | `NOT_APPLICABLE` | ⚪ 否 | [`ADR-002-TENANT-CLINIC-BOUNDARY.md`](../adr/ADR-002-TENANT-CLINIC-BOUNDARY.md) | 无。宪法与 ADR-002 确立单诊所自治原则，严禁跨诊所数据渗透。 |
| **SCOPE-EXCL-06** | 明确排除项<br>企业级重型中间件 | **企业级重型中间件（Kubernetes, Kafka, Service Mesh, Data Lake, 图数据库）** | `EXPLICITLY_EXCLUDED` | `NOT_APPLICABLE` | ⚪ 否 | [`15-SYNTHETIC-CLOUD-TEST-HOSTS.md`](../15-SYNTHETIC-CLOUD-TEST-HOSTS.md) | 无。宪法产品边界强制约束，严禁技术过度设计。 |
| **SCOPE-EXCL-07** | 明确排除项<br>大模型训练与微调 | **本地微调大模型训练、LoRA 权重二次训练与真实病历回流微调** | `EXPLICITLY_EXCLUDED` | `NOT_APPLICABLE` | ⚪ 否 | [`ADR-011-DETERMINISTIC-SAFETY-ENGINE-AND-D04-RULE-LICENSE.md`](../adr/ADR-011-DETERMINISTIC-SAFETY-ENGINE-AND-D04-RULE-LICENSE.md) | 无。宪法患者隐私与知识产权硬性规定。 |
| **SCOPE-EXCL-08** | 明确排除项<br>AI 自动执业禁令 | **AI 自动执业禁令（自动签署病历、自动开方、自动发药或依库存干预临床）** | `EXPLICITLY_EXCLUDED` | `NOT_APPLICABLE` | ⚪ 否 | [`ADR-012-PRESCRIPTION-DRAFT-AND-EXPLICIT-SIGN.md`](../adr/ADR-012-PRESCRIPTION-DRAFT-AND-EXPLICIT-SIGN.md) | 无。此条属于法律法规与伦理宪法级硬性禁令，绝非可选功能。 |
| **SCOPE-EXCL-09** | 明确排除项<br>历史数据迁移排除 | **大规模历史陈旧病历数据清洗与历史批量导入（遵循 D-06A 决策）** | `EXPLICITLY_EXCLUDED` | `NOT_APPLICABLE` | ⚪ 否 | [`ADR-024-MINIMAL-MIGRATION-RECONCILE-AND-ROLLBACK.md`](../adr/ADR-024-MINIMAL-MIGRATION-RECONCILE-AND-ROLLBACK.md) | 无。遵循生产空库起步原则与 D-06A 决策，排除非标历史病历批量清洗迁移。 |

## 4. ADR-001 至 ADR-038 架构与临床决策全量逐项映射表（38项无遗漏）

| ADR 编号 | 决策标题 | 决策文件（相对路径） | 决策状态 | 对应生产范围条目 | 范围处置分类 | 架构与范围说明 |
| :---: | :--- | :--- | :--- | :--- | :---: | :--- |
| **ADR-001** | **数据所有权与唯一事实来源** | [`ADR-001-DATA-OWNERSHIP.md`](../adr/ADR-001-DATA-OWNERSHIP.md) | `Proposed` | `SCOPE-IAM-01`, `SCOPE-CLIN-02`, `SCOPE-EXCL-01`, `SCOPE-EXCL-02` | `BASELINE_ARCHITECTURE` | 确立 Medplum 临床事实与 ERPNext 经营事实三界分立架构原则。 |
| **ADR-002** | **Tenant / Clinic 范围与服务器端授权边界** | [`ADR-002-TENANT-CLINIC-BOUNDARY.md`](../adr/ADR-002-TENANT-CLINIC-BOUNDARY.md) | `Proposed` | `SCOPE-IAM-01`, `SCOPE-IAM-02`, `SCOPE-EXCL-05` | `BASELINE_ARCHITECTURE` | 确立租户与诊所硬隔离模型，排除多诊所 SaaS 跨机构共享。 |
| **ADR-003** | **Medplum/FHIR 临床事实责任** | [`ADR-003-MEDPLUM-FHIR-RESPONSIBILITY.md`](../adr/ADR-003-MEDPLUM-FHIR-RESPONSIBILITY.md) | `Proposed` | `SCOPE-CLIN-01`, `SCOPE-CLIN-02`, `SCOPE-CLIN-04`, `SCOPE-CLIN-05`, `SCOPE-SAFE-02`, `SCOPE-DISP-03` | `BASELINE_ARCHITECTURE` | 确立 Medplum 作为患者、接诊、病历、处方等全部临床事实的唯一事实来源。 |
| **ADR-004** | **ERPNext / Marley 经营事实责任** | [`ADR-004-ERPNEXT-MARLEY-RESPONSIBILITY.md`](../adr/ADR-004-ERPNEXT-MARLEY-RESPONSIBILITY.md) | `Proposed` | `SCOPE-DISP-01`, `SCOPE-DISP-02`, `SCOPE-DISP-04`, `SCOPE-DISP-05`, `SCOPE-FIN-01`, `SCOPE-FIN-02` | `BASELINE_ARCHITECTURE` | 确立 ERPNext 作为药品商品、批次、库存出入库及财务结算账单的唯一事实来源。 |
| **ADR-005** | **Integration 作为唯一跨系统边界** | [`ADR-005-INTEGRATION-BOUNDARY.md`](../adr/ADR-005-INTEGRATION-BOUNDARY.md) | `Proposed` | `SCOPE-IAM-03`, `SCOPE-PLAT-03` | `BASELINE_ARCHITECTURE` | 确立 Integration 作为跨 Medplum 与 ERPNext 唯一通信边界与权限防线。 |
| **ADR-006** | **WP-MVP-01A 临时本地药品目录读模型** | [`ADR-006-WP-MVP-01A-LOCAL-DRUG-CATALOG-READ-MODEL.md`](../adr/ADR-006-WP-MVP-01A-LOCAL-DRUG-CATALOG-READ-MODEL.md) | `Accepted (WP-MVP-01A Only)` | `SCOPE-DISP-01`, `SCOPE-KNOW-04` | `SUPERSEDED_DEVELOPMENT_STEP` | MVP 初期读模型；生产范围已由 ADR-032 临床-ERP 映射及 ADR-038 官方基药模型承接。 |
| **ADR-007** | **服务端患者确认回执与接诊前置校验** | [`ADR-007-SERVER-SIDE-PATIENT-CONFIRMATION-RECEIPT.md`](../adr/ADR-007-SERVER-SIDE-PATIENT-CONFIRMATION-RECEIPT.md) | `Accepted (Dev/Test Only)` | `SCOPE-CLIN-01` | `MAPPED_MANDATORY` | 确立患者唯一标识人工消歧确认存根机制，与 ADR-029 协同支撑 SCOPE-CLIN-01。 |
| **ADR-008** | **生命体征与过敏史临床安全契约及更正补正** | [`ADR-008-VITAL-SIGNS-ALLERGY-SAFETY-CONTRACT.md`](../adr/ADR-008-VITAL-SIGNS-ALLERGY-SAFETY-CONTRACT.md) | `Accepted / Proposed (Addendum)` | `SCOPE-CLIN-05` | `MAPPED_MANDATORY` | 结构化体征、过敏史记录、更正补正状态机与开方安全检查联动，映射至 SCOPE-CLIN-05。 |
| **ADR-009** | **问诊录音同意与临时音频生命周期** | [`ADR-009-CLINICAL-SCRIBE-CONSENT-AND-AUDIO-LIFECYCLE.md`](../adr/ADR-009-CLINICAL-SCRIBE-CONSENT-AND-AUDIO-LIFECYCLE.md) | `Accepted (Dev/Test Only)` | `SCOPE-SCRIBE-01`, `SCOPE-SCRIBE-02`, `SCOPE-SCRIBE-03`, `SCOPE-SCRIBE-04` | `MAPPED_MANDATORY` | 确立采音知情同意、录音控制、讯飞 ASR 真实对接、24 小时删除与批量转写底线。 |
| **ADR-010** | **药品剂量模型与 0004/0005 迁移重排** | [`ADR-010-DRUG-DOSE-MODEL-AND-MIGRATION-REMAP.md`](../adr/ADR-010-DRUG-DOSE-MODEL-AND-MIGRATION-REMAP.md) | `Accepted (Dev/Test Only)` | `SCOPE-SAFE-01`, `SCOPE-DISP-01` | `MAPPED_MANDATORY` | 规范药品单次剂量、包装换算、途径与频次数据模型及迁移重排。 |
| **ADR-011** | **确定性 Safety Engine 与 D-04 第一方规则快照** | [`ADR-011-DETERMINISTIC-SAFETY-ENGINE-AND-D04-RULE-LICENSE.md`](../adr/ADR-011-DETERMINISTIC-SAFETY-ENGINE-AND-D04-RULE-LICENSE.md) | `Accepted (Dev/Test Only)` | `SCOPE-SAFE-01`, `SCOPE-SAFE-03`, `SCOPE-KNOW-03`, `SCOPE-EXCL-07` | `MAPPED_MANDATORY` | 确定性安全规则引擎架构，支持过敏、禁忌、极量、途径频次及中西药合用拦截。 |
| **ADR-012** | **处方草稿状态机与医生显式签方** | [`ADR-012-PRESCRIPTION-DRAFT-AND-EXPLICIT-SIGN.md`](../adr/ADR-012-PRESCRIPTION-DRAFT-AND-EXPLICIT-SIGN.md) | `Accepted (Dev/Test Only)` | `SCOPE-SAFE-02`, `SCOPE-EXCL-08` | `MAPPED_MANDATORY` | 确立 AI 绝不自动签方，处方生成后由医生显式电子签名与作废追溯。 |
| **ADR-013** | **正式门诊处方打印与 D-05 字段清单** | [`ADR-013-FORMAL-PRESCRIPTION-PRINT-AND-D05-FIELD-LIST.md`](../adr/ADR-013-FORMAL-PRESCRIPTION-PRINT-AND-D05-FIELD-LIST.md) | `Accepted (Dev/Test Only)` | `SCOPE-SAFE-02` | `MAPPED_MANDATORY` | 规范卫健处方笺打印字段格式、双签名展示与物理走查要求。 |
| **ADR-014** | **ERP 批次 FEFO 读模型与 Item 级单位换算** | [`ADR-014-ERP-BATCH-FEFO-AND-ITEM-SCOPED-UNIT-CONVERSION.md`](../adr/ADR-014-ERP-BATCH-FEFO-AND-ITEM-SCOPED-UNIT-CONVERSION.md) | `Accepted (Dev/Test Only)` | `SCOPE-DISP-02`, `SCOPE-DISP-07` | `MAPPED_MANDATORY` | 批次先到期先出（FEFO）推荐、单位换算与召回/隔离批次拦截。 |
| **ADR-015** | **发药核验状态机与 SOLO/护士二次核验** | [`ADR-015-DISPENSE-VERIFICATION-AND-SOLO-NURSE-SECOND-CHECK.md`](../adr/ADR-015-DISPENSE-VERIFICATION-AND-SOLO-NURSE-SECOND-CHECK.md) | `Accepted (Dev/Test Only)` | `SCOPE-IAM-03`, `SCOPE-DISP-03` | `MAPPED_MANDATORY` | 确立开方与发药硬性两权分立，护士/药师复核与 SOLO 医生二次确认发药。 |
| **ADR-016** | **发药库存扣减状态机与 ERP/FHIR 幂等过账** | [`ADR-016-STOCK-POSTING-AND-ERP-FHIR-IDEMPOTENT-SEAM.md`](../adr/ADR-016-STOCK-POSTING-AND-ERP-FHIR-IDEMPOTENT-SEAM.md) | `Accepted (Dev/Test Only)` | `SCOPE-DISP-02`, `SCOPE-DISP-03`, `SCOPE-DISP-05`, `SCOPE-PLAT-03` | `MAPPED_MANDATORY` | ERPNext 发药过账 Stock Entry、负库存硬阻断、部分发药/退药补偿事务及幂等缝。 |
| **ADR-017** | **发药标签打印与合规说明书展示** | [`ADR-017-DISPENSE-LABEL-PRINT-AND-LICENSED-LEAFLET.md`](../adr/ADR-017-DISPENSE-LABEL-PRINT-AND-LICENSED-LEAFLET.md) | `Accepted (Dev/Test Only)` | `SCOPE-DISP-06` | `MAPPED_MANDATORY` | 调剂完成后药袋标签打印排版及受许可官方说明书检索展示。 |
| **ADR-018** | **收费单据、Item Price 价目快照与付款/欠款** | [`ADR-018-BILLING-CHARGE-PAYMENT-AND-ITEM-PRICE.md`](../adr/ADR-018-BILLING-CHARGE-PAYMENT-AND-ITEM-PRICE.md) | `Accepted (Dev/Test Only)` | `SCOPE-FIN-01`, `SCOPE-EXCL-03`, `SCOPE-EXCL-04` | `MAPPED_MANDATORY` | 门诊收费单、全额/部分付款、欠款管理与禁止浮点，排除医保与支付网关直连。 |
| **ADR-019** | **作废、退款、冲正与日结聚合口径** | [`ADR-019-VOID-REFUND-REVERSAL-AND-DAILY-CLOSE.md`](../adr/ADR-019-VOID-REFUND-REVERSAL-AND-DAILY-CLOSE.md) | `Accepted (Dev/Test Only)` | `SCOPE-FIN-01`, `SCOPE-FIN-02` | `MAPPED_MANDATORY` | 收费单作废、退款冲正与诊所时区日结对账单聚合逻辑。 |
| **ADR-020** | **今日任务板投影口径** | [`ADR-020-TODAY-TASK-BOARD-PROJECTION.md`](../adr/ADR-020-TODAY-TASK-BOARD-PROJECTION.md) | `Accepted (ACI-0131 Domain)` | `SCOPE-OPS-01` | `MAPPED_MANDATORY` | ADR-020 规定诊所今日运营看板与工作台读模型契约，包括当日接诊/调剂/结算聚合及OPEN 状态任务跨日结转与 FOLLOW_UP/EXCEPTION 当日任务只读投影契约，映射至 SCOPE-OPS-01 与 SCOPE-CLIN-01。 |
| **ADR-021** | **设备无关打印/扫码与期初应收导入** | [`ADR-021-DEVICE-AGNOSTIC-PRINT-SCAN-AND-OPENING-AR.md`](../adr/ADR-021-DEVICE-AGNOSTIC-PRINT-SCAN-AND-OPENING-AR.md) | `Accepted (Dev/Test Only)` | `SCOPE-FIN-03`, `SCOPE-OPS-03`, `SCOPE-DISP-06`, `SCOPE-SAFE-02` | `MAPPED_MANDATORY` | ADR-021 规定期初应收受控导入与租户幂等映射至 SCOPE-FIN-03；USB/HID 硬件扫码与打印重试映射至 SCOPE-OPS-03；药袋与处方标签打印映射至 SCOPE-DISP-06 与 SCOPE-SAFE-02。 |
| **ADR-022** | **审计覆盖汇总与敏感日志扫描门禁** | [`ADR-022-AUDIT-COVERAGE-AND-SENSITIVE-LOG-SCAN.md`](../adr/ADR-022-AUDIT-COVERAGE-AND-SENSITIVE-LOG-SCAN.md) | `Accepted (Dev/Test Only)` | `SCOPE-SEC-01` | `MAPPED_MANDATORY` | 高风险操作审计日志防篡改落库、审计失败 Fail-Closed 与日志个人隐私脱敏。 |
| **ADR-023** | **TLS、Secret 生命周期与隔离恢复演练** | [`ADR-023-TLS-SECRET-LIFECYCLE-AND-RECOVERY-DRILL.md`](../adr/ADR-023-TLS-SECRET-LIFECYCLE-AND-RECOVERY-DRILL.md) | `Accepted (Dev/Test Only)` | `SCOPE-SEC-02`, `SCOPE-CONT-01` | `MAPPED_MANDATORY` | 443 TLS 证书自动续期、OIDC 私钥轮换与灾备 RPO/RTO 实测恢复要求。 |
| **ADR-024** | **最小迁移/对账工具与合成回滚验证** | [`ADR-024-MINIMAL-MIGRATION-RECONCILE-AND-ROLLBACK.md`](../adr/ADR-024-MINIMAL-MIGRATION-RECONCILE-AND-ROLLBACK.md) | `Accepted (Dev/Test Only)` | `SCOPE-PLAT-04`, `SCOPE-EXCL-09` | `MAPPED_MANDATORY_AND_EXCLUDED` | ADR-024 规定共享迁移前滚、Checksum 冲突失败关闭、合成失败回滚与只读对账映射为必交项 SCOPE-PLAT-04；生产空库起步及历史非标陈旧病历清洗排除映射为 SCOPE-EXCL-09。 |
| **ADR-025** | **合成 P0 全流程彩排与诊所培训材料** | [`ADR-025-SYNTHETIC-P0-REHEARSAL-AND-CLINIC-TRAINING.md`](../adr/ADR-025-SYNTHETIC-P0-REHEARSAL-AND-CLINIC-TRAINING.md) | `Accepted (Dev/Test Only)` | `SCOPE-TRAIN-01` | `MAPPED_MANDATORY` | 全员系统操作培训、实名签到表与应急预案考核。 |
| **ADR-026** | **纸质连续性流程与限量试点监控看板** | [`ADR-026-PAPER-CONTINUITY-AND-PILOT-MONITOR.md`](../adr/ADR-026-PAPER-CONTINUITY-AND-PILOT-MONITOR.md) | `Accepted (Dev/Test Only)` | `SCOPE-CONT-02` | `MAPPED_MANDATORY` | 离线纸质单据保障、系统停写切换机制与灾后手工补录对账要求。 |
| **ADR-027** | **上线与回退决策包** | [`ADR-027-GO-LIVE-AND-ROLLBACK-DECISION-PACK.md`](../adr/ADR-027-GO-LIVE-AND-ROLLBACK-DECISION-PACK.md) | `Accepted (Dev/Test Only)` | `CONF-01` | `GOVERNANCE_DECISION_FRAMEWORK` | 规定上线门禁与回退决策包，支撑五日观察门禁 GL-OBS-5DAY 治理。 |
| **ADR-028** | **第一方 P0 核心安全规则包与签名加载** | [`ADR-028-FIRST-PARTY-P0-CORE-SAFETY-RULE-PACK.md`](../adr/ADR-028-FIRST-PARTY-P0-CORE-SAFETY-RULE-PACK.md) | `Accepted (Dev/Test Only)` | `SCOPE-SAFE-01`, `SCOPE-SAFE-03` | `MAPPED_MANDATORY` | 第一方 P0 核心安全规则包（过敏、相互作用、极量、途径频次）定义与签名加载。 |
| **ADR-029** | **生产运行时持久化患者确认回执** | [`ADR-029-DURABLE-PATIENT-CONFIRMATION-RECEIPT.md`](../adr/ADR-029-DURABLE-PATIENT-CONFIRMATION-RECEIPT.md) | `Accepted (Candidate)` | `SCOPE-CLIN-01` | `MAPPED_MANDATORY` | 同名患者人工确认防篡改回执的生产数据库持久化存储与校验。 |
| **ADR-030** | **库存效期提醒（只读经营信息）** | [`ADR-030-INVENTORY-EXPIRY-REMINDERS.md`](../adr/ADR-030-INVENTORY-EXPIRY-REMINDERS.md) | `Accepted (Candidate)` | `SCOPE-DISP-04` | `MAPPED_MANDATORY` | 药品近效期预警只读提示与今日看板联动。 |
| **ADR-031** | **平台管理员 Provider 密钥与诊所能力分配** | [`ADR-031-PLATFORM-ADMIN-PROVIDER-SECRETS-AND-CLINIC-CAPABILITY.md`](../adr/ADR-031-PLATFORM-ADMIN-PROVIDER-SECRETS-AND-CLINIC-CAPABILITY.md) | `Accepted (Dev/Test Only)` | `SCOPE-IAM-02` | `MAPPED_MANDATORY` | 平台管理员角色开通、ASR/LLM 密钥安全托管与诊所能力授权边界。 |
| **ADR-032** | **临床目录药品与 ERP 商品显式映射** | [`ADR-032-CLINICAL-DRUG-ERP-ITEM-MAPPING.md`](../adr/ADR-032-CLINICAL-DRUG-ERP-ITEM-MAPPING.md) | `Accepted (Dev/Test Only)` | `SCOPE-DISP-01` | `MAPPED_MANDATORY` | Medplum 临床药品与 ERPNext Item 物料精确一对一映射与包装换算。 |
| **ADR-033** | **平台租户/诊所生命周期与 Provider 运行时** | [`ADR-033-PLATFORM-TENANT-CLINIC-LIFECYCLE-AND-PROVIDER-RUNTIME.md`](../adr/ADR-033-PLATFORM-TENANT-CLINIC-LIFECYCLE-AND-PROVIDER-RUNTIME.md) | `Accepted` | `SCOPE-IAM-01`, `SCOPE-IAM-02`, `SCOPE-PLAT-01` | `MAPPED_MANDATORY` | 租户入驻、诊所生命周期状态转换与 Provider 动态运行时配置。 |
| **ADR-034** | **远程 H5 临床录音采集** | [`ADR-034-REMOTE-H5-CLINICAL-SCRIBE-CAPTURE.md`](../adr/ADR-034-REMOTE-H5-CLINICAL-SCRIBE-CAPTURE.md) | `Accepted (Implementation)` | `SCOPE-SCRIBE-01` | `MAPPED_MANDATORY` | 医生端二维码生成与移动端扫码 H5 录音绑定采集机制。 |
| **ADR-035** | **L4 用药方案候选（软件切片已接受）** | [`ADR-035-L4-MEDICATION-CANDIDATES.md`](../adr/ADR-035-L4-MEDICATION-CANDIDATES.md) | `Accepted (Software Slice Only)` | `SCOPE-CLIN-03`, `SCOPE-KNOW-01`, `SCOPE-KNOW-03` | `MAPPED_MANDATORY` | L4 西药与中西药用药建议切片；要求未确诊弃答、保留证据链且不自动签方。 |
| **ADR-036** | **诊所医学类型配置（软件切片）** | [`ADR-036-CLINIC-MEDICAL-PROFILE.md`](../adr/ADR-036-CLINIC-MEDICAL-PROFILE.md) | `Accepted (Software Slice Only)` | `SCOPE-KNOW-04` | `MAPPED_MANDATORY` | 诊所医学类型（西医/中医/中西医结合）切换与药理规则边界。 |
| **ADR-037** | **诊所自有方剂录入（软件切片）** | [`ADR-037-CLINIC-AUTHORED-FORMULA.md`](../adr/ADR-037-CLINIC-AUTHORED-FORMULA.md) | `Accepted (Software Slice Only)` | `SCOPE-KNOW-02` | `MAPPED_MANDATORY` | 诊所中药自拟方录入、经典名方加减与双人会签发布规范。 |
| **ADR-038** | **官方基药公开身份摄取（软件切片）** | [`ADR-038-OFFICIAL-NEDL-IDENTITY-INGEST.md`](../adr/ADR-038-OFFICIAL-NEDL-IDENTITY-INGEST.md) | `Accepted (Software Slice Only)` | `SCOPE-KNOW-04` | `MAPPED_MANDATORY` | 国家基本药物公开目录数据结构摄取与标识提示。 |

## 5. 基线冲突与政策对账（5项冲突）

| 冲突 ID | 标题 | 基线规范依据 | 所有者诉求与现状 | 受控处置结论 |
| :--- | :--- | :--- | :--- | :--- |
| **CONF-01** | **五日观察期门槛冲突** | 交付计划 §13.2、D-07、ADR-027 与 go-live-decision-policy.json 规定必须连续运行 5 个工作日观察期（GL-OBS-5DAY）。 | 所有者要求先完成最终生产全范围交付，取消固定 5 天试点等待，以 G3 整套全系统演练 + 人工现场验收 + 等效安全证据门禁替代。 | 草案处于 DRAFT，在 G0-02 正式决策获所有者及三方负责人批准前，GL-OBS-5DAY 依然生效并处于 WITHHELD；不可擅自修改 decision policy 脚本。 |
| **CONF-02** | **中药及中西药合用推荐可选关闭口径冲突** | docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md 允许中药方剂推荐与中西药合用推荐处于‘禁用/关闭’状态。 | 所有者明确将中药方剂推荐与中西药合用推荐列为最终生产系统‘必交能力’，禁止以关闭或弃用状态进入最终演练。 | 账本已将中药方剂与中西药合用推荐明确列为必交项（SCOPE-KNOW-02 / SCOPE-KNOW-03），docs/31 需在 G0-02 受控政策批准后同步修订。 |
| **CONF-03** | **Section 13.1 凭单派生结论与独立验证报告冲突** | SECTION-13-1-PILOT-SIGN-OFF-PACK.md 汇总状态标注为 VERIFIED_PASS。 | 独立复核报告 VR-027817（针对 ACI-0278）结论为 CONDITIONAL_PASS / AWAITING_HUMAN_GATE，sourceVerification=UNVERIFIED，且 §13.1-03 保持 WITHHELD；签署包派生汇总与底层独立复核报告存在直接冲突。 | 根据历史凭单与审计不可篡改铁律，禁止原地改写已签署的历史凭单与报告；必须在 G0-02 受控提案中发布独立的《§13.1 凭单勘误与对账记录》补充说明。 |
| **CONF-04** | **讯飞云端 ASR 调用 26601 及容器探测 26610 阻断** | SCRIBE-01 语音转写必须打通真实 ASR 接口并输出高可信转写结果。 | 网页采音调用讯飞转写持续报错 26601（应用信息/权限错误）；早期容器探测还见过 26610；本地返修代码存在于工作树未跟踪文件，尚未部署至测试机进行真机现场闭环验证。 | 账本将 SCOPE-SCRIBE-02 列为 BLOCKED，必须在 G1-02 阶段作为独立小工单进行部署修复与真机验证。 |
| **CONF-05** | **合成测试主机缺少 PLATFORM_ADMIN 初始化账号及凭据托管** | 平台管理、租户开通与 ASR/LLM 密钥托管必须由授权的 PLATFORM_ADMIN 完成。 | docs/15 在 2026-09-26 记录公网 80/443 已通过反向代理打开，但当前测试环境缺少受控 PLATFORM_ADMIN 初始化账号及生产安全凭据托管机制。 | 账本将 SCOPE-IAM-02 标记阻断演练，必须在 G1-01 阶段完成平台管理员账号与 OIDC/MFA 的实机装配。 |

## 6. 未提交工作树资产归属说明（3大组）

### WT-SCRIBE-01：移动端 H5 扫码录音采音卡片、SVG 二维码生成、采音协调器与 Integration 仓储

- **已跟踪修改文件**：
  - [`apps/doctor-web/src/ClinicalScribeCapturePage.tsx`](../../apps/doctor-web/src/ClinicalScribeCapturePage.tsx)
  - [`apps/doctor-web/src/RemoteClinicalScribeCard.tsx`](../../apps/doctor-web/src/RemoteClinicalScribeCard.tsx)
  - [`apps/doctor-web/src/clinical-scribe/qr-code-svg.ts`](../../apps/doctor-web/src/clinical-scribe/qr-code-svg.ts)
  - [`services/integration/src/adapters/construction/in-memory-clinical-scribe-capture-repository.ts`](../../services/integration/src/adapters/construction/in-memory-clinical-scribe-capture-repository.ts)
  - [`services/integration/src/application/clinical-scribe-capture-coordinator.ts`](../../services/integration/src/application/clinical-scribe-capture-coordinator.ts)
  - [`services/integration/src/database/clinical-scribe-capture-repository.ts`](../../services/integration/src/database/clinical-scribe-capture-repository.ts)
  - [`services/integration/src/domain/clinical-scribe-capture.ts`](../../services/integration/src/domain/clinical-scribe-capture.ts)
  - [`services/integration/src/ports/clinical-scribe-capture-repository.ts`](../../services/integration/src/ports/clinical-scribe-capture-repository.ts)
  - [`services/integration/src/routes/clinical-scribe.ts`](../../services/integration/src/routes/clinical-scribe.ts)
- **未跟踪新建文件**：
  - [`apps/doctor-web/src/ClinicalScribeCapturePage.test.tsx`](../../apps/doctor-web/src/ClinicalScribeCapturePage.test.tsx)
  - [`apps/doctor-web/src/clinical-scribe/qr-code-svg.test.ts`](../../apps/doctor-web/src/clinical-scribe/qr-code-svg.test.ts)
- **归属与处置决议**：属于 ACI-0226 远程 H5 采音工作项的未闭环资产。保留原样，禁止 reset 或 clean；待 G1-02 小工单单独修复 ASR 26601 并进行独立复核与提交。

### WT-WORKSPACE-01：医生工作台诊断面板、用药候选面板、安全检查面板与诊所医学类型前端组件

- **已跟踪修改文件**：
  - [`apps/doctor-web/src/workspace/EncounterDiagnosisPanel.tsx`](../../apps/doctor-web/src/workspace/EncounterDiagnosisPanel.tsx)
  - [`apps/doctor-web/src/workspace/MedicationCandidatesPanel.tsx`](../../apps/doctor-web/src/workspace/MedicationCandidatesPanel.tsx)
  - [`apps/doctor-web/src/workspace/VisitSafetyCheckPanel.tsx`](../../apps/doctor-web/src/workspace/VisitSafetyCheckPanel.tsx)
  - [`apps/doctor-web/src/workspace/clinic-medical-profile.ts`](../../apps/doctor-web/src/workspace/clinic-medical-profile.ts)
  - [`apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx`](../../apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx)
  - [`apps/doctor-web/src/styles.css`](../../apps/doctor-web/src/styles.css)
  - [`services/integration/src/adapters/medication-candidates/synthetic-medication-candidate-proposer.ts`](../../services/integration/src/adapters/medication-candidates/synthetic-medication-candidate-proposer.ts)
  - [`services/integration/src/domain/diagnosis-code-catalog.ts`](../../services/integration/src/domain/diagnosis-code-catalog.ts)
- **归属与处置决议**：属于工作台优化与 ADR-035/036 候选实现。synthetic-proposer 属于开发过渡适配器，后续进入 G2 前必须替换为生产知识提出器，严禁打入正式镜像。

### WT-GOV-01：第 13.1 节现场走查证据、VR-027817 报告、全系统上线演练提案与助手

- **已跟踪修改文件**：
  - [`.agents/work-items/evidence/ACI-0278-dual-host-integration-reconciliation.md`](../../.agents/work-items/evidence/ACI-0278-dual-host-integration-reconciliation.md)
  - [`.agents/work-items/handoffs/ACI-0226.md`](../../.agents/work-items/handoffs/ACI-0226.md)
  - [`.agents/work-items/handoffs/ACI-0278.md`](../../.agents/work-items/handoffs/ACI-0278.md)
  - [`.agents/work-items/handoffs/HANDOFF-INDEX.md`](../../.agents/work-items/handoffs/HANDOFF-INDEX.md)
  - [`.agents/work-items/human-gates/SECTION-13-1-PILOT-SIGN-OFF-PACK.md`](../../.agents/work-items/human-gates/SECTION-13-1-PILOT-SIGN-OFF-PACK.md)
  - [`docs/05-INTEGRATION-CONTRACT.md`](../05-INTEGRATION-CONTRACT.md)
  - [`docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md`](../15-SYNTHETIC-CLOUD-TEST-HOSTS.md)
  - [`docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md`](../26-N3-PRE-PILOT-GATES-FIELD-PACK.md)
  - [`docs/governance/PRODUCTION-GO-LIVE-ASSISTANT-AGENT.md`](PRODUCTION-GO-LIVE-ASSISTANT-AGENT.md)
- **未跟踪新建文件**：
  - [`.agents/work-items/human-gates/SECTION-13-1-03-owner-tripartite-admission-signoff-confirmation.json`](../../.agents/work-items/human-gates/SECTION-13-1-03-owner-tripartite-admission-signoff-confirmation.json)
  - [`.agents/work-items/human-gates/SECTION-13-1-06-owner-dispense-policy-signoff-confirmation.json`](../../.agents/work-items/human-gates/SECTION-13-1-06-owner-dispense-policy-signoff-confirmation.json)
  - [`.agents/work-items/human-gates/SECTION-13-1-08-owner-offline-contingency-drill-confirmation.json`](../../.agents/work-items/human-gates/SECTION-13-1-08-owner-offline-contingency-drill-confirmation.json)
  - [`.agents/work-items/human-gates/SECTION-13-1-09-owner-pilot-scope-agreement-confirmation.json`](../../.agents/work-items/human-gates/SECTION-13-1-09-owner-pilot-scope-agreement-confirmation.json)
  - [`.agents/work-items/validation-reports/ACI-0278-VR-027817.json`](../../.agents/work-items/validation-reports/ACI-0278-VR-027817.json)
  - [`.agents/work-items/validation-reports/ACI-0278-VR-027817.md`](../../.agents/work-items/validation-reports/ACI-0278-VR-027817.md)
  - [`docs/governance/FULL-SYSTEM-BEFORE-GO-LIVE-REHEARSAL-PROPOSAL.md`](FULL-SYSTEM-BEFORE-GO-LIVE-REHEARSAL-PROPOSAL.md)
- **归属与处置决议**：属于 ACI-0278 验收闭环与前序草案产物。保留为历史证据链，严禁删除或覆写。
