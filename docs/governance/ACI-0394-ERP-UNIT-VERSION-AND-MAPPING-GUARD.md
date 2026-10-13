# ACI-0394 ERP单位内容版本与映射/发药漂移门禁

状态：DRAFT / IMPLEMENTED_AND_LOCAL_CONTRACT_TESTED / AWAITING_VALIDATION。V1 W12/B1、原RX-01/DISP-01的可信单位前置。GO_LIVE_WITHHELD。

AP039301限定接受Cursor VR039301原52cde58c171980655c8627b437904730a999576f、parent/review_base16ca2eddbb5020bd1bd2ab2f17099f1374b1108a、treefb39af74e97050a5f7f7caf1a66cfd3faf4df73a全43来源绑定包装候选/动态拆零DRAFT设计，原范围外FAIL保留。原31候选、owner4包装事实和旧AP/VR/tag/private原件不改。

## 实际缺口与软件后继

两条失败测试复现：ERP转换比例改变仍返回固定erp-item-uom-v1；管理员没有可信ERP reader仍能以任意版本保存ACTIVE映射。另发现发药预览即使行带block也无条件返回READY，本后继只在全部行无block时返回READY。

本项复用既有Integration ERP inventory reader、管理员权限、catalog/doseProfile、中央Decimal转换器、mapping事务审计和FEFO。没有新服务/数据库/平台连接、迁移或依赖。

ERP reader v2版本绑定配置tenant/clinic、exact item_code、基础库存单位、已有effectiveFrom/expiresAt及规范化role/sourceUnit/factor。SHA256完整base64url摘要，版本串59字符，保持旧64字段上限。等价小数、单位行顺序、同值重复不变；范围、商品、基础单位、转换内容或有效期变化改变版本。冲突重复、非1基础单位行、非法因子拒绝。旧v1历史标识和已保存mapping不改；新reader不会把旧常量当内容版本。

共享domain单元核证模块验证实际reader返回的schema、scope/item、freshness、table有效期、catalog基础单位与有效doseProfile。只使用现有临床枚举或现有中文label的确切对应，不猜粒/支/盒等额外别名，也不把包装规格转换成临床profile。两个别名存在且比例不同则拒绝；缺临床转换或profile拒绝。

## API与正式动作

新增GET `/v1/clinic-admin/drug-erp-mappings/unit-basis?catalogItemId=<UUID>&erpItemCode=<code>`。服务器先按既有CLINICAL_DRUG_ERP_MAPPING_WRITE与真实membership/action/resource scope授权，再读取本诊所ACTIVE目录与现有ERP快照。返回当前基础单位、临床单位、确切sourceUnit/factor与内容版本、confirmationRequired=true、correlationId；不返回库存批次、数量、凭据或患者。预览不确认、不保存mapping、没有正式写审计事件。它使用已有batch reader，故相关ERP读取边界不可用时保持不可用；不是新Item-only连接，也不是第三方真实回读验收。

既有PUT mapping body/schema未扩展；仍需humanConfirmedUniqueMapping=true。保存前重新读ERP而不沿用预览缓存，expected版本/base/临床unit必须同当前依据。范围错误、schema/时效无效、缺profile/临床转换或版本漂移在repository.confirm前拒绝。原管理员权限、临床人员只读、正式mapping append-only审计和审计失败关闭保持。证据hash是内容身份，不是生产密码签名、来源许可或医生临床纳入。

发药预览和发药确认都把mapping的baseStockUnit/unitConversionVersion与当前同scope Item快照核对。旧静态v1或已变内容不能继续使用。单位变化时返回明确block/409，不保存发药核验；预览行有block则overall NOT_READY。既有stock-posting对FEFO conversionTableVersion的复验链继续工作，本项没有放宽负库存/效期/FEFO/医生签方。manual note与医生处方API未改。

新增错误DRUG_ERP_UNIT_READER_UNCONFIGURED（503）、DRUG_ERP_UNIT_BASIS_UNAVAILABLE（502/503）、DRUG_ERP_UNIT_BASIS_INVALID/SCOPE_MISMATCH/STALE/MISMATCH、DRUG_CLINICAL_UNIT_PROFILE_NOT_ESTABLISHED、DRUG_ERP_CLINICAL_UNIT_NOT_ESTABLISHED/CONFLICT（409）。不传播provider异常正文。

## 库存基准与后继限制

原393的3个循环比例（分母6/24/30）仍精确分数且未批准；实际15 Item仅本单位1:1，31 clinical profile/正式mapping没有由本项补齐。此软件修复内容版本与漂移核证，不等于循环小数已经可以安全过账。尤其ERP中一个有限近似数仍需与获批包装/单位依据对账，hash不能证明其物理正确。

原15 Item不得直接改stock_uom、uoms或余额；需要受控ERP库存基准变更/重建与历史对账、原单位/原记录保全、审计和回滚的独立授权。原16草稿可沿已有建档流程提出精确基础单位，但仍要产品确认、ERP单位证据和clinical profile/许可/医师门禁。本项未调用真实ERP写操作，未注册这些实际单位表或ACTIVE映射。

前端当前映射管理的输入接线与真实ERP/PG/FHIR/浏览器E2E、临床资料门禁保持下一切片；新增API的本地inject/mock不等于真实跨租户或第三方验证。本项不得发布或迁移旧数据，需独立394 review/owner、accepted-scope后继与实际release门禁。

## 检查边界

检查详情见本项verification，包含缺依赖/内容版本改变的red原证据，policy、reader、mapping/权限审计、FEFO与stock-posting和固定临床安全回归，typed backend、窄ESLint/格式、治理/schema/self/raw和完整scope。没有临床Safety Engine规则/药品知识或provider改动，没有PG迁移或真实业务写入。依赖复用既有锁定版本；pnpm默认试图install时非TTY保护拒绝，未启用purge/CI，也未安装，之后只关闭该命令的自动依赖安装检查执行相称测试。

Medplum临床、ERPNext经营、Knowledge知识归属与tenant/clinic权限/医师确认/审计不变。说明书/使用依据/本人临床纳入、W04、45旧记录与真实发布保持门禁。不能把本软件候选称为31商品已经完成建档、映射、迁移或动态拆零上线。
