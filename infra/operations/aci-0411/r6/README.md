# ACI-0411 R6：仅 InnoDB 事务快照候选

状态：**候选，未执行，等待独立复核及 owner 另批一次**。本候选只选择“不扩大原身份”的事务快照路线，不包含补授 RELOAD、root 数据库身份、全局锁或失败后切换路线。

## 行为与证明边界

新协议为 `ACI0411_INNODB_TRANSACTION_SNAPSHOT_V1`。固定使用原 site 身份和私有 password-only defaults 文件，固定 `--skip-lock-all-tables --single-transaction --skip-lock-tables --quick --skip-add-locks --skip-disable-keys --no-tablespaces --comments --dump-date`。没有 master-data、dump-slave、flush-logs、任意 SQL/DB API、force 或自动补权。成功退出、见证、归档 CRC/哈希、全归档严格解析和 13 表覆盖都必须满足；归档里任意一张表非 InnoDB、未知引擎/语句、缺表、坏行、权限不足、超时或超体积均失败关闭，保留失败原件，绝不回退全局锁。

R6-R1 后继（[ADR-054](../../../../docs/adr/ADR-054-R6-NON-SNAPSHOT-OBJECTS.md)）只放宽两处：`job_contract.NON_SNAPSHOT_TABLES` 固定的三张 Frappe MyISAM 表（`__global_search`、`tabData Import Log`、`tabError Log`）可以出现，但不进 `table_inventory`，只在 `non_snapshot_objects.tables` 记录引擎、行数、行承诺并标 `in_transaction_snapshot=false`；序列只接受固定形状的 `DROP SEQUENCE IF EXISTS`、`CREATE SEQUENCE … ENGINE=InnoDB` 和每序列恰好一次的 `DO SETVAL`，标 `value_in_transaction_snapshot=false`。合同表或其他任何表非 InnoDB 仍失败。`non_snapshot_objects` 的摘要写入签名 `ARCHIVE_VALIDATED`，消费者重投影必须一致。

它请求的是 InnoDB `REPEATABLE READ` / consistent snapshot，不是全实例读锁。**事务一致性依赖被导出对象为 InnoDB 且导出期间无并发 DDL；本候选不建立“无并发 DDL”或“schema 稳定”的证明。** 即使归档解析和 R4 值对账成功，输出也必须带 `schema_stability_proven=false`、`concurrent_ddl_absence_proven=false`、`global_read_lock=false`、`non_snapshot_tables_consistent=false`、`sequence_values_consistent=false`。不证明全 catalog 可见性、精确服务器快照时间、旧缓存 freshness 或全局历史截面；不自动满足 400、签收 411 或放行历史读取。

现有 site 能否以当前权限完成全归档仍为 **未实测**。本候选只允许使用现有权限尝试；如果实际工具/版本仍要求额外权限，执行必须失败，不申请或授予权限求绿。文档和本地合成测试不能证明实际权限、引擎、体积或 DDL 状态。

## 复用与版本冻结

旧 `r5` 及其两次失败 run、独立报告、AP/VR、R2 和 backend 全部冻结。此目录是新版本；`launch_job.py` 和 `process_guard.py` 与已审 `7d3db230a47ea703e027d40fa9673a416d128348` 的对应文件逐字节相等，不返修启动器，不重建 backend。

为复用原启动器，容器内运输布局、bundle 键和 run 命名仍用历史 `r5/`、`aci0411_r5_<24hex>`，这些名称不代表使用旧全局锁协议。`prepare_job.py` 从新 source 的 `r6/` 提取七个 runtime，四个 R2 文件仍从冻结版本提取。计划必须新增并绑定 `consistency_protocol`；审批种类改为 `ACI0411_R6_INNODB_SNAPSHOT_EXECUTION_APPROVAL`，必须明确限制已知、`permission_expansion_authorized=false`、`global_read_lock_authorized=false`、`no_global_lock_fallback=true`。旧两次许可、旧协议审批或旧 context 均不能用于新协议。

## 后续执行门禁（本轮不执行）

先对新 exact source、闭合 bundle、协议和实际证明边界完成独立软件复核；owner 另批唯一新 run 后，才可准备新的私有 APPROVED 输入和 plan。当前只有 PENDING 模板，没有实际 run、有效许可或可执行私有 plan。

未来准备命令仍为 `python3 -B infra/operations/aci-0411/r6/prepare_job.py`，参数与原准备器一致。必须使用新 source、独立报告、新协议 context 和唯一新 run；不得修改已批准 context 后继续。将本目录中**原版启动器字节**和新 `job_contract.py` 沿原受控路径放入新 host 私有 launch 目录，再按冻结 CLI 调度一次。尚未获准时不得调用这些命令或连接 ERP。

原 30 秒、128 MiB、host-only HMAC、实际进程见证、私有 0700/0600、审计、父死/guard、option 清理和十服务核对保持。原始归档只留运维主机私有目录；不导入/恢复 SQL，不启动业务写、变更服务或新增常驻组件。事务快照仍有 I/O、undo 保留及局部元数据锁成本，不能声称零阻塞或能排除并发 DDL。失败退出本次 native 进程组，无自动重试；原系统无需重启或回滚业务数据。

## 本轮验证

```text
python3 -B infra/operations/aci-0411/r6/test_native_job.py
python3 -B infra/operations/aci-0411/r6/test_transaction_snapshot.py
```

仅本地 Linux 合成数据、标准库子进程和替代 Git 取字节边界；没有 MariaDB、ERP、SSH、Docker 作业或旧 run。原启动器不另行返修或重新审定；独立审查只核复用字节及新协议衔接。原始审批模板永远不能直接执行。

详见 [ADR-053](../../../../docs/adr/ADR-053-INNODB-TRANSACTION-EVIDENCE.md)、[候选证据](../../../../.agents/work-items/evidence/ACI-0411/r6/)。ERP 仍为经营事实真相源，Medplum 为临床事实真相源；本切片不改权限/审计/医生确认、业务 API、迁移、依赖或临床流程。
