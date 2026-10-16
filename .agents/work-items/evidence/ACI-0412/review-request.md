# ACI-0412 独立复核入口

执行者codex@host；正式验证主体cursor@host。补充子代理只读复审不是正式VR，不构成验收。

完整review base：727512eea09cd1c00e9a241caa7cdf6ee43d3e0e。最终source/tree/逐文件hash见本工单外部candidate.json；不得只审最后metadata提交。E:/Clinic-Work/candidates/aci0412-overall-test-version为本次干净候选。

范围：五层恢复两个原API，保留全部199前端/24原录音路径及两个原导出；审scope/医生资格/READ-CONTROL/零分片/STOPPED-UPLOADING/60秒/设备新段占位/NOWAIT/审计原子回滚。复用旧0285骨架但不回退其FAIL范围。新增测试类型配置不放宽断言，统一测试源绑定与7组证据不代替原formal registry。

重点负例：session-only撤回红→绿、run撤回/完成/换患者漂移，上传先到/释放先到/并发，两级scope/actor、审计失败、错HEAD/脏树/缺文件/未知路径/错证据/缺组/skip/非法计数/错误磁盘输出/命令结束后的源漂移。模拟二次快照不等于PG锁。

实际自测与原失败均见checks.json及raw logs。真实PG7套110/0skip；前端/编译/构建等以local-checks.json逐项为准。原full backend setup failure不得改写为全量PASS；补测原失败PG且未删改测试。默认关闭的外部案例不得补填PASS。无临床授权、真实患者、现场采音、部署、push/merge；原Release拒绝和411 pending保持。
