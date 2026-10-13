# ACI-0392 W12既有建档合同执行与单位依据核对

状态：DRAFT / ACTUAL_ITEM_UOM_READBACK_AND_LOCAL_CONTRACT_TESTED / AWAITING_VALIDATION。codex@host实施，不作自己的最终验收。W12整卡仍PARTIAL，GO_LIVE_WITHHELD。

## 已签收范围

AP039101按本轮owner指令接受Cursor VR039101原afb6e38d1eae55c8a3056e1d57dbe7e82fae39cd，actual parent/review_base89aaf98a09badd11df7f6651599764179b906ceb、tree2e2918d9b8662996191f7461f900182241073869，全37路径及390/391原材料、快照与Excelhash现场核对。只接受31产品已有编码的只读核证，原范围外FAIL逐字保留，旧AP/VR/source/hash/tag与selector不改。

## 实际执行与工程边界

沿既有Inventory API凭据GET15个已核Item详情，仅本诊所scope、原code/name/spec/manufacturer/stock_uom/uoms/时间字段保存到本地私人材料，每条HTTP200且响应scope精确CLN-PROD-001/CLN-MAIN-001；不读取批次/库存余额/患者，不POST/PUT/DELETE或改运行服务。15条uoms全部只有盒/瓶/支本单位1:1。没有tablet/capsule/drop/puff/mL/patch/unit的转换行。前391只回读列表未取得此子表，本项补原单位依据，不再要求医生提供编码。

实际手工CLINIC读取回执独立，PROJECT/GLOBAL392仅处理去标识metadata。没有造ten_/cli_别名、放宽scope schema或新增自动Agent业务票据；SSH/ERP trace不是应用临床读审计或服务端跨tenant验收。只读15 Item成功不代表当前运行镜像包含全部已接受功能。运行parser模块定位未找到，不冒称执行云端parser。

本地从同一干净候选读取四个已有domain模块，使用已安装锁定TypeScript/Zod在仓库外转译并运行，不是应用发布构建，不安装依赖。31个原产品四字段经过现有parseDrugCatalogMatrix，31行字段合同通过，erpItemCode不由parser臆填；16条新增草稿保留未确认状态，15条已有商品复用实际code与catalogID建立缺字段映射核对数据。createDrugManualSchema对31个humanConfirmed=false输入全部拒绝；confirmClinicalDrugErpMappingSchema对15个缺dispensingUnit/版本且humanConfirmedUniqueMapping=false的输入全部拒绝。字段合同通过不代表产品身份、说明书或临床适用通过。保留4原字段问题和1非药品标识，不修正原件或用查询清理词创建权威记录。

现有中央Decimal转换器在实际保存的stock_uom/uoms构成的离线adapter形状表上核15个采购1单位→1基础单位通过；15×7个临床单位均返回UNIT_CONVERSION_NOT_ESTABLISHED/MAPPING_MISSING。固定离线评估时间/合同版本仅用于核证，不是正式获批换算依据，不把临床单位缺失当ERP服务不可用，也不拿规格数字推断盒内片数。没有调用真实inventory reader、实时余额、库存扣减或发药。

## 可交给工作人员核对的结果

本地私人“诊所产品与单位核对.html”有16条建档与15条既有商品两表，逐行列原名称/规格/厂家/采购单位/原标识及4异常和1非药品提示；不显示技术编码、不嵌公司/价格或患者。无提交按钮、审批存储或API。仅本地核实实物产品、包装和拆零依据，未复制实际清单到Git。产物/执行脚本以raw hash和secure引用绑定，Cursor私有定位见C:/Temp/ACI-0392-private-review.md。390/391原产物hash不变。

owner补“整包装为主，个别拆零”。后续走整包装为主、拆零例外流程；此答复没有逐项指明拆零产品或比例，不能把全部药品都设置unit或替owner勾唯一映射。已有代码/自动DI编码/手工建档/管理员映射流程保持，正式建档和ACTIVE映射仍要可信实际身份/权限、相应产品确认和append-only审计；技术资料由工程处理。下一项须落到明确产品的包装及拆零依据与既有流程，不重复31清单、registry或总表。

## 验证与剩余门禁

本项只改签收、工单、去标识核证和交接，无业务代码/schema/API/迁移/依赖/CI/infra改动。Medplum临床、ERP经营、Knowledge知识所有权不变，权限/医师确认/审计/stock事务不变。按schema/self/raw/治理/工单/交接/需求25合同/完整增量和私人逐31回比核证；原运行代码未改，不重复旧临床安全suite、PG写入/FHIR/Provider/全构建/远端CI/部署。说明书、用途与医师纳入、W04旧资格/本人会签/同版FHIR以及45历史记录/V1真实退出仍未通过。独立392复核和owner接受是本切片门禁，不能代实际业务/临床或发布门禁。
