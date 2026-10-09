# ACI-0347 建设阶段路由校正与W11录音到期删除返修

状态：本地软件后继 TESTED / AWAITING_INDEPENDENT_VALIDATION。映射 V1 W11/B1、SCRIBE-01/G1-02-A/B；完整W11保持PARTIAL，未上线。原c931/AP034601及其他接受原件不改。

## 所有者决定

直接指令见 `.agents/work-items/evidence/ACI-0347-owner-development-decision.md`：现在不购买GitHub Pro，付费私有仓库托管保护后期需要再启用。其状态是DEFERRED_BY_OWNER/UNVERIFIED，原三个403仍是历史事实；不是保护已生效或合并/上线批准。取消将付费能力当作整个项目开发前置的路由，继续现有本地与CI检查、独立复核、精确候选签收、冻结和不可变发布控制。该裁决不延期临床审计、医师确认、患者匹配、权限、数据隔离或其他医疗底线。

V1原30需求/8批次/32来源义务不删；完整W04/W12来源与临床门禁仍在，不领取依赖它们的W06/W13等实施。选择具备W01/W02已接受软件前置的W11录音隐私生命周期子项，补现有模拟SQL测试无法证明的真实数据库事务行为。付费托管保护不会阻断此软件切片的开发、测试或独立复核；首次main合并与生产发布的适用策略仍分别确认，不从本决定扩推。

## 复现与最小修复

精确干净父提交e37752f62f6308d6d8b9cdadbbaa653728a489ec上的原实现，在真实PostgreSQL的17项到期删除测试中9通过/8失败/0跳过。活跃采集清理中的device UPDATE使用$1、$2、$5、$6、$7，而提交了7项参数；未引用的$3、$4无法推断SQL类型。实际expireSessionChunks事务失败，应用返回claimed=1/deleted=0/pending=1，音频分片/密文容器仍在，run未终止。单元模拟query不解析SQL，因此此前绿测未覆盖该故障。原失败原件保留，不把它改写成通过。

仅在 `clinical-scribe-capture-repository.ts` 中将该device UPDATE绑定改为连续的5项参数：tenant、clinic、doctor、occurredAt、device ID。原scope谓词、BUSY检查、事务、run终止、删除和audit顺序保持；没有改变TTL/5分钟删除重试租约、FHIR/ERP事实归属、医师资格、同意流程、API/schema、迁移、依赖或原已签收版本。其意义是让既有到期清理真正执行，减少待删除音频和人工处置。

## 实际验证

- 使用WSL Ubuntu-24.04现有PostgreSQL16.15 runtime，新建独立合成集群`aci0347-retention-pg`，只监听127.0.0.1:55447。每个测试使用随机独立schema，执行现有10份完整迁移；没有改写迁移，也没有连接生产数据库。
- 使用真实PostgresSqlDatabase的BEGIN/COMMIT/ROLLBACK、session/capture/audio三个生产仓储与原应用的deleteExpiredSessions入口。临床网关禁止调用，未访问FHIR、ERP、ASR、LLM或实际麦克风。
- 新17项真实PG测试：到期边界、未来录音不动、其他scope不动、tenant/clinic/encounter/doctor错配拒绝、未claim拒绝、活跃清理、密文/原审计保留、重复执行、claim审计失败回滚、run/device/chunk删除审计失败整体回滚、容器删除失败及租约后重试、最终audit失败后的已删字节对账、终态/已切就诊run保留、并发claim不重复、清理后晚到分片拒绝。加原绑定10项，实际27 PASS / 0 FAIL / 0 SKIP。
- 采音领域/应用/路由/数据库合同105项PASS / 0 FAIL / 0 SKIP；Integration typecheck通过。原unit测试保持字节不变，新增回归直接验证真实PG清理结果。治理、格式、lint、精确路径与共享保全详见implementation-tests。

测试触发器仅在本任务随机schema内制造审计/存储故障，使用真实PostgreSQL回滚，不是mock事务。测试结束删除这些明确生成的schema，并停止本任务集群；不操作Clinic服务。完整授权/患者临床流程、手机弱网/后台、实际ASR/草稿、生产密钥与设备/运行版本对账未执行，本次不宣称完整W11/E2E/PRODUCTION-READY。

## 交接与发布义务

其他AI隔离新候选、从e37752f62f6308d6d8b9cdadbbaa653728a489ec累计逐文件复核，重跑17+10真实PG与105采音回归，核原红测、参数绑定、事务与范围；实施者不做最终独立验收。新测试和SQL后继还未被现有accepted-scope registry接受，发布source-only拒绝是预期门禁，不能改旧registry/hash或激活自己未复核后继。通过后所有者签收并按既有接受纳入流程登记B1，保持RELEASE_PENDING。

完整W04/W12与B1其他业务/正式运行证据仍待完成；下一开发沿V1具备软件前置的子项推进，托管保护待后期owner决定重新启用。无远端写入、PR状态变化、main合并、付款、公开仓库或部署；GO_LIVE_WITHHELD。
