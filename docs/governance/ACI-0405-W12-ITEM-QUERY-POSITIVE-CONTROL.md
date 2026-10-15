# ACI-0405 W12原库存身份精确Item查询正控制与最小范围原件

状态：DRAFT / KNOWN_POSITIVE_ITEM_QUERY_OBSERVED / AWAITING_VALIDATION。W12/B1，接续399–404查询过滤与最小原件缺口。为后续库存单位核证提供已知存在商品的列表与独立计数正样本，不能授予库存变更或完整历史清除。

## 签收404

AP040401按owner“ACI-0404复核通过，请签收，继续完成下一项任务。”接受Cursor VR040401/source674fa849d3bdc2a4b534e192f9a01cb9741dbc54全38，parent/review_basec4c31c4f970e50ff29742cc87de88929133aca62、treef705dacf6df6a20c51dcd14ff43ce2ca2b80ec7a。仅十类通用read/select和配置关联观察；原unverified与激活FAIL逐字保留。原404已接受回执未保留完整可重比字段的限制也保留，405是新证据，不回写补造404原件。

## 当前原生结果

原Inventory既有token固定18GET全部HTTP200：前后各1identity、3精确Item、1配置Company、1配置Warehouse，共12；三Item各1原生get_list及1独立get_count，共6。列表过滤始终包含精确Item code、tenant、clinic，分页从0取最多2行，实际每件均恰好1行、独立count为整数1。字段仅name/item_code/stock_uom/tenant/clinic/disabled；不传ignore_permissions、user、debug或任意查询，不读取历史/订单空列表或重试脚本403。

原生resource结果只在远端内存挑出白名单字段，两个最小快照含原身份、三Item标识/单位/范围/禁用状态、匹配的默认公司、配置公司ID和仓库ID/公司/禁用/组标志，私人回执实际保存这些字段字符串供第二次比对。前后除phase字段外完全一致，三件list字段再与前置Item输入核对。匹配默认公司只记录目标关联，不宣称保留整个item_defaults或完整公司/仓库对象。完整Item、User、财务字段、密码、cookie、API key、原始异常不保存。

三正样本说明当前原身份能够通过Item列表/计数路径看见这三个已知商品。count与list均受权限过滤，它们一致不证明其它Item或SLE/父单记录完整；也不把404通用true解释成所有记录read许可。没有跨租户探测真实数据或以管理员视图代替原身份。平台正常读取可能涉及缓存/日志元数据，不声称绝对DB零写或临床审计通过，业务写请求0。

## 查询来源与边界

执行18GET前读取8份部署源：client/reportview/db_query/permissions/__init__及三app hooks，逐原字节匹配已接受399/400/404相应基线；九段连续函数及静态hook声明可复现。client.get_list与get_count沿DatabaseQuery路径；build_match_conditions涉及role、owner、UserPermission、共享，get_permission_query_conditions另取doctype及通配hook、动态ServerScript，后者也可能涉及子表。静态声明没有同十目标或通配键以及两个RPC覆盖，仅是所选源事实；不证明合并cache具体值、动态脚本新鲜度或实际执行函数追踪。没有import框架/bench、DB/Redis、缓存导出/清除或复制vendor进第一方。

源是本轮查询前所选文件样本加旧基线，不是查询前后完整镜像/原子源快照或进程已加载代码证明。前后字段一致不是事务一致快照；当前Item正控制也没有核全部历史父单公司、生产分包适用性、全部预留、批次数量价值、备份、审计事务和回退。

## 验证与接续

19个采集契约覆盖18GET和最小留存、错身份/tenant/clinic/默认公司、货位组/公司漂移、list空/重复/单位错误、count字符串或0、HTTP403、前后单位漂移、传输/JSON错误、公共/带凭据URL和配置scope拒绝。mock只证明采集器；actual18私有原件另绑定。strict6/self/raw/治理25需求/累计scope与旧FAIL/UI7原字节见verification。

独立复核整个405source、18GET和两个最小快照，再由owner决定签收。本项不清除runtime角色/合并hook-cache新鲜度、历史全量/父单范围/一致快照等门禁；后续必须先具备这些完整性证据，不能重跑空历史代替。原三包装和既有清单沿用。0业务/UI/API/schema/迁移/依赖/控制代码变更，ERP经营/Medplum临床/Knowledge及权限/审计/医生确认保持。未PG/FHIR/临床E2E/build/remoteCI/push/merge/deploy或自身独立终验，GO_LIVE_WITHHELD。
