# ACI-0393 VR-039301 结论

复核身份 cursor@host。实施身份 codex@host。结论只覆盖 31 条产品的来源绑定包装候选，以及临床用量、处方发药数量、ERP 库存计量分开的 DRAFT 设计。31 条仍是草稿。正式建档、唯一映射、单位版本和动态拆零系统留在后继门禁。

最终 source 是 `52cde58c171980655c8627b437904730a999576f`。parent 与 review_base 都是 `16ca2eddbb5020bd1bd2ab2f17099f1374b1108a`，tree 是 `fb39af74e97050a5f7f7caf1a66cfd3faf4df73a`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。证据后继 `5653d8f2f122639cc1459cb4ed6203eca9018c9c` 的父提交就是该 source，只增加 candidate、postcommit 和交接修订，不是被审 source。累计 43 条路径与 candidate 绑定清单一致，43 个 raw SHA256 全部一致。业务、schema、迁移、依赖和 selector 差异为 0。四个既有 domain 模块与 review_base 是同一 blob。

AP-039201 签收 `eeebff23567ab331fcd5723a4544459715438506`、parent `964eaafbf1a3a87c3b2f40400715fd8f9dcc0198`、review_base `2ad89c6088b9f2cd27a71f4c6da75fa6e9f2a0ee`、tree `5d309d55cbb85f4802a7a8964d4c346632be69bb`、VR-039201 和 36 条路径。范围是 `ACTUAL_ITEM_UOM_READBACK_AND_EXISTING_CONTRACT_OBSERVATION_ONLY`。激活、临床、部署和合并授权都是 false。VR-039201 规范哈希仍是 `6d887d9a64408b78f31987885bd623b6a09bd4939cd83ca8080de7968755f652`，原范围外 FAIL 原句保留。390 两份进货原件、私人进货 JSON、390/391 工作簿，以及 391 四份快照和 392 三份私人材料的 raw 哈希与 AP-039201 记录一致。

本复核用 source 内的 `extract-package-evidence.py` 对 392 私人合同和单位快照重算。31 行产品与最终私人 JSON 的产品数组一致。状态是明确 10、来源上下文 17、所有者外盒事实 4，未解析 0。固定拆零名单为 false，业务写入为 0，claim 为 DRAFT。身份、原字段问题、来源行、16 条建档草稿和 15 条映射草稿与 392 原值一致。31 条 `humanConfirmed=false`。临床发药单位和单位版本都为空。正式确认和提交授权为 0。16 条新草稿没有复用编码，15 条既有商品保留原编码。原字段问题仍是 4 行。分类仍是 30 条药品标识待核、1 条非药品标识待分类。17 条上下文候选都带明确假设，10 条明确数量没有额外假设。

所有者事实文件只含 P009、P010、P016、P021，每项外盒数量都是 `1`，并绑定 392 合同哈希 `0eb74a718a140cbfbd186dc8da2b38518d1fcbb574e2119de5d99b92f5e1bbd7`。这四行在不使用该事实时的原因都是外层容器数量缺失。补上事实后，外层数量为 1；其中两行是每盒 1 个内容器，另两行保留原规格内含数量再乘这一个外层容器。采购单位为支的行，内容数量保持 1，没有把外盒支数乘进去。剂量强度单位没有被当成盒内数量。单容器容量单独保留，没有变成领用或报损数量。

15 条既有商品的库存比例中，12 条是有限小数且未批准，3 条分母为 6、24、30，去掉 2 和 5 的因子后仍大于 1，精确分数保留，`approved=false`，`postingAuthorized=false`。16 条新草稿没有既有库存单位，比例状态为未评估。中央 `factorToBase` 只接受最多 18 位小数的有限十进制字符串并用 BigInt 相乘，不能精确表示这 3 个循环比例。本次没有改 `stock_uom` 或余额。错 source、未知行、用事实覆盖已有明确数量、外层数量 0，均被拒绝。

18 项离线测试通过，耗时 0.002 秒，Python 3.11。最终 HTML 由原 392 页面加候选列重算后字节一致，31 个草稿标记、两张表的新增表头都在，没有 script、form 或凭据字段。内置浏览器 file URL 未打开，视觉和交互保持 NOT_RUN。初版 31 行仍保留，状态为明确 10、上下文 17、未解析 4，并与最终文件不同。原任务草案保留。

治理、工单、交接 257 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=43`。需求测试 25 项通过。两份治理文档 Prettier 通过。本机 Node v22.14.0。没有新的临床套件、PostgreSQL、FHIR、ERP 写侧、Provider、E2E、远端 CI、构建或部署。

本复核不签收 ACI-0393。PROJECT 工单不授权库存迁移或临床写入。后继复用既有建档、中央单位和带权限的映射；先处理可信 ERP 单位版本，以及这 3 条旧库存的精确基础单位。医生不需要另交固定拆零名单。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
