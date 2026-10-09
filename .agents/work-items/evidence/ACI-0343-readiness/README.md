# 全30需求 / 8批次交付就绪核对

本轮只是冻结源状态核对，不提升旧功能实施或生产等级。scope本地激活32项；正式source、remoteCI和实际临床/生产门禁未满足。

|任务|责任|实施登记|发布登记|批次|
|---|---|---|---|---|
|W00 需求落实总账与状态门禁|verification-release|OWNER_ACCEPTED|RELEASE_PENDING|B0|
|W01 已签收切片汇聚为干净集成候选|integration|OWNER_ACCEPTED|RELEASE_PENDING|B0|
|W02 不可变发布与正式站回执门禁|verification-release|OWNER_ACCEPTED|RELEASE_PENDING|B0|
|W03 平台管理员身份装配闭环|iam-audit|OWNER_ACCEPTED|RELEASE_PENDING|B1|
|W04 诊断目录与确认回读|clinical-domain-data|TESTED|RELEASE_PENDING|B1|
|W05 否认过敏误判与事实一致性|clinical-safety|OWNER_ACCEPTED|RELEASE_PENDING|B1|
|W06 处方保存与原操作结果恢复|api-workflow|NOT_STARTED|NOT_RELEASED|B1|
|W07 医师身份显示与今日板姓名降级|doctor-workspace|OWNER_ACCEPTED|RELEASE_PENDING|B1|
|W08 接诊点击、药品选择与确认语义|doctor-workspace|NOT_STARTED|NOT_RELEASED|B1|
|W09 收费患者绑定与金额显示|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B1|
|W10 已签处方发药闭环与回读|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B1|
|W11 PC与手机采音签收版本对齐|ai-copilot|TESTED|NOT_RELEASED|B1|
|W12 可信来源、说明书与知识发布|clinical-domain-data|PARTIAL|RELEASE_PENDING|B3|
|W13 真实西药提出器与本地药品映射|ai-copilot|NOT_STARTED|NOT_RELEASED|B3|
|W14 中药方剂与中成药真实候选|clinical-safety|NOT_STARTED|NOT_RELEASED|B4|
|W15 中西药合用成分检查与会签|clinical-safety|NOT_STARTED|NOT_RELEASED|B4|
|W16 完整Evidence Card与来源冲突|doctor-workspace|NOT_STARTED|NOT_RELEASED|B3|
|W17 患者历史摘要与缺失信息助手|ai-copilot|NOT_STARTED|NOT_RELEASED|B5|
|W18 有证据的诊断路径候选|clinical-safety|NOT_STARTED|NOT_RELEASED|B5|
|W19A 穴位、经络与治疗知识浏览|clinical-domain-data|NOT_STARTED|NOT_RELEASED|B6|
|W19B 针灸与艾灸医生确认治疗流程|clinical-domain-data|NOT_STARTED|NOT_RELEASED|B6|
|W20 倪海厦等流派参考|clinical-domain-data|NOT_STARTED|NOT_RELEASED|B6|
|W21A 盘点与库存调整|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B2|
|W21B 效期、隔离与召回全链|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B2|
|W22A 付款、应收与期初AR|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B2|
|W22B 退款与退药补偿|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B2|
|W22C 日结、支出与今日待办|dispense-financial-reconciliation|NOT_STARTED|NOT_RELEASED|B2|
|W23A 四角色、范围与审计复验|verification-release|NOT_STARTED|NOT_RELEASED|B1|
|W23B 打印、纸质连续性、备份与运维|verification-release|NOT_STARTED|NOT_RELEASED|B2|
|W24 分批正式发布与全需求签收回查|verification-release|PARTIAL|NOT_RELEASED|B7|

|门禁|责任方|须补齐|
|---|---|---|
|NEW_SOURCE_ACCEPTANCE|independent verification AI + project owner|ACI-0343 exact candidate independent VR and its own owner AP, then bind exact source acceptance outside source tree; old AP-034201 does not approve successor SHA.|
|REMOTE_CI_PROTECTION|repository administrator / verification-release|New exact integrated source in remote protected branch with actual required CI checks and independent review. Prior remote0337/0338 evidence is historical; not refreshed here, no remote write/CI trigger.|
|W04_FULL_SOURCE_AND_READBACK|authorized source provider + clinic clinician + integration owner|Official full current diagnosis originals/license/applicability and clinician inclusion, actual FHIR Condition readback; local preview slice is accepted but complete W04 PARTIAL.|
|W12_FULL_LICENSED_KNOWLEDGE|authorized source provider + knowledge/clinical owner|Real drug source/license pack and clinician inclusion; licensePack not manufactured, complete W12 PARTIAL.|
|CONFIG_KNOWLEDGE_RULE_VERSIONS|operations + knowledge/safety owners|Actual non-secret version hashes and authorized clinical/knowledge readback.|
|SIGNED_RELEASE_BATCH|project owner + deployment operator|Actual release manifest/artifact digest and scoped signed DEPLOY_APPROVAL/OPERATOR/SUPPLY_CHAIN/VERSION_READBACK, no lab signing keys.|
|PRODUCTION_DB_RECOVERY|authorized DB/operations owner|Actual production DB stop-write/backup/restore/rollback evidence; source bundle restoration does not satisfy BACKUP_RESTORE.|
|RUNTIME_CLINICAL_E2E|authorized onsite staff + independent verifier|Real API/browser/FHIR/ERP/audit/role/runtime verification under approved environment and data scope; 77 local boundary tests skipped.|

B0 production_business_deployment=false；各B1–B7仍分别按原计划/实际门禁，不擅自裁剪接受功能。下一受控步骤是本343整包非实施者复核与所有者；随后具体授权的remote集成/CI以及原件/临床/实际生产准备。
