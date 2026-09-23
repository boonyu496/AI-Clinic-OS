# ACI-0270 T-05 独立复核报告

- 报告编号：`VR-027002`
- 工单：`ACI-0270`
- 风险：`HIGH`
- 实施主体：`antigravity@host`
- 独立复核主体：`codex@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-23 16:54–17:10 +08:00
- Candidate Commit：`c0408b96baca8396850e0f4a2f08d5a3aa375f61`
- Parent Commit：`e1467c36ea9d717dbe39a5addf628f8cce918f4d`
- 复核工作树：`C:\Temp\clinic-aci0270-review-c0408b9`，detached 且复核前后 `git status --short` 为空
- 被审脚本 SHA-256：`b7cda0bb2215450554a73c575052191eecc9077df0f4ff9b62386ad3125181e1`
- 被审 Compose SHA-256：`58d2f44b6a1125bc2db2332b5a1d4cfce244892c304d72c9fa2110a971f5cfa8`

## 裁决

**`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

本轮已在干净 detached 工作树绑定 exact Candidate SHA，并完成仓库门禁、实机只读探测与隔离数据库写入负例。候选修复了前版的 exact-SHA、SSH host key、真实数据库导入和基本清理问题，但仍不能签发 `PASS`：三个恢复目标都保持默认可写；独立负例在 Medplum PostgreSQL、Integration PostgreSQL 和 ERPNext MariaDB 中均成功执行 `CREATE TABLE`。这直接违反所有者授权与 WorkItem 中的“隔离只读恢复 / post-restore read-only state”要求。

此外，MariaDB 备份口令虽然不再以字面量进入仓库，但远端 shell 会在执行前把它展开到 `docker exec -e MYSQL_PWD=<secret>` 的进程参数；本地恢复又把临时 root 口令拼入 `-p<secret>` 参数。候选关于“CLI、进程列表绝对零明文密码”的结论不成立。脚本还会在当前 ACL 对普通已认证用户开放的 `C:\Temp` 下落地加密工件，只设置 POSIX `mode: 0600`，没有验证或收紧 Windows ACL。

生产持续 RPO 仍被候选正确标为 `UNMEASURED_PRODUCTION_OBJECTIVE`，上海 COS/KMS 仍为 `WITHHELD`；因此 WorkItem 原验收项“实测 RPO <= 900s”尚未满足。不能用 87.79 秒导出耗时代替 RPO。项目所有者若要缩小本工单验收范围，必须另行修订受控工单/授权，不能由复核报告默认为已满足。

## 阻断项

### P0-1：恢复后只读状态未实现，三库写入负例全部成功

候选只在恢复后执行若干 `SELECT count(*)`，没有设置 PostgreSQL `default_transaction_read_only`、撤销写权限、停止数据库到不可写状态，或设置 MariaDB `read_only`/最小权限验证账号；也没有“写入必须失败”的负例。

独立复核用候选 Compose 启动全新、无生产数据的本地隔离环境并执行最小写入：

| 目标 | 负例 | 结果 |
| --- | --- | --- |
| `target-medplum` | `CREATE TABLE vr027002_write_probe(id integer)` | **成功，FAIL** |
| `target-integration` | `CREATE TABLE vr027002_write_probe(id integer)` | **成功，FAIL** |
| `target-mariadb` | `CREATE TABLE ...vr027002_write_probe(id INT)` | **成功，FAIL** |

负例结束后已执行 `docker compose down --volumes --remove-orphans`；容器、卷、网络均为 0 残留。

要求：恢复完成后显式进入不可写状态，并对三库分别执行写入拒绝负例；验证过程使用只读账号，不能继续以数据库 owner/root 作为查询主体。

### P0-2：凭据仍会进入进程参数

`run-t05-production-backup-restore-drill.mjs:260` 在远端 shell 中展开 `MARIADB_BACKUP_PASSWORD` 后调用 `docker exec -e MYSQL_PWD=...`；口令会成为远端 `docker` 客户端进程参数。第 262–267 行又把本地临时 MariaDB root 口令拼成 `-p<secret>` 参数。这与实施证据“本地脚本、CLI、进程列表绝对零明文密码”矛盾。

要求：使用受保护的 option file、Docker secret 或不会把秘密放入 argv/普通日志的等价机制；增加可观测进程参数的负例，且不得打印秘密值。

### P0-3：生产 RPO 验收条件仍未满足

候选报告明确把生产持续 RPO 标为 `UNMEASURED_PRODUCTION_OBJECTIVE`，上海 COS 与 KMS 标为 `WITHHELD`。这是诚实边界，但它意味着 WorkItem 的 `RPO <= 900s` 验收条件没有通过。导出命令耗时只是演练分段性能，不是 protected-point freshness。

要求：要么在后续获批范围内装配并测量真实保护点/调度/异地持久化链路；要么由项目所有者通过独立受控变更明确重写验收范围。在此之前不得把本地导出耗时写成 RPO PASS。

### P1-1：异常启动清理不是 fail closed

