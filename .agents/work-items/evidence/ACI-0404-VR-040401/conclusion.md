# ACI-0404 VR-040401 结论

复核身份 cursor@host。实施身份 codex@host。结论 PASS。不签收 ACI-0404，不合并、不部署。GO_LIVE_WITHHELD。

最终 source 是 `674fa849d3bdc2a4b534e192f9a01cb9741dbc54`。parent 与 review_base 都是 `c4c31c4f970e50ff29742cc87de88929133aca62`，tree 是 `f705dacf6df6a20c51dcd14ff43ce2ca2b80ec7a`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到该 source 共 38 条路径，raw SHA256 与后置 candidate 绑定全部一致，其中没有 apps、services、packages、infra、`.github`、`.agents/scripts` 或 `.agents/schemas` 路径。其后的 `5c5855dc9fa901f98204d48dd48cdf8a14d50200` 只增加 candidate、postcommit，并修订交接，不是被审 source。

AP-040301 签收 `7446f9f64182217a015a9e1710db357fe9dca27c`、VR-040301 和 38 条路径。这 38 条路径的 raw SHA256 与 `7446f9f6` 上的文件全部一致。VR-040301 JSON 的文件 SHA256 仍是 `efe26dc4920eaf787115a336263f04afdab6ccbed2e50e7beb0cc87c29cc2e65`，与签收链一致。未验证原句与签收记录逐字相同。激活保留句仍是：Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy。该报告文件在本 source 中首次入库，`7446f9f6` 与 `c4c31c4f` 中没有这份路径；入库字节与上述签收哈希一致。7 个已接受界面文件与 review_base 字节相同。

## 原 Inventory 的通用 read/select

私人回执 SHA256 是 `3ffd9ad11753a16acc991f23abde45fe4d3db9ef03a1347fb2fac96f40381bcf`。回执记录 32 次 GET，全部 HTTP 200，顺序为读取前身份 1 次、3 个 Item、配置 Company、配置 Warehouse、10 个 DocType 的 read 与 select、读取后同样的 3 个 Item、Company、Warehouse，以及读取后身份 1 次。身份不是 Administrator 或 Guest。采集器文件哈希 `ef7f31850a5e9d32116e29ac31e6f765fcb9690380183759d5011dc7684134d2` 与回执中的采集器哈希一致。回执没有凭据、Authorization 或完整单据字段。

九类 read 与 select 都是 true：Item、Stock Ledger Entry、Bin、Stock Reservation Entry、Sales Order、Purchase Order、Material Request、Company、Warehouse。Server Script 的 read 与 select 都是 false，两次状态都是 HTTP 200，没有错误字段。`frappe.client.has_permission` 把布尔值放进 HTTP 200 响应，默认不抛出 PermissionError。采集器只在响应体里的 `has_permission` 为布尔值时记录 true 或 false；非 200 记为拒绝，不记成 false。因此这次 false 是原生布尔拒绝观察。

空字符串 docname 在 `permissions.has_permission` 中为假值，进入非记录分支，读取角色元数据；至少一条共享记录时，共享回退可以返回 true。singleton 元数据另有分支。`get_role_permissions` 在仅有 if_owner 授权时，仍可把 DocType 级 read/select 记为 1，并注明后续再按 owner 过滤。ptype 为 select 且当前判定不成立时，会递归调用 read。通用 true 可以来自 owner 条件或共享，回执同时把全记录可见、query filter、角色缓存导出、历史父单公司和原子快照标为 false。业务、库存和权限写请求数是 0。原生读取仍可能留下缓存或日志元数据。

回执把读取前后的身份、三件 scope/单位/默认公司，以及配置公司与货位关联标为一致。这些字段值按范围没有留在回执里，本复核没有重发 32 次 GET，也没有第二次比对原始字符串。采集器源码和 17 个契约测试把身份漂移、跨 scope、默认公司缺失、公司或货位漂移、货位禁用或分组记为未完成。

## 源码片段

4 个当前源文件的整文件哈希与已接受 403 绑定相同。私人源码回执的操作名是 `GENERAL_READ_SELECT_SOURCE_AFTER_NATIVE_READ`。这是 32 次 GET 之后的当前样本加上旧 403 baseline，没有另一份 404 读取前源码，也没有原子代码快照。Python 3.14.3 按包含首尾行、保留原换行重算，5 个函数片段与 `source-binding.json` 一致：client.has_permission、permissions.has_permission、get_role_permissions、get_roles、frappe.has_permission。403 已绑定的 10 个函数片段和 1 段 import 用同一批字节仍可复现。`get_role_permissions` 会读写进程内 role_permissions 缓存，RPC 响应不导出缓存或合并 hook 的值。供应商源码没有复制进一方代码。

## 独立检查

隔离目录 17 个采集契约测试通过。治理、工单、交接 268 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=38`。需求测试 25 项通过。治理文档、需求账本和两份采集脚本的 Prettier 检查通过。六份 JSON 通过 Ajv：ACI-0404 工单、任务、AgentOutput，ACI-0403 工单，VR-040301，以及需求账本。相关 JSON 自哈希通过。未运行真实库存写入、PostgreSQL、FHIR、临床 E2E、构建、远端 CI、推送、合并或部署。没有新的界面视觉验收。这 32 次 GET 没有重发。

本复核不签收 ACI-0404。工单保持 `AWAITING_VALIDATION`，交 project_owner@ai-clinic-os。这是同一原 Inventory 身份对十个 DocType 的通用 read/select，以及当前配置公司/货位关联的观察。query filtering、父单 scope、实际缓存与合并 hook 的新鲜度、一致快照、全历史、全部预留、批次数量价值、审批审计事务、回退、具体写权和 clinical/Release 仍未满足。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
