# ACI-0397 VR-039701 结论

复核身份 cursor@host。实施身份 codex@host。结论 PASS。不签收 ACI-0397，不合并、不部署。GO_LIVE_WITHHELD。

最终 source 是 `c5c52c6c23b00984bea7a6d51a49a49d2221344d`。parent 与 review_base 都是 `52d98db88e1724df8d1743fb8766988b1e05862d`，tree 是 `6bba580f0a5578c26a17c37fd832ce09799b1c79`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到该 source 共 42 条路径，raw SHA256 与证据后继 candidate 绑定全部一致，其中没有 apps、services、packages 或 infra 路径。证据后继 `7bf51734c1ab0c125c2e5a013ccf9c609b24f4d1` 的父提交就是该 source，只增加 candidate、postcommit 和交接修订，不是被审 source。

AP-039601 签收 `00f85edeb7eab05c9a556747359633f43d5136a9`、VR-039602 和 132 条路径。范围句是 `SAME_TAB_MAPPING_WRITE_RELOAD_PROTECTION_AND_NO_MARKER_PRE_DISPATCH_RETRY_FRONTEND_ONLY`。这 132 条路径的 raw SHA256 与 `00f85ede` 上的文件全部一致。原 VR-039601 的结论字段仍是 FAIL，自哈希仍是 `8633ff45fd1cce5bcc262486697a0dfb882f32f9c0c33b2e18001bb66a452de2`。签收记录保留范围外 FAIL 原句，并且 `activation_authorized`、`clinical_activation_authorized`、`deployment_authorized`、`merge_authorized` 都是 false。标签 `freeze/aci-0395-unit-basis-ui-accepted-20261014` 仍指向 `8df8383e3c4f4eed90c108fe2ddd2815e147f1d2`。自 `00f85ede` 至本 source，apps、services、packages 无差异。styles.css 的 SHA256 仍是 `a247fc713dd2d4285881e5bb0c4ccdc8d0a20faa5877304c8b144c90e19f30d9`。

## 只读前置与三条 DRAFT 计划

393 最终包装 JSON、私人核对页和 4 条所有者包装事实的 SHA256 与已记录的 ACI-0393 哈希一致。其中非终止小数候选正好 3 条，确认标志和提交标志都是 false。这 3 条的技术码集合与私人 Item 回执的 3 个商品一致，库存单位一致，tenant 与 clinic 同属一个 scope。用该 JSON 和只含历史状态的快照重放 `prepare_plan`，结果与私人 3 份计划逐字段相同。

三份计划都是 `DRAFT_BLOCKED_NO_WRITE`，路线都是 `HISTORY_AND_RESERVATIONS_NOT_CLEARED`。采购因子等于冻结分母，内容因子是 1，原分数是精确的 1/n 且不是有限小数。临床发药单位和单位版本都是空，迁移交易是空数组，`business_writes` 是 0，`migration_authorized` 是 false。计划没有把包装候选或候选单位写成正式产品、临床或 ERP 批准。

私人回执记录 3 次 Item GET 与 3 次最小 SLE GET，状态都是 200，台账返回行数都是 0，历史状态都是 `EMPTY_QUERY_NOT_PROOF_OF_NO_HISTORY`。另有 3 次 Bin GET，状态都是 200，返回行数都是 0，状态都是 `READ_OBSERVATION_NOT_GLOBAL_CLEARANCE`。两次回执的 `writes` 都是 0。空列表没有被写成无历史、无预留或余额为 0。每个 Item 当前只有一行换算且因子为 1；整数候选来自 393 包装草稿，不是这条 ERP 换算行的批准比例。回执没有把本次 GET 写成临床应用审计。本复核没有重新发起这 9 次 GET，也没有登录主机。

部署 `item.py` 的整文件 SHA256 与回执一致。`check_stock_uom_with_bin` 第 1380–1412 行按去掉末尾换行的片段哈希，与公布值一致。结构是先返回、随后两处拒绝，最后一行才是 Bin 单位更新；该更新只被检视，没有执行。`validate_uom` 第 1006 与 1009 行调用该函数。`cant_change` 从第 1071 行开始，但公布的 SHA256 不能由该文件的任何连续行片段复现；所标第 1071–1114 行不含 `stock_uom`。`item.py` 内没有 `16.32.0` 字符串，回执中的 Git SHA 是空。版本声明和镜像仍未绑定。四个采集脚本不在私人证据目录中；已保存的 6 个私人产物哈希与去标识回执一致。

离线工具只接收来源字节、期望哈希、只读快照和 scope。来源哈希不符、范围不符、写入标志、候选不是正好 3 条、Item 集合不符、单位漂移、有限小数冒充循环分数、空历史被标成不存在、以及冒充授权，都会拒绝。它不联网，不保存凭据，也不生成迁移指令。

## 独立检查

隔离目录执行 5 个顶层 unittest，全部通过；其中对抗用例含 24 个子例，没有失败。治理、工单、交接 261 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=42`。需求测试 25 项通过。两份治理文档的 Prettier 检查通过。本项没有重跑 106 个旧前端测试，也没有把旧截图当作新的界面验收。未运行真实库存写入、PostgreSQL、FHIR、临床 E2E、构建、远端 CI、推送、合并或部署。

本复核不签收 ACI-0397。工单保持 `AWAITING_VALIDATION`，交 project_owner@ai-clinic-os。三条计划仍是未获库存写授权的 DRAFT。完整历史、未完结订单预留、产品与实物包装确认、批次数量和金额、审批审计事务、回退，以及新的单位版本和人工映射，都还没有满足。PROJECT 工单不授权修改旧单位或余额，也不授权重造 31 条清单。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
