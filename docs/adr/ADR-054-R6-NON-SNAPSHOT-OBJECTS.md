# ADR-054：R6 事务快照的非快照对象披露（R6-R1 后继）

状态：**DRAFT / ACI-0411 R6-R1，待其他 AI 独立复核与 owner 另批**。本记录是 [ADR-053](ADR-053-INNODB-TRANSACTION-EVIDENCE.md) 的后继修订；ADR-053 原文、已审 R6 源 `73e6bd02`、复核报告和失败 run `aci0411_r5_31961c58801f634a7be8780b` 原件保留，不追认、不覆盖。

## 上下文

已授权的唯一 R6 run 中，原身份 `mariadb-dump --single-transaction` 退出 0，没有 RELOAD 需求；但 R6 投影把 dump 中的 SEQUENCE 语句判为 `UNSUPPORTED_NATIVE_STATEMENT`，作业按设计失败关闭（`JOB_FAILED`，不改标）。离线清点该私有归档：858 张表中 855 张 InnoDB、3 张 MyISAM（Frappe 原生 `__global_search`、`tabData Import Log`、`tabError Log`），6 个 InnoDB 序列（Frappe 自增 doctype），13 张合同表全部为 InnoDB。ADR-053 的“归档内任何对象必须 InnoDB”规则因此在真实 ERPNext 站点上不可能通过，而这些对象与权限/库存证据无关。

## 决定

- **固定放行三张非事务表**：仅当表名精确属于 `NON_SNAPSHOT_TABLES` 且引擎精确为 MyISAM 时接受；它们不进入 `table_inventory`，而是在 `non_snapshot_objects.tables` 中记录引擎、行数、行承诺并标 `in_transaction_snapshot=false`。合同表与任何其他表非 InnoDB 仍失败关闭；名单与合同表在常量层断言不相交。
- **序列只接受三种固定语句**：`DROP SEQUENCE IF EXISTS`、字段固定的 `CREATE SEQUENCE … ENGINE=InnoDB`、`DO SETVAL(\`x\`, 整数, 0|1)`。SETVAL 须针对此前已建序列且恰好一次；序列不得与表或合同/名单表重名；任何其他形状失败。序列在 `non_snapshot_objects.sequences` 中记录并标 `value_in_transaction_snapshot=false`。
- `proof_boundary` 前提改为 `SNAPSHOT_OBJECTS_INNODB_AND_NO_CONCURRENT_DDL`，并新增 `non_snapshot_tables_consistent=false`、`sequence_values_consistent=false`；`ARCHIVE_VALIDATED` 签名事件新增 `non_snapshot_objects_sha256`，消费者重投影后必须一致。
- 不改导出参数、数据库、身份权限、启动器、process guard 或 R2 冻结源。

## 备选

改用 `--ignore-table` 排除三表：会改变已审 argv 且隐藏对象存在性，拒绝。把 MyISAM 转 InnoDB：属于业务库 DDL/写操作，超出本切片且需另批，拒绝。继续全量拒绝：真实站点永不可通过，等同废弃 R6。

## 数据归属、安全与临床影响

ERP 仍为经营事实真相源；归档仍只在运维主机私有目录，非快照对象只出承诺哈希与行数，不导出业务行。不扩权、不新连接、不清缓存。临床确认、患者匹配、租户隔离与审计不变量不变。三表与序列不参与合同对账，因而它们的事务外状态不会影响库存/权限结论；任何把它们当作快照证据的读取都会被 `in_transaction_snapshot=false` 明示阻断。

## 成本、迁移与回退

无迁移、依赖、服务或部署变化。先前 run 已消费，不得复用；本后继需要独立复核后由 owner 另批一个新 run（或另行决定是否对保留归档离线重投影——该决定不由实施者作出）。弃用本后继即退回 ADR-053，不涉及业务数据回滚。

## 证据

R6-R1 在 WSL 中合成测试 27 项通过；对保留失败归档做了只读离线投影干跑（仅主机临时目录、读后删除、不写审计、不连库），结果为投影通过、合同表齐全、855 快照表、3 非快照表、6 InnoDB 序列。干跑不是作业成功，不改变该 run 的 `JOB_FAILED`。详见 `.agents/work-items/evidence/ACI-0411/r6-r1/`。
