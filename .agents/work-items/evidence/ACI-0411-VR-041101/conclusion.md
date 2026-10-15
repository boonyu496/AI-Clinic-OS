# ACI-0411 部署前安全复核结论

- 复核身份：cursor@host
- 实施身份：codex@host
- 报告：VR-041101
- 结论：PASS（仅 PREDEPLOYMENT_SECURITY_ONLY）
- 整体 ACI-0411：NOT_COMPLETE
- 上线：GO_LIVE_WITHHELD
- 历史读取：仍是 BLOCKED_PERMISSION_AND_SNAPSHOT_COMPLETENESS
- 400 五项：仍全部 NOT_SATISFIED
- 本复核不签收整个 ACI-0411，不部署，不修改冻结候选，不解除历史读取阻断

被审 source 是 `ec968f7d2e27c0d1ae4aed8fd57e8c20eaa6964c`。parent 与 review_base 都是 `ffe3a85ffa68246420d0f6cded160dcff0dc9776`，tree 是 `5c4a79be3024685967726afada3bbdf2d12e2547`。其后的证据提交 `ddcddb7f16fe030483023304d95363673bacdaff` 只增加 candidate、postcommit 和交接，不是被审 source。从 review base 到该 source 共 49 条路径，与后置 candidate 的路径及 raw SHA256 一致。新增运维代码是 `infra/operations/aci-0411` 的 8 个 Python 文件和 README。0 条业务、界面、API、schema 或迁移路径。`git diff --check` 通过。

AP-041001 签收 `6ad541606678144369984b9a4f3c618a04c95c92`、VR-041001 和 39 条路径。VR-041001 JSON 文件 SHA256 是 `7a2b2fac52cd591624f492c8e8845785815c856d975629f64f4f10cd69219dfc`，Markdown 是 `21c53e0d7fb1577f98aa97d4f1ed14bf82576d7d127bb5aeb42138a5c51083c7`，结论是 `17734338e2fbe1c73b44961cf315991a597fb2d476a88ca1a1f0862bd05fa9d0`，均与签收链一致。未验证原句与 VR-041001 逐字相同。激活保留句仍是：Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy。408 分类器与 review base 字节相同，旧五项回执仍是 `NOT_SATISFIED`。本工单对账文件的 5 项要求也全部是 `NOT_SATISFIED`，`whole_work_item_complete` 是 false。7 个已接受界面文件与 review base 字节相同。部署门禁仍记录独立复核待定、owner 部署决定未记录、运行安装未做、实际 ERP 原件未采集。

服务端 manifest 固定 scope、DocType、方法和缓存前缀。观察器只接受固定 Host、无 query 的 `GET /api/method/frappe.auth.get_logged_user`，并用绑定 run、generation、scope 和 Host 的短时 HMAC。HTTP 头不能改 user、doctype、method 或 cache key。文档事件的 tuple key 按原顺序保留，wildcard 作为独立条目保留。MISS、过期和 placeholder 写成不可用状态；不健康、布局异常和投影变化不能通过离线对账。缓存锁只覆盖该 worker 的驻留样本，对账结果里的原子快照、数据库新鲜度和请求 local 展开都是 false。原生 HTTP 200 必须有对应签名回执、原用户身份、nonce 和时间窗；缺失回执、身份错误、重放、worker 或 generation 或源码摘要变化、投影分歧都会拒绝。磁盘写入失败不增加成功计数。Gunicorn 钩子捕获诊断异常，不把失败写成成功回执，也不用诊断失败取消已经完成的原生读取。回执不记录 cookie，公开对账输出不含密钥和缓存正文。生产代码不导入 Frappe、数据库或 Redis 客户端。

5 个运行适配原源的摘要与私人绑定一致。其中两份 Frappe 源与已接受 410 原字节相同。最终 fixture 的 8 个 Python 摘要与本候选一致。早期 attempt 3 到 5 的摘要与最终 fixture 不同，不作为当前源结果。这次在 WSL 用 Gunicorn 23.0.0 重跑隔离 fixture：2 个 worker、8 次 GET、签名回执与外部进程身份一致，0600、拒绝覆盖、宽权限 manifest 和目录都被拒绝。合成缓存不是 ERP。实际 ERP 设施没有安装、reload 或重启。实际启动参数、同名 hook 组合、不可变挂载和回退副本还没有对照现有配置核过，不能直接覆盖现有配置。

隔离检查：11 个单元测试通过，其中 11 类对账失败以及 MISS、过期和分歧反例都拒绝。治理、工单、交接 275 项、敏感日志、需求合同 requirements=31 changed_paths=49、25 项需求测试和声明范围内的 Prettier 通过。六份源 JSON 的 Ajv 通过。没有新的 ERP HTTP、登录、凭据扫描、框架导入、数据库或 Redis 连接，也没有 PostgreSQL、FHIR、临床端到端、业务构建、合并或部署。

ACI-0411 overall runtime goal remains NOT_COMPLETE; this predeployment security PASS does not authorize installation, history clearance, or final acceptance

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
