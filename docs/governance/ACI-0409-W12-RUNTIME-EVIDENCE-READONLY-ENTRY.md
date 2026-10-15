# ACI-0409 W12运行态证据原生只读诊断入口

状态：DRAFT / ACTUAL_NATIVE_INSPECTOR_ROLE_AND_SCOPED_READ_TRACE_OBSERVED / AWAITING_VALIDATION。W12/B1沿408指定的受支持运行态取证入口缺口，取得原生诊断实际角色与同三Item权限计算样本；五项完整性和真实历史读取仍BLOCKED_PERMISSION_AND_SNAPSHOT_COMPLETENESS。

## 签收408

AP040801按owner“ACI-0408复核通过，请签收，继续完成下一项任务。”接受Cursor VR040801/source5c6a305377a33d7fae8211a8c913841daf02fc49全38，parent/review_base7bf434c57c7a20a30c2eb0351751c3a39fc639f0、tree3dfd8e4fe617cb89ea1fdfb1290279b6cd39be62。只接受离线核验器/397原计划重放，原unverified/激活FAIL和历史BLOCKED逐字保留；408源、输出和无自动放行分支不改。本409基于证据HEADd7540f3191e2ff7b405aee48e2ff50c10264b32e。

## 受支持入口核证

只读部署23个permission/user/role/boot/session/server_script/client相关Python模块，再读5个Inspector transport/schema/frontend源，28文件全按原字节绑定。此为有界发现，不能证明全平台不存在其它入口。原生Permission Inspector是virtual+single DocType，schema读权限声明System Manager；前端disable_save并固定frm.call('debug')。控制器debug白名单调用has_permission(debug=True)，只写返回虚拟doc.output；所查db_insert/db_update为空实现。

使用frappe.handler.run_doc_method文档入口，固定doctype/name=Permission Inspector、method=debug、ref_doctype=Item、permission_type=read、user=原Inventory、docname=同三精确Item。dispatch经get_doc(...,check_permission=True)，验证绑定方法白名单与HTTP method，返回再做字段读权限过滤。未调用任意method参数、getdocinfo、save/submit/清cache/库存或权限更新；没有导入ERP框架、bench或直连DB/Redis。源码中全局get_all_roles仅角色目录、get_perm_info仅按role配置，不当目标用户实际有效角色；sessions.get无白名单、clear会更新commit，均不调用。

Document.run_method通用链还会调用doc hooks、notifications、webhooks和server-script hooks，其实际合并配置没有导出。本轮只发原生诊断及配置读取请求，不能宣称绝对数据库零写、无外部副作用或临床审计已验。当前源码样本不是运行加载函数/原子快照或全部cache证明。

## 实际原生结果

沿ACI-0401已明确授权的既有管理员只读权限配置范围，复用其已验证的唯一管理凭据引用，只读该固定文件的固定字段，不做目录/环境/其它密钥扫描，不重置密码/赋权/换部署配置。开始时误选旧文档中的另一固定引用，引用校验在登录前失败，0HTTP，原始stderr保留；随后核对401已保存selected_source_locators，使用原已验证引用成功，不猜密码。密码和cookie仅远端内存，未输出/持久化，包装器私有原件只含引用与固定输入，不含密码值。

一次正常登录POST与17GET全部200，共18请求。前后各1管理员身份、3Item、1Company、1Warehouse，共12GET，最小scope/单位/默认公司/配置关系快照逐字段相同；另1GET只读目标User的name/enabled/user_type、1GET检查Inspector read、3GET固定虚拟debug。管理员是调用者，显式被检查用户仍是原Inventory，不能把管理员万能权限当原用户权限。

三诊断均记录同一组6个运行态角色，原用户三Item最终read结果均true；选取的角色权限字典来自debug=True角色计算。所查get_role_permissions在debug时重算其请求内角色权限，get_roles仍经平台roles cache并补自动角色。六角色与401已存三角色加All/Guest/Desk User相容，但不是最新HasRole配置重读、cache失效或新鲜度证明。

私有回执保存原角色行、选中角色权限JSON片段及对应解析结果，另存整段output的SHA256；未选中的UserPermission/doc细节debug文本不落盘，完整User/Item/凭据/患者对象与原始HTTP异常不落盘。整体output未保留，独立者可复算选中原片段，不能重放未选文本全文。公开仅角色数量、判定、请求计数/hash和secure引用。正常登录/read可能产生session、安全审计/cache/log元数据，不声明绝对零DB写。

## 完整性边界与接续

本项补上此前没有的原生实际角色/权限计算trace，不提升为完整权限核证。角色cache新鲜度、合并hook与script cache具体值/适用性、查询过滤全集、父单范围及后续读取一致性方法仍未证；三Item读取也不是全部历史/预留清除。408分类器与五项NOT_SATISFIED历史回执保持，不把409新样本塞入旧包使其放行。

独立review整个409source、28部署源/raw调用链和私有18请求/三诊断片段/身份与scope，之后owner决定签收此新增观察。继续补受支持原生方式能提供的合并hook/script/cache和一致性方法；需要其它运维能力时先明确具体受支持入口/授权，不猜API、不直连DBRedis或清cache。真实历史、批次数量价值、备份审计回退、具体写权、临床/Release门禁保留。

5个顶层unittest含12个原生scope/auth/响应失败子例，并覆盖恶意角色literal不执行、坏权限JSON/类型、未选文本与密码不输出、固定18请求仅login为POST、显式false保留为拒绝观察。mock只证明采集器，实际18请求/private另绑定；schema/self/raw/治理25需求和累计scope见verification。不重复原408/26/106UI测试或截图，业务UI未改。

0业务/UI/API/schema/迁移/依赖/控制代码改动，ERP经营/Medplum临床/Knowledge和权限/审计/医生确认保持。旧AP/VR/原件/UI7/server保留，无库存单位余额mapping或临床写/构建/remoteCI/push/merge/deploy；未PG/FHIR/临床E2E/自行独立终验，GO_LIVE_WITHHELD。
