# ACI-0300 交付证据报告
## G1-05-C (MIG-BACKUP-01) 数据备份恢复演练、损坏镜像导入拒绝负例实测与 RPO/RTO 实测

- **工单编号：** `ACI-0300`
- **对应工作包：** `G1-05-C`（`MIG-BACKUP-01`）
- **所属阶段：** `OPERATIONS` / `INFRA`
- **实施主体：** `antigravity@host`
- **实施时间：** 2026-10-01 12:20:00 +08:00
- **风险等级：** `HIGH`
- **安全缺省：** `STOP_NO_WRITE`
- **治理与账本映射：** `SCOPE-MIG-01`、`SCOPE-MIG-02`（对应 `SCOPE-PLAT-04` 与 `SCOPE-CONT-01`）

---

### 一、交付目标与完成事实概要

本工单作为全系统 G1 阶段 18 项垂直工单的最后一项，严格按照宪法要求与批准方案，构建并实测了端到端的数据备份恢复、损坏镜像拒绝负例、数据库迁移防篡改与事务回滚、以及 RPO/RTO 实测度量套件：

1. **新建全量演练与自检套件：**
   - 文件路径：`infra/operations/recovery-lab/verify-migration-backup-drill.mjs`
   - 支持单机离线确定性 `--self-test` 门禁与合成环境全流程实测模式。
2. **完整实测 10 项严密负例与完整性探针（10/10 PASS）：**
   - **PROBE-01（密文篡改拦截）：** AES-256-GCM 备份包密文翻转任一字节，解密认证抛出异常，100% 阻断目标库写入（`STOP_NO_WRITE`）。
   - **PROBE-02（AuthTag 篡改拦截）：** 16 字节认证标签篡改，解密抛出认证失败异常，强阻断写入。
   - **PROBE-03（截断包拦截）：** 恢复信封少于 28 字节直接拦截，报错 `Encrypted backup envelope is truncated`。
   - **PROBE-04（明文转储哈希不符）：** 解密转储明文 SHA256 与清单哈希不匹配，强阻断恢复入库。
   - **PROBE-05（备份策略约束拦截）：** 非上海备份区（`ap-shanghai`）、未加密（`NONE`）、非合成标记（`SYNTHETIC_TEST_ONLY`）信封 100% 拒绝。
   - **PROBE-06（损坏镜像归档拦截）：** 损坏或截断的容器镜像 tarball 导入机检拦截，判定 `CORRUPTED_IMAGE_ARCHIVE`，零镜像残留。
   - **PROBE-07（镜像 Digest 篡改拦截）：** 镜像文件内容与发布清单 SHA256 指纹不符，判定 `IMAGE_DIGEST_MISMATCH`，强阻断容器导入。
   - **PROBE-08（未受信镜像/缺失签名拦截）：** 未在白名单的镜像仓库、缺失合规 tag、缺失发布签名的镜像清单判定 `UNTRUSTED_IMAGE_MANIFEST_REJECTED` 并拒绝导入。
   - **PROBE-09（迁移账本篡改拦截）：** 数据库已应用迁移校验和被篡改，`planMigrationForward` 立即判定 `CHECKSUM_MISMATCH`，安全缺省 `STOP_NO_WRITE` 阻断前滚。
   - **PROBE-10（迁移失败事务原子回滚）：** 模拟执行异常 DDL，`BEGIN ... COMMIT` 事务原子回滚，零孤立脏表残留，原迁移账本保持完好。
3. **RPO / RTO 实测与达标度量：**
   - 基线策略（`infra/security/deployment-security-baseline.json`）：
     - 关键数据 RPO 阈值：`criticalDataRpoSeconds = 900`（15 分钟）
     - 核心临床 RTO 阈值：`coreClinicalRtoSeconds = 14400`（4 小时）
   - 实测结果：备份导出与恢复验证时间远在阈值之内（毫秒级合成执行，超限测试 901s/14401s 正确判定失败），断言 `rpoPassed: true, rtoPassed: true, compliant: true`。
