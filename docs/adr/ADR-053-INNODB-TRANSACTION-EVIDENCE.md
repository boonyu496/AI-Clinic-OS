# ADR-053：原身份 InnoDB 事务快照取证候选

状态：**DRAFT / ACI-0411 R6，待独立复核与 owner 新单次执行许可**。只选择原身份、不扩大权限的事务快照路线；无实际数据库执行。原 ADR-052/已审 R5 软件和两次真实失败原件保留，不追认、不覆盖。

## 上下文与决定

原 R5-R1 已通过软件复核，实际新 run 在 FLUSH TABLES 因原 site 身份缺 RELOAD（1227）失败，未形成可用归档。owner 现在要求停止、不补 RELOAD、不换 root、不降级锁、不重启、不重跑，并仅准备一个新候选。本切片为 W12 的经营证据前置，目的是避免小诊所依据不完整库存/权限证据继续错误操作，不增加临床页面或新的服务。

本候选主动选用新协议 `ACI0411_INNODB_TRANSACTION_SNAPSHOT_V1`，固定原 site 身份的 `mariadb-dump --single-transaction` 路径，明确关闭 table/global lock，使用 `--no-tablespaces`，不添加 master-data、dump-slave、flush-logs、force 或任何补权/替代身份路径。它是事先审定的新事务模式，**绝不是已授权全局锁作业失败后的自动降级**。旧全局锁方案作为历史保留，本候选不提出它的权限授收计划，也不提供运行时路线开关。

## 证明合同与限制

事务读快照只适用于 InnoDB。在 schema 稳定、无并发 DDL 的条件下，原生一致读覆盖该事务看到的数据；这里不产生全实例读锁，不建立 DDL 排除。CREATE/ALTER/DROP/RENAME/TRUNCATE 可能影响一致性或令导出失败。单纯头尾表/schema 相等不能排除中间 ABA；本候选不把这种相等作为 DDL 证明，也不采集或伪造 DDL 审计。

每一归档表都必须严格解析且为 InnoDB，包括 13 合同表之外的出现表；任何非 InnoDB/未知引擎、错误 SQL、缺少 13 表、损坏/超限/非零退出均失败关闭。只验证账号可导出的实际归档；不可见 catalog、权限不足或未导出的对象不会被填成不存在。原身份的 SELECT/SHOW VIEW/TRIGGER 等实际导出能力尚未在本候选上实测；额外权限一律不补，失败仍是正确的停止行为。

计划/context 必须绑定新 `consistency_protocol`，新审批种类与限制确认，不接受旧全局锁协议许可。归档、JOB_COMPLETED 及消费者结果必须携带固定 `proof_boundary`：

- `global_read_lock=false`；`concurrent_ddl_absence_proven=false`；`schema_stability_proven=false`。
- `consistency_precondition=INNODB_ONLY_AND_NO_CONCURRENT_DDL`；精确服务器快照时间和全局历史截面均未证。
- 不证明旧 R4/409 数据库时效；新旧值相等不排除 ABA。

即使 future 原生退出、host 见证、六事件审计、归档与 R4 值对账通过，返回也只代表附上述条件和限制的事务导出证据，不关闭 400 五项、历史读取、整体 ACI-0411 或 GO_LIVE_WITHHELD。需要全局/历史结论时仍须另有适用证据；本候选不自造该证据。

## 实现与复用

新 `infra/operations/aci-0411/r6/` 保存独立版本，避免改写旧协议。冻结启动器、process guard 逐字节复用已审 R5-R1；不返修它们。仅合同/准备器、native 完成语义、严格投影和消费者衔接事务模式。为兼容冻结启动器，新七源提取自 `r6/`，运输包键仍为 `r5/`，run ID 仍遵守历史格式，审批种类和协议/context 则必须为新值。四个 R2 文件保持冻结来源，不改 R2、backend、vendor 或业务代码。

## 权限、安全与数据归属

不增加任何身份权限，不新建特权数据库连接或账户，不调用框架 resolver、通用 SQL/DB/Redis API，不清 cache。原生工具仍是唯一未来可能打开备份连接的进程，实际执行须另批。ERP、Medplum、Knowledge 的事实所有权不变；归档仅为运维私有证据，不形成第二业务台账，不把备份可见性变为业务历史读取资格。临床确认、租户/诊所隔离和审计不变量保持。

## 成本、替代、迁移与回退

本轮没有执行、部署、赋权、数据库迁移、依赖、重启或新常驻服务。未来单次连接上限仍为 30 秒和 128 MiB；事务快照会消耗连接/I/O/undo，可能与 DDL 的元数据锁相互等待，不能保证绝对零阻塞。没有全实例锁意味着不能复用旧全局 DDL 排除结论。扩大原身份或改用管理员身份均不属于本候选，也不在失败时切换。

未来失败仅终止本次 native 进程组并移除临时 option 文件；保留 private 失败原件，不重试、不恢复 SQL、不删除历史归档、不重启服务。旧源/镜像/配置不改；弃用此候选只是不执行它，不需回退业务数据。

## 证据与待验证

依据 MariaDB 官方 [mariadb-dump 文档](https://mariadb.com/docs/server/clients-and-utilities/backup-restore-and-import-clients/mariadb-dump) 的事务表及并发 DDL 限制，并离线检查 10.11 分支固定源码。上游观察不是已安装二进制的重建来源证明；已安装工具 help/版本为旧轮只读原件，不是本轮执行。版本、commit、license 与使用范围见 [来源登记](../../third-party-reference/ACI-0411-R6-MARIADB-SOURCE.md)。本轮只做本地合成/合同验证。真实权限、锁/事务开始的服务端时点、catalog 完整性、引擎全体、DDL 稳定性与实际归档均未获证。
