# V1 全30任务 / 8交付批次就绪核对

仅核对登记与真实前置，不提升既有实施/生产状态。43必交/876业务新清单仅注册，激活闭锁；GitHub Pro可选非门禁。源状态冻结在本目录ledger-snapshot；旧blocked_reason按历史保留，当前可选Pro裁决以本报告open_gates和owner授权为准。

|任务|责任|实施登记|发布登记|批次|
|---|---|---|---|---|
|REQ-W00 需求落实总账与状态门禁|verification-release|OWNER_ACCEPTED|RELEASE_PENDING|B0|
|REQ-W01 已签收切片汇聚为干净集成候选|integration|OWNER_ACCEPTED|RELEASE_PENDING|B0|
|REQ-W02 不可变发布与正式站回执门禁|verification-release|OWNER_ACCEPTED|RELEASE_PENDING|B0|
|REQ-W03 平台管理员身份装配闭环|iam-audit|OWNER_ACCEPTED|RELEASE_PENDING|B1|
|REQ-W04 诊断目录与确认回读|clinical-domain-data|TESTED|RELEASE_PENDING|B1|
|REQ-W05 否认过敏误判与事实一致性|clinical-safety|OWNER_ACCEPTED|RELEASE_PENDING|B1|
|REQ-W06 处方保存与原操作结果恢复|api-workflow|NOT_STARTED|NOT_RELEASED|B1|
|REQ-W07 医师身份显示与今日板姓名降级|doctor-workspace|OWNER_ACCEPTED|RELEASE_PENDING|B1|
|REQ-W08 接诊点击、药品选择与确认语义|doctor-workspace|NOT_STARTED|NOT_RELEASED|B1|
|REQ-W09 收费患者绑定与金额显示|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B1|
|REQ-W10 已签处方发药闭环与回读|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B1|
|REQ-W11 PC与手机采音签收版本对齐|ai-copilot|TESTED|NOT_RELEASED|B1|
|REQ-W12 可信来源、说明书与知识发布|clinical-domain-data|PARTIAL|RELEASE_PENDING|B3|
|REQ-W13 真实西药提出器与本地药品映射|ai-copilot|NOT_STARTED|NOT_RELEASED|B3|
|REQ-W14 中药方剂与中成药真实候选|clinical-safety|NOT_STARTED|NOT_RELEASED|B4|
|REQ-W15 中西药合用成分检查与会签|clinical-safety|NOT_STARTED|NOT_RELEASED|B4|
|REQ-W16 完整Evidence Card与来源冲突|doctor-workspace|NOT_STARTED|NOT_RELEASED|B3|
|REQ-W17 患者历史摘要与缺失信息助手|ai-copilot|NOT_STARTED|NOT_RELEASED|B5|
|REQ-W18 有证据的诊断路径候选|clinical-safety|NOT_STARTED|NOT_RELEASED|B5|
|REQ-W19A 穴位、经络与治疗知识浏览|clinical-domain-data|NOT_STARTED|NOT_RELEASED|B6|
|REQ-W19B 针灸与艾灸医生确认治疗流程|clinical-domain-data|NOT_STARTED|NOT_RELEASED|B6|
|REQ-W20 倪海厦等流派参考|clinical-domain-data|NOT_STARTED|NOT_RELEASED|B6|
|REQ-W21A 盘点与库存调整|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B2|
|REQ-W21B 效期、隔离与召回全链|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B2|
|REQ-W22A 付款、应收与期初AR|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B2|
|REQ-W22B 退款与退药补偿|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B2|
|REQ-W22C 日结、支出与今日待办|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B2|
|REQ-W23A 四角色、范围与审计复验|verification-release|NOT_STARTED|NOT_RELEASED|B1|
|REQ-W23B 打印、纸质连续性、备份与运维|verification-release|NOT_STARTED|NOT_RELEASED|B2|
|REQ-W24 分批正式发布与全需求签收回查|verification-release|PARTIAL|NOT_RELEASED|B7|

|前置|责任|需补齐|
|---|---|---|
|ACI0353_REGISTRY_REVIEW_AND_ACTIVATION|independent AI + project owner|New registry needs own independent exact VR/AP and subsequent controlled activation; AP035201 accepts inventory c448 only.|
|NEW_EXACT_SOURCE_CI_REVIEW|verification-release / repository maintainer|Actual CI and independent review for any subsequently authorized remote exact source. Historical CI/403 remains history; remote not refreshed or changed here. GitHub Pro OPTIONAL_NOT_A_GATE, hosted branch protection is optional and UNVERIFIED, never a project blocker.|
|W11_PHYSICAL_ASR_RUNTIME|authorized recording/provider/runtime verifier|Physical device and actual ASR, authorization, FHIR/ERP and browser/runtime journey; accepted privacy/software slices do not prove complete W11.|
|W04_FULL_SOURCE_AND_READBACK|authorized source provider + clinician + integration|Current full official diagnosis source/license/applicability and clinician inclusion with actual FHIR Condition readback. Complete W04 PARTIAL.|
|W12_FULL_LICENSED_KNOWLEDGE|source/license provider + clinical/knowledge owner|Real drug source and license pack, licensed clinical inclusion. Complete W12 PARTIAL; W06/W13/W16 dependent clinical scope does not bypass it.|
|CONFIG_KNOWLEDGE_RULE_VERSIONS|operations + clinical knowledge/safety owners|Actual approved non-secret versions and rule/knowledge hashes/readback for release scope.|
|SIGNED_RELEASE_BATCH|project owner + authorized deployment operator|Exact clean source/artifact manifest and scoped signed deployment/operator/supply-chain/version-readback approvals. No release authorized here.|
|PRODUCTION_DB_RECOVERY|authorized operations/database owner|Actual production DB backup/restore/rollback evidence; source metadata tests are not DB restore.|
|RUNTIME_CLINICAL_E2E|authorized onsite staff + independent verifier|Actual approved API/browser/FHIR/ERP/audit/role and clinical P0 journey; local/mock source tests do not prove it.|

所有批次保留全部必交功能；本0353先交其他AI复核与owner，再按这些前置推进已授权软件任务。完整W04/W12 PARTIAL；未实施与未发布不得混同；无生产授权。
