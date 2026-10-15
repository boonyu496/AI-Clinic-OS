# ACI-0411 R6 独立候选复核

**结论：PASS / CANDIDATE ONLY / AWAITING SEPARATE OWNER EXECUTION AUTHORIZATION。** 本次未发现阻断该候选交付的新增软件缺陷。只准交付“原身份 InnoDB 事务快照”这一条可审路线，不构成执行许可、真实数据库取证通过、Cursor 正式 VR 或 owner 最终签收。

复核者：非本候选实施者的独立子代理 `aci0411_r5r1_review`。本轮只审新 R6 合同和衔接；冻结启动器/guard 仅核复用字节，不重新返修或重新审定其原软件结论。

## 固定对象与范围

- Source：`73e6bd020593047c68b201f6ab51008c21f8a3f0`。
- Parent / 累积 review base：`316be53bee6f67efd94e6f58ad19404f3d16f23e`。
- Tree：`aa0726c78ffee50a15c9591501affa72c360639f`。
- 全部差异：27 路径，全部在本轮 TaskRequest allowed_paths 内；无旧 `r5/`、`r2/` 或 backend 修改。
- 独立重算闭合 7 个新 runtime 加 4 个冻结 R2 的运输 bundle SHA256：`96c983f6b23092025302015496d549b81dcdf66346f2eb74ca68c4a79575396a`。
- 在 `C:/Temp/aci0411-r5r1-review-private` 独立副本 detached 检出 exact SHA，源/tree/parent 与干净状态均确认。共享锁由父代理持有，本代理未改共享锁、候选源码、正式工单/报告或交接。

已读本轮 owner 范围原话、新 TaskRequest/AgentOutput、R6 README、ADR053 DRAFT、proof-boundary、来源观察、全部新 runtime/测试，以及治理/文档/需求映射差异；五个适配 runtime 和适配测试逐文件与旧 R5 对照。没有把 DRAFT 或合成测试视为既成平台/现场事实。

## 核心判断

