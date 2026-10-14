# ACI-0398 VR-039801 结论

复核身份 cursor@host。实施身份 codex@host。结论 PASS。不签收 ACI-0398，不合并、不部署。GO_LIVE_WITHHELD。

最终 source 是 `6a4b6705d6ad18d79d570b477a1644820c6b7c17`。parent 与 review_base 都是 `7bf51734c1ab0c125c2e5a013ccf9c609b24f4d1`，tree 是 `c084ab7df6d0bd42edc564e4961f4f226740771e`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到该 source 共 44 条路径，raw SHA256 与证据提交上的 candidate 绑定全部一致，其中没有 apps、services、packages 或 infra 路径。其后的 `829799e35c6a3b915af0181326fcee3952a3a09f` 与 `5851524e5224738b39dc7134eca7a0fc0434f4bb` 只增加 candidate、postcommit 和交接修订，不是被审 source。

AP-039701 签收 `c5c52c6c23b00984bea7a6d51a49a49d2221344d`、VR-039701 和 42 条路径。范围句是 `GET_ONLY_INVENTORY_BASIS_PREFLIGHT_AND_OFFLINE_DRAFT_EXACT_UNIT_PLANS_ONLY`。这 42 条路径的 raw SHA256 与 `c5c52c6c` 上的文件全部一致。VR-039701 的未验证原句逐字保留在签收记录中，结论文件 SHA256 仍是 `4ca9ca7d762345a59a91dccd7449d2ecedb257fadc885d03997d3312387a8cfb`。原 VR-039601 的结论字段仍是 FAIL。自 `c5c52c6c` 至本 source，apps、services、packages 无差异。397 的 `source-inspection.json` 仍保留旧的 `cant_change` AST 段哈希 `255022ad87aa934cf7ae51b64478a12dcdb914a9704fe1df8180266b2c9e170d`。

## 原生未取消历史

私人回执是 3 次 `frappe.desk.form.load.getdoc`，状态都是 200，`native_stock_exists` 都是整数 0。商品集合、scope 和库存单位与 397 的 3 个 Item 回执一致。回执只保留状态、单位、scope 和该整数，没有完整文档、评论或凭据。用同一字节重放 `classify_native`，结果与私人分类逐字段相同：三条都是 `NO_UNCANCELLED_SLE_AT_READ_TIME`，取消历史和未完结预留都是 `NOT_CLEARED`，库存变更授权都是 false，总状态是 `DRAFT_NO_INVENTORY_CHANGE_AUTHORIZATION`。

`Item.stock_ledger_created` 的连续行片段含 `is_cancelled` 后接 0，不含对 1 的同样筛选。`check_stock_uom_with_bin` 查询库存台账，片段中没有 `is_cancelled`。因此整数 0 只表示读取当时没有未取消的台账行，不能清除全部历史、已取消历史或订单预留，也不授予库存写权限。`onload` 把 `stock_exists` 接到 `stock_ledger_created`。

`getdoc` 在 `run_onload` 之前检查读权限，并调用 `add_viewed` 与 `add_seen`。正常读取可能记录查看元数据。回执和分类都把这个可能标为 true。本项没有把它写成绝对没有数据库写入，也没有把它写成临床应用审计验收。仓库内采集器只发 GET，并且只留下上述最小字段。本复核没有重新发起这 3 次 GET。

## 源码片段与实物答复

7 个函数片段按包含首尾行、保留缩进、装饰器和原换行的方式重算，行号与 raw SHA256 都与 `source-binding.json` 一致。测试同时覆盖 LF 与 CRLF。`erp-item.py` 的整文件哈希仍是 397 的 `04f92cd3bcf410d4b02dec94045c847348c0ca0324ee3a7fa0bb7d772637d279`。版本声明在 `erp-version.py`，文件含 `__version__` 与 `16.32.0`，其整文件哈希与绑定一致。Git SHA 和运行镜像仍未验证。旧 AST 段问题保留；新的 `cant_change` 连续行哈希可以复现，且没有改写 397 原件。四个旧采集脚本副本的哈希与 397 记录一致。三个新的采集、分类脚本位于私人目录，哈希与去标识回执一致；本复核没有重新执行它们。

所有者原文是“三条均与原记录一致”。私人事实共 3 行，都标为实物字段一致，库存变更授权和正式临床或映射确认都是 false。事实绑定 393 包装来源与 397 计划的原哈希。397 计划文件哈希未变，仍是 `DRAFT` 且 `migration_authorized` 为 false。该答复是来源实物事实，不是正式产品、临床 profile、ERP 单位或人工映射批准。

## 独立检查

隔离目录 8 个 Python 分类测试和 14 个 Node mock 采集测试通过。治理、工单、交接 262 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=44`。需求测试 25 项通过。两份治理文档的 Prettier 检查通过。未运行真实库存写入、PostgreSQL、FHIR、临床 E2E、构建、远端 CI、推送、合并或部署。没有新的界面视觉验收。

本复核不签收 ACI-0398。工单保持 `AWAITING_VALIDATION`，交 project_owner@ai-clinic-os。取消后的全历史、完整订单预留、批次数量和金额、审批审计事务、回退，以及具体库存写授权、临床纳入和 Release，都还没有满足。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
