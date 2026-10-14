# ACI-0403 VR-040301 结论

复核身份 cursor@host。实施身份 codex@host。结论 PASS。不签收 ACI-0403，不合并、不部署。GO_LIVE_WITHHELD。

最终 source 是 `7446f9f64182217a015a9e1710db357fe9dca27c`。parent 与 review_base 都是 `b781882a6e62240d8b028de13ddf5075898209e8`，tree 是 `e4acf5cec6080a04d6dcfa5ab692deacfe2665c8`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到该 source 共 38 条路径，raw SHA256 与证据提交上的 candidate 绑定全部一致，其中没有 apps、services、packages 或 infra 路径。其后的 `c4c31c4f970e50ff29742cc87de88929133aca62` 只增加 candidate、postcommit 和交接修订，不是被审 source。

AP-040201 签收 `bf171196d2668f573ac0e6c7b8ad6bd07416e9b1`、VR-040201 和 32 条路径。范围句是 `CURRENT_SELECTED_RUNTIME_SOURCE_AND_DECLARED_APP_VERSIONS_ONLY_NOT_COMPLETE_GIT_BUILD_CACHE_REGISTRY_OR_INVENTORY`。这 32 条路径的 raw SHA256 与 `bf171196` 上的文件全部一致。VR-040201 的未验证原句与签收记录逐字相同，结论文件 SHA256 仍是 `131278345fc224b222731a621184bfbdc18318257829276dd22f7bcf8de6ef3f`，JSON 自哈希仍是 `c0f1b1c2b67225b65183d473fbda4734f9699f6778b8e398781cb90378f0e76a`。原 VR-039601 的结论字段仍是 FAIL。自 `bf171196` 至本 source，apps、services、packages 与 infra 无差异。

## 原 Inventory 的三件读取判定

私人回执是 14 次 GET，全部 HTTP 200：读取前身份 1 次、3 个 Item 各 1 次、3 次 `get_doc_permissions`、3 次 `has_permission(read)`、读取后 3 个 Item 各 1 次、读取后身份 1 次。身份、scope 和库存单位在这些读取中保持一致，并与 399 的同一组 3 个目标一致。没有使用 Administrator 登录，也没有重发历史空列表或脚本 403。

3 个权限字典的 read 都是 true。3 次 `has_permission(read)` 都是 true。两组 read 谓词 3/3 一致。3 个权限字典的 select 原始值都是 0。采集器没有调用 select RPC。`permissions.has_permission` 在权限未成立且类型为 select 时，会改用 read 再判断。因此字典 select 为 0 不是选择访问拒绝。两个 read 谓词若在以后的读取中不一致，合同把该结果记成未完成，不自动定性为平台故障。本次回执没有出现这种不一致。

`get_doc_permissions` 返回的是角色权限字典，并经过 owner、用户权限和控制器检查。它不导出 role cache，也不证明合并 hook 缓存或查询过滤。`get_lazy_doc` 的默认 `check_permission` 是空，这次 RPC 没有走 broad `getdoc` 或 `getdocinfo`。`Inventory_complete_visibility_proven`、`atomic_snapshot` 和角色缓存导出都是 false。业务、库存和权限写请求数是 0。回执没有保存凭据、完整 Item 或其他写权限字段。原生读取仍可能留下缓存或日志元数据。本项没有写成绝对没有数据库写入，也没有写成临床读审计。

## 源码片段

4 个部署源文件在请求前后的整文件哈希相同。10 个函数片段和 1 段 import 按包含首尾行、保留原换行重算，哈希与 `source-binding.json` 一致。`permissions.py` 与 `__init__.py` 的整文件哈希和既有 402 绑定一致。`get_roles` 与 `get_role_permissions` 的片段哈希和既有 400 绑定一致。供应商源码没有复制进一方代码。

## 独立检查

隔离目录 16 个采集契约测试通过。治理、工单、交接 267 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=38`。需求测试 25 项通过。治理文档和需求账本的 Prettier 检查通过。未运行真实库存写入、PostgreSQL、FHIR、临床 E2E、构建、远端 CI、推送、合并或部署。没有新的界面视觉验收。这些 14 次 GET 没有重发。

本复核不签收 ACI-0403。工单保持 `AWAITING_VALIDATION`，交 project_owner@ai-clinic-os。这只是同一组 3 个 Item 的原生 read 判定。有效运行时角色与缓存、动态脚本和合并 hook 缓存、查询过滤、父单公司、一致快照、全历史、全部预留、批次成本、审批审计事务、回退、具体写授权、临床和 Release，都还没有满足。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
