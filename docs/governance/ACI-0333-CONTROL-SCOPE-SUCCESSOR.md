# ACI-0333 控制后继版本与受控激活合同

状态：DRAFT / IMPLEMENTATION_CANDIDATE / AWAITING_VALIDATION。2026-10-09，实施者codex@host。原0332/cc489b4d01dbac20387a0841cee4593e0adb86f8/VR-033201按本次直接所有者授权登记AP-033201，原SHA/tag/证据冻结；独立报告明确96测试，实施39 POSIX单独保留，不补写未列明的独立执行证据。0331只读仍VALIDATED_CANDIDATE、没有所有者AP。

## 必要变化

旧selector1只能把registry.scope_work_item_id绑定原0329；直接替换AP为0322等新控制或0332会绑定失败或允许漏掉旧义务。新增selector2是加法控制版本链，不修改0316/0329原registry，也不修改F01的外部原件模块。业务873路径和旧20必交项继续由原完整业务来源合同验证。控制范围与业务范围分别精确绑定，manifest仍原5字段accepted_scope与1.0.0。

## selector2合同

schema_version=2.0.0、原registry_ref、原activation_acceptance_ref（AP-032901）、prior_control_acceptance_refs（真实AP-033001及AP-033201）、control_activation_acceptance_ref（当前null）。新控制合同本身未接受时真实入口返回RELEASE_CONTROL_AWAITING_ACCEPTANCE，不能用刚签收的AP-033201批准本次新增模块。

每个控制AP及独立VR/授权原件必须在当前Git源中按raw/self完整验证；exact source tree、接受源码中的原registry字节、关联freeze的self/hash/AP/SHA/tag与祖先关系一致。最新控制接受源码必须包含selector2原字段，当前registry/base AP/prior AP列表必须与该被接受selector原字段相同；仅最后的control_activation_ref允许在随后受控metadata后继填写本合同真实AP。

当前完整控制路径集与字节必须匹配最新独立接受源码；业务字节/路径仍匹配原registry；原0329 custody，所有旧authority路径集及字节严格等同于原接受控制候选。缺/错/未知/未接受变更、raw/tag漂移与移除历史必交项一律拒绝。控制引用链按接受候选内原selector递归继承前序controller及其prior refs，保留原mandatory分母，不让后继将上一已接受controller从发布义务中抹去；64个唯一版本上限与版本冲突拒绝。

当前draft控制义务为0330、0332及本333，正式受控激活后mandatory从20增至23；现在仍pending，不能把这23项称已发布。新增后继继续继承这些已接受义务；需要删/撤范围必须另由所有者明确裁决，不能用metadata改数组偷偷漏发。

## 验证与证据等级

Linux本地150合同测试全PASS/0skip：旧96、新F01 POSIX39及15控制链正负例。覆盖合法控制后继、后续controller保留义务、旧AP冒用/缺激活、漏/重复prior refs、旧registry/必交项变化、控制/业务/迁移漂移、raw/tag/缺freeze拒绝。AP/VR/tag/工件/签名均明确合成；Git与文件字节/POSIX执行是真实，不是生产验收。目标lint/format及selector schema通过；治理/精确候选/共享保全见implementation-tests、pin及final-check。既有CI已运行该suite，新增测试不绕过原来源门禁；远端CI未执行。

## 下一步和实际未完成边界

不同AI先fresh exact复核本新合同与接受历史、150测试及实际入口缺激活拒绝；PASS后所有者签发本333真实AP/freeze，再单独受控metadata填control_activation_acceptance_ref。AP-033201不能承担新333代码独立接受职责。本333候选尚未激活，不构建部署。AP-033201只是F01软件接受，真实Linux/root、不可变原件、可信签名、source接受、配置/知识规则、批次、恢复/操作/运行仍各自满足门禁。

B1七项、完整W04/W12 PARTIAL与GO_LIVE_WITHHELD保留。无业务/DB/迁移/临床规则/医师确认/权限/租户/审计/数据归属变化；不接Provider/FHIR/ERP/真实Patient/生产DB，不push/merge/deploy/SSH，不启停Clinic服务，无新依赖或服务。

回滚保留原selector1/2、registry/AP/VR/tag和对应完整接受源；通过受控后继恢复原控制源及其metadata，不改tag、不覆盖旧源码接受或让旧registry掩盖新业务。不是自动回滚数据库。
