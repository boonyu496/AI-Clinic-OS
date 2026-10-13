# ACI-0392 VR-039201 结论

复核身份 cursor@host。实施身份 codex@host。结论只覆盖 15 条既有商品的单位回读和 31 条产品的既有建档/映射合同核证。没有新开生产读取，也没有业务写入。

最终 source 是 `eeebff23567ab331fcd5723a4544459715438506`。parent 是 `964eaafbf1a3a87c3b2f40400715fd8f9dcc0198`，review_base 是 `2ad89c6088b9f2cd27a71f4c6da75fa6e9f2a0ee`，tree 是 `5d309d55cbb85f4802a7a8964d4c346632be69bb`。证据后继 `16ca2eddbb5020bd1bd2ab2f17099f1374b1108a` 不是被审 source，只增加 candidate、postcommit 和交接修订。candidate 自哈希与声明一致，且不在 source 内。累计 36 条路径与 Git blob 全部一致。末次提交把误名为 0390 的原工单副本改回 0391 文件名，并在需求账本补上该路径；副本字节仍等于 AP-039101 签收的原 ACI-0391 工单。业务、schema、迁移和依赖差异为 0。被审树上的 selector 与 review_base 是同一 blob，本次差异不包含它。共享工作树的 selector 仍缺失，本复核没有创建它。工单范围是 PROJECT / GLOBAL / GLOBAL。

AP-039101 签收 `afb6e38d1eae55c8a3056e1d57dbe7e82fae39cd`、VR-039101 和 37 条路径。范围是 `ACTUAL_ERP_READBACK_OBSERVATION_ONLY`。VR 规范哈希仍是 `8c7b3b016bfb9d6c215ff22bf232e13093378e64e414fb66b2a02418dcf0f41d`，原范围外 FAIL 原句保留。激活、临床、部署、合并和本地再激活授权都是 false。390 与 391 的原件、私人快照和 Excel 哈希未变。源内没有 AP-0392。ACI-0391 当前工单只增加签收状态、人类门禁和报告引用。

保存的 15 条 Item 单位快照 `complete=true`、`error=null`、`writes=0`，读取脚本只保留 HTTP 成功记录。15 个编码互不相同，并与 391 已核的 15 个既有编码集合相同。每条响应范围与记录的诊所范围一致，没有停用项。15 条单位行都只有盒、瓶或支本单位，换算因子为 1，没有临床发药单位行。名称、规格、厂家和采购单位与原身份四字段一致。快照顶层没有凭据字段，记录的运行 parser 模块数是 0。本复核没有新开生产会话，不把这份手工回执当成新的线上 GET、应用临床审计或服务端跨租户验收。

四个冻结 domain 模块与 review_base 字节相同。本复核用已安装的 TypeScript 6.0.3 和 Zod 4.4.3，在仓库外转译这些原字节后重跑，不是应用构建，也不是云端 parser。31 行原四字段经 `parseDrugCatalogMatrix` 原样通过，parser 没有填写编码。16 条新增草稿没有既有编码。`createDrugManualSchema` 拒绝全部 31 条 `humanConfirmed=false`，失败路径只有人工确认。`confirmClinicalDrugErpMappingSchema` 拒绝全部 15 条不完整映射，失败路径是发药单位、单位版本和唯一确认。内存中补齐这些字段后 schema 可以解析，所以这些字段必须继续留空；这不是逐项确认，也没有提交。

离线单位表只放入实际保存的本单位 1:1。15 条采购数量 1 换成基础数量 1。15 乘 7 个临床单位共 105 次返回 `UNIT_CONVERSION_NOT_ESTABLISHED` / `MAPPING_MISSING`。错编码返回 `ITEM_MISMATCH`，未生效时点返回 `TABLE_NOT_EFFECTIVE`，数量 0 被拒绝。若人为插入一条片剂因子，转换器会算出结果，因此不能从规格猜测临床换算。已核临床换算依据是 0。这不是实时库存读取或发药验收。

原字段问题 4 条和非药品标识 1 条与 391 对账原样保留。私人核对页有两张表，16 行待建档、15 行已有商品，没有技术编码、提交按钮或凭据。所有者“整包装为主，个别拆零”只记录主流程和例外，没有指出哪一条拆零，不能给 31 条填临床单位或唯一映射。

治理、工单、交接 256 项、敏感日志和需求范围通过。需求范围是 requirements=31、changed_paths=36。25 项需求合同通过。本机 Node v22.14.0。没有新的临床、PG、FHIR、Provider、全量 CI、远端 CI 或构建。

本复核不签收 ACI-0392。PROJECT 工单不授权真实库存或临床写入。16 条建档和 15 条映射仍须走既有权限、人工确认和审计。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
