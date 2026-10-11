# ACI-0371 W04医生工作台目录选择入口

DRAFT / AWAITING_VALIDATION；codex@host；W04/CLIN-01/G1-02-D/B1。Parent/review_base 3879847cc0545f626b802b8841f406da545f1d23，AP037001签收角色返修，原VR036901 FAIL保留。

复用EncounterDiagnosisPanel、typed clinic-api、服务端scoped版本列表与formal-codes、显式Condition/原键恢复，不新建全局active。医生主动打开目录选择版本、名称/编码检索并点击结果，未确认的选择可见但不自动签署；请求保留原始code/display和exact catalogSelection，确认响应必须核Coding.version及selection，错版/畸形进入原操作核对。列表审核状态只是供选择的版本提示，正式准入仅formal-codes服务端核材料/资格/角色。

刷新/查询变化/换版本/切Encounter与医学配置清除旧结果与选择，epoch丢弃晚响应；到期只作客户端过期提示，服务端仍权威复核。未配置、缺资料、无权或错误时显式降级，旧六码/手工病历可用。临床事实只归Medplum，目录不存患者、ERP不参与；权限/审计和正式确认由已接受后端强制。无新API/SQL/迁移/依赖/授权政策或真实材料配置。

测试覆盖exact携带/回读、未知原键/错版、刷新/切人/晚响应与拒绝/降级。浏览器在本地合成API受控渲染实际组件，不称真实FHIR/真实临床E2E。Browser plugin not available，因此复用项目Playwright作本地浏览器验证，不增加依赖。新候选独立复核/owner与实际材料/真实FHIR另门禁。完整W04 PARTIAL/GO_LIVE_WITHHELD。

## 实际结果与证据等级

IMPLEMENTED/TESTED：7业务路径，64前端测试（32新增+32既有）及344后端相关回归，合计408项/27文件0skip。类型、7路径ESLint/source-lint通过；实际组件与typed client在本地合成HTTP浏览器桌面1280x900和手机390x844通过：选择不写、exact selection与显式确认、原未知仅同键/同payload回读且1次写、刷新清选择、材料缺失/错版拒绝、晚检索/确认切人隔离、无横向溢出与页面运行异常。503/409是刻意注入的失败。截图/临时harness在Git外，其raw SHA见browser.json；本次不是整体工作台、真实FHIR或患者E2E。

初轮单元测试按钮重复匹配、mock队列跨测试及已注册真实timer随后fake造成夹具失败，已修正夹具隔离/真实interval核验；未删除/跳过/削弱原测试。浏览器初轮缺tokens/UI全局样式、HMR重复createRoot与重复dialog监听为harness问题，最终fresh session导入真实样式后复跑；详见initial-failures与本地输出。原Operation key保留在当前挂载实例，不新增敏感浏览器持久化。整页重载不恢复旧选择，也不自动确认；未知正式写仍依既有原键/后端对账边界处理。

无后台/SQL变化，本项不重跑PG；前驱11真PG仅用于其独立签收，不冒充本项实测。没有做全仓verify/build/发布：此窄UI接线以类型、相关408回归与实际Vite渲染验证，生产发布另门禁。真实目录使用/当前医师资格/本人exact会签、真实Medplum和新candidate独立复核/owner仍待。AP037001不覆盖本后继；原FAIL/AP冻结保留，完整W04 PARTIAL、GO_LIVE_WITHHELD。
