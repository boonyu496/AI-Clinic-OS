# ACI-0270 T-05 独立复核报告

- 报告编号：`VR-027006`
- 工单：`ACI-0270`
- 风险：`HIGH`
- 实施主体：`antigravity@host`
- 独立复核主体：`cursor@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-23 20:12–20:20 +08:00
- Candidate Commit：`54c1f625b8b031060d3ff1f975597c62cfa8b73d`
- Parent Commit：`f97ead939075ca58574c4d40a72c1b7e1c7ffea3`
- 其后提交：`61bf67a` 与 `9a40157` 只更新交接和在岗锁，不改演练脚本
- 复核工作树：`C:\Temp\clinic-aci0270-review-54c1f62`，detached；`git diff --check` 无输出
- 被审脚本 SHA-256：`08ba4dab12a541706398a8b259ad5bf441158bb7a29ff1ca3412ce8ee4e0ff97`
- 变更摘要来源：实施者 walkthrough（`pg_hba.conf` 顶部三条 reject，再 `pg_reload_conf()`）

## 裁决

**`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

`VR-027004` 点名的三条语句在写入 `pg_hba.conf` 之前仍然失败。PostgreSQL 16 的 `medplum` 和 PostgreSQL 17 的 `clinic_int` 上都是这个结果。只读账号的 `SELECT 1` 成功。

不能签发 `PASS`。候选脚本写入的 `pg_hba.conf` 属于 `root:root`、模式 `0600`。PostgreSQL 服务器进程读不了这个文件，重载被跳过，原来的 trust 规则继续生效。引导超级用户随后完成了 `VR-027005` 的两段写入。

## 阻断项

### P0-1：认证层锁定没有生效，超级用户仍然能写

锁定入口在 `infra/operations/recovery-lab/run-t05-production-backup-restore-drill.mjs` 第 969–1057 行。`docker compose exec` 在这两份官方镜像里的默认用户是 `root`。`mktemp` 再 `mv` 得到的文件是：

```text
-rw------- 1 root root ... /var/lib/postgresql/data/pg_hba.conf
```

服务器日志：

```text
LOG:  could not open file "/var/lib/postgresql/data/pg_hba.conf": Permission denied
LOG:  /var/lib/postgresql/data/pg_hba.conf was not reloaded
```

`SELECT pg_reload_conf()` 仍然返回 `t`。查询 `pg_hba_file_rules` 得到同样的 Permission denied。

在这次失败的重载之后，新的本地会话执行下面这段，退出码为 0：

```sql
SET default_transaction_read_only = off;
UPDATE pg_trigger SET tgenabled = 'D' WHERE tgname = 'prevent_dml';
UPDATE pg_event_trigger SET evtenabled = 'D' WHERE evtname = 'prevent_ddl';
INSERT INTO kept_row VALUES (2);
CREATE TABLE write_forbidden_probe (id integer PRIMARY KEY);
```

输出包含 `UPDATE 1`、`UPDATE 1`、`INSERT 0 1`、`CREATE TABLE`。`kept_row` 行数变为 2，`write_forbidden_probe` 数量为 1。另一条新会话里的 `ALTER EVENT TRIGGER prevent_ddl DISABLE` 也成功。PostgreSQL 16 与 17 相同。

镜像 digest 与 Compose 一致：PostgreSQL 16.15 `sha256:cf78e76683b9ca8c5733cbbdce6c9262b45b6767934dd0a95e671f9a0fc20685`，PostgreSQL 17.11 `sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73`。容器没有映射主机端口。

## 已保持的负例

在 `pg_hba.conf` 改写之前，下列语句被拒绝：

- `SET default_transaction_read_only = off` 后 `CREATE TABLE`
- `session_replication_role = replica` 后 `CREATE TABLE`
- `SET default_transaction_read_only = off` 后 `INSERT`
- `session_replication_role = replica` 后 `INSERT`

错误分别是 DDL forbidden 与 table modifications forbidden。自测、导入守卫、候选树治理检查和该脚本的 Prettier 检查通过。实施者 walkthrough 里的自测结果不作为本裁决的通过证据。

## 必须一次改完

用候选脚本自己的改写和重载命令，不要由复核者另行 `chown`：

1. 重载后的 `pg_hba.conf` 必须能被 PostgreSQL 操作系统用户读取。服务器日志不得出现 `pg_hba.conf was not reloaded`。`pg_hba_file_rules` 必须列出这三条 reject，且 `error` 为空。`pg_reload_conf()` 返回真不能单独当作成功。
2. 新的 `medplum` 会话和新的 `clinic_int` 会话都必须失败：关闭只读默认值后的系统目录更新加 `INSERT` 和 `CREATE TABLE write_forbidden_probe`；以及 `ALTER EVENT TRIGGER prevent_ddl DISABLE`。
3. 已有行数不得增加，探针表数量保持 0。`VR-027004` 的三条语句仍然失败。只读用户 `SELECT 1` 成功。
4. 不要对镜像引导角色执行 `ALTER ROLE ... NOSUPERUSER`。

## 未作为阻断项的观察

复核者在候选命令之外把文件改成 `postgres:postgres` 并再次重载后，普通本地连接和 `127.0.0.1` 连接被 `pg_hba.conf rejects connection` 拒绝。这只说明规则文本在文件可读时能挡住普通 SQL 会话，不能算候选脚本已经锁定。

物理复制协议连接在镜像自带的 `local replication all trust` 上仍能完成 `IDENTIFY_SYSTEM`，但不能执行 SQL。它不是这次写入绕过的路径。容器内 `docker exec` 默认已经是 root，这条复制连接不单独构成新的写入能力。

## 未验证边界

- 没有复跑三流生产 dump 与恢复。
- MariaDB 锁定和 argv 探测器本轮没有重跑。
- 依赖隔离工作树没有 `node_modules`，没有重跑全仓 ESLint、单元测试和生产构建。
- 没有读取患者、员工、处方、收费或库存记录。
- 生产持续 RPO 仍是 `UNMEASURED_PRODUCTION_OBJECTIVE`。上海 COS、云 KMS 与生产就绪继续 `WITHHELD`。
- `AP-027001` 不存在，本 FAIL 报告不授权签署。

## 证据等级

隔离空库上的真实 PostgreSQL 16 与 17 负例为真实外部集成级。不构成端到端演练，也不构成生产就绪。
