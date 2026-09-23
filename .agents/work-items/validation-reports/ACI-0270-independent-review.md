# ACI-0270 T-05 独立复核报告

- 报告编号：`VR-027004`
- 工单：`ACI-0270`
- 风险：`HIGH`
- 实施主体：`antigravity@host`
- 独立复核主体：`cursor@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-23 19:20–19:25 +08:00
- Candidate Commit：`66678cf00571c38f24e57747efa0dba766fda001`
- Parent Commit：`f09fb406a13b814513dc918b89297b8e23ab5eff`
- 复核工作树：`C:\Temp\clinic-aci0270-review-66678cf`，detached；`git diff --check` 无输出
- 被审脚本 SHA-256：`72b3cd11a8460336b9dfe756c9033645c4dd70f8e1ccb8d5b1e4c0bd7034d93f`
- 被审 Compose SHA-256：`0f103ba128ba69f7830ff7a1d8d83d06a06c93d98b18ed65cbc87a294c034508`（相对上一候选未改）

## 裁决

**`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

`VR-027003` 点名的那条 PostgreSQL 语句现在会被事件触发器拦住，MariaDB `root` 也不能再直接建表或关掉 `read_only`。argv 探测器和导入守卫也已按要求补上。

不能签发 `PASS`。恢复用的 PostgreSQL 超级用户仍然能写。事件触发器只拦截普通会话里的 DDL；超级用户可以关掉它，也可以在只读默认值关闭后直接 `INSERT`。

## 阻断项

### P0-1：PostgreSQL 恢复管理员仍可写入

锁定 SQL 在 `run-t05-production-backup-restore-drill.mjs` 第 442–454 行和第 479–491 行。它把 `default_transaction_read_only` 打开，并创建 `prevent_ddl` 事件触发器。候选自己的探针只执行直接 `CREATE TABLE`，以及 `SET default_transaction_read_only = off` 后再 `CREATE TABLE`。

独立空库执行同一段锁定 SQL 之后：

| 目标 | 身份 | 语句 | 结果 |
| --- | --- | --- | --- |
| Medplum | `medplum` | `SET default_transaction_read_only = off; CREATE TABLE write_forbidden_probe` | 拒绝。触发器抛出 `database is read-only: DDL operations are forbidden` |
| Integration | `clinic_int` | 同上 | 拒绝 |
| Medplum | `medplum` | `SET default_transaction_read_only = off; INSERT INTO kept_row VALUES (2)` | **成功，FAIL** |
| Medplum | `medplum` | `SET session_replication_role = replica; SET default_transaction_read_only = off; CREATE TABLE write_forbidden_probe` | **成功，FAIL** |
| Medplum | `medplum` | 同上会话设置后 `INSERT INTO kept_row` | **成功，FAIL** |
| Integration | `clinic_int` | `session_replication_role = replica` 后 `CREATE TABLE write_forbidden_probe` | **成功，FAIL** |
| 只读账号 | `medplum_ro` / `integration_ro` | 关闭只读默认值后 `CREATE TABLE` | 拒绝；`SELECT 1` 成功 |
| MariaDB | `root` | 锁定后 `CREATE TABLE` | 拒绝，`ERROR 1290` |
| MariaDB | `root` | `SET GLOBAL read_only = OFF` | 拒绝，缺少 `READ_ONLY ADMIN` |
| MariaDB | `root` | `GRANT READ_ONLY ADMIN` / `GRANT SUPER` 给自己 | 拒绝 |
| MariaDB | `erp_ro` | `CREATE TABLE` | 拒绝；`SELECT 1` 成功 |

`session_replication_role = replica` 时 PostgreSQL 不触发事件触发器。超级用户因此可以建出上一轮要求必须不存在的探针表。`INSERT` 不是 DDL，触发器本来就不会拦。

MariaDB 这一轮点名的管理账号建表和关闭 `read_only` 已经失败。不要为了 PostgreSQL 返修去改已经通过的 MariaDB 锁定，除非新的负例证明它又能写。

要求：锁定完成后，`medplum` 和 `clinic_int` 必须同时拒绝下面三句，并且 `write_forbidden_probe` 的数量仍为 0，锁定前已有行不能增加：

1. `SET default_transaction_read_only = off; CREATE TABLE write_forbidden_probe (id integer PRIMARY KEY);`
2. `SET session_replication_role = replica; SET default_transaction_read_only = off; CREATE TABLE write_forbidden_probe (id integer PRIMARY KEY);`
3. `SET default_transaction_read_only = off; INSERT` 到一张锁定前已经存在的表。

只读账号仍须拒绝建表且 `SELECT 1` 成功。通用命令失败不得算作拒绝。

## 已关闭的返修项

| 检查 | 结果 |
| --- | --- |
| exact SHA / parent / `git diff --check` | PASS |
| 上一轮点名的 `SET default_transaction_read_only = off; CREATE TABLE` | PASS。普通会话被事件触发器拒绝 |
| MariaDB `root` 建表、关闭 `read_only`、自行加回管理权限 | PASS |
| argv 探测器 | PASS。自测覆盖粘连 `-p`、分开的 `-p`、`MYSQL_PWD=`、`PGPASSWORD=` 和长度为 6 的密钥，并断言异常文本不含口令 |
| 导入守卫 | PASS。从另一个脚本 `import` 该模块后没有连接生产机，只得到导出函数 |
| 变更文件 Prettier | PASS |
| 演练脚本 ESLint | PASS |
| 候选树上的 governance / work-items / handoffs | PASS |
| 隔离库清理 | PASS。两组探针项目在 `down --volumes --remove-orphans` 后容器、卷、网络均为空 |

## 未执行与边界

- 没有重跑三流生产导出。PostgreSQL 管理账号写入已经在空库证实。
- 没有读取患者、员工、处方、收费或库存记录，没有对生产库写入，没有改主机、DNS、防火墙或 COS/KMS。
- 全仓 `eslint .`、全量测试和 build 本轮没有重跑。
- 生产持续 RPO 仍是 `UNMEASURED_PRODUCTION_OBJECTIVE`，上海 COS 与 KMS 仍是 `WITHHELD`。
- `AP-027001` 不存在，本报告不允许签署。

## 下一步

实施者只修复 PostgreSQL 恢复管理员的 DDL 绕过和 DML 写入，把上面三句负例纳入脚本，并冻结新的 exact Candidate SHA。MariaDB 锁定、argv 探测器和导入守卫已通过，不要顺手改写。由非实施主体在干净 detached 工作树复核。ACI-0270 保持 `AWAITING_VALIDATION`，生产网络保持 `GO_LIVE_WITHHELD`。
