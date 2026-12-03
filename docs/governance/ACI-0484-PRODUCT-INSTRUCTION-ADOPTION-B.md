# ACI0484：说明书版本诊所纳入，切片B冻结实施合同

codex@host | 2026-10-21 | CONTROLLED_IMPLEMENTATION_SCOPE / DRAFT_UNRELEASED。
V1 W12/REQ-W12/KNOW-01/G1-03-A；父候选2e7f150be9c58daf0b3eedbe86676c3736fce6e6。
Cursor实施，Codex新exact独立复核。此合同澄清0483草案开放问题，冲突时本文件优先；不改变既有已接受候选。

1. **范围**：同一诊所纳入primitive增加PLATFORM_PRODUCT_INSTRUCTION。医师明确选择canonical reference_id/version_id/版本content_sha256，ADOPT/REJECT/REVOKE；无L3/L4启用，clinicalSuggestionsEnabled始终false。纳入不创建call/overlay/Encounter，不要求encounterId，不写FHIR/ERP。A三类目录行为保持。原A的PRODUCT unsupported断言只在本受控B后继中改为新的实际支持合同及其他非法kind拒绝测试，原exact测试和报告不覆盖。

2. **ADR定位**：ADR-058实际存在于主工作区docs/adr/ADR-058-PLATFORM-SOURCE-VERIFICATION-AND-CLINIC-ADOPTION.md，当前父候选缺该文件；不是全仓缺失，不创建空壳ADR。任务job附其原件只读副本及raw hash。职责方向按已记录owner决定：平台来源核验，诊所合资格医师版本纳入，患者当次确认。已有reviewStatus等字段的限定语义不改，不据此宣称平台医师代全部诊所临床签署。

3. **canonical产品闸门**：SQL事务内按version_id读取platform_drug_instruction_version，核其reference_id与sourceId；读取platform_drug_reference身份、该version eligibility events。以版本行raw hash覆盖身份行可空hash，验证原文UTF8 hash、kind、许可、有效期、发布、独立审核及当前事件，通过既有normalizePlatformDrugReference/usabilityInputFromPlatformReference/isClinicallyUsablePlatformInstruction等真实导出函数，不杜撰NormalizedPlatformDrugReference或新privileged client。不改既有谓词/调用语义，不信任请求中的ready/clinicallyUsable。身份行hash为NULL不能遮掉合法版本hash；错ref/version/hash/类别、缺正文/许可、synthetic或失效均拒ADOPT。

4. **闸门兼容**：产品分支platformGate.currentlyEligible是按当前条件计算的可纳入布尔值；ready=false保留目录布尔语义。eligible时catalogState="ready"仅是此通用闸门枚举的可用状态，不能被UI解释成目录ready或诊所已批准；API以catalogKind区分类别，产品UI用“平台版本条件满足/不满足”。effectiveForClinic仍由本诊所ADOPTED与当前gate同时满足计算，不是临床候选已启用。旧目录gate的ready/currentlyEligible/catalogState语义及测试保持。

5. **事务可靠性**：现有PostgresClinicPlatformSourceAdoptionStore中最小分支，产品专用加载/映射可放独立同目录小模块。可选平台表读取用SAVEPOINT正确恢复42P01等失败，不让事务停在25P02；ADOPT平台不可用失败关闭，已识别版本的REJECT/REVOKE仍可审计提交。CAS status+revision、scope、actor/payload-bound receipt、原历史receipt与当前状态分别返回、每次read/replay重新计算gate保持。审计写失败不得被平台缺表降级捕获。未知提交保留操作号，禁止自动重试写。

6. **缺失版本元数据接口必须补齐**：现有GET /v1/platform-drug-references公开投影不含versionId；不能由versionLabel或最新列表索引猜测，也不能为获得versionId伪造一次call。新增GET /v1/clinic/platform-source-adoptions/product-instruction-versions，走现有可信PLATFORM_SOURCE_ADOPTION_READ/同scope与PHYSICIAN授权，并追加敏感读取审计。复用同store新增typed listProductInstructionVersions端口。返回{versions,clinicalSuggestionsEnabled:false,isPatientRecord:false}；每项只允许catalogKind/sourceId/versionId/contentSha256、approvalNumber/genericName/dosageForm/strength/manufacturer/versionLabel、当前platformGate。无正文、私有licenseReference/URI路径或患者数据。可按referenceId严格校验过滤；服务端上限100项，超限结构化PLATFORM_PRODUCT_INSTRUCTION_CATALOG_UNAVAILABLE/503并说明范围过大，不静默截断或假装完整。未装配/缺表同typed不可用；无数据空列表。只读元数据不创建纳入行/call/overlay。

