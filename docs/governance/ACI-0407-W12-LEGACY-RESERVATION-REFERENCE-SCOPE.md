# ACI-0407 W12旧采购分包与SRE凭证关联结构范围

状态：DRAFT / BOUNDED_LEGACY_AND_SRE_REFERENCE_SCHEMA_OBSERVED / AWAITING_VALIDATION。W12/B1接续406明确保留的legacy PO及其它生产分包关联、399第三步结构补件。本轮补齐所查SRE声明枚举的结构引用，不是全历史或全部ERP流程覆盖。

## 签收406

AP040601按owner“ACI-0406复核通过，请签收，继续完成下一项任务。”接受Cursor VR040601/source95fee2f73a160db4a885ccc3eabc17d6d83c4cb2全38，parent/review_base7b86805a568ad654d90a81aeb86df60762f2bd14、treeff142945ae6f4bac73380b62f835e918509ed28f，仅八类生产分包预留结构与来源。原unverified和激活FAIL逐字保留，406重复子表未保留两份原始最小数组的限制不回写提升。407基于406证据HEAD94788bd3ff16cd57ee18ce53836d99664b7d34ee，采用新的最小数组回执。

## 当前实际观测

原Inventory固定20GET全部HTTP200：Purchase Order、Sales Order、Material Request、Pick List、Purchase Receipt、Job Card、Subcontracting Inward Order、Stock Reservation Entry八个getdoctype；另12次前后身份、三精确Item、配置Company/Warehouse读取。两个最小scope/单位/default公司/配置关系快照逐字段相同。没有历史/订单记录列表或计数查询，没有脚本403重试或换管理员。

每个元数据bundle保留所有出现的schema_occurrences最小字段数组，再生成去重schemas；相同子表必须白名单字段逐项一致，否则失败。数组含原生fieldname、fieldtype、Link/Table/Dynamic Link的options，以及SRE voucher_type/from_voucher_type的Select原始options字符串。其余Select文字、完整元数据权限/脚本/user_settings、完整经营/临床对象、凭据或原始错误不保留。新增回执能逐次独立比对当前重复子表数组，不补造旧406原件。

## 结构引用覆盖

当前20部署所选源包括七类新增controller/JSON、SRE JSON，以及load/meta、Bin、Work Order和stock_balance。八类JSON全部基础字段类型、关联及指定Select选项与原生meta一致；额外native字段单列。当前SRE voucher_type声明Sales Order、Work Order、Subcontracting Inward Order、Production Plan、Subcontracting Order；from_voucher_type声明Pick List、Purchase Receipt、Stock Entry、Work Order、Production Plan、Subcontracting Inward Order，两个Dynamic Link字段分别指向这些type字段。

当前407八类与已接受406八类合并为15个不同根DocType，覆盖上述SRE声明枚举全部引用。Purchase Order旧分包供料和Stock Entry历史旧分支、Job Card及Material Request另作为明确关联机制登记；来源函数与item/company/warehouse/qty/parent字段关系在source-binding可复算。这里的覆盖仅指所选源声明的类型及结构，不表示三件商品实际使用/未使用这些流程，更不表示子表所有引用、父单tenant/company、所有ERP流程和真实全部预留清除。枚举以外的适用扩展仍不得忽略。

所查Bin旧采购分包分支、PO/SO预留更新、拣货创建SRE、收货自动预留、Job Card转分包、入站分包对SO更新，以及stock_balance相关读取函数均只保存raw连续函数字节/行号。没有执行计算、创建、更新、提交、撤销或所谓dryrun；其中多个方法会写业务数据，源码能读不授调用权。

## 来源与验证

首次既有经营SSH源读取失败，工具只保留失败断言，没有单独保存其exit/原始stderr，不能用它推断故障原因；同一既有代理入口重试成功，未改网络/服务/权限。随后一次原生20GET完成，没有重发业务空查询。源捕获在metadata之前，选取的406相同文件hash未漂移；不是原子源/事务快照或进程已加载代码证明。

26个collector契约测试含原22项及逐次schema数组留存、Dynamic Link/指定Select完整字符串、类型错误拒绝。mock只证采集器；actual20/native最小原件与20源/raw/八core比较、SRE枚举集合核对、strict6/self/raw/治理25需求和累计scope见verification。独立全source及原件复核后owner签收。

实际业务使用、运行时角色/合并hook-cache新鲜度、父单范围、全历史/全部预留、一致快照、批次数量价值、备份审计事务回退及具体写权仍待受控后继，不重跑空历史代替门禁。getdoctype成功不是业务记录read权限；读取可留下正常cache/log元数据，不声称绝对DB零写或临床审计通过。

0业务/UI/API/schema/迁移/依赖/控制代码变更，ERP经营/Medplum临床/Knowledge和权限/审计/医生确认保持。三包装和既有清单/UI7保持；无Adminlogin/赋权/DBRedis/库存临床写/build/remoteCI/push/merge/deploy/自行独立终验，未PG/FHIR/临床E2E，GO_LIVE_WITHHELD。
