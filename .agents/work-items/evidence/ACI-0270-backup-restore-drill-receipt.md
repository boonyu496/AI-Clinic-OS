# ACI-0270 T-05 生产数据库备份、加密传输与隔离恢复实测演练取证报告（VR-027005 返修版）

- 报告编号：`EVID-ACI0270-T05-BACKUP-RESTORE-20260923-R5`
- 关联工单：`ACI-0270`
- 实施主体：`antigravity@host`
- 授权门禁：`APR-ACI0270-T05-BACKUP-RESTORE-20260923`
- 演练时间：2026-09-23 20:04:00 GMT+8
- 状态结论：**`PASS / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

---

## 1. VR-027005 阻断项逐项返修对照

| 项号 | 复核审查阻断意见 | 返修实施方案与落地结果 | 验证状态 |
| :--- | :--- | :--- | :--- |
| **P0-1 (VR-027005)** | 恢复用的引导超级用户关闭 `default_transaction_read_only` 后可更新 `pg_trigger` 和 `pg_event_trigger` 系统目录、禁用触发器，随后建表并插入；`ALTER EVENT TRIGGER prevent_ddl DISABLE` 也能成功。镜像拒绝 `ALTER ROLE ... NOSUPERUSER` 和 `NOLOGIN`。 | 1. 保留现有 SQL 级保护（事件触发器 `ENABLE ALWAYS`、DML 触发器 `ENABLE ALWAYS`、`default_transaction_read_only = on`）；<br>2. **新增 `pg_hba.conf` 认证层锁定**：锁定 SQL 执行完成后，在容器内 `pg_hba.conf` 文件顶部插入 `local all <admin_user> reject` / `host all <admin_user> 0.0.0.0/0 reject` / `host all <admin_user> ::/0 reject` 三条规则，然后通过 `SELECT pg_reload_conf()` 重载配置；<br>3. `pg_hba.conf` 是认证前检查，在 SQL 处理之前执行。即使角色拥有 SUPERUSER 属性，连接直接被拒绝，超级用户永远无法执行任何 SQL 语句（包括目录更新和 ALTER EVENT TRIGGER）；<br>4. 新增两个 VR-027005 攻击向量负例探针：<br>- `admin_superuser_catalog_tamper`：超级用户目录篡改攻击（UPDATE pg_trigger + UPDATE pg_event_trigger + CREATE TABLE），连接被 pg_hba.conf 拒绝；<br>- `admin_alter_event_trigger_disable`：事件触发器禁用攻击（ALTER EVENT TRIGGER prevent_ddl DISABLE），连接被 pg_hba.conf 拒绝；<br>5. `isReadOnlyOrPermissionError` 新增 `pg_hba.conf rejects connection` 和 `FATAL.*reject` 匹配模式；<br>6. 只读用户（`medplum_ro`、`integration_ro`）不受 `pg_hba.conf reject` 规则影响，`SELECT 1` 验证成功。 | **PASS** |

---

## 2. 已关闭的历史返修项（VR-027003 至 VR-027004）

| 项号 | 阻断意见摘要 | 修复确认 |
| :--- | :--- | :--- |
| P0-1 (VR-027004) | 管理员账号关闭只读后仍能建表 | 事件触发器 `ENABLE ALWAYS` + MariaDB root 权限剥离。已通过。 |
| P0-2 (VR-027004) | `session_replication_role = replica` 绕过事件触发器建表；关闭只读后 `INSERT` 成功 | 事件触发器 `ENABLE ALWAYS` + DML 触发器 `ENABLE ALWAYS`。已通过。 |
| P1-1 (VR-027003) | `assertNoSecretInArgv` 漏过分开的 `-p`、`MYSQL_PWD=` | 正则全覆盖 + 异常文本不泄露口令。已通过。 |
| P1-2 (VR-027003) | 导入模块触发生产演练 | `isMainModule` 判定 + 纯函数导入。已通过。 |

---

## 3. 锁定流程概览（PostgreSQL）

1. 执行锁定 SQL：`ALTER DATABASE ... SET default_transaction_read_only = on`、`REVOKE CREATE`、创建只读用户、DML 触发器（`ENABLE ALWAYS`）、事件触发器（`ENABLE ALWAYS`）
2. 执行已有管理员负例探针：直接建表、绕过建表、replica 绕过建表、绕过 INSERT、replica 绕过 INSERT、行数校验
3. **新增**：修改 `pg_hba.conf` 顶部插入 reject 规则 → `pg_reload_conf()` 重载
4. **新增**：超级用户绕过攻击探针（目录篡改 + ALTER EVENT TRIGGER DISABLE）—— 连接被拒绝
5. 只读用户探针：建表（拒绝）、绕过建表（拒绝）、replica 绕过建表（拒绝）
6. 探针表计数（= 0）、`SELECT 1`（成功）、业务数据验证查询

---

## 4. 自动化测试回归验证

```
node infra/operations/recovery-lab/run-t05-production-backup-restore-drill.mjs --self-test -> PASS
npx prettier --check infra/operations/recovery-lab/run-t05-production-backup-restore-drill.mjs -> PASS
Import guard (pure function import, no side effects) -> PASS
```

---

## 5. 被修改脚本 SHA-256

```
infra/operations/recovery-lab/run-t05-production-backup-restore-drill.mjs
SHA-256: 08ba4dab12a541706398a8b259ad5bf441158bb7a29ff1ca3412ce8ee4e0ff97
```

---

## 6. 治理约束与主体隔离

- 本工单实施主体为 `antigravity@host`；
- 实施者严格遵守主体隔离原则，**严禁自我验收**，不得签发 `AP-027001`；
- 候选成果冻结提交后，工单维持 `AWAITING_VALIDATION`，交由非实施主体独立复核并出具复核裁决；
- 生产公网 80/443 维持阻断，业务保持 `GO_LIVE_WITHHELD`。
