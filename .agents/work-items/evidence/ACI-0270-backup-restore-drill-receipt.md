# ACI-0270 T-05 恢复演练：VR-027006 返修补充取证

- 报告编号：`EVID-ACI0270-T05-BACKUP-RESTORE-20260923-R6`
- 关联工单：`ACI-0270`
- 实施主体：`antigravity@host`（未提交初稿）；`codex@host`（经所有者授权接管并完成返修）
- 授权门禁：`APR-ACI0270-T05-BACKUP-RESTORE-20260923`
- 本轮本机隔离测试：2026-09-23 20:35–20:46 GMT+8
- 状态结论：**`LOCAL_HBA_INTEGRATION_TEST_PASS / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**。这是实施者自测，不改写 `VR-027006 FAIL`，也不构成完整三流恢复或独立验收。

---

## 1. VR-027006 阻断项逐项返修对照

| 项号 | 复核审查阻断意见 | 返修实施方案与落地结果 | 验证状态 |
| :--- | :--- | :--- | :--- |
| **P0-1 (VR-027006)** | 旧候选写出 `root:root 0600`；`pg_reload_conf()` 返回真但服务器没有装入规则。 | 1. 临时文件在替换前设为 `postgres:postgres 0600`，替换后检查属主和模式；<br>2. 用 `pg_hba_file_rules` 检查前三行是 local、IPv4、IPv6 三条准确的 reject，且全文件解析错误数为 0；<br>3. 重载返回 `t` 后，新的本地管理员会话必须得到明确的 `pg_hba.conf rejects connection`，其他权限错误不算通过；<br>4. 用同一命令构造函数在 PostgreSQL 16/17 官方镜像上实测两段攻击被拒绝、行数 1、探针表 0、只读查询成功且重载日志无失败。 | **本机隔离测试 PASS；待独立复核** |

---

## 2. 既有复核事实（不作为本轮新增验收）

| 项号 | 阻断意见摘要 | 修复确认 |
| :--- | :--- | :--- |
| P0-1 (VR-027005) | 超级用户修改 pg_trigger/pg_event_trigger 后写入成功；ALTER EVENT TRIGGER DISABLE 成功 | 本轮隔离空库在 HBA 锁定后两段攻击连接均被拒绝；完整恢复流程待独立复核。 |
| P0-1/P0-2 (VR-027004) | replica 建表、关闭只读后建表和 INSERT | `VR-027006` 已独立确认旧候选在改写 HBA 之前拒绝这些语句；本轮未修改该 SQL 保护段。 |
| P1-1/P1-2 (VR-027003) | argv 探测器和模块导入守卫 | 本轮未修改相关代码；自测及导入测试通过。 |

---

## 3. PostgreSQL 锁定流程（完整）

1. 执行锁定 SQL：`ALTER DATABASE ... SET default_transaction_read_only = on`、`REVOKE CREATE`、创建只读用户、DML 触发器（`ENABLE ALWAYS`）、事件触发器（`ENABLE ALWAYS`）
2. 执行已有管理员负例探针：直接建表、绕过建表、replica 绕过建表、绕过 INSERT、replica 绕过 INSERT、行数校验
3. 在临时文件上写入 reject 规则并设为 `postgres:postgres 0600`，替换原文件并检查属主与模式
4. `pg_hba_file_rules` 检查三条规则与全文件零解析错误；`pg_reload_conf()` 重载后以 admin 用户发起新连接，要求明确的 HBA reject
5. 超级用户绕过攻击探针（目录篡改 + ALTER EVENT TRIGGER DISABLE）—— 连接被拒绝
6. 只读用户探针：建表（拒绝）、绕过建表（拒绝）、replica 绕过建表（拒绝）
7. 探针表计数（= 0）、`SELECT 1`（成功）、业务数据验证查询

---

## 4. 本轮实际验证

```
原始错误复现：PG16/17 均为 root:root 0600；pg_reload_conf()=t；新管理员 SELECT 1 成功；日志记录 pg_hba.conf was not reloaded。
node infra/operations/recovery-lab/test-t05-postgres-hba-lockdown.mjs -> PG16/17 PASS，测试容器、卷与网络已清理。
node infra/operations/recovery-lab/run-t05-production-backup-restore-drill.mjs --self-test -> PASS。
corepack pnpm test:recovery-drill / test:offsite-restore -> PASS（后者 8/8）。
corepack pnpm lint / typecheck / validate:agent-governance / validate:work-items / validate:handoffs -> PASS。
corepack pnpm scan:sensitive-logs / validate:deployment-security / test:production-platform -> PASS（后者 18/18）。
corepack pnpm format:check 与 git diff --check -> PASS。
```

---

## 5. 被修改脚本 SHA-256

```
infra/operations/recovery-lab/run-t05-production-backup-restore-drill.mjs
SHA-256: b5efbcddb23caaef7c6d979531663caa8ceb2a427349a79a1ac7bf0f906ad640
```

---

## 6. 治理约束与主体隔离

- 所有者已确认 `antigravity@host` 停止并授权 `codex@host` 接管未提交返修；两者均为实施主体，不能对本候选做最终独立验收。
- `VR-027006` 仍是针对旧候选 `54c1f625...` 的 `FAIL / REQUEST_CHANGES`。本轮未重跑生产三流 dump/restore、MariaDB 锁定、上海 COS/KMS 或生产持续 RPO。
- 新候选冻结后，工单维持 `AWAITING_VALIDATION`，交其他 AI 在干净 detached 工作树按 exact SHA 独立复核；不得签发 `AP-027001`。
- 生产公网 80/443 维持阻断，业务保持 `GO_LIVE_WITHHELD`。
