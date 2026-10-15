# ACI-0410 独立复核结论

- 复核身份：cursor@host
- 实施身份：codex@host
- 报告：VR-041001
- 结论：PASS
- 上线：GO_LIVE_WITHHELD
- 历史读取：仍是 BLOCKED_PERMISSION_AND_SNAPSHOT_COMPLETENESS
- 本复核不签收，不合并，不部署，不解除历史读取阻断

被审 source 是 `6ad541606678144369984b9a4f3c618a04c95c92`。parent 与 review_base 都是 `20194450cd3533eff561e16cc18598fb6cc4e646`，tree 是 `c4e327260008d5715c0e07efd2930d833e3353e3`。其后的证据提交 `ffe3a85ffa68246420d0f6cded160dcff0dc9776` 只增加 candidate、postcommit 和交接，不是被审 source。隔离目录的 HEAD、parent 与 tree 与上述绑定一致。从 review base 到该 source 共 39 条路径，与后置 candidate 的路径及 raw SHA256 一致，其中 0 条业务、界面、服务或控制代码。`git diff --check` 通过。

AP-040901 签收 `e0fb001a09423df841f1a9ecc70e5a3115c21328`、VR-040901 和 38 条路径。这 38 条路径的 raw SHA256 与该提交上的文件全部一致。VR-040901 JSON 文件 SHA256 是 `04e1b616e0a609c4699c7a6efd076795c8842cdfe7ed92d300cfed20562479bd`，Markdown 是 `9eaf209b0d3ea301fc44375c96d93ae43e8c14a919e4e783e3293d597c3a9967`，结论是 `48457d6e46e0340d3bb845053dec8bf848e9398f69e6bdd6a60ec0937cb68c9f`，均与签收链一致。未验证原句与 VR-040901 逐字相同。激活保留句仍是：Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy。408 分类器 `history-readiness.py` 与 review base 字节相同，五项要求仍是 `NOT_SATISFIED`，历史读取保持阻断。7 个已接受界面文件与 review base 字节相同。

私人索引有 1212 个 `apps/frappe/frappe` 下的非测试 Python 文件，全部解析状态为 OK，没有重复路径。运行时 HTTP、框架导入、数据库或 Redis 连接、历史读取授权都是 false，stderr 为 0 字节。索引保留路径、摘要和白名单声明。完整原字节只有 25 份，与 source-binding 的摘要一致。用未改的索引器重放这 25 份后，得到与索引相同的 8 个直接词匹配候选。其余 1187 个文件只有索引，不能做全文重放，也不能据此得出全平台没有其它导出的结论。25 段选定函数原文按行号重切后的摘要一致。采集器文件摘要与索引一致。

8 个候选全部标记为未执行。判定分别是应用屏元数据、安装 route、外发短信、搜索结果、工作流写入、评论写入并清 web cache、应用版本展示，以及工作流方法名。补充路径里的 `get_hooks`、`get_doc_hooks`、`get_server_script_map`、`sessions.get`、`sessions.clear`、`getdoctype` 和自动完成也未执行。`get_hooks` 与 `get_server_script_map` 在所选源里没有 whitelist。两者都使用缓存，并且在装载路径上调用 `set_value`，所以直接调用会在 MISS 时重建缓存，不是对已加载内容的纯观察。`get_doc_hooks` 把 `doc_events` 展开到请求 local。`ClientCache.get_value` 原文包含 miss 和 generator。`sessions.clear` 原文包含 commit。源码字节不是现有 worker 进程里已经加载的 map。

`export-plan.json` 的状态是 `DRAFT_NOT_IMPLEMENTED_NOT_AUTHORIZED_FOR_EXECUTION`。可执行命令和 HTTP 端点都是空，执行授权是 false，五项完整性证明是 false，历史读取保持阻断。它要求维护方提供现有 worker 覆盖、代际、已加载 map 的只观察设施；MISS 保持不可用，不能重建。新增平台扩展需要受控后继、适用 ADR、独立安全复核和部署授权。前后投影相等不能证明中间没有变化或原子性。这次复核没有实现或运行该方案，也没有重发 SSH 或 ERP 请求。

隔离目录检查：4 个索引测试通过。治理、工单、交接 274 项、敏感日志、需求合同 requirements=31 changed_paths=39、25 项需求测试和声明范围内的 Prettier 通过。六份源 JSON 的 Ajv 通过。source-binding、候选判定、export-plan、verification 和 continuity 的自哈希通过。没有新的 ERP HTTP、登录、凭据扫描、框架导入、数据库或 Redis 连接，也没有 PostgreSQL、FHIR、临床端到端、构建、远端 CI、合并或部署。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
