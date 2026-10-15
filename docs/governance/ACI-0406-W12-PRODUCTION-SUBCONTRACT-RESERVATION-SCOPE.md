# ACI-0406 W12生产分包预留来源与原生schema范围

状态：DRAFT / BOUNDED_RESERVATION_SCHEMA_SOURCE_OBSERVED / AWAITING_VALIDATION。W12/B1沿399五步第三项及405未验证的生产/分包预留范围补件，不是实际库存、预留或单位变更。

## 签收405

AP040501按owner“ACI-0405复核通过，请签收，继续完成下一项任务。”接受Cursor VR040501/source403209804651195cef4ca49b27d37b46b3e1f631全38，parent/review_base5c5855dc9fa901f98204d48dd48cdf8a14d50200，tree1d0558e3357e6253468cae66c5deb0b2b67fdfc5。AP只接受已知Item查询正控制及最小字段观察，原unverified与激活FAIL逐字保留，旧候选/原件/AP/VR不改。本406基于证据HEAD7b86805a568ad654d90a81aeb86df60762f2bd14。

## 实际读取及结构对应

最终原Inventory固定20GET全部HTTP200：八类原生getdoctype加前后各1identity/3精确Item/1配置Company/1配置Warehouse，共12范围读。两个最小快照逐字段相同。八类是Item、Bin、Stock Reservation Entry、Work Order、Production Plan、Subcontracting Order、Subcontracting Receipt、Stock Entry；元数据包括原生返回的子表定义。只保存DocType名、fieldname、fieldtype和Link/Table的options；不保留权限全体、前端脚本、完整元数据对象、完整业务记录、患者、凭据或原始错误。

部署18个所选源含八类controller/JSON及Frappe load/meta，查询前只读取得；load/meta与400基线相同。八类基础JSON的所有字段类型、Link/Table目标逐一匹配当前原生元数据；额外native字段单列，不把基础JSON当最终运行schema。source-binding提供核心字段数量、额外字段名、子表名及item/company/warehouse/qty/reservation/parent关联表。

## 预留关系与缺口

Bin projected_qty在所查源码减去reserved_qty、reserved_qty_for_production、reserved_qty_for_sub_contract及reserved_qty_for_production_plan。生产计划/子装配、工单和分包分别有更新链；SRE reserved_stock也是独立字段链。因此仅凭SLE/Bin/SRE可见空或通用read为true，不能推全部生产/分包预留已清。Work Order、Production Plan与对应材料子表，Subcontracting Order/Receipt与供料子表，以及Stock Entry/Detail通过元数据字段关系可追溯。实际业务是否使用、全部父单tenant/company、数量金额和一致快照没有读取或证明。

源码还包含旧Purchase Order分包分支、工单转分包及其它关联流程，本轮八类结构不是全平台流程穷举。旧Purchase Order供料、其它生产/Job Card/入站分包等路径若适用，仍须纳入后续受控全量对账；不得标为不适用或不存在。这里只登记所选部署源码可见机制，不执行任何get_reserved/update_reserved计算：部分方法会db_set/save，即使参数似dryrun也不能绕过写授权。raw函数为离线来源证据，不是实际调用结果或完整运行覆盖。

## 初轮回执及验证

初轮10GET均200但在Work Order元数据停止，completed=false/METADATA_BUNDLE_INVALID；一次最小诊断GET200确认两个Table字段引用相同Work Order Additional Item子表，原生bundle因此重复返回相同定义。修复采集器仅合并白名单字段完全相同的重复子表；重复根、子表字段冲突或坏结构仍失败。初轮原件及对应采集器hash、诊断原件和最终20GET全部分别保留，合计31GET，不把初轮当完成。

22契约测覆盖固定20GET、最小留存、scope/单位/公司漂移、坏metadata/root/字段/options/子表缺失、重复根、相同重复子表合并及冲突拒绝、HTTP403/传输/不安全URL。mock只证采集器。18部署源及raw函数/schema比较、strict6/self/raw/治理25需求和累计scope见verification。

原生getdoctype还读取user_settings/cache相关数据，成功不代表业务单据读权限、授权或使用事实；平台读取可能产生正常缓存/日志元数据，不声称绝对DB零写或临床审计通过。当前字段一致与所选源快照都不是事务原子、加载代码或cache/hooks新鲜度证明。独立复核整个406source、31GET及原件后owner签收；全历史、父单scope、runtime角色/合并hook-cache、全部预留、批次数量价值、备份审计事务回退及具体写权仍未验，不重复空历史代替。

0业务/UI/API/schema/迁移/依赖/控制代码改变，ERP经营/Medplum临床/Knowledge及权限/审计/医生确认保持。三包装/既有清单/UI7沿用，不Adminlogin/赋权/DBRedis/库存或临床写，不build/remoteCI/push/merge/deploy/自行独立终验；未PG/FHIR/临床E2E，GO_LIVE_WITHHELD。
