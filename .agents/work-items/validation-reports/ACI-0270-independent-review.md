# ACI-0270 T-05 独立复核报告

- 报告编号：`VR-027003`
- 工单：`ACI-0270`
- 风险：`HIGH`
- 实施主体：`antigravity@host`
- 独立复核主体：`cursor@host`（用户指定本会话执行；实施者不是本主体）
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-23 18:18–18:31 +08:00
- Candidate Commit：`f09fb406a13b814513dc918b89297b8e23ab5eff`
- Parent Commit：`c0408b96baca8396850e0f4a2f08d5a3aa375f61`
- 复核工作树：`C:\Temp\clinic-aci0270-review-f09fb40`，detached；`git diff --check` 无输出；探针写在工作树外
- 被审脚本 SHA-256：`2c8dedf7e40c57f36cf5adad8f9c35e22b0de2ff811c8bb228905ac57a801e5b`
- 被审 Compose SHA-256：`0f103ba128ba69f7830ff7a1d8d83d06a06c93d98b18ed65cbc87a294c034508`

## 裁决

**`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

本轮返修关闭了上一轮里的进程参数口令、失败启动后的网络残留、Windows 临时目录 ACL、镜像可变标签，以及 Prettier/ESLint。这些项有独立证据，不需要重做。

不能签发 `PASS`。候选把“只读”实现成默认事务只读加上一个低权限账号，再只拿该低权限账号做 `CREATE TABLE`。独立隔离空库使用候选自己的锁定 SQL 后：

- PostgreSQL 的恢复超级用户执行 `SET default_transaction_read_only = off` 后，`CREATE TABLE write_forbidden_probe` 成功；
- MariaDB 的 `root` 在 `SET GLOBAL read_only = ON` 之后，直接 `CREATE TABLE` 仍然成功。

只读账号的写入确实失败，所以候选脚本自己的探针会得到通过。该通过不能证明恢复目标已经不可写。

## 阻断项

### P0-1：恢复管理账号仍然可以写入

候选锁定 SQL 与探针位置：

- PostgreSQL：`infra/operations/recovery-lab/run-t05-production-backup-restore-drill.mjs` 第 341–353 行、第 375–387 行；探针以 `medplum_ro` / `integration_ro` 执行，第 659–681 行。
- MariaDB：同文件第 403–412 行；探针以 `erp_ro` 执行，第 638–658 行。
- 第 683–693 行把包含 “Command failed” 的任意命令失败也当成写入已被拒绝。

独立复核使用候选 Compose（`--pull never`，internal 网络，无主机端口映射）启动空库，执行与候选相同的锁定语句，再做写入负例。容器销毁前的结果：

| 目标 | 身份 | 语句 | 结果 |
| --- | --- | --- | --- |
| Medplum | `medplum` | 锁定前 `CREATE TABLE` | 成功（对照） |
| Medplum | `medplum` | 锁定后 `CREATE TABLE write_forbidden_probe` | 拒绝，`cannot execute CREATE TABLE in a read-only transaction` |
| Medplum | `medplum` | `SET default_transaction_read_only = off; CREATE TABLE write_forbidden_probe` | **成功，FAIL** |
| Medplum | `medplum_ro` | `CREATE TABLE`，以及先 `SET off` 再 `CREATE TABLE` | 拒绝；`SELECT 1` 成功 |
| Integration | `clinic_int` | 锁定后直接 `CREATE TABLE` | 拒绝 |
| Integration | `clinic_int` | `SET default_transaction_read_only = off; CREATE TABLE write_forbidden_probe` | **成功，FAIL** |
| Integration | `integration_ro` | 直接写、以及先 `SET off` 再写 | 拒绝；`SELECT 1` 成功 |
| MariaDB | `root` | 锁定后 `CREATE TABLE _5097540fc825678b.write_forbidden_probe` | **成功，FAIL** |
| MariaDB | `erp_ro` | 同一 `CREATE TABLE` | 拒绝，`ERROR 1290` read-only；`SELECT 1` 成功 |

MariaDB 11.8.9 没有 `super_read_only`。`read_only=ON` 不阻止具有管理权限的 `root`。候选 Compose 同时设置 `MARIADB_ALLOW_EMPTY_ROOT_PASSWORD`，生成的 `DRILL_MARIADB_ROOT_PASSWORD` 没有被 Compose 使用。

要求：

1. 锁定后，恢复所用管理身份也必须写失败。PostgreSQL 两个库都要拒绝 `SET default_transaction_read_only = off; CREATE TABLE write_forbidden_probe`。MariaDB `root` 必须拒绝同一张探针表的 `CREATE TABLE`。
2. 只读账号仍须拒绝上述写入，并且 `SELECT 1` 成功。
3. 三库随后查询 `information_schema`，探针表数量必须为 0。
4. 负例失败必须匹配只读或权限错误；连接失败、语法错误或通用命令失败不得记为通过。
5. 不得再把低权限账号的失败当成整个数据库已不可写。

### P1-1：argv 探测器没有覆盖真实的口令注入形式，且会把口令写进异常文本

当前演练命令本身没有把口令放进 argv：远端 MariaDB 使用未展开的 `password=${MARIADB_BACKUP_PASSWORD}` 模板写入 0600 cnf，本地 SQL 走 stdin。这一点成立。

对导出的 `assertNoSecretInArgv` 做负例时：

| 输入 | 结果 |
| --- | --- |
| `["mariadb","-u","root","-pSecretPass123"]` | 拒绝，但异常文本包含该口令 |
| `["mariadb","-u","root","-p","SecretPass123"]` | **未拒绝** |
| `["docker","exec","-e","MYSQL_PWD=SecretPass123","mariadb-dump"]` | **未拒绝**；只有把口令另外列入 forbidden list 才拒绝 |
| 长度 6 的 forbidden secret | 未拒绝 |

自测只覆盖粘连的 `-pSecret`。上一轮要求的进程参数负例因此仍会漏过 `-e MYSQL_PWD=`，并且命中时把口令放进 `Error`。

要求：探测器拒绝分开的 `-p`、`MYSQL_PWD=` 和 `PGPASSWORD=`；异常文本不得包含被测口令；自测覆盖这三种形式并断言错误文本不含口令。

### P1-2：导入模块就会启动生产演练

`run-t05-production-backup-restore-drill.mjs` 末尾无条件调用 `runProductionT05Drill()`。本轮为了做 argv 单测而导入该模块时，脚本已经开始对 `82.156.85.60` 执行只读 `pg_dump`。进程树已立即终止。落地目录里只有 `known_hosts`，没有 dump 或密文；该目录已删除。

要求：只有文件作为主模块执行时才运行演练。导入必须是纯函数，不得打开 SSH。

## 已关闭的返修项

| 检查 | 结果 |
| --- | --- |
| exact SHA / parent / `git diff --check` / detached 工作树 | PASS。变更路径为演练脚本、Compose、工单、证据、交接、路线图和上一份复核报告 |
| 演练 argv 零生产口令 | PASS（探测器缺口见 P1-1，不推翻命令构造） |
| Compose 网络零残留 | PASS。健康检查失败的 `up --wait` 留下 3 个容器、3 个卷和网络 `vr027003fail_t05-isolated`；`down --volumes --remove-orphans` 后容器、卷、网络均为空。候选在 `up` 之前把 `composeAttempted` 置真 |
| 主机端口 | PASS。Compose 为 internal 网络且无 `ports`；`docker ps` 只显示镜像暴露的 `5432/tcp`、`3306/tcp`，没有主机地址映射 |
| Windows ACL | PASS。候选 icacls 应用到子目录后，允许项只有当前用户、`NT AUTHORITY\SYSTEM`、`BUILTIN\Administrators`。父目录上的 `CodexSandboxUsers` 读取项没有继承到子目录。探针目录已删除 |
| 不可变镜像 | PASS。本地镜像与 Compose digest 一致：PostgreSQL 16.15 `cf78e766…`、PostgreSQL 17.11 `18cfe3ef…`、MariaDB 11.8.9 `2439dcd7…`。启动使用 `--pull never` |
| `prettier --check .` / `eslint .` | PASS |
| typecheck | PASS |
| governance / work-items / handoffs / sensitive-log / deployment-security | PASS |
| `test:recovery-drill`、`test:offsite-restore` 8/8、`test:production-platform` 18/18 | PASS |
| 脚本 `node --check` 与 `--self-test` | PASS。自测不覆盖管理账号写入 |

## 未执行与仍然有效的边界

- 没有完整重跑三流生产导出和恢复。只读阻断已经由空库负例证实；避免再把生产 dump 落到工作站。
- 误触发的只读 `pg_dump` 已在写出工件前终止，没有保留数据。
- 没有读取患者、员工、处方、收费或库存记录，没有修改生产主机、数据库、DNS、防火墙、Nginx、COS 或 KMS。
- 全量 `pnpm test` 和 `pnpm build` 本轮没有重跑。本提交不改应用包；不能把未重跑写成全量测试通过。
- 生产持续 RPO 仍是 `UNMEASURED_PRODUCTION_OBJECTIVE`，上海 COS 与 KMS 仍是 `WITHHELD`。导出耗时不是 RPO。所有者若要缩小验收范围，必须另作受控变更。
- `AP-027001` 不存在，本报告不允许签署。

## 下一步

实施者只修复 P0-1、P1-1、P1-2，并冻结新的 exact Candidate SHA。网络清理、ACL、镜像钉扎和已通过的格式/lint 门禁不要顺手改写。由非实施主体在干净 detached 工作树复核；新的写入负例必须包含恢复管理身份，而不能只跑只读账号。在此之前 ACI-0270 保持 `AWAITING_VALIDATION`，生产网络保持 `GO_LIVE_WITHHELD`。
