# ACI-0398 W12原生ERP历史证据与可复现源码绑定

状态：DRAFT / NATIVE_GET_OBSERVATION_AND_OFFLINE_CLASSIFICATION_TESTED / AWAITING_VALIDATION。codex@host。V1 W12/B1、原RX-01/DISP-01单位计量前置；不等于完整W12或库存迁移完成，GO_LIVE_WITHHELD。

## 签收与实际范围

AP039701按owner“复核通过，请签收，继续下一项”接受Cursor VR039701/c5c52c6c23b00984bea7a6d51a49a49d2221344d、parent-review_base52d98db88e1724df8d1743fb8766988b1e05862d、tree6bba580f0a5578c26a17c37fd832ce09799b1c79完整42路径，仅GET前置/离线DRAFT计划。该报告的cant_change片段hash、版本init/镜像、采集器位置和库存/临床未验证项逐字保留在AP。原397源、回执/草案/脚本hash与旧VR/AP均不改；新398只补历史读证据和可复现性，不重造31清单/编码或主数据。

## 原生读取与历史含义

由原三条已scope核实Item和单位生成targets，沿既有Inventory凭据及Integration环境调用Frappe原生 `frappe.desk.form.load.getdoc`，3次GET均HTTP200、相同Item ID/tenant/clinic/stock_uom、active Item，`__onload.stock_exists`都是整数0。通用采集器只保存这几个最小字段，不保存完整docs/comments/docinfo、价格/库存余额/患者或凭据。不是修改单位、保存Item或库存过账。

新取部署Frappe load.py原字节显示：getdoc先check_permission("read")，再onload、字段读权限；同时调用add_viewed/add_seen。因此它是原生读接口，但可能记录平台查看元数据，不声称完全零数据库写入或临床应用读审计验收。未执行Item.validate/validation/save/Bin更新，不通过直连数据库或ignore_permissions绕过原生读权限。

Item.onload调用stock_ledger_created，后者按item_code且is_cancelled=0检查SLE，整数0只说明当时该原生查询没有未取消条目。旧stock_uom保护函数check_stock_uom_with_bin则不带is_cancelled筛选；所以0不能证明没有取消过的历史，也不能证明无订单预留/批次余额。新版分类明确为NO_UNCANCELLED_SLE_AT_READ_TIME，同时cancelled_or_all_history/open_document_reservations均NOT_CLEARED，库存变更权限false。HTTP拒绝、传输失败、缺标志、字符串/布尔标志、错scope或单位漂移不变成不存在。

## 可重現的来源绑定

新取item.py整文件hash仍与397相同；同时保存版本声明来源ERP **init**.py（声明16.32.0）和Frappe load.py。7个函数/调用片段由统一通用工具按包含首尾行、保留缩进/装饰器/换行的原字节计算rawSHA；不再把AST截出的首行去缩进文本当连续行字节。原397cant_change公布hash保留为历史AST段，不改旧报告，本398给出独立raw连续行绑定。源文件与片段均在私人目录，Git只保存hash/行号，不复制vendored源成为first-party代码。Git SHA与运行镜像/文件来源关系仍未验，版本声明文件绑定不等于发布来源或完整运行态验收。

本次采集/分类3脚本和owner事实记录脚本同目录可定位；原397四个Temp采集脚本也以新目录副本保存并逐rawSHA与原证据相同，没有改原secure refs或重发旧9GET。新通用Node采集器在repo仅环境变量名/配置输入，不硬编码实际商品列表/凭据；受控目标在私人输入中。

## 实物核对答复

三条私有核对单沿393原名称/厂家/规格/包装内容数、原来源行和397计划准备，没有默认勾选。owner对明确的现场核对问题直接答复“三条均与原记录一致”。新事实回执逐三条绑定原393JSON、397计划和当时核对单rawhash，记录为owner报告的实物/包装字段一致。原待核对单和397/393不回写，读取时分类保留，后续事实独立关联。

该答复不等于应用staff资格/权限证明、正式产品建档/临床profile/医师纳入/ERP单位批准/人工唯一映射，也不授权库存事务或修改旧余额。无需再向owner重复询问这三条相同包装字段；实际后继须补取消历史与完整订单/预留、批次/货位/效期/数量价值对账、备份/审批/审计原生事务和失败后核证/回退，再具体授权执行。不要因原生标志0就新增一次直接改stock_uom操作。

## 检查与交付

14个Node mock采集测试、8个Python离线分类/raw切片测试通过，含错scope/ID/单位、重复/缺项、403/解析/传输、字段类型、不保存完整响应、原生0不清取消历史/预留、LF/CRLF及装饰器缩进raw行对齐。实际三条结果/分类和7片段hash及版本源可重放，owner事实/原393/397与7UI原字节核对。严格schema/self/raw/治理/25需求与全scope见verification。私人定位C:/Temp/ACI-0398-private-review.md。

没有apps/services/packages/infra、CI/迁移/依赖/API或数据库结构变更；已签收7UI/globalstyles/server保持，未新增界面或视觉验收，因此不重复旧106测/旧截图。经营事实归ERP、临床归Medplum、知识归Knowledge，原权限/审计/医生确认保持。库存/单位/mapping/profile实际变更、全PG/FHIR/临床E2E、build/push/merge/deploy、W04/31profile/45历史/实际Release保持门禁。
