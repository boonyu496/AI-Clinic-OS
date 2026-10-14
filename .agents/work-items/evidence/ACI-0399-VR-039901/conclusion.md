# ACI-0399 VR-039901 结论

复核身份 cursor@host。实施身份 codex@host。结论 PASS。不签收 ACI-0399，不合并、不部署。GO_LIVE_WITHHELD。

最终 source 是 `441eecaee25c071a67e24e91c2eb1f2bed0fae05`。parent 与 review_base 都是 `5851524e5224738b39dc7134eca7a0fc0434f4bb`，tree 是 `cd6787c75e65ef9897c67ef7b8a556894bfa74b6`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到该 source 共 39 条路径，raw SHA256 与证据提交上的 candidate 绑定全部一致，其中没有 apps、services、packages 或 infra 路径。其后的 `51c91097f33d9c372251b7cbe241566abdb50e58` 只增加 candidate、postcommit 和交接修订，不是被审 source。

AP-039801 签收 `6a4b6705d6ad18d79d570b477a1644820c6b7c17`、VR-039801 和 44 条路径。范围句是 `NATIVE_ACTIVE_HISTORY_READ_SOURCE_RAW_BINDING_AND_OWNER_PHYSICAL_FIELD_FACTS_ONLY`。这 44 条路径的 raw SHA256 与 `6a4b6705` 上的文件全部一致。VR-039801 的未验证原句与签收记录逐字相同，结论文件 SHA256 仍是 `a3f136780e843f9587e7a58ca5c71044d7b2c9c6255c7476beb5177f15e0fe44`。原 VR-039601 的结论字段仍是 FAIL。自 `6a4b6705` 至本 source，已接受的 7 个界面文件和 server 字节无差异。

## 可见读取

私人最终回执是 45 次 GET，状态都是 200。3 个目标、scope 和库存单位与 398 的原生历史回执一致，并回指 397 的范围回执哈希。7 类查询各有独立 count 和一页 list，共 21 组。每组可见计数都是整数 0，列表都是空，分类都是 `VISIBLE_EMPTY_NOT_GLOBAL_ABSENCE`，清除标志都是 false。总回执的一致快照、完整历史清除和库存变更请求分别是 false、false 和 0。父单关联标成精确 Item 关联，不是父单 tenant 或 company 证明。回执没有凭据、完整 Item 或患者字段。仓库采集器只发 GET，不带 `ignore_permissions`。本复核没有重新发起这 45 次 GET，也没有重新执行私人采集脚本。

中间一次远程执行失败被记成没有可解析观测，不据它断言无历史。首轮未冻结回执由最终绑定回执替代。

count 走 `frappe.client.get_count`，再进入 reportview 的 `DatabaseQuery`。list 走资源 GET。`build_match_conditions` 会套用角色、owner、User Permission、共享和 `permission_query_conditions`；只有显式 `ignore_permissions` 才跳过该检查。两边同为 0 只说明当前凭据可见为空，不能证明权限外没有记录，也不是临床读审计或全库不存在。读取还可能留下缓存或监控元数据，本项没有写成绝对没有数据库写入。

## 源码片段与后继合同

11 个函数片段按包含首尾行、保留缩进和原换行重算，行号与 raw SHA256 都与 `source-binding.json` 一致。Stock Ledger 报表查询是 `docstatus < 2`、`is_cancelled == 0` 和过账时间区间。Reserved Stock 只要公司、创建日期区间和 `docstatus == 1`。`query_report.run` 有 `read_only`，`_run` 检查报表权限后再经 `get_filtered_data` 过滤。这两类报表都没有被调用。Bin 源码另有生产、生产计划和分包预留字段；本次 list 只取四个可见数量字段，空列表不能清除那些预留。Git SHA 和运行镜像仍未验证。

私人五步核证单要求已有权限的经营负责人核权限与组织、取消和未取消的全日期台账、Bin 与订单及生产分包、一致快照，之后才进入批次数量和价值、审计事务与回退。它禁止临时 `ignore_permissions`、新增权限，以及把可能写 Bin 的库存单位校验当作 dry-run。它沿用已有实物答复，不重问包装。这五步本身还没有执行。

## 独立检查

隔离目录 17 个 Node mock 测试通过。治理、工单、交接 263 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=39`。需求测试 25 项通过。治理文档、需求账本和两份采集脚本的 Prettier 检查通过。未运行真实库存写入、PostgreSQL、FHIR、临床 E2E、构建、远端 CI、推送、合并或部署。没有新的界面视觉验收。

本复核不签收 ACI-0399。工单保持 `AWAITING_VALIDATION`，交 project_owner@ai-clinic-os。权限完整性、父单公司、动态 hooks、一致快照、生产分包和其他预留、取消后的全历史、全部订单、批次数量和金额、正式产品与临床或 ERP 映射、审批审计事务、回退和具体写授权，都还没有满足。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
