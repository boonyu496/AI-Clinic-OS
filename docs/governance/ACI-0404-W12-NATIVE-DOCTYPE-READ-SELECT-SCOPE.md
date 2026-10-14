# ACI-0404 W12原库存身份通用read/select与配置范围

状态：DRAFT / NATIVE_GENERAL_PREDICATES_AND_CONFIGURED_MAPPING_OBSERVED / AWAITING_VALIDATION。沿400权限/companywarehouse合同及403范围外缺口，观测同十DocType通用权限，不是完整历史/库存/角色缓存核证。

## 签收403

AP040301按owner“ACI-0403复核通过，请签收，继续下一项”接受Cursor VR040301/source7446f9f64182217a015a9e1710db357fe9dca27c全38，parent/review_baseb781882a6e62240d8b028de13ddf5075898209e8、treee4acf5cec6080a04d6dcfa5ab692deacfe2665c8，仅同三Item原生read谓词；原unverified/激活FAIL逐字保留，不回写旧报告，旧AP、402Git/声明与SSH失败及UI原件保持。

## 当前原生观察

使用原Inventory既有token，没有管理员登录/换身份/提升权限。32GET全部HTTP200：2identity、6精确Item、2配置Company、2配置Warehouse（均前后读取），10has_permission(read)和10has_permission(select)。后20次只传固定十DocType、docname空字符串及read/select，没有user/ignore_permissions、查询过滤或库存/订单列表读取。前后原身份、三Item ID/tenant/clinic/stock_uom/有效状态/default company与配置公司/货位关联相同；warehouse未禁用、非组、company匹配。只保留最小关联事实，不持久化完整经营单据/身份/产品或财务字段/凭据/异常。

九类read/select均true：Item、Stock Ledger Entry、Bin、Stock Reservation Entry、Sales Order、Purchase Order、Material Request、Company、Warehouse。Server Script的两项均false，是HTTP200的typed原生拒绝观察，不是HTTP403或脚本不存在。未重发400的脚本count/list403，原拒绝仍保持，401管理员视角0观察也仍按原范围。现在实际调用select RPC；它与403字典select0的读回退语义相容，不能把字典select0当UI选择拒绝，不改界面。

按所查源码，空docname进入非记录的角色meta分支，涉及普通/owner元数据及“至少一条共享记录”回退；singleton meta有独立分支。通用true可以来自owner条件或共享，不能推全部记录都可读或能越过query/user/tenant过滤。原生响应不导出具体role/cache/合并hook值，不验证它们的新鲜度或实际执行函数覆盖。配置Company/Warehouse及Item默认公司关联也不是所有历史父单company/tenant已经核实。

## 来源与验证

当前四vendor文件在32GET之后只读获取，整文件hash与已接受403四源相同；这是当前after样本加旧403baseline，不伪称新404前后原件或原子代码快照。五raw函数绑定client.has_permission、frappe.has_permission以及permission的has_permission/get_role_permissions/get_roles，既有403其它十函数/import只引用。没有vendor复制进第一方、框架导入/bench/DBRedis/写方法/getdocinfo/timeline/历史空查询；平台正常read缓存/日志元数据可能产生，不能声明绝对DB零写或临床审计通过，业务写请求0。

17Node契约测覆盖固定32GET/typed false完成拒绝观察、错误身份/跨scope/公司配置/Item default公司缺失/公司ID/货位禁用组/前后货位公司单位身份漂移、公网或凭据URL拒绝、403和解析/传输/布尔类型及敏感值不外传。mock仅证明采集器，actual32原件另列。strict6/raw/治理25需求/全source范围、AP403全38/旧396FAIL/UI7见verification；不重跑旧16/106/UI截图或临床E2E。

独立核整个404source及原Inventory native原件后owner签收。query filtering、父单scope、实际缓存/合并hooks新鲜度、一致快照、全历史/全部预留/批次数量价值/审批审计事务/回退/具体写权及clinical/Release仍需后继，不从九true或配置关联跳库存单位变更。原三包装确认沿用，不重问不造清单编码。0业务/UI/API/schema/迁移/依赖/控制脚本变更，ERP经营/Medplum临床/Knowledge与权限审计医师确认不变。未PG/FHIR/临床E2E/build/remoteCI/push/merge/deploy或自行独立终验，GO_LIVE_WITHHELD。