1. **路线单一且不扩权。** 新协议为 `ACI0411_INNODB_TRANSACTION_SNAPSHOT_V1`。固定参数是 `--skip-lock-all-tables --single-transaction --skip-lock-tables --quick --skip-add-locks --skip-disable-keys --no-tablespaces --comments --dump-date`，defaults-file 第一参数及原 site 身份来源保持。没有 master-data、dump-slave、flush-logs、force、直接 SQL/DB API、root 数据库回退、授予 RELOAD 或运行时切换全局锁的分支。新事务模式是本轮事先受控选择，不是旧获准作业失败后的自动降级。
2. **全部出现表检查有效。** `project_archive` 对每一个 CREATE TABLE 都检查真实列定义外的唯一 InnoDB engine，并记录全部出现表，不限于 13 合同表。缺合同表、坏行、未知语句/引擎、非 InnoDB、损坏/超限归档均拒绝；新版本额外拒绝 dump 中 LOCK/UNLOCK/FLUSH 语句。测试涵盖 MyISAM/MEMORY/Aria/TokuDB/UNKNOWN、合同外 MyISAM 表及锁/flush 语句；没有通过过滤不支持表或跳过失败实现成功。
3. **证明边界没有升格。** snapshot、producer 返回、JOB_COMPLETED 和新消费者结果携带固定 proof_boundary；其中 global_read_lock、concurrent_ddl_absence_proven、schema_stability_proven、global_history_snapshot_proven 和精确 server snapshot timestamp 均为 false，前提明确是 INNODB_ONLY_AND_NO_CONCURRENT_DDL。消费者状态包含 SCHEMA_STABILITY_UNPROVEN，cutoff 只定位在作业区间且不声称精确服务器时点。正确 HMAC 的假完成记录若改称全局锁、非事务或 schema 已证，也被消费者按语义拒绝。
4. **DDL 限制真实保留。** 单事务不隔离并发 DDL，只有归档解析或头尾 schema 相同也不能排除中间 ABA。本候选没有建立“无并发 DDL”证据，也没有以参数/合成结果掩盖该条件。官方文档支持这种 InnoDB 和 DDL 限制；候选未声称全实例零阻塞或当前原身份必能完成导出。[MariaDB 官方 mariadb-dump 文档](https://mariadb.com/docs/server/clients-and-utilities/backup-restore-and-import-clients/mariadb-dump#single-transaction)
5. **旧许可不能跨协议复用。** plan 新增 consistency_protocol 并计入 execution_context hash；manifest 同时验证新协议及 context。新批准 kind 为 `ACI0411_R6_INNODB_SNAPSHOT_EXECUTION_APPROVAL`，必须确认事务限制、permission_expansion_authorized=false、global_read_lock_authorized=false、no_global_lock_fallback=true，并继续绑定 source/bundle/review/context/run/原身份/到期时间。缺这些字段、缺协议或旧协议 context、旧 kind、扩权/全局锁授权和 PENDING 模板都不能通过对应门卫。
6. **冻结运输衔接成立。** 两个新目录文件 `launch_job.py`、`process_guard.py` 与已审 `7d3db230a47ea703e027d40fa9673a416d128348` 的对应 R5 字节相同。新 preparer 实际从给定新 source 的 `r6/` 取七源，并放进旧启动器兼容的 `r5/` 运输键；四 R2 仍固定取自 `a964340dee534a3a5cf7301471764f3e0d145065` 并验 hash。历史 run 格式/plan kind 的保留只是运输兼容，不能替代新协议和审批门卫。原 30 秒/128 MiB、host-only HMAC、真实进程见证、私有文件、审计、父死/guard、option 清理及十服务对账未放宽。
7. **候选确未携执行许可。** 仓内只有 decision=PENDING、expires_at=0、连接与限制确认尚未认可的模板；没有本候选的真实 APPROVED、可执行私有 plan 或实际新 run。单元测试中的 SYNTHETIC 许可/plan 和临时目录只是测试夹具，不能用于调度。原两个失败 run 的许可均已耗尽，不得重用。
8. **治理范围精确。** REQ-W12 仅追加本轮 12 个 R6 文件及 ADR053、第三方来源登记，共 14 条精确路径；撤销这些追加后整本 ledger 与 base 相等，既有接受链、要求、状态和 B3 不变。`docs/README.md`、`docs/adr/ADR-INDEX.md` 均为 base 原字节前缀加两行末尾追加。WorkItem 仍 AWAITING_VALIDATION，AgentOutput 仍 DRAFT/NOT_RUNTIME_VERIFIED，没有把候选 scope 当成真实执行审批。

## 独立实际检查

| 检查 | 结果 |
| --- | --- |
| 本机 Linux `r6/test_native_job.py` | 19/19 PASS，1.806s，无 skip |
| 本机 Linux `r6/test_transaction_snapshot.py` | 6/6 PASS，0.070s，无 skip |
| 额外私有仅内存门卫负例 | 8/8 按预期拒绝：缺确认、缺/旧/错误 context 协议、PENDING 模板 |
| 新七 runtime compile、冻结 launcher/guard、旧 r5/r2 字节、bundle | PASS |
| WorkItem/TaskRequest/AgentOutput 三份 schema 与 self hash | PASS；全部新增 JSON self hash 也通过 |
| repo 引用原字节 hash | 18 项 PASS |
| exact scope、ledger 差异、文档前缀、git diff --check | PASS，27 路径 |
| 治理/工单/交接/敏感扫描 | PASS；agents=13、schemas=5、handoffs=275 |
| exact-base 需求检查 | PASS，requirements=31、changed_paths=27 |
| 新增/适用路径 Prettier | PASS，排除两份仅追加且保留旧格式问题的索引 |

测试命令是在独立 exact 副本内通过 `wsl -d Ubuntu-24.04 -u root -- python3 -B .../r6/test_native_job.py` 和同目录 `test_transaction_snapshot.py` 运行。测试只用本机 Linux 合成数据、标准库子进程及替代 Git 取字节边界；新测试确调用实际 preparer，检验七次 r6 取字节和四次冻结 R2 取字节、完整 bundle 与协议/context。没有执行 MariaDB/native dump、Docker、SSH、ERP HTTP、数据库/Redis 或现场读取。

私有额外静态脚本为 `C:/Temp/aci0411-r6-independent-static.py`，结果为 `C:/Temp/aci0411-r6-independent-static-results.json`。最初 Windows 直接导入 Linux 测试类遇到 os.geteuid 平台限制，随后只抽取原测试的纯合成 fixture 函数做静态负例；25 项 Linux 测试没有做平台替代，候选代码未改。

没有重跑全仓应用 typecheck/build/E2E 或全仓 formatter：本次为独立运维候选，无应用/依赖/API/迁移变更；源代码编译及本切片全部回归已运行。两份追加索引及其他已知旧格式问题不据此记成全仓 PASS。

## 来源与剩余门禁

审核者实际读取官方 MariaDB 文档，并核本机保留的固定上游 `client/mysqldump.c`：commit `1716bf8fc941cf95aa2c7653bd8fcdfb305f7697`，原字节 SHA256 `7cbb348656bda083973f8c6f50bf4061a58defa96ed583792829cfe8797abe62`，GPL version 2 文件头与登记一致。固定源码的选项分支/transaction start 观察只帮助评估候选语义；它不是已安装 10.11.18 二进制可重建 provenance，也不是原 site 当前权限、真实引擎、归档格式/体积/时长或成功事务开始证明。没有把上游实现复制进新第一方 runtime。

**实际原身份能否完整导出仍未实测。** 不可见 catalog、非 InnoDB/视图等实际格式兼容性、DDL 稳定性、真实见证/归档/13 表/新 cutoff 及新快照和 R4 值对账均仍未证。其未知不被本次 25 个合成测试消除；未来若权限不足、遇不支持数据或格式，仍应失败关闭，不能补权、换身份、过滤、放宽解析或切回全局锁求绿。

后置待审 metadata `r6/prospective-execution-binding.json` 不属于上述 27 路径固定源码。审核者另从已保存旧 plan 原字节 hash `238def19f7c680adcd818d111ef3226457d7d6821d971f44fd171501ceb12eb9`，仅在内存增加 consistency_protocol，独立按 R6 execution_context 重算得到 `da41f306c2966a57f9b59a259d7861436dc99e686a6657ab89fb7797ebdc3597`，与该 metadata 一致。其含义仅是历史值向新协议投影；不是当前现场复验、owner 批准或真实新 plan。该文件明确 PENDING_NOT_AUTHORIZED、run NOT_ALLOCATED 和实际执行不允许，本报告不将投影升级为当前已验证 context。

下一步仅可向 owner 交付本候选及独立报告，等待另行明确的新单次执行许可；本报告不分配 run、不生成真实批准或 plan、不批准部署或启动作业。旧源/运行证据/APVR/R2/backend 保持，ERP/Medplum/Knowledge 事实归属与临床确认、租户权限、审计不变。ACI-0411 REQUEST_CHANGES、400 五项、历史 BLOCKED 和 GO_LIVE_WITHHELD 继续保持。
