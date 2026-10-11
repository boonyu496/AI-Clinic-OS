# ACI-0368 W04正式确认来源字段拒绝与医师材料核查

codex@host；DRAFT / AWAITING_VALIDATION；V1 W04 / CLIN-01 / G1-02-D / B1。
基线f23d3544096502b1fe9510e394a3090d7595e103已按VR-036701/AP-036701签收，原STAGED软件候选不改。

## 前置缺口与最小后继

现行Condition请求顶层及coding的zod.object会strip未知属性。已选择/携带releaseId、catalogVersion、sourceUseReceipt或伪造current/status的请求，可能在丢失来源后按旧6码正式确认；这不能证明同一approved scoped release。正式接线之前必须显式拒绝不支持的来源字段，不能静默退回旧目录。

只将conditionCodingSchema和conditionRecordInputSchema设为strict，并在应用服务入口复用同一schema校验后使用规范化对象。路由已复用该schema，无新端点/依赖/表/迁移/Provider。既有system/code/display、encounter/status/note合法合同及原成功Condition精确回读、原键恢复保留；未知字段400 VALIDATION_ERROR，不开写意图、不调用FHIR。内部调用也不能通过TS类型断言绕过运行校验。医疗配置、资格、显式确认和审计保持既有服务端规则。

这只是正式同版本接线的前置拒绝修复；未实现新的正式2022检索/激活/Condition准入。不得称完整W04完成，也不得为本候选制造许可/医师签名或运行APPROVED回执。

## 医师变更与资料复用

所有者指定医师已更换，私人连续记录见secure://local/ACI-0368/nominated-physician-successor；原提名/测试样本不改写。已视觉查阅两份本地材料：资格证与历史执业登记可见，未见测试样本标记；图示历史执业地点不能证明与新诊所现行注册关系，也未作官方真实性核验。证件/肖像/身份和证件号、原图路径/hash仅私人本地收据，未写Git、日志或软件配置。未修改账号/PractitionerRole/资格数据库。

目录原件与preview沿用0365固定hash，无重复下载/导库。owner适用性陈述保持原证据等级，不冒充新提名医师本人会签。源文件使用仍需资料负责人核对具体内部诊断编码用途；现有官方出处/医院用途线索可引用，不要求新诊所凭空出授权书或买资料，不自动写为已授权再分发。

## 验证与下一步

先用真实buildApp HTTP和应用服务反例证明未知字段被静默忽略，再修复；验证顶层/每个coding及混合条目的未知来源/授权字段拒绝、合法旧请求、所有现行目录/临床/权限/恢复回归和typecheck。使用合成患者/资格与mock gateway的测试只证明HTTP/应用合同，不是FHIR或医师注册验证。既有0367真PG证据属于已接受前驱，本次无SQL变化，不重复启动数据库。

后继自身高风险独立复核后再owner签收。之后才能在新受控版本实现正式纳入与同release检索/Condition精确绑定；其启用前须当前诊所注册/可信PractitionerRole、具资格医师本人exact目录适用范围会签和文档用途审核。生产/FHIR/浏览器真实边界与发布单独验证授权。
完整W04 PARTIAL，GO_LIVE_WITHHELD。

本次自测：12项新反例在修复前失败（校正provider fixture后HTTP原行为200），修复后174项/11文件全执行通过、0跳过；包括12项新测试与162项现行回归，官方原件路径已配置。类型检查通过。初轮缺文件路径造成29项SKIP保留在日志，最终已消除；RED定向过滤54项未选中不计验证。新candidate待其他AI独立复核；无SQL改动，本次未启动PG；未跑FHIR/浏览器E2E。
