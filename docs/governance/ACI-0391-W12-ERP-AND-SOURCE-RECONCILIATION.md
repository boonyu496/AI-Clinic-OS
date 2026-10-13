# ACI-0391 W12已有ERP编码与实际目录回读核证

状态：DRAFT / LIVE_READ_ONLY_RECONCILIATION_TESTED / AWAITING_VALIDATION。codex@host实施，待Cursor独立复核；本工单仅去标识metadata核证，实际操作员读取范围另记CLINIC。GO_LIVE_WITHHELD。

## ACI0390签收

AP039001接受Cursor VR039001原a0ce155a91f113366c70d05860832726bac5e7f8，全35累计路径；actual parent e056fef0d97618755e3c7c22a1268e441c51fc36、review_base d78c6d6460cb3799b414d9b5b3cd7d153d96182d、tree60e6256112f3bf0da33ce0c74de92a297525e56d。两原采购单、390私人JSON及Excelraw hash现场不变。仅签收去标识真实材料整理，原范围外FAIL保留，不接受实际ERP写入/临床。391不再要求医生准备item_code或导出技术字段；owner明确工程自行处理且原机制已解决。

## 真实回读与不重复开发

先读云主机规则与当前交接，沿既有Integration配置/分离Inventory credential执行ERP Item GET，回读custom scope字段并核配置与response均CLN-PROD-001/CLN-MAIN-001。一次性完整结果15 Item（limit1000未达到）；无POST/PUT/DELETE或ERP SQL。经营机直接SSH banner超时不能写作ERP不可用，因为既有Integration到ERP链GET为200，没有为此改隧道或启停服务。

同范围Integration目录/映射以操作员READ ONLY transaction读取、固定tenant/clinic WHERE与limit1000：目录16行、已存映射1行。仅产品/operational配置，不读Patient/Encounter/病历或真实处方。不声称应用临床读审计、医生资格或浏览器E2E已验证；手工操作员trace及SSH/ERPGET回执另归档。

对390的31条原名称/规格/厂家/单位四字段逐项精确比对，15个唯一ERP Item同时与已存在诊所目录的inventory_source_item_code相等，0歧义/编码不符，16个本次条件下未找到对应。15个实际编码与现有LocalDrugCatalogWriter.createDrug的scoped DI-SHA256机制相等，直接复用、不改代码或重造编码。既有1条临床映射不属于本31条，故这31条ACTIVE临床发药绑定匹配为0；商品/目录已建档不等于临床映射已确认，更不是知识已审核。

未找到的16个只整理既有createDrug输入草稿，ERP编码不自行填，humanConfirmed=false、无API提交；编码仍由既有server流程处理。原4字段问题保留，包括1非国药准字标识；去控制字符/前缀仅作为检索词候选，不更正原权威字段、猜药品身份或创建正式映射。实际批准号不在本次ERP字段中，4字段一致仅证明已有经营商品/目录关联，不证明药品注册完整同版身份。

## scope与证据等级

实际读取依据owner本轮工程处理指令与现存Inventory API鉴权，独立CLINIC operator-read-session精确记录真实CLN scope及两correlation ID；它不是自动Agent票据/临床签字，读取发生后如实归档，不倒签原始时间。PROJECT/GLOBAL的391Task仅处理上述去标识回执，不作为实际库存/临床读取或写入授权。初始模板混合了回读描述，冻结前已拆清并保留初稿。旧schema业务ID只允许ten_/cli_，不得为通过schema伪造CLN别名、替换实际scope或放宽已接受schema；正式自动业务票据兼容仍未验证。

四个本地变体基于真实快照：跨scope、重复Item、错code、manufacturer drift均不再产生确切匹配。它们是对核对算法的失败关闭自检，不代表ERP服务端跨tenant权限已跑或证明。原391private raw与Excel逐31身份、15实际codes、16未填code草稿、3汇总公式15/16/0核对通过，两页3range视觉核对；390接受Excel原hash不变。未运行原生Excel。

## 说明书与下一步

公开查询入口/官方历史身份PDF/厂家网页实际抓取未取得能核验的原件；URL可检索不等于取证。厂家一条5mg页面搜索摘要与原采购20mg规格不符，只为SEARCH_SUMMARY_ONLY，不能当同版说明书或许可。诊断一次原件请求得到SSL主机名校验错误62，未关闭TLS验证、登录/验证码或限流绕过；保留抓取不足而不冒充当前注册状态或原件授权。历史文号目录不是完整说明书，商业转载和动物药页面未用作权威依据，未复制正文到Git。完整同版说明书、实际使用依据和本人医师纳入仍0。

下一不同AI核source/candidate、AP390与私人actual snapshots/Excel逐31关联、原server代码及严格scope分层，产VR039101后交owner签收本现状核证。再由工程沿已存在建档流程处理16个新增草稿、核15已有Item到目录的原映射确认流程和中央unit conversion依据，医生只核实际产品/单位/临床资料适用，不负责写编码。任何正式建档、ACTIVE映射或入库均走各自真实主体/权限/显式确认与审计，不从此metadata自动提交；采购数量不能当当前库存，不直接改余额。继续取得实际同版说明书与合法用途/本人纳入，W04旧材料复用待核，W12/W04 PARTIAL、W06/W13/W16依赖与45旧记录/V1整卡/实际发布门禁保持。

## 影响与验证

无源码、CI、infra、schema、API、迁移、依赖、selector或业务写入；Medplum临床、ERP经营、Knowledge知识归属、tenant权限/审计/医师确认不变。PROJECT/GLOBAL只有去标识治理，CLINIC只读session独立记录。真实runtime镜像/source版本未提升为当前全接受候选或production-ready。只跑相称schema/self/raw/治理/工单/交接/需求范围与25合同、实际数据关联/导出/4变体；没有临床安全/Provider/PG写入/FHIR/远端CI/fullverify/build/push/merge/deploy或服务更改。旧共享账本17FAIL不作发布源，其他脏资产保全。
