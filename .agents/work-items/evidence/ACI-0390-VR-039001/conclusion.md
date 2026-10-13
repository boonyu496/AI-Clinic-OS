# ACI-0390 VR-039001 结论

复核身份 cursor@host。实施身份 codex@host。结论只覆盖两份进货单的去标识整理，以及已接受软件字节未改。

最终 source 是 `a0ce155a91f113366c70d05860832726bac5e7f8`，parent `e056fef0d97618755e3c7c22a1268e441c51fc36`，review_base `d78c6d6460cb3799b414d9b5b3cd7d153d96182d`，tree `60e6256112f3bf0da33ce0c74de92a297525e56d`。证据后继 `89aaf98a09badd11df7f6651599764179b906ceb` 不是被审 source。candidate 自哈希与声明一致。相对 review_base 的累计路径是 35，相对 parent 的末次增量是 3，且只改本工单的数据归属声明。35 条 raw 绑定与 Git blob 全部一致。业务、控制代码和 selector 差异为 0。共享工作树的 selector 仍缺失。

AP-038901 签收 `aee3f7109c4bd77cbfc150d673777f4171639441` 和 VR-038901 的 41 条路径。范围是 `FORMAL_SCOPE_METADATA_WIRING_ONLY`。VR 规范哈希仍是 `d9eba7d243715010959324ec8635de9603d3708c2d2e8e04a6820ecfeff25b5e`，原范围外 FAIL 原句保留。`additional_activation_authorized` 为 false。源内没有 AP-0390。

两份原件只读哈希与去标识证据一致，读取后字节未变。表头在第 2 行。产品来源行是 17 加 15，共 32。按原名称、规格、厂家、单位、批准或许可号和国家码完全相同才归并，得到 31 个候选；跨单完全相同的来源行是 1。关键字段缺失时没有跨行合并。同名或同批准号的不同字段组合没有自动合并。4 个候选保留原字段问题：3 个名称前缀符号，1 个控制字符；其中 1 个不是国药准字标识。没有猜测厂家、剂型或批准号。

私人中间数据和本地 Excel 的哈希与 source 去标识引用一致。31 条身份和 31 个 Decimal 采购合计与原行一致。采购来源页保留 64 个生产/效期日期和 32 个出库时间。4 个汇总公式按单元格重算为 31、32、1、4，与缓存值一致，没有错误单元格。两页都有冻结表头和表。渲染预览能看见日期，不是空白。未运行原生 Excel。采购数量不是当前库存。

ACI-0327 的 22 条服务、迁移和测试，以及 ACI-0370 的 1 个生产文件，与原接受提交字节相等。原独立 227 通过 / 13 项 PG 跳过，和实施 240 通过 / 0 跳过，没有重跑，也没有改写。VR-036901 结论仍是 FAIL。ACI-0322 仍是 AWAITING_VALIDATION，没有 owner-final AP。说明书原件、使用依据、医师纳入和 ERP 映射的已核验数都是 0。W12 与 W04 整卡仍是 PARTIAL。

治理、工单、交接 254 项、敏感日志和需求范围通过。需求范围是 requirements=31、changed_paths=35。25 项需求合同通过。本机 Node v22.14.0。没有新的临床、PG、FHIR、ERP、Provider、全量 CI、远端 CI 或构建。

本复核不签收 ACI-0390，不把这份整理当作内容许可、库存或实际 Release。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
