# ACI-0412 统一整体测试版本与录音接线后继

状态：DRAFT / IMPLEMENTED_CANDIDATE，codex@host；W01/W02/W24，owner直接授权。完整base `727512eea09cd1c00e9a241caa7cdf6ee43d3e0e`。新source/tree见本工单外部candidate回执。GO_LIVE_WITHHELD。

本候选复用0396已接受业务、0362录音和411软件，不从共享旧树复制缺文件或重写业务。新增测试版本入口对源/干净状态/全部既有文件、精确后继字节和分组计划绑定；formal registry/selector/旧发布guard原字节保持。旧Release拒绝不是被本测试入口解除。最终正式纳入仍按原接受后继和独立发布流程，不能用测试版本清单代替签收。

## 两个录音API的保全选择

用户记忆有原件支持：ad377a6c版本的VR-036202、AP-036201、测试站1054编译文件核对和owner现场确认保留。真实已验主链为session/capture/heartbeat/chunk/finalize。前端两个导出原字节保留，所有录音UI也原字节保留。

两条路由的历史实现位于ACI-0285-VR-028501/frozen-sources，当前五层已缺失；该快照总体FAIL，不能原样回退。新后继复用已有合同/骨架：GET仅同scope有资格医生查看最小capture DTO并审计；POST仅显式释放同scope医生的STOPPED、UPLOADING、心跳至少60秒且零加密分片的空段。现有UI不自动调用释放。

PostgreSQL在同一事务内按device→run→session取得NOWAIT锁，全tenant/clinic/doctor/Encounter校验；锁冲突409失败关闭，避免和既有session→run保留清理形成等待环。与writeChunk同run锁串行：音频先到则拒绝释放；释放先完成则晚分片409，绝不删除音频。失败标记/设备投影/审计原子提交，只有没有其他活跃run才把BUSY改READY。旧患者中断、暂停、正在录音、撤回、已完成、未知或审计失败均不释放。模拟adapter通过会话再次读取和run快照核验拒绝可观察漂移，仅用于合成测试，不是PG行锁的等价证明。

## 其余接线修复和证明边界

停写对账测试不再导入不存在的clinical-notes/ClinicalEncounter；类型来自真实ClinicalGateway，参数类型与原port一致。新增精确测试类型配置并接入verify，保留全部原拒绝断言，不降低strict或用any掩盖错误。

整体测试七组的版本和NOT_RUN被明确保留，缺实际PG/OIDC/FHIR/ERP、浏览器P0、实体采音或恢复回执不能由默认单测绿替代。现有52复用锚点/937旧登记与0396后继继续来源绑定，没有重做需求总表。

真实PG测试仅使用本任务独立初始化、loopback55412、合成schema的临时PostgreSQL17.10；不连接Clinic或共享DB、不启动Docker或修改服务。SQL范围/并发/审计回滚与模拟HTTP、组件回归分别记载。新增接口恢复需本候选独立复核；历史现场录音确认不自动延伸到新后端。无迁移、API字段变更、依赖树升级、数据归属/医生确认/音频保留政策变化；未部署或真实录音。
