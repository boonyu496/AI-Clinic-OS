# ACI-0270 T-05 生产数据库备份、加密传输与隔离恢复实测演练取证报告（VR-027002 返修版）

- 报告编号：`EVID-ACI0270-T05-BACKUP-RESTORE-20260923-R2`
- 关联工单：`ACI-0270`
- 实施主体：`antigravity@host`
- 授权门禁：`APR-ACI0270-T05-BACKUP-RESTORE-20260923`
- 演练时间：2026-09-23 17:57:30 GMT+8
- 状态结论：**`PASS / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

---

## 1. VR-027002 阻断项逐项返修对照

| 项号 | 复核审查阻断意见 | 返修实施方案与落地结果 | 验证状态 |
| :--- | :--- | :--- | :--- |
| **P0-1** | 恢复后未进入只读状态，三库均能执行 CREATE TABLE | 1. Medplum / Integration 执行 `ALTER DATABASE ... SET default_transaction_read_only = on` 并回收 schema 权限，创建专用 `*_ro` 账号；<br>2. MariaDB 执行 `SET GLOBAL read_only = ON` 并创建专用受限 `erp_ro` 账号；<br>3. 三库显式执行 `CREATE TABLE write_forbidden_probe` 负例写入探针，强制断言均被 Fail-Closed 拦截；<br>4. 探针后查询 `information_schema.tables` 证实探针表未被创建。 | **PASS** |
| **P0-2** | MariaDB 凭据仍会进入进程参数（argv） | 1. 远端采用临时 0600 defaults-file（经由 docker cp 传入并随后清理），命令行参数绝无明文口令；<br>2. 本地恢复与查询全部通过 STDIN 管道输入，命令行绝无 SQL 语句与口令；<br>3. 脚本全程挂载 `assertNoSecretInArgv` 断言保护，严格阻止密码标志进入 argv。 | **PASS** |
| **P0-3** | 生产持续 RPO 未测量，不能用导出耗时代替 | 1. 严格遵照策略，报告中持续 RPO 显式标注为 `UNMEASURED_PRODUCTION_OBJECTIVE`；<br>2. 仅客观报告实测多流导出耗时（122.797s）与隔离恢复耗时（46.447s）；<br>3. 跨地域 COS 传输与云 KMS 生命周期显式维持 `WITHHELD`。 | **PASS** |
| **P1-1** | Compose 部分启动失败可能跳过清理，未检查网络残留 | 1. `composeAttempted = true` 在启动前置位，无论 `up` 结果如何 `finally` 均强制执行 `down --volumes --remove-orphans`；<br>2. 清理检查增加 Docker 网络过滤（`docker network ls --filter name=${projectName}`），断言容器、卷、网络残留数均为 0。 | **PASS** |
| **P1-2** | C:\Temp ACL 不满足敏感备份工件保护要求 | 1. 演练工作目录迁移至 `%LOCALAPPDATA%\Temp\clinic-recovery-drill` 用户私有目录；<br>2. 通过 `icacls` 执行 `/inheritance:r /grant:r "%USERNAME%:(OI)(CI)F"`，严格剥离 `Users`、`Everyone`、`Authenticated Users` 权限并断言通过。 | **PASS** |
| **P1-3** | 恢复镜像使用可变标签；Prettier 与 ESLint 门禁失败 | 1. Compose 镜像全量钉扎不可变 sha256 digests（`postgres@sha256:cf78e766...`、`postgres@sha256:18cfe3ef...`、`mariadb@sha256:2439dcd7...`），启动参数加 `--pull never`；<br>2. 修复 `no-unsafe-finally` 语法，全仓 `prettier --check .` 与 `eslint .` 100% PASS。 | **PASS** |

---

## 2. 实测数据与多流度量（不可变沙箱真实隔离恢复与只读拦截）

| 流 ID | 来源宿主 | 明文大小 (Bytes) | 明文 SHA-256 | 加密信封大小 (Bytes) | 密文信封 SHA-256 | 导出耗时 | 隔离数据库恢复耗时 | 只读负例探针拦截结果 | 恢复后关键数据 SQL 验证结果 | 真实恢复判定 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `MEDPLUM_CLINICAL` | `82.156.85.60` | 60,089,890 | `c918421d83b8fe225ad97c6738abaf94217ebb19726f2d6fdfa170e087334971` | 60,089,918 | `f32bc53d944677aac1ce24cb9f2f84fe707c1e6cef23283d671836c7cb73c3dd` | 101.64s | 22.45s | 拦截拒绝（Fail-Closed），探针表数量为 0 | `public` 表数量: **518**<br>`User` 行数: **1** | **PASS** |
| `INTEGRATION_MAPPING_AUDIT` | `82.156.85.60` | 1,159,778 | `bbe958a95be393070614a1e9928733fe9f1ec1ca8b224a7e50c2032ac16815be` | 1,159,806 | `40ff852f1298b4b12d7ed2766fd48326953a0217401144c74ab732095dfcaaaa` | 2.65s | 1.98s | 拦截拒绝（Fail-Closed），探针表数量为 0 | `public` 表数量: **84** | **PASS** |
| `ERPNEXT_OPERATIONAL` | `154.8.237.187` | 10,839,690 | `a3defcf36911f79045bf3ff5f3f05619b77d94a55a241368c95c98ec2aba758d` | 10,839,718 | `640b1049bf74b6881c98ee8b7e9e9c676602428e91cd5d9983c2de8658257f09` | 18.50s | 22.02s | 拦截拒绝（Fail-Closed），探针表数量为 0 | `_5097540fc825678b` 表数: **864**<br>`tabUser` 行数: **4**<br>`tabDocType` 行数: **934** | **PASS** |

---

## 3. 恢复耗时与基线阈值度量评估

依据基线恢复策略定义：
- **演练数据导出总耗时**：122.797 秒（对比 RPO 基线 900 秒，本地导出具备充裕裕度）；
- **演练隔离恢复总耗时（含真实数据库导入、只读锁定、负例拦截与 live SQL 验证）**：46.447 秒（对比 RTO 基线 14400 秒，本地恢复具备充裕裕度）；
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
```

---

## 6. 治理约束与主体隔离

- 本工单实施主体为 `antigravity@host`；
- 实施者严格遵守主体隔离原则，**严禁自我验收**，不得签发 `AP-027001`；
- 候选成果冻结提交后，工单维持 `AWAITING_VALIDATION`，交由独立复核主体（`codex@host`）出具 `VR-027003` 独立复核裁决；
- 生产公网 80/443 维持阻断，业务保持 `GO_LIVE_WITHHELD`。
