# ACI-0321 签收后的任务准备 / ACI-0322

状态：PREPARED / READY_FOR_IMPLEMENTATION（仅 W12 来源前置核查子项）；本轮没有实施新业务、导入、发布或生产验证。主软件基线为已签收 b2a90a3e64a1cab1a5c313eb83538f67843163c5；签收 AP-032101 / VR-032101 / freeze/aci-0321-w11-20261008，旧候选/VR/receipt/tag 原件保留。根共享业务未汇聚，必须在干净隔离树从该完整SHA开始；下一轮把共享新增签收登记作为受控治理输入，不将它冒充已审业务内容。

## 1. W11 剩余验证优先路线（完整W11 PARTIAL）

1. 由非实施者在新隔离环境复验实际 PG10：仅使用独立合成库 ACI0320_TEST_DATABASE_URL。运行 corepack pnpm --filter @ai-clinic/integration exec vitest run src/database/clinical-scribe-capture-binding.postgres.test.ts --maxWorkers=2。验证0012/0040/0042/0074/0075、并发CAS、跨scope、事务审计回滚、旧run、rearm、READY投影；必须10 PASS / 0 SKIP，保存日志、迁移/数据库版本与清理回查。原VR未跑PG，本清单不把旧PG结果重新命名为独立证据。
2. W02受控scope后继准备：将ACI-0321 accepted软件绑定至允许的release scope；完整包含W00/W01/W02/W03/W05/W07等既接受必需功能，精确工件/配置/迁移/规则版本与回退。当前接受登记不自动让旧发布门禁接受新字节。
3. 现场/实际运行入口前，核定设备型号/系统/浏览器、当前PC/H5/integration版本与分片实际请求路径，记录非敏感错误码、correlation_id和计数。执行前须有适用环境、同意/角色与真实Provider授权；不得从本次“准备”推断部署或真实患者权限。
4. 实体手机+PC验证：显式同意后START/PAUSE/RESUME/STOP、15秒周期片与尾片、slow conversion/upload的STOP应答、同名/切患者/撤回、断网/后台恢复、零分片阻断。只有当前session/Encounter完整音频可封存；真实ASR/草稿为AI DRAFT，采用和正式医师确认分离，删除/失败重试单独回查。每步PASS/BLOCKED/NOT_RUN，切勿以健康检查代替全链。

## 2. 可领取的下一工单：ACI-0322 / W12 来源前置核查

既定计划W12（KNOW-01/G1-03-A）的依赖W01/AP-031501和W03/AP-031701已按freeze/AP/tag核对，均被该源码基线包含。此工单只准备并执行一个只读来源前置切片，不一次实施审核/发布/导入的多个状态机。

- 输入：docs/06-KNOWLEDGE-ARCHITECTURE.md、08-EVIDENCE-POLICY.md、09-RBAC-PERMISSIONS.md、10-AUDIT-SPEC.md、ADR-038、tools/knowledge-ingestion/README.md与来源注册；原W12/U07历史快照只作定位线索，不当现在的运行态事实。
- 起点：逐文件比对已接受源码、来源许可manifest、产品映射、hash及已有回归；先复现来源类别/空原文hash的可疑边界，确认是当前代码、历史运行漂移还是数据准备不足。无需获得生产访问也能完成本地核查。
- 输出：仅生成有sha/version/licensing/product mapping的来源缺口表、最小可复现回路、下一软件返修的精确路径/合同/验证矩阵及最小来源补齐清单。发现需要正式撤回、内容发布、来源许可或ADR决定时列出具体操作与门禁，不自行代替医师审核或执行生产写入。
- 原有许可allowlist在此精确源码里 licensePack=null、productLinks=[]（本地静态事实）；来源注册包含 VERIFY_ON_CLONE 提示，不是许可凭证。不能把合成夹具、官方药品身份或公开查询视为现行说明书/适应证。
- 准备退出：只读源码/raw核对可重复，来源及输入缺口明确，软件/原件/当前运行状态分开，有精确返修范围才转新受控实施切片。W12完整数据/临床审核/发布义务仍OPEN，准备文档不算IMPLEMENTED。
- 业务动作停止条件：没有可用许可/原件hash/版本/产品映射或审核主体，禁止真实导入与ACTIVE发布；来源冲突先弃答；无患者语料进共享知识；保留原release与追加审计，unknown提交按原auditId回查。需要新ADR时不作为偶然修补改变规则。

## 3. 后续候选与依赖

W04仍缺获准完整现行诊断目录的来源/许可/version/hash；W06等待W04、W08/W09/W10也按各自依赖推进。W13/W16等等待W12完整签收。按本次准备，下一位AI优先完成ACI-0322来源核查，或由独立复核者先补W11 PG10；不并行修改共享业务树。

## 4. 可直接领取提示

请领取ACI-0322/W12来源前置核查子项。先读AGENTS、AI-ONDUTY、最新交接、工单/TaskRequest和此文档；从已接受 b2a90a3e64a1cab1a5c313eb83538f67843163c5 新建干净隔离树，核AP/tag与W01/W03依赖，保留全部接受原件。仅做当前allowed_paths内的只读源码/来源许可/hash/产品映射核查与最小反馈回路准备；不使用真实数据/provider/生产DB，不导入、撤回或发布，不push/merge/deploy/SSH。给出每项现有/缺失/未验证、raw证据、失败回路和下一软件切片允许路径；超出本核查范围先补受控工单，不把准备当W12完成。高风险后继仍须其他AI复核及所有者签收。