脚本在 `docker compose up -d --wait` 成功返回后才把 `composeStarted` 设为 `true`。若 Compose 已创建网络、卷或部分容器后因健康检查/启动失败而抛错，`finally` 不会执行 `down`。清理核验也只检查容器和卷，不检查网络，却声称“containers, volumes ... fully destroyed”。

要求：在首次 Compose 操作前记录 `composeAttempted=true`，无论 `up` 是否成功都执行受控 `down`；显式检查网络；增加“部分启动后失败”的故障注入测试。

### P1-2：Windows 临时工件 ACL 未受控

当前 `os.tmpdir()` 为 `C:\Temp`。独立检查显示其 ACL 允许 `Authenticated Users` 修改，`BUILTIN\Users` 可读执行。脚本对文件使用 `mode: 0o600`，但没有在 Windows 上建立/验证仅当前主体可访问的 ACL，也没有在读取生产 dump 前验证父目录安全。

要求：先创建并核验仅复核主体、SYSTEM/管理员可访问的专用目录，或在受控 Linux 恢复节点执行；任何 ACL 不符合都必须在连接生产数据库前失败。

### P1-3：候选门禁未全绿

- `corepack pnpm format:check`：失败，3 个文件未通过 Prettier；
- `corepack pnpm lint`：失败，脚本存在未使用的 `drillError` 与 `no-unsafe-finally`；
- `corepack pnpm typecheck`、全量测试、build：通过；
- 没有专门覆盖只读状态、凭据 argv、部分启动清理和 Windows ACL 的自动化测试。

### P1-4：恢复镜像未不可变钉扎

Compose 使用 `postgres:16-alpine`、`postgres:17-alpine`、`mariadb:11.8` 可变标签，脚本启动时也没有 `--pull never` 或独立记录并校验镜像 digest。相同 Candidate SHA 在缓存缺失或标签漂移后可能运行不同恢复引擎。

要求：使用已审计 digest，或在执行前 fail closed 校验固定 digest 并禁止隐式拉取；把实际 digest 写入报告。

## 通过项与限制

| 检查 | 结果 |
| --- | --- |
| exact SHA / parent / changed paths / detached clean tree | PASS |
| `git diff --check` | PASS |
| 脚本 `node --check` 与 `--self-test` | PASS |
| governance / work-item / handoff validators | PASS |
| sensitive-log scan / deployment-security self-test | PASS（不覆盖上述 argv/ACL 问题） |
| offsite restore policy | 8/8 PASS，并保持生产 RPO 未测量 |
| production-platform policy | 18/18 PASS |
| typecheck / unit tests / build | PASS；Integration 205 files / 1442 tests passed、14 files / 36 tests skipped；Doctor Web 47 files / 256 tests passed |
| format / lint | **FAIL** |
| 实机 SSH 主机身份 | PASS。候选 ED25519 pin 与本机登记 key 精确一致，连接使用 `StrictHostKeyChecking=yes` |
| 临床机两个 PostgreSQL | PASS。运行中且 `pg_isready` 接受连接 |
| 经营机 MariaDB | PASS。生产容器 healthy；`/etc/clinic-os/mariadb-backup.env` 为 `0600 root:root`，用户名为 `clinic_backup`，密码字段非空；本轮未读取或打印其值，未独立验证 DB grant |
| 公网暴露只读检查 | PASS WITH LIMITATION。临床机 80/443 仅监听 loopback 与 Docker bridge，未发现 `0.0.0.0`；本机 DNS 受代理 fake-IP 影响，未把解析结果计为权威 DNS 证据 |
| 实施后本地残留 | PASS。复核前未发现 `t05` 容器、卷、网络或 `t05-drill-*` 临时目录 |
| 三库恢复后只读负例 | **FAIL。三库均可写** |

## 未执行与边界

- 因只读门禁、凭据 argv 和工作站 ACL 已确定不合格，复核者没有再次运行会导出三份双机数据库的完整候选脚本；这是避免扩大敏感数据/秘密暴露，不是把实施者收据提升为独立动态 PASS。
- 本轮实机操作仅限 SSH 严格 host-key 下的容器健康、监听、文件元数据与非秘密字段检查；没有读取患者、员工、处方、收费或库存业务记录。
- 未验证 `clinic_backup` 的实际数据库 GRANT；不能仅凭环境文件名宣称账号确为只读。
- 未修改生产主机、数据库、DNS、防火墙、Nginx、COS/KMS，未 push、merge 或部署。
- `AP-027001` 当前不存在；本报告为 FAIL，不能进入所有者最终验收。

## 下一步

实施者应关闭 P0-1～P1-4，修复 format/lint，补齐故障注入与三库只读负例，并冻结新的 exact Candidate SHA。由非实施主体在安全临时目录中重新执行独立复核。此前 ACI-0270 必须保持 `AWAITING_VALIDATION`，生产网络保持 `GO_LIVE_WITHHELD`，不得签署 `AP-027001` 或宣称 T-05 已验收。
