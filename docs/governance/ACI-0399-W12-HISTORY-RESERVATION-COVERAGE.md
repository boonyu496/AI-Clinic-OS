# ACI-0399 W12取消历史与订单预留读取覆盖

状态：DRAFT / VISIBLE_GET_OBSERVATION_AND_COVERAGE_TESTED / AWAITING_VALIDATION。W12/B1单位计量前置；ERP完整覆盖尚未清除，不是库存迁移或完整W12完成。

## 签收

owner“复核通过，请签收，继续下一项”已记录AP039801，接受Cursor VR039801/source6a4b6705d6ad18d79d570b477a1644820c6b7c17全44路径，仅原生未取消历史读、来源raw绑定及owner实物字段来源事实。原VR未签收时的unverified与正式激活FAIL逐字保留，不改旧候选。当前AP才是owner签收证据，不提升为库存或临床/发布批准。

## 实际新增结果

沿原397同三条scope/stock_uom，先重新读Item核ID、tenant/clinic、有效状态和单位，后读无日期筛选SLE全部/单独is_cancelled1、Bin、Stock Reservation Entry，以及按精确Item子表过滤的Sales Order/Purchase Order/Material Request父单。最终绑定批次45GET全部HTTP200，21组原生列表与count都为0；语义严格VISIBLE_EMPTY_NOT_GLOBAL_ABSENCE。列表分页100/页、上限10页，独立count无limit，验证重复/ID/单位/字段类型/错误与截断；即使吻合也不当全库清除。父单关联精确Item不证明父单tenant/company，生产/工单/分包等其它预留也未完整覆盖。

首轮45GET用于发现实际结果；收紧同页重复与字段校验后重取最终45GET，成功两轮共90GET。中间一次SSH/remote执行失败没有可解析观测，不据失败断言无历史。首轮未冻结回执由最终绑定结果替代；旧已接受393/397/398原件不变。私人目录保存最小行/计数/过滤/时点，不保存完整Item或响应错误/患者/凭据；公开仅数字/hash/secure定位。不是新的应用运行端点或授权规则。

## 来源证明与覆盖限制

保存部署Frappe client/reportview/db_query/query_report、ERP Stock Ledger/Reserved Stock/Bin与相应DocType/Report定义原字节，11个raw连续行片段沿已接受398原字节切片工具可复现。Stock Ledger按docstatus<2/is_cancelled0/日期区间；Reserved Stock只公司/创建日期范围/docstatus1。query_report的run有read_only和报告权限检查，但结果还经过get_filtered_data用户权限过滤，未调用report.run；避免无来源公司/日期窗造成全历史假象。

client.get_count沿reportview.get_count/DatabaseQuery构造，列表和count同属权限过滤查询；source可见role/owner/User Permission/共享/permission_query_conditions机制。两边同0不能证明权限外没有记录；权限完整性、部署custom hooks/动态配置、父单公司映射和读取一致快照未核实。真实原生API observations不等于独立全库审计，也不声明绝对DB零写。Git/runtime镜像来源关系仍未验证；源版本声明不代替发布provenance。

## 后继可执行取证合同

私人“完整历史与预留覆盖核证单.md”给已有权限经营负责人五步：核读取权限及公司/货位/精确三Item范围；取消/未取消全日期SLE分页+独立总数；Bin/SRE/父子订单及生产分包适用性对账；业务静止/快照或版本一致性；之后才准备批次数量价值/备份/原生审计事务/失败核证与回退。不能临时ignore_permissions或授新权限，不能调用可能写Bin的stock_uom validation当dry-run。继续沿用owner“三条均与原记录一致”，不重问实物包装、不重造31清单/编码。正式product/profile/ERPunit/人工mapping及具体写权仍需另满足。

## 验证和界面

17个Node mock测试覆盖权限拒绝、错scope/Item/单位、计数类型/负值/竞态、格式/解析/传输、同页重复、布尔取消标志、取消查询掺活跃记录、10页截断、可见正数/空值均不授迁移。实际final45GET和21组回执、source11片段、private原件hash/旧398实物答复/UI7原字节可复验。schema/self/raw/治理/25需求/完整累计scope见verification。源与证据提交分别绑定。

0apps/services/packages/infra、控制脚本/schema、迁移/API/依赖/CI变更。接受UI7/globalstyles/server原字节保持，没有新增页面或视觉验收，不重复旧截图/106测试；权限审计/临床确认不变。未库存/单位/余额/mapping/profile/PG/FHIR/临床E2E/build/push/merge/deploy。共享已有17账本FAIL仅对比新增，GO_LIVE_WITHHELD。
