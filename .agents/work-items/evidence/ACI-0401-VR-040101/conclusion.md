# ACI-0401 VR-040101 结论

复核身份 cursor@host。实施身份 codex@host。结论 PASS。不签收 ACI-0401，不合并、不部署。GO_LIVE_WITHHELD。

最终 source 是 `932f85b41000d5942aa220801ec499cceba69fc9`。parent 与 review_base 都是 `cf4dca0a89d5799f10260fbb61d57155ac6ba220`，tree 是 `74a26311092742dfe6b7aac0c0baa4a4374cb6db`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到该 source 共 31 条路径，raw SHA256 与证据提交上的 candidate 绑定全部一致，其中没有 apps、services、packages 或 infra 路径。其后的 `773cbca2d8fc0194a0470783516373a20c66fe70` 只增加 candidate、postcommit 和交接修订，不是被审 source。

更早的 blocked 前置快照 `d53d2ad5c589b6a996a6804b9fbe0352c7412d52`，tree `7b422a115a2ff780213caed1b63e6dce4a2b8cae`，保持原记录。本复核把它当作历史前置，不把它改写成权限完成。

AP-040001 签收 `dca313a461b71407b9e770335103db84db59e2ee`、VR-040001 和 40 条路径。范围句是 `NATIVE_METADATA_COMPANY_OBSERVATION_AND_PERMISSION_REFUSAL_LIMITS_ONLY`。这 40 条路径的 raw SHA256 与 `dca313a4` 上的文件全部一致。VR-040001 的未验证原句与签收记录逐字相同，结论文件 SHA256 仍是 `3b34f79cceb24a748521a3c72f98571dd9fc72bc76d46a46669cd30dffeceedd`，JSON 自哈希仍是 `07c4f6c49b4e73914c9f5b6a5dd2acc8cfcf0127831f52542c4e6e2b8d2046a6`。原 VR-039601 的结论字段仍是 FAIL。自 `dca313a4` 至本 source，已接受的界面文件和 server 字节无差异。

## 管理员只读配置

owner 在明确范围后回复“授权你执行”。授权范围是查验现有受控管理凭据，并用已有管理身份做原生只读配置采集。采集器只允许一次登录 POST，其余是 GET。`add`、`update`、`remove`、`reset` 位于权限管理源码读取函数之后，本次请求名单没有调用它们。

私人最终回执 35 次请求：1 次登录 POST 与 34 次 GET，全部 HTTP 200。登录身份是 Administrator。原 Inventory 用户读到显式角色子行 3 条，角色 profile 为 0，角色缓存标明未导出。初轮回执 25 次请求同样全部 200，含 1 次登录 POST 和 24 次 GET，当时还没有 10 次 live 权限配置读取。两轮合计 60 次请求。3 个目标、scope 和库存单位与 399 的可见覆盖回执一致。

相关 User Permission、按该用户和 10 个 DocType 过滤的 DocShare、已启用且限于这 10 个 DocType 的 Permission Query 脚本，以及全部已启用 Server Script，原生计数都是整数 0，`global_absence_proven` 为 false。分类是读取当时的管理员计数。已停用脚本不在该过滤里。旧的 Inventory 身份 403 没有重发，也没有被改写成 0。

10 个 DocType 的 getdoctype 元数据与 `get_permissions` 现场配置，在 role、permlevel、read、select、if_owner、report 六个字段上一致。两次读取是分开的 GET，`atomic_snapshot` 为 false。本次会话是 Administrator，`get_permissions` 因此包含自定义角色，这是管理员视图。`Inventory_complete_visibility_proven` 为 false。3 条已存储角色不是导出的运行时 role cache。`merged_hook_cache_exactness_verified` 为 false。

回执里的 password 与 cookie 字样只出现在字段名中。密码、cookie、api_secret 的值没有落在已绑定回执里。私人目录里另有一份更早的白名单空查找回执，候选数为 0 且认证标志为 false。最终回执的候选数为 1 且认证标志为 true，后者取代前者。本复核没有重新登录，也没有重新执行采集脚本。

正常登录可以写入 session、安全审计或缓存元数据。本项没有写成绝对没有数据库写入，也没有写成临床读审计。业务、账号、权限、库存、映射和临床配置的请求写计数是 0。

## 源码片段

4 个部署源文件和 5 个函数片段按包含首尾行、保留原换行重算，哈希与 `source-binding.json` 一致。`get_roles`、`get_role_permissions`、`build_match_conditions`、`read_doc` 与既有 400 绑定一致。`get_permissions` 片段只覆盖读取函数。最终执行的采集脚本字节与提交的 `admin-native-reader.py` 一致。

## 独立检查

隔离目录 18 个 Python 采集契约测试通过。治理、工单、交接 265 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=31`。需求测试 25 项通过。治理文档和需求账本的 Prettier 检查通过。未运行真实库存写入、PostgreSQL、FHIR、临床 E2E、构建、远端 CI、推送、合并或部署。没有新的界面视觉验收。

本复核不签收 ACI-0401。工单保持 `AWAITING_VALIDATION`，交 project_owner@ai-clinic-os。管理员视图和这些零计数不是全库存许可。有效运行时角色与缓存、动态脚本和合并 hook 缓存的新鲜度、父单公司、一致快照、全历史、全部预留、批次成本、审批审计事务、回退、具体写授权、临床和 Release，都还没有满足。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
