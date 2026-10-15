# ACI-0405 VR-040501 结论

复核身份 cursor@host。实施身份 codex@host。结论 PASS。不签收 ACI-0405，不合并、不部署。GO_LIVE_WITHHELD。

最终 source 是 `403209804651195cef4ca49b27d37b46b3e1f631`。parent 与 review_base 都是 `5c5855dc9fa901f98204d48dd48cdf8a14d50200`，tree 是 `1d0558e3357e6253468cae66c5deb0b2b67fdfc5`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到该 source 共 38 条路径，raw SHA256 与后置 candidate 绑定全部一致，其中没有 apps、services、packages、infra、`.github`、`.agents/scripts` 或 `.agents/schemas` 路径。其后的 `7b86805a568ad654d90a81aeb86df60762f2bd14` 只增加 candidate、postcommit，并修订交接，不是被审 source。

AP-040401 签收 `674fa849d3bdc2a4b534e192f9a01cb9741dbc54`、VR-040401 和 38 条路径。这 38 条路径的 raw SHA256 与 `674fa849` 上的文件全部一致。VR-040401 结论 SHA256 仍是 `aa7f6cb9fa7a782c4f3c7f86d50e026ead7ba89c5056a6f04dfdcba42e8f879c`。未验证原句与签收记录逐字相同。激活保留句仍是：Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy。7 个已接受界面文件与 review_base 字节相同。

## 已知 Item 查询正控制

私人回执 SHA256 是 `0ca7e447a9ad9a76ea2e184cb8e17c4756807f31d09277477dd82b855cc3c6aa`。回执记录 18 次 GET，全部 HTTP 200。顺序是读取前身份、3 个 Item、配置 Company、配置 Warehouse、3 组精确 Item 的 list 与独立 count，然后读取后身份、3 个 Item、Company、Warehouse。身份不是 Administrator 或 Guest，前后相同。采集器哈希 `1270aea9c760e1fa326eb9e7b81a7f4f2ad811a0496bbbf7343de31bb29b2036` 与回执一致。回执没有凭据或 Authorization。

两个最小快照去掉阶段名后逐字段相同。每侧 3 个 Item 只保留 name、item_code、stock_uom、tenant、clinic、disabled 和匹配到的默认公司。name 与 item_code 相同，disabled 为 0，默认公司与配置公司相同。配置 Warehouse 未禁用、不是组，公司与配置公司相同。3 次 list 与 3 次独立 count 都是 1。过滤键只有 item_code、tenant、clinic，并且与对应快照和范围一致。全历史可见、原子快照和业务写请求数分别为 false、false、0。

`client.get_list` 把过滤、字段和分页交给 `frappe.get_list`，参数里没有 ignore_permissions。`client.get_count` 交给 `reportview.get_count`，再进入 `DatabaseQuery`。`get_permission_query_conditions` 会合并该 DocType 与 `*` 的 hook，并可能执行 Server Script。静态 frappe hooks 的 permission_query_conditions、has_permission 和 override_whitelisted_methods 都不含 Item 或 `*`。erpnext 的所选 override 只有联系表单方法。healthcare hooks 没有所选赋值。这些是部署源码字面量。运行时合并缓存、已加载 hook 和动态脚本没有导出，也没有执行跟踪。精确 item_code 过滤下的 count 为 1，只说明这 3 个已知 Item 在当时的查询条件下各返回一条。

## 源码片段

8 个当前源文件的整文件哈希分别与已接受的 399、400 或 404 绑定相同。私人源码回执的操作名是 `ITEM_QUERY_CONTROL_SELECTED_SOURCE`。提交绑定把采集时点记为 18 次 GET 之前的当前所选源，不是与读取同时的原子快照。Python 3.14.3 重算 9 个函数片段，哈希与 `source-binding.json` 一致：client.get_list、client.get_count、reportview.get_count、DatabaseQuery.execute、build_match_conditions、add_user_permissions、get_permission_query_conditions、get_role_permissions、frappe.get_hooks。4 段静态 hook 赋值的哈希和字面键也一致。供应商源码没有复制进一方代码。

## 独立检查

隔离目录 19 个采集契约测试通过。治理、工单、交接 269 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=38`。需求测试 25 项通过。治理文档、需求账本和两份采集脚本的 Prettier 检查通过。六份 JSON 通过 Ajv：ACI-0405 工单、任务、AgentOutput，ACI-0404 工单，VR-040401，以及需求账本。相关 JSON 自哈希通过。未运行真实库存写入、PostgreSQL、FHIR、临床 E2E、构建、远端 CI、推送、合并或部署。没有新的界面视觉验收。这 18 次 GET 没有重发。

本复核不签收 ACI-0405。工单保持 `AWAITING_VALIDATION`，交 project_owner@ai-clinic-os。这是同一原 Inventory 身份对 3 个已知 Item 的查询正控制，以及前后最小范围字段一致的观察。全历史、父单 scope、运行时缓存、合并 hook、动态脚本、原子快照、全部预留、批次、审批审计事务、回退、具体写权和 clinical/Release 仍未满足。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
