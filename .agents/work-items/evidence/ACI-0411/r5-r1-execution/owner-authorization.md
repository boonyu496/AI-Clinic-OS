# ACI-0411 R5-R1 新run单次执行 owner 授权

用户本轮原话：

不重跑旧许可。旧 run aci0411_r5_7bf0b9bdccc38aade773f628 已耗尽，不得重用。

新软件复核已完成，不再复审这版启动器。授权按 r5-r1/pending-new-execution-request.json 新执行一次，run 必须是 aci0411_r5_53eba5f7de9d450fd9b1e98c。

绑定：
- source 7d3db230a47ea703e027d40fa9673a416d128348
- review 52c30603c0b344233a8f6609e4a791c13dcf39dfd9734ec783ae8bd528b1c65e
- bundle d1c517941f4269a198f053a2f964b118fe2f86361971664e6840a9acdc8dc804

执行前先核现场 layout、源、十服务身份和新私有 plan。与既有 context 不一致就失败关闭，不得改 context 后继续跑。

用原站点身份只跑这一次。上限 30 秒、128MiB，允许这次原生备份连接和短暂的全实例写入/DDL 阻塞。原始归档只留运维主机私有目录。失败不提权、不用 root 数据库身份、不降级、不重启、不自动重试。不改 R2，不重建 backend。

跑完后做归档与既有 R4 回执对账，再交最终独立运行复核。这次授权不关闭 ACI-0411、400 五项或历史读取门禁，GO_LIVE_WITHHELD 保持。
