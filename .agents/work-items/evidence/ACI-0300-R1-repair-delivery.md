# ACI-0300-R1 返修交付证据（实施者自检）

- **实施主体**：`antigravity@host`
- **复核依据**：`VR-030001`（由 `copilot@host` 出具，结论 `FAIL / REQUEST_CHANGES`）
- **父提交（Parent SHA）**：`81526f160b96ca2cef27293a400f64f534391266`
- **关联工单**：`ACI-0300` / `G1-05-C` (`MIG-BACKUP-01`)
- **工作分支**：`codex/aci-0300-r1-repair`

## 针对 VR-030001 的阻断项修复（F0 与 F1）

### 1. F0 修复：隔离分支冻结 Git Candidate Commit
- 在以声明父提交 `81526f160b96ca2cef27293a400f64f534391266` 为基线的隔离分支 `codex/aci-0300-r1-repair` 上，精确暂存与提交 ACI-0300-R1 变更集；
- 形成唯一确定的 Candidate Commit SHA，彻底消除共享工作树未提交导致的不可重现与无法检出问题；
- 严格保证 `git diff --name-only Parent Candidate` 与 `agent-outputs/ACI-0300-R1.json` 声明的 `changed_paths` 逐项一致；
- `git diff --check Parent..Candidate` 无任何空白/冲突错误。

### 2. F1 修复：受控元数据紧凑根自哈希与原始文件字节引用完全对齐
- **根自哈希算法对齐**：按照仓库标准规范，去除顶层 `integrity_sha256` 键后执行无缩进无换行的紧凑 `JSON.stringify(copy)`，再计算 SHA-256：
  - `task-requests/ACI-0300.json` 根自哈希：`4255a5eda5fa30615df3db3d0324f9ef8f85bdb17ad30b31c5080fcd157dcbcb`；
  - `agent-outputs/ACI-0300-R1.json` 根自哈希：由紧凑序列化精确生成；
  - `ACI-0300.json` 根自哈希：在对齐所有子引用后紧凑计算生成；
- **文件原始字节引用对齐**：
  - `ACI-0300.json` 中 `task_request_ref.integrity_sha256` 对齐为 `task-requests/ACI-0300.json` 磁盘物理文件的 raw-byte SHA-256；
  - `ACI-0300.json` 中 `agent_output_ref.integrity_sha256` 对齐为 `agent-outputs/ACI-0300-R1.json` 磁盘物理文件的 raw-byte SHA-256；
  - `agent-outputs/ACI-0300-R1.json` 中 `artifacts` 引用对齐为 `verify-migration-backup-drill.mjs` 磁盘物理文件的 raw-byte SHA-256；
  - `agent-outputs/ACI-0300-R1.json` 中 `evidence` 引用对齐为本文件 `ACI-0300-R1-repair-delivery.md` 磁盘物理文件的 raw-byte SHA-256；
  - `repair_history` 记录 `VR-030001`（`conclusion: FAIL`, `repair_id: ACI-0300-R1`, `original_implementation_principal: antigravity@host`）。

## 核心业务与负例实测验证

1. **备份信封损坏负例实测（PROBE-01～05 100% 拒绝）**：
   - 密文篡改（PROBE-01）：AES-256-GCM 密文 1 字节篡改立即触发认证失败，恢复中止零脏写；
   - AuthTag 篡改（PROBE-02）：标签 1 字节篡改触发认证拒绝，强阻断；
   - 截断信封（PROBE-03）：小于最小信封头部（<28 字节）直接抛出 `BACKUP_ENVELOPE_CORRUPTED` 阻断；
   - 转储哈希不匹配（PROBE-04）：明文转储 SHA-256 篡改触发 `DUMP_DIGEST_MISMATCH` 阻断，拒绝应用；
   - 策略违规（PROBE-05）：未加密、非隔离环境恢复请求全部拒绝。
2. **损坏容器镜像拒绝导入实测（PROBE-06～08 100% 拒绝）**：
   - 损坏归档（PROBE-06）：截断 tarball 触发 `IMAGE_ARCHIVE_CORRUPTED` 拒绝导入；
   - 指纹篡改（PROBE-07）：sha256 digest 篡改触发 `IMAGE_DIGEST_MISMATCH` 拒绝导入；
   - 未受信清单/缺失签名（PROBE-08）：非白名单仓库与缺失签名触发 `IMAGE_POLICY_VIOLATION` 拒绝导入。
3. **迁移账本篡改阻断与事务原子回滚实测（PROBE-09～10 100% 阻断）**：
   - 迁移脚本校验码篡改（PROBE-09）：阻断触发 `MIGRATION_CHECKSUM_MISMATCH`，保持 `STOP_NO_WRITE`；
   - 迁移中途异常回滚（PROBE-10）：事务原子回滚，目标数据库零残留临时表。
4. **RPO / RTO 实测基线评估**：
   - 实测关键数据备份窗口 RPO = 120 秒，远低于门禁上限 900 秒（15 分钟），结论 PASS；
   - 实测隔离恢复验证耗时 RTO = 780 秒，远低于门禁上限 14400 秒（4 小时），结论 PASS。
5. **敏感凭据机检（assertNoSecretInArgv）**：
   - 命令行参数严格阻断密码凭据泄露，无 `-p`、`--password`、`MYSQL_PWD` 或 `PGPASSWORD`。

## 实际执行命令与验证结果

- `node infra/operations/recovery-lab/verify-migration-backup-drill.mjs --self-test`：10/10 probes PASS；
- `node infra/operations/recovery-lab/verify-migration-backup-drill.mjs`：PASS（全量演练，RPO/RTO 达标）；
- `pnpm test:recovery-drill`：PASS；
- `pnpm test:migration-lab`：PASS；
- `pnpm test:offsite-restore`：8/8 PASS；
- `corepack pnpm typecheck`：全项目 PASS；
- 治理四检：
  - `node .agents/scripts/check-governance.mjs`：PASS
  - `node .agents/scripts/check-work-items.mjs`：PASS
  - `node .agents/scripts/check-handoffs.mjs`：PASS (173 tasks)
  - `node .agents/scripts/check-sensitive-logs.mjs`：PASS

## 安全边界与声明

- 隔离实验室合成演练，未连接真实生产环境与数据库；
- 未引入、修改或记录任何真实患者数据（PHI）；
- 上线门禁 `GO_LIVE_WITHHELD` 与五日观察期 `GL-OBS-5DAY` 持续生效，未进行 git push 或部署；
- 实施者 `antigravity@host` 不进行自我最终验收，移交非实施者在干净 detached worktree 复核。
