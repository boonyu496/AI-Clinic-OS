# ACI-0397 W12旧商品库存基准前置核查

状态：DRAFT / ACTUAL_GET_ONLY_PREFLIGHT_AND_OFFLINE_DRAFT_PLANS_TESTED / AWAITING_VALIDATION。codex@host；V1 W12/B1、原交付RX-01/DISP-01的精确单位/库存前置。完整W12仍PARTIAL，GO_LIVE_WITHHELD。

## 签收与本项范围

AP-039601按所有者本轮“复核通过，请签收，并执行下一项任务”接受Cursor VR-039602、R1 source00f85edeb7eab05c9a556747359633f43d5136a9、parent769994c12a6783e87a7b9ed020e7b29559a01714、review_base6b4247ef137557bbe4312fa860eed8c37ca103a9、treeb1bb9c056ff83b4c48d9fb5091a417a06801ba50及完整132路径。仅同tab映射跨刷新保护/未落标记预写失败人工重试前端切片；原VR-039601 FAIL、29旧图与18R1图、AP395及scope外FAIL不改。

下一来自396交接与393已接受DRAFT计量设计。只复用393三条旧商品的精确循环分数；未重造31产品清单、编码、中央转换器、mapping或registry。计划仍是未经产品/单位/库存审批的DRAFT，不是三条库存问题已修复或迁移成功。

## 实际只读结果

沿既有Inventory凭据、临床机→经营机的受控路径，精确核原3个Item代码与返回tenant/clinic scope，3次Item GET、3次最小SLE存在性GET、3次Bin预留/订购/请购/计划量GET全部HTTP200。Item原基础单位保持，SLE与Bin当前凭据可见结果各3项均空。没有读取库存余额、成本、患者或完整单据，没有POST/PUT/DELETE。Item代码在ERP唯一且先核scoped Item；SLE/Bin按这些已验证Item过滤，未宣称其列表权限完整、全局无历史或tenant隔离E2E。SSH/ERP请求trace不是临床应用敏感读审计验收。

空结果不能证明没有历史、未完成订单、预留、批次或库存；更不能从进货单采购数推当前库存。部署文件声明ERPNext16.32.0；直接经营机SSH关闭，经文档既有临床机跳转只读成功，无网络/服务变更。实读item.py rawSHA256 `04f92cd3bcf410d4b02dec94045c847348c0ca0324ee3a7fa0bb7d772637d279`；Git SHA不可得，未绑定镜像或发布来源，不把版本声明等同整体运行态验收。

## 实际ERP限制与精确计划

部署源Item.validate_uom调用check_stock_uom_with_bin。改变旧stock_uom时，旧SLE的stock_uom不同则拒绝；Bin有不同单位且reserved/ordered/indented/planned量为正也拒绝。该函数最后可能直接更新Bin单位，这只是所见第三方实现，不是本仓库允许的操作；本项没有调用它、绕过规则、删历史或改Bin。来源函数行号/hash见source-inspection，原字节仅私人保存，未复制vendored源到first-party。

[官方采购UOM说明](https://docs.frappe.io/erpnext/purchasing-in-different-unit)明确库存过账使用Item库存基础单位，采购换算在Item UOM表维护；本项据原393包装候选生成每包装n个内容单位的整数候选，以内容单位为候选基础，内容1单位→基础1单位，原1/n外包装分数保留且不舍入。这是工程精确表示方案，不是实物/临床或ERP获批比例。原来源行、候选ID、技术码、假设/异常、未确认标志与临床unit/version空值保持。

三个私人计划均DRAFT_BLOCKED_NO_WRITE，路线HISTORY_AND_RESERVATIONS_NOT_CLEARED，没有迁移交易、数量、批次、成本、目标新编码或自动提交。如果将来核实确有历史，保持旧Item并评审显式关联后继Item及ERP支持的库存转换事务是否适用；[Stock Entry官方说明](https://docs.frappe.io/erpnext/stock-entry)仅作为原生事务能力参考，不证明本诊所迁移可执行。若能权威证明无历史和未完结业务，仍需独立受控工单、明确修改旧单位授权、备份和切换前重核；本项不允许自动改变旧基础。

后继门禁为：产品/包装实物确认；授权完整历史与未完成订单/预留；同tenant/clinic批次货位效期实数及minor-unit价值对账；有源/目标Item、operationID、审批和append-only审计的受支持库存事务；超时后按原凭证核证、部分失败/补偿/回退演练；服务端新单位version重读与工作人员人工唯一映射确认。已过账的纠正只走关联反向/退回记录，不删台账、不直接改余额。先完成这些门禁，才可能另项执行实际迁移或建档；不以本PROJECT凭单代真实业务权限。

## 检查与交付

通用离线工具只做来源hash、三候选集、scope/Item集合、原stock_uom漂移、精确分数、包装来源与历史状态校验，不联网、不持凭据或写操作。5个顶层unittest含24个对抗子例通过，覆盖错源/错scope/重复缺项/失败HTTP/基准漂移/小数截断或伪有限比例/缺材料/空历史伪清除/冒充授权；实际3个计划回比通过，393原包装JSON/私人页/4owner事实hash保持。严格治理/raw/fullscope见verification，私人定位C:/Temp/ACI-0397-private-review.md；Git仅通用脚本/合成测试/去标识回执。

7个已接受前端文件逐raw保持，server/共享UI/globalstyles字节未变，因此无需新增截图或重跑106旧前端测试；原通过证据保持，未新增视觉验收声明。0业务API/schema/migration/dependency/Provider/CI/服务变更，未库存写侧/PG/FHIR/全临床E2E/构建/推送/合并/部署。经营归ERP、临床归Medplum、知识归Knowledge，权限/医师确认/审计规则不变。说明书/用途/医师纳入/31profile/W04/45历史/实际Release与真实切换仍门禁。
