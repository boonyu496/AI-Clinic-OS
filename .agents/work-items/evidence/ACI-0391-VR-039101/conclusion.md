# ACI-0391 VR-039101 结论

复核身份 cursor@host。实施身份 codex@host。结论只覆盖 31 条产品与既有 ERP 编码的只读核证。没有新开生产读取，也没有业务写入。

最终 source 是 `afb6e38d1eae55c8a3056e1d57dbe7e82fae39cd`。parent 与 review_base 都是 `89aaf98a09badd11df7f6651599764179b906ceb`，tree 是 `2e2918d9b8662996191f7461f900182241073869`。证据后继 `2ad89c6088b9f2cd27a71f4c6da75fa6e9f2a0ee` 不是被审 source。candidate 自哈希与声明一致。累计 37 条路径与 Git blob 全部一致。业务、控制代码、schema 和 selector 差异为 0。共享工作树的 selector 仍缺失。工单范围是 PROJECT / GLOBAL / GLOBAL。

AP-039001 签收 `a0ce155a91f113366c70d05860832726bac5e7f8` 和 VR-039001 的 35 条路径。范围是 `ACTUAL_PROCUREMENT_PRODUCT_INTAKE_ONLY`。VR 规范哈希仍是 `bbba5e8f6f6109380d2161fc970d214dba427b5d8fd3d3619359301c5e9891d9`，原范围外 FAIL 原句保留。激活、临床和本地再激活授权都是 false。两份进货原件、390 私人 JSON 和原 Excel 哈希未变。源内没有 AP-0391。

保存的 ERP 快照是 scoped GET，HTTP 200，15 条 Item，全部落在记录的诊所范围内，`writes=0`，limit 1000 未满。目录与映射快照是 `BEGIN READ ONLY`，目录 16 行，范围内映射 1 行，`writes=0`。快照顶层没有凭据字段。本复核没有新开生产会话，也不把这份手工回执当成应用临床审计、医生资格或服务端跨租户测试。

按原名称、规格、厂家和单位精确比对，15 个产品同时唯一对应一条未停用 ERP Item 和一条 ACTIVE 目录行，两边编码相等，且 15 个编码互不相同。这 15 个编码与现有 `LocalDrugCatalogWriter.createDrug` 的 scoped `DI-` SHA256 前 24 位规则一致。没有改写编码，也没有新增提交。16 个产品本次未找到，草稿 `humanConfirmed=false`，没有填写编码，也没有 API 调用。范围内那 1 条既有映射不属于这 31 条，所以 31 条 ACTIVE 临床发药绑定是 0。

四个本地变体把精确匹配从 15 降到 14：跨范围、重复 Item、错误编码、厂家字段漂移。它们只拒绝快照上的精确匹配，不是服务端跨租户验收。

新 Excel 的 3 个汇总公式按单元格重算为 15、16、0，与缓存值一致，没有错误单元格。两页都有冻结表头和表。渲染能看见 15 与 16 的汇总，以及资料页仍是待核验。未运行原生 Excel。

三份公开原件抓取记录都是 `URLError` / `SOURCE_FETCH_UNAVAILABLE`，没有正文进入 Git。一条搜索摘要被标成 `SEARCH_SUMMARY_ONLY_NOT_FULL_DOCUMENT`，采购规格同版未核验，正文未审。文档记述了一次 SSL 主机名校验诊断，并写明没有关闭 TLS。保存的抓取文件里没有这次 SSL 回执，本复核没有重发该请求。说明书、使用依据和医师纳入的已核验数都是 0。

治理、工单、交接 255 项、敏感日志和需求范围通过。需求范围是 requirements=31、changed_paths=37。25 项需求合同通过。本机 Node v22.14.0。没有新的临床、PG、FHIR、Provider、全量 CI、远端 CI 或构建。

本复核不签收 ACI-0391。PROJECT 工单不授权真实库存或临床写入。16 条建档和 31 条临床映射仍须走既有权限、人工确认和审计。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