7. **版本选择与列表**：该新接口返回真实canonical版本，以reference_id、version_id稳定排序。UI显示身份、versionLabel和versionId/hash，并由医师显式选择具体版本；不自动ADOPT、不把新版本继承旧纳入。现有listAdoptions仍仅返回持久化决策；UI按精确四键合成PENDING/revision0，不持久化假行。已ADOPTED旧版本即使平台不可用/元数据消失仍从历史纳入列表可见并可明确REVOKE，不依赖当前产品列表完整/可用才出现撤回入口。

8. **UI最小接线**：新PlatformProductInstructionAdoptionPanel，挂在DoctorTodayHome已有KnowledgeSourcesPanel之后，沿用现有CSS/UI primitives，不加主导航。typed clinic-api新增元数据读和PRODUCT联合类型；旧public drug-reference list/call/overlay路由与KnowledgeSourcesPanel目录行为不改。简洁中文区分平台条件和本诊所状态/医生/时间/适用范围；明确非签署/非开方/未启用临床建议。面板加载失败不影响L0与手工接诊。

9. **未决操作**：新产品面板保存不可变{Idempotency-Key,完整原request}，双提交锁。OUTCOME_UNKNOWN/网络/解析/5xx后锁适用范围和其他decision；已有unknown期间随后401/403/409等错误只说明本次重试失败，不清原操作、不重载卸载原retry入口。只允许用户明确重试原body/key，权威成功/重放才释放。首次从未unknown的确定前置拒绝可按既有语义处理。不能通过复制旧R1/R2错误模式回退；保持A原17回归。

10. **迁移**：只新增0088_clinic_platform_product_instruction_adoption.sql，扩展0087真实命名约束clinic_platform_source_adoption_catalog_kind_chk至第四类。0081–0087字节不改，不启动时DDL，不回填ADOPTED，不改不可变历史行。回滚优先停止产品入口/业务后继，保留扩展约束和PRODUCT的decision/audit/receipt；只有确认无PRODUCT历史行时才可另外受控恢复旧约束。不得删除、搬走或重写审计来迁就回滚。

11. **允许业务文件**：新增0088、domain/clinic-platform-product-instruction-adoption.ts及.test、database/clinic-platform-product-instruction-adoption-loader.ts（确有必要时）及.test、新产品Panel及.test；最小触改domain/clinic-platform-source-adoption.ts及.test、ports/clinic-platform-source-adoption-store.ts、database/clinic-platform-source-adoption-store.ts及.test/.pg.test、adapters/construction/in-memory-clinic-platform-source-adoption-store.ts、routes/clinic-platform-source-adoptions.ts及.test、clinical-write-runtime.test.ts（仅typed fixture）、doctor clinic-api.ts与DoctorTodayHome.tsx。禁止改旧source validators、platform-drug-reference store/routes、0480证据绑定、已有通用SQL executor、权限动作/规则、AI行政或受保护旧业务。不需要新依赖/服务/数据库。无业务app/runtime装配变动，复用现有store接线；如实证需要其他文件先回报技术依据再由Codex扩受控范围，不猜。

12. **测试与执行**：Cursor只实现与编写相称测试，禁止自行运行test/install/type/build/git/SQL/HTTP/服务/停止应用，仅一次精确允许文件的本地Prettier。须覆盖产品与A类别隔离、精确键/版本hash、空身份hash、current eligibility撤销/过期/缺许可/错类别/hash、可信资质与跨tenant/clinic拒绝、metadata只读allowlist/读取审计失败、CAS/ABA与actor/payload幂等、replay后gate当前失效、同事务审计回滚、缺平台表时REJECT/REVOKE仍成功、unknown commit和UI 503→403/409原操作不变。新SQL夹具明确合成，禁止作为真实来源或许可。Codex在新clean exact候选按影响独立核（含必要新真实PG与固定安全/旧A17）；旧失败run保持原样。RAM>=2GiB测试/安装，新clone E>=20GiB。不把本切片PASS当整W12/W13/V1或生产验收。

本轮无业务实现或临床启用。A真实浏览器走查的自动审批拒绝仍作为未验证项保留，不以本合同消除。
