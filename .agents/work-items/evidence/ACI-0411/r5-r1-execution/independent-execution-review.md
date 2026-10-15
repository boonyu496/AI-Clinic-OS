# ACI-0411 R5-R1 本次单次运行最终独立复核

**分层结论：单次许可使用及失败关闭保护边界符合；native 一致性取证实际失败，运行功能验收不通过。整体 ACI-0411 保持 REQUEST_CHANGES / AWAITING_VALIDATION，400 五项、历史 BLOCKED、GO_LIVE_WITHHELD 均不解除。**

复核主体：非本次实施者的独立子代理 `aci0411_r5r1_review`。仅核本次真实运行及结果，不重新审定已通过软件后继，不改写原软件报告；本报告不是 Cursor 正式 VR、owner 签收或生产审批。

## 固定对象

- 被执行软件 source：`7d3db230a47ea703e027d40fa9673a416d128348`。
- 原独立软件报告 raw SHA256：`52c30603c0b344233a8f6609e4a791c13dcf39dfd9734ec783ae8bd528b1c65e`，保持其“仅软件后继”结论。
- 闭合 11 源 bundle SHA256：`d1c517941f4269a198f053a2f964b118fe2f86361971664e6840a9acdc8dc804`。
- 固定 execution context：`5f1c945a4c3328594e3180114b8ca9f73f2bc512cffb39309b9369203b792215`。
- 唯一获准新 run：`aci0411_r5_53eba5f7de9d450fd9b1e98c`。
- 新 plan 原字节 SHA256：`238def19f7c680adcd818d111ef3226457d7d6821d971f44fd171501ceb12eb9`。
- 新私有 owner APPROVED 原件 SHA256：`2a95e4f8666598b377786cb55cf682d8df3b75ebc711d4e97dd642052dd43362`；其 decision_evidence 指向本轮 owner 原话及原字节 hash `261062a2ff5a454df4aff2585befc722aadd89dd1d490fddcf972b5bacde6c55`。
- 被审执行证据 source：`8d54215ee53b8885c4fdc7f61e22aa8cfd2d1f68`；base：`88ee2f4038e3818ab347ee5179e4f767463daeaf`；tree：`a321522a0a3fd3a74ed243b6180007b2b0edac96`，累积 15 个证据/治理路径。

审核者在独立副本 detached 检出执行证据 exact SHA，读取新 owner 原话、TaskRequest、AgentOutput 及全部新增证据；核对固定软件七 runtime 在执行证据提交中未变。共享锁由父代理持有，本代理未改共享/候选代码、锁、交接、工单或正式报告。

## 独立现场结果

