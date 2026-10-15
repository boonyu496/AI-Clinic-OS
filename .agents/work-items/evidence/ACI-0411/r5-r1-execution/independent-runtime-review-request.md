# ACI-0411 R5-R1 本次单次运行最终独立复核请求

仅复核这次实际运行，不重审或返修启动器：执行source 7d3db230a47ea703e027d40fa9673a416d128348、review 52c30603c0b344233a8f6609e4a791c13dcf39dfd9734ec783ae8bd528b1c65e、bundle d1c517941f4269a198f053a2f964b118fe2f86361971664e6840a9acdc8dc804、context 5f1c945a4c3328594e3180114b8ca9f73f2bc512cffb39309b9369203b792215、唯一run aci0411_r5_53eba5f7de9d450fd9b1e98c。旧run/新run均不可重用，不调用launcher/native/备份/ERPHTTP/DBRedis，不提权/清cache/重启，不改source/R2/backend或既有APVR。

本次launcher一次、native启动事件一次；本地及host排他标记保留。现场preflight通过后，原site native在FLUSH TABLES阶段报Access denied/RELOAD privilege/1227，四事件审计签名链有效但未完成，host LIVE witness未取得；无完整归档，partial为0字节。launcher总耗时1.369秒不是持锁时长；不证明成功获锁。独立核真实私有原件、plan/source/bundle/owner/context、stage stderr空、进程退出、option移除、服务未变、原32 R4回执和归档对账阻断，识别证据限制。

私有本机输入/执行脚本/回读：C:/Temp/aci0411_r5r1exec_common.py 对应 P；实际host paths为 /var/lib/clinic-os/aci0411/r5-launch-aci0411_r5_53eba5f7de9d450fd9b1e98c 和 /var/lib/clinic-os/aci0411/r5-aci0411_r5_53eba5f7de9d450fd9b1e98c，容器 /tmp/aci0411-r5-job-aci0411_r5_53eba5f7de9d450fd9b1e98c。原始SQL、stderr、秘密或HMAC key不得导出。允许沿已审SSH路径只读检查，按docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md；不要将raw stderr贴工作站，输出仅静态分类/哈希。native配置/host helper权限本次原件先核，不运行新软件测试。

报告区分：执行保护边界是否遵循；native取证实际失败；软件审定结论原封不动。整个411/400五项/历史BLOCKED/GO_LIVE_WITHHELD不放行，不冒签Cursor正式VR或owner。
