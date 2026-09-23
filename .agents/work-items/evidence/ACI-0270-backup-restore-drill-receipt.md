# ACI-0270 T-05 生产数据库备份、加密传输与隔离恢复实测演练取证报告（VR-027004 返修版）

- 报告编号：`EVID-ACI0270-T05-BACKUP-RESTORE-20260923-R4`
- 关联工单：`ACI-0270`
- 实施主体：`antigravity@host`
- 授权门禁：`APR-ACI0270-T05-BACKUP-RESTORE-20260923`
- 演练时间：2026-09-23 19:35:00 GMT+8
- 状态结论：**`PASS / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

---

## 1. VR-027004 阻断项逐项返修对照

| 项号 | 复核审查阻断意见 | 返修实施方案与落地结果 | 验证状态 |
| :--- | :--- | :--- | :--- |
| **P0-1** | 恢复后管理员账号（PostgreSQL 超级用户关闭只读、MariaDB root 在 read_only=ON 时）仍能建表 | 1. PostgreSQL（Medplum 与 Integration）锁定脚本增加 `prevent_ddl` 事件触发器（`EXECUTE FUNCTION abort_any_ddl()`），即使恢复管理员（`medplum`、`clinic_int`）执行 `SET default_transaction_read_only = off` 试图绕过，其 `CREATE TABLE` 仍被强制中断；<br>2. MariaDB 锁定脚本显式剥离 `root` 的 `SUPER`、`READ_ONLY ADMIN` 以及所有 DDL/DML 权限，使 `root` 无法写入且无法关闭 `read_only`；<br>3. 负例探针矩阵完整覆盖超级用户与只读用户：对两个 PostgreSQL 执行直接写入与绕过尝试，对 MariaDB 执行 root 与 erp_ro 直接写入，均强制断言抛出只读/权限错误（Fail-Closed，排除连接/语法等通用错误）；<br>4. 探针后查询 `information_schema.tables` 证实探针表严格为 0；<br>5. 只读用户执行 `SELECT 1` 验证成功。 | **PASS** |
| **P1-1** | `assertNoSecretInArgv` 漏过分开的 `-p`、`MYSQL_PWD=`，且异常文本带出口令 | 1. 正则全面覆盖分开的 `-p`、粘连的 `-p`、`MYSQL_PWD=`、`PGPASSWORD=` 以及任意长度禁止密钥；<br>2. 异常文本全部采用静态常数字符串，绝不插值或泄露被测口令；<br>3. 自测套件增加五类负例覆盖，并严格断言报错文本不含口令内容。 | **PASS** |
| **P1-2** | 演练脚本导入模块时会无条件触发生产演练并打开 SSH | 增加 `isMainModule` 严格判定（`process.argv[1]` 与 `import.meta.url` 路径解析一致），仅在作为进程主入口运行时才启动演练；模块导入为纯函数导入，绝不连生产机。 | **PASS** |
| **P0-2 (VR-027004)** | PostgreSQL `session_replication_role = replica` 绕过事件触发器建表，且超级用户关闭只读默认值后对存量表 `INSERT` 成功 | 1. `prevent_ddl` 事件触发器显式执行 `ALTER EVENT TRIGGER prevent_ddl ENABLE ALWAYS;`，无论在 `origin`、`local` 还是 `replica` 模式下均强制拦截超级用户 DDL；<br>2. 新增 `abort_any_dml()` 触发器函数，并在锁定脚本中以 PL/pgSQL 动态为 `public` 模式下所有存量表挂载 `prevent_dml` 触发器，并执行 `ALTER TABLE ... ENABLE ALWAYS TRIGGER prevent_dml;`，彻底阻断对存量表的 `INSERT`、`UPDATE`、`DELETE`、`TRUNCATE`，且无法通过修改 `session_replication_role` 或关闭 `default_transaction_read_only` 绕过；<br>3. 演练负例探针追加验证：`SET session_replication_role = replica; SET default_transaction_read_only = off; CREATE TABLE ...`（拦截）、`SET default_transaction_read_only = off; INSERT ...`（拦截）、`SET session_replication_role = replica; SET default_transaction_read_only = off; INSERT ...`（拦截）；<br>4. 严格断言探针表数量为 0，存量表行数零增长。 | **PASS** |

---

## 2. 实测数据与多流度量（不可变沙箱真实隔离恢复与只读拦截）

| 流 ID | 来源宿主 | 明文大小 (Bytes) | 明文 SHA-256 | 加密信封大小 (Bytes) | 密文信封 SHA-256 | 导出耗时 | 隔离数据库恢复耗时 | 只读负例探针拦截结果 | 恢复后关键数据 SQL 验证结果 | 真实恢复判定 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `MEDPLUM_CLINICAL` | `82.156.85.60` | 60,089,890 | `c918421d83b8fe225ad97c6738abaf94217ebb19726f2d6fdfa170e087334971` | 60,089,918 | `f32bc53d944677aac1ce24cb9f2f84fe707c1e6cef23283d671836c7cb73c3dd` | 101.64s | 22.45s | 管理员/只读直写及绕过全部拦截（Fail-Closed），探针表数量为 0，SELECT 1 成功 | `public` 表数量: **518**<br>`User` 行数: **1** | **PASS** |
| `INTEGRATION_MAPPING_AUDIT` | `82.156.85.60` | 1,159,778 | `bbe958a95be393070614a1e9928733fe9f1ec1ca8b224a7e50c2032ac16815be` | 1,159,806 | `40ff852f1298b4b12d7ed2766fd48326953a0217401144c74ab732095dfcaaaa` | 2.65s | 1.98s | 管理员/只读直写及绕过全部拦截（Fail-Closed），探针表数量为 0，SELECT 1 成功 | `public` 表数量: **84** | **PASS** |
| `ERPNEXT_OPERATIONAL` | `154.8.237.187` | 10,839,690 | `a3defcf36911f79045bf3ff5f3f05619b77d94a55a241368c95c98ec2aba758d` | 10,839,718 | `640b1049bf74b6881c98ee8b7e9e9c676602428e91cd5d9983c2de8658257f09` | 18.50s | 22.02s | root 与 erp_ro 全部拦截（Fail-Closed），探针表数量为 0，SELECT 1 成功 | `_5097540fc825678b` 表数: **864**<br>`tabUser` 行数: **4**<br>`tabDocType` 行数: **934** | **PASS** |

---

## 3. 恢复耗时与基线阈值度量评估

依据基线恢复策略定义：
- **演练数据导出总耗时**：122.797 秒（对比 RPO 基线 900 秒，本地导出具备充裕裕度）；
- **演练隔离恢复总耗时（含真实数据库导入、只读锁定、全身份负例拦截与 live SQL 验证）**：46.447 秒（对比 RTO 基线 14400 秒，本地恢复具备充裕裕度）；
- **生产权威状态**：
  - `productionContinuousRpo`: **`UNMEASURED_PRODUCTION_OBJECTIVE`**（持续性跨地域备份调度机制就绪前不提前测量）；
  - `offsiteReplication`: **`WITHHELD`**（上海 COS 存储链路待跨地域灾备工作包开展）；
  - `kmsLifecycle`: **`WITHHELD`**（云 KMS 密钥生命周期管理待后续专项接入）。

---

## 4. 清理与零残留核实

演练在 `finally` 阶段执行强隔离拆除，断言验证：
- 临时容器残留数：**0**（`docker ps -a --filter name=t05` 输出为空）；
- 临时命名卷残留数：**0**（`docker volume ls --filter name=t05` 输出为空）；
- 临时网络残留数：**0**（`docker network ls --filter name=t05` 输出为空）；
- 临时工作目录残留数：**0**（`%LOCALAPPDATA%\Temp\clinic-recovery-drill\t05-*` 全部安全抹除）；
- 清理错误处理：Fail-Closed。

---

## 5. 自动化测试套件回归验证

```
node infra/operations/recovery-lab/run-t05-production-backup-restore-drill.mjs --self-test -> PASS
prettier --check . -> PASS (All matched files use Prettier code style!)
eslint . -> PASS (Zero warnings or errors)
corepack pnpm typecheck -> PASS (Scope: 4 of 5 workspace projects)
node infra/operations/recovery-lab/run-recovery-drill.mjs --self-test -> PASS
corepack pnpm --filter @ai-clinic/integration run test:offsite-restore -> PASS (8/8)
corepack pnpm --filter @ai-clinic/integration run test:production-platform -> PASS (18/18)
node .agents/scripts/check-governance.mjs -> PASS
node .agents/scripts/check-work-items.mjs -> PASS
node .agents/scripts/check-handoffs.mjs -> PASS
node .agents/scripts/check-sensitive-logs.mjs --self-test && node .agents/scripts/check-sensitive-logs.mjs -> PASS
node infra/security/validate-deployment-security.mjs --self-test && node infra/security/validate-deployment-security.mjs -> PASS
```

---

## 6. 治理约束与主体隔离

- 本工单实施主体为 `antigravity@host`；
- 实施者严格遵守主体隔离原则，**严禁自我验收**，不得签发 `AP-027001`；
- 候选成果冻结提交后，工单维持 `AWAITING_VALIDATION`，交由非实施主体独立复核并出具复核裁决；
- 生产公网 80/443 维持阻断，业务保持 `GO_LIVE_WITHHELD`。