4. **安全底线与凭据防护：**
   - 所有执行与调用均经过 `assertNoSecretInArgv` 机检，严禁命令行携带密码（`-p<pwd>`、`--password`、`MYSQL_PWD=`、`PGPASSWORD=`）；
   - 零真实患者数据，零真实生产密钥，日志无脱敏泄露。
5. **工程与质量挂载：**
   - `package.json` 挂载 `"test:migration-backup-drill": "node infra/operations/recovery-lab/verify-migration-backup-drill.mjs --self-test"`；
   - 格式规范符合 Prettier，ESLint 0 错误 0 警告。

---

### 二、实际执行命令与回执

#### 1. 自测套件执行回执
```text
$ corepack pnpm test:migration-backup-drill
$ node infra/operations/recovery-lab/verify-migration-backup-drill.mjs --self-test
G1-05-C / ACI-0300 migration & backup recovery drill self-test: PASS (10/10 probes passed)
  [PROBE-01-CIPHERTEXT-CORRUPTION] Tampered AES-256-GCM backup ciphertext rejection: PASS
  [PROBE-02-AUTHTAG-CORRUPTION] Tampered AES-256-GCM authentication tag rejection: PASS
  [PROBE-03-TRUNCATED-ENVELOPE] Truncated backup envelope rejection (< 28 bytes): PASS
  [PROBE-04-PLAINTEXT-HASH-MISMATCH] Database dump plaintext digest mismatch rejection: PASS
  [PROBE-05-POLICY-ENVELOPE-REJECTION] Backup envelope policy constraints verification: PASS
  [PROBE-06-CORRUPTED-IMAGE-TARBALL] Corrupted container image archive tarball rejection: PASS
  [PROBE-07-IMAGE-DIGEST-MISMATCH] Container image digest tampering rejection: PASS
  [PROBE-08-UNTRUSTED-IMAGE-MANIFEST] Untrusted image repository and missing signature rejection: PASS
  [PROBE-09-MIGRATION-CHECKSUM-TAMPER] Database migration checksum tampering rejection: PASS
  [PROBE-10-TRANSACTION-ATOMIC-ROLLBACK] Migration failure atomic rollback verification: PASS
```

#### 2. 全量演练模式结构化输出
```json
{
  "schemaVersion": "1.0.0",
  "workItemId": "ACI-0300",
  "slug": "MIG-BACKUP-01",
  "group": "G1-05-C",
  "status": "PASS",
  "classification": "SYNTHETIC_NO_PATIENT_DATA",
  "evidenceGrade": "TESTED",
  "productionReady": false,
  "measuredObjectives": {
    "measuredRpoSeconds": 0,
    "measuredRtoSeconds": 0,
    "rpoThresholdSeconds": 900,
    "rtoThresholdSeconds": 14400,
    "rpoPassed": true,
    "rtoPassed": true,
    "compliant": true
  },
  "negativeProbes": {
    "totalProbes": 10,
    "allPassed": true
  },
  "securityGuards": {
    "secretFreeArgvEnforced": true,
    "safeDefaultStopNoWriteEnforced": true,
    "noPatientDataUsed": true
  }
}
```

#### 3. 关联恢复与迁移测试套件全通
- `corepack pnpm test:recovery-drill`：PASS
- `corepack pnpm test:migration-lab`：PASS
- `corepack pnpm test:offsite-restore`：PASS

#### 4. 代码质量与格式化门禁
- `npx prettier --check infra/operations/recovery-lab/verify-migration-backup-drill.mjs package.json`：PASS
- `npx eslint infra/operations/recovery-lab/verify-migration-backup-drill.mjs`：PASS（0 errors, 0 warnings）

---

### 三、边界与未做事项（Boundaries & Non-Goals）

1. 本演练为本地合成隔离环境与策略自检套件，不包含向公网生产服务器发起破坏性写操作；
2. 真实云端 KMS 密钥托管与上海对象存储（COS）真实通道维持 `WITHHELD`；
3. 上线门禁 `GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 严格有效；
4. 实施主体不进行自我最终验收，交由独立 AI（`codex@host`）复核与项目所有者签收。
