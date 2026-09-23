# ACI-0270 T-05 独立复核报告

- 报告编号：`VR-027007`
- 工单：`ACI-0270`
- 风险：`HIGH`
- 实施主体：`codex@host`（本候选；此前实施为 `antigravity@host`）
- 独立复核主体：`cursor@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-23 20:54–20:58 +08:00
- Candidate Commit：`99a4445c726752ca5e469499d706b8a7a5c07573`
- Parent Commit：`9a401570432e4ae71d677ccd0cc2e616336fb777`
- 其后提交：`0c1d83b7b6af4e010cf7e8f4db3f369fdd50b78a` 只更新交接和在岗锁，不改演练脚本
- 复核工作树：`C:\Temp\clinic-aci0270-review-99a4445`，detached；`git diff --check` 无输出
- 被审脚本 SHA-256：`b5efbcddb23caaef7c6d979531663caa8ceb2a427349a79a1ac7bf0f906ad640`
- 旧裁决：`VR-027006 FAIL` 仍只针对 `54c1f625b8b031060d3ff1f975597c62cfa8b73d`

## 裁决

**`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**

`VR-027006` 要求的认证层锁定在 PostgreSQL 16 的 `medplum` 和 PostgreSQL 17 的 `clinic_int` 上成立。脚本导出的改写命令把 `pg_hba.conf` 写成 `postgres:postgres`、模式 `600`。重载前三条 reject 规则可以解析，错误数为 0。重载后新的管理员会话得到明确的 `pg_hba.conf rejects connection`。`pg_reload_conf()` 返回真的同时，新连接拒绝和服务器日志一起作为生效证据。日志没有 `pg_hba.conf was not reloaded`。

`VR-027004` 的语句在改写 `pg_hba.conf` 之前仍然失败：关闭只读默认值后的建表、replica 下的建表、关闭只读默认值后的 `INSERT`、replica 下的 `INSERT`。已有行数保持 1，探针表数量为 0。只读用户 `SELECT 1` 成功。`127.0.0.1` 上的管理员连接同样被拒绝。

本裁决不签署 `AP-027001`，不解除 `GO_LIVE_WITHHELD`，也不把生产持续 RPO、上海 COS、云 KMS 或生产就绪标为完成。

## 独立取证

镜像 digest 与 Compose 一致。容器没有映射主机端口。改写命令来自候选脚本导出的 `buildPostgresHbaRejectCommand`，不是复核者另写的一份。

候选集成测试 `test-t05-postgres-hba-lockdown.mjs` 由复核者在 detached 工作树执行，`target-medplum` 与 `target-integration` 均为 PASS。复核者另起空库，先装上事件触发器和表触发器，再执行同一改写命令。两段超级用户攻击在新会话里于执行 SQL 之前被拒绝。

自测、候选树治理检查、这两个脚本的 Prettier 和 ESLint 通过。导入该模块没有启动生产演练。

## 交给所有者的门禁

所有者可以审阅本报告。签署 `AP-027001`、复跑完整三流生产恢复、测量生产持续 RPO、开通上海 COS 或云 KMS、开放公网端口，都不在本复核的授权内。

## 未验证边界

- 本轮没有复跑三流生产 dump 与恢复。
- MariaDB 锁定和 argv 探测器没有重跑。
- 全仓类型检查、全仓单元测试和生产构建没有重跑。
- 没有读取患者、员工、处方、收费或库存记录。
- 生产持续 RPO 仍是 `UNMEASURED_PRODUCTION_OBJECTIVE`。上海 COS、云 KMS 与生产就绪继续 `WITHHELD`。
- 物理复制协议连接本轮没有重测。

## 证据等级

隔离空库上的真实 PostgreSQL 16 与 17 负例为真实外部集成级。不构成端到端生产演练，也不构成生产就绪。