按 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md` 既定经营机 SSH 路径，只读检查真实 host 私有 launch/job 原件及容器原件。最后主回读时间为 **2026-10-15 21:38:17 北京时间**（13:38:17 UTC）。没有执行 launcher、native 程序、数据库/Redis API、ERP HTTP、SQL、权限授予、重启、清缓存或新备份；没有将原始 stderr、SQL 或 HMAC key 返回工作站。

1. **许可和字节绑定有效。** 实际 host 两个 launcher/helper 文件逐 hash 等于已审 source；host plan、容器来源包及输入 base64 解码 hash、source/review/run/owner/bundle/context 均一致。私有批准是固定 source/context/run、原 site 身份、30 秒和一次全实例写入/DDL 影响的批准；实际 dispatch 时间早于批准 expiry。原 plan/context 未被修改后继续执行。
2. **只记录了一次新调度和一次启动事件。** 本地 `one-attempt.dispatched.json` 的 attempt=1，host 排他 `one-attempt.started.json`/`one-attempt.result.json` 及审计中唯一 NATIVE_STARTED 相互关联；dispatcher 固定调用一次，无重试循环。旧 run 未被引用为本轮执行对象。本项是本次固定记录和已审调用链的证据，不宣称主机任意历史的全局执行普查。
3. **启动器正常抵达 native，真实 native 权限拒绝。** Stage stderr、launcher stderr 均为 0 字节；launcher 返回 exit 2 和稳定 `FAILED_CLOSED_PRIVATE_EVIDENCE_RETAINED` / history_read_authorized=false。实际 native.stderr 157 字节，SHA256 为 `8064145c5ed2b220bb5ab4092a656783f97cbfdae6ea926f96f5028cfc42de7f`。只在运维主机内分类，确认 Access denied、RELOAD privilege、MariaDB 1227 及 FLUSH TABLES。原始 stderr 未导出。此次不是前轮模板/CLI 缺陷，无本轮证据要求再次返修已审启动器。
4. **四事件审计有效，但作业未完成。** 独立重算 HMAC、previous hash、sequence、protocol/run/scope、epoch 和 monotonic 顺序均通过；事件严格为 JOB_STARTED → CONFIG_BOUND → NATIVE_STARTED → JOB_FAILED。开始事件绑定 manifest/source，配置事件绑定实际来源，native argv/UID1000/exe hash 与固定合同相等，失败代码为 `NATIVE_EXITED_BEFORE_LIVE_ROOT_WITNESS`。固定完成验证器明确拒绝：`JOB_NOT_COMPLETED_OR_AUDIT_EVENT_SET_INVALID`。不能把四事件改写成成功的六事件。
5. **无有效新归档或独立 LIVE 见证。** archive.sql.gz、snapshot.json、reconciliation.json、host-witness-ack.json 均不存在；archive.partial.sql.gz 只有 0 字节。没有 host LIVE_NATIVE_OBSERVED/ack，不把 producer 的 NATIVE_STARTED 提升为独立 host 实时原生进程见证。固定归档/R4 对账函数独立只读重放也按未完成审计拒绝，故新快照值对账为 BLOCKED_NO_NEW_ARCHIVE。
6. **退出和清理成立。** guard 原件 reason=NATIVE_EXITED；独立 UID1000 `/proc` 查找本 run 的固定 defaults-file 参数，匹配 native 剩余为 0；私有 native-client.cnf 已移除。没有对其他 PID 发信号。host 记录的单次调用约 1.369 秒，仅为 launcher 总耗时，不能称全局锁持有时长；本次没有成功获锁或持锁时长证明。
7. **运行态保护成立。** 当前实际十服务的 container ID、image、StartedAt、RestartCount、状态及健康字段与 host before/after 一致，且投影后等于批准 plan 的 expected_services；backend healthy。独立重核已部署 R2 的九源 hash、root ownership、不可写源及只读挂载均保持。容器内闭合 11 源逐 hash 精确，当前两份固定配置原字节 hash 和 native/config implementation hash、数据库身份承诺与本轮 preflight/context 保持。未替换 R2、重建 backend 或改变服务启动事实。
8. **旧 R4 可重放，但不补新归档。** 固定冻结 reader 独立在主机内重放原 R4 manifest/capture/transcript/外部 inventory，得到 2 worker/32 签名回执。实际 32 个远端 request 原件 SHA256 逐一等于先前 R4 独立回读保存的原字节 hash；每份内容也与固定 capture 对应。当前 `/proc` 两 worker 的 PID/starttick 和 gunicorn master 完整 children 集合匹配原 inventory。此结果只保留原请求局部观察，不证明数据库缓存时效、旧409、全局历史截面、400 或新 native cutoff。

R4 manifest SHA256 仍为 `0e58f1d063ed415f23eb655a5ff541f1778c8791dd7fa7aa5471efcbdcc02879`，capture SHA256 仍为 `2f9fe049ad35bd0cd43c439bfa163f71554e7f49e418e9e02aade85066670eab`。

## 检查与原件

- 三份 schema（WorkItem、TaskRequest、AgentOutput）、其自哈希及全部新增 JSON 自哈希独立通过；25 个 repo 引用按原字节 SHA256 核对通过。
- 15 路径全部落在新 TaskRequest allowed_paths；Git source/tree/base 与差异白符检查通过；独立副本最终干净。
- 审核者未重跑 24 项软件测试或全仓 CI，遵照本轮“只复核实际运行，不重审启动器”的范围。原软件测试结果不作为此次 native 通过证据。
- 审核者私有脚本：`C:/Temp/aci0411-r5r1-exec-independent-probe.py`。只读回读原件位于本轮私有 `r5-r1-execution/independent-runtime-review/` 子目录，不属于候选源码。
- 最终主回读摘要 `independent-runtime-readback-stdout.json` raw SHA256：`cd28858ba35be96eef07c9b4a9f4a807bea6f9683fde30b1bc20b0d962d5ec81`。
- 追加 R2 九源及只读挂载核验摘要 `independent-R2-readonly-hashes-stdout.json` raw SHA256：`1927b31f31b3999c2b076de8a2fb72d4b559af9a78d00b91b36fe8aade3398f8`。

## 剩余阻断与处理边界

**CONFIRMED：** 原 site 身份在本轮原生 FLUSH TABLES 路径缺 RELOAD，真实一致性作业未完成。当前没有新完整归档，13 合同表/全部引擎/完整性、新 cutoff、新归档与 R4 值对账均未建立。这里的权限拒绝不等于原业务账号配置错误，也不授权补权。

本次新 run 的一次许可已经耗尽；旧 run 和新 run 都不得重试，不能自动换 run、改 context、加 RELOAD、换 root 数据库身份、降级锁、延长窗口或重启求绿。后续只能由 owner 在另一个受控决策中选择原身份备份权限的最小处理与恢复方案，或另经审查的一致性取证方案；本报告不批准其中任何一项，也不建议在本轮继续执行。

ERP 仍为经营事实真相源，Medplum/临床工作流、医生确认及知识隔离未改。此次 native 连接可能产生正常数据库认证/错误日志，不声称数据库零副作用。全 catalog 可见性、非空 UP 原生展开、旧 R4/409 freshness、历史读取及临床启用都保持未证。执行保护边界符合，不等于 native 功能验收成功；本报告不关闭整体 ACI-0411。
