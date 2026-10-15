# ACI-0409 独立复核结论

- 复核身份：cursor@host
- 实施身份：codex@host
- 报告：VR-040901
- 结论：PASS
- 上线：GO_LIVE_WITHHELD
- 历史读取：仍是 BLOCKED_PERMISSION_AND_SNAPSHOT_COMPLETENESS
- 本复核不签收，不合并，不部署，不解除历史读取阻断

被审 source 是 `e0fb001a09423df841f1a9ecc70e5a3115c21328`。parent 与 review_base 都是 `d7540f3191e2ff7b405aee48e2ff50c10264b32e`，tree 是 `bc6a3b529591882787db08b40242dbb6332d054b`。其后的证据提交 `20194450cd3533eff561e16cc18598fb6cc4e646` 只增加 candidate、postcommit 和交接，不是被审 source。隔离目录的 HEAD、parent 与 tree 与上述绑定一致。从 review base 到该 source 共 38 条路径，与后置 candidate 的路径及 raw SHA256 一致，其中 0 条业务、界面、服务或控制代码。`git diff --check` 通过。

AP-040801 签收 `5c6a305377a33d7fae8211a8c913841daf02fc49`、VR-040801 和 38 条路径。这 38 条路径的 raw SHA256 与该提交上的文件全部一致。VR-040801 JSON 文件 SHA256 是 `1e0cf67353fd7b9274620d9dc4caa7a8acffe016c32ab3f0a4cc7762434fd5ea`，Markdown 是 `948d4dc93e7c96f994454a9e19870412bd99e31d7a8e83562a30417909a1782c`，结论是 `999e342b62724e4af6a967cffd8e64c558b8d0ea7fb1a033796ce6385d814bc9`，均与签收链一致。未验证原句与 VR-040801 逐字相同。激活保留句仍是：Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy。408 分类器 `history-readiness.py` 与 review base 字节相同，五项要求仍是 `NOT_SATISFIED`，历史读取保持阻断。7 个已接受界面文件与 review base 字节相同。

28 个已捕获源文件的 raw SHA256 与 source-binding 一致，其中 24 段函数原文按行号重切后的摘要也一致。目录回执覆盖其中 23 个 Python 模块，数据库和框架导入标志都是 false。另外 5 个文件是 Permission Inspector 的传输、schema 和前端。Inspector 是 virtual 且 single 的 DocType，schema 声明的读角色是 System Manager。前端包含 disable_save，并固定调用 debug。控制器 `debug` 带有 whitelist，调用 `has_permission(debug=True)`，只写返回文档的 output。所查 `db_insert` 与 `db_update` 是空实现。能力记录里实际执行的只有 `frappe.handler.run_doc_method`，固定方法 debug、目标 DocType Item、权限类型 read。`get_all_roles`、`get_perm_info`、`get_user_permissions`、`sessions.get` 和 `sessions.clear` 的执行标志都是 false。`get_roles` 原文包含 cache。`Document.run_method` 原文包含 hook。源码捕获时间声明在原生诊断之前，不是原子快照，也不是已加载进程的证明。

私人回执记录 18 次请求，全部 HTTP 200。顺序是 1 次登录 POST，然后读取前身份、3 个 Item、公司、仓库，目标用户最小字段，Inspector 读权限检查，3 次固定虚拟 debug，以及读取后的身份、3 个 Item、公司、仓库。登录后的身份检查要求返回 Administrator，快照里的 actor 因此是 Administrator。被诊断主体是另一名 System User，不是 Guest，并作为 debug 的 user 传入。两个范围快照去掉阶段标记后一致。保留的 Item 行包含 item_code、停用标志 0、租户、诊所和匹配的默认公司；采集器只有在实时名称等于 item_code 时才把完成标志写成 true，保留行本身不再重复名称字段。仓库停用标志是 0，不是分组，公司与配置公司一致。三次诊断的角色数都是 6，三组角色相同，原生 read 都是 true。这 6 个角色等于 401 私人回执里已保存的 3 个显式角色，再加上 All、Guest 和 Desk User。这是与旧保存集合的相容，不是 Has Role 重读，也不是 cache 新鲜度证明。选中的角色行和权限 JSON 可以按采集器规则重新解析，并与回执中的角色和权限字典一致。未选中的全文只保留摘要，`unselected_debug_text_retained` 为 false，不能重放。采集器文件摘要与回执一致。最初引用失败的 stderr 是 126 字节，内容是登录前的 `EXACT_EXISTING_ADMIN_REFERENCE_INVALID`，没有口令或 token。私人 JSON 里的 Authorization 和 password 命中都是字段名或变量名。这次复核没有重发这 18 次请求，也没有执行包装脚本。

这 28 个源的白名单里没有合并 hook 配置或权限脚本缓存的导出函数。`server_script` 只有自动完成和 enabled，`sessions` 的白名单是 clear 和 boot 资源读取。`clear_session`、`sessions.clear`、`reset_roles`、`clear_user_permissions`、`add_user_permissions` 会改变会话或权限，本次没有调用，也不能当作下一步的只读取证。下一步要单独授权一次新的发现：寻找已经加载的合并 hook 与脚本缓存的原生只读导出。这次绑定没有给出该导出，所以不能猜方法名，不能清 cache，不能赋权，也不能直连数据库或 Redis。通用文档事件、通知、webhook 和 server script 的实际配置没有导出，因此不能声称绝对没有数据库或外部副作用。正常登录和读取仍可能留下会话、审计、缓存或日志元数据。

隔离目录检查：5 个采集器测试通过，失败关闭子例在同一测试里有 12 个变更点。治理、工单、交接 273 项、敏感日志、需求合同 requirements=31 changed_paths=38、25 项需求测试和声明范围内的 Prettier 通过。六份源 JSON 的 Ajv 通过。source-binding、观察、verification 和 continuity 的自哈希通过。没有新的 HTTP、SSH、凭据扫描、框架导入、数据库或 Redis 连接，也没有 PostgreSQL、FHIR、临床端到端、构建、远端 CI、合并或部署。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
