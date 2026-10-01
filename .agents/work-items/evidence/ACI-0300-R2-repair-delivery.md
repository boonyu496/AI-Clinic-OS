# ACI-0300-R2 返修交付证据（实施者自测）

- 实施主体：`codex@host`；父提交：`124fe3c8b453ac69ecb8312a5f8b036addc7325e`；独立复核报告 `VR-030002` 保留为 `FAIL / REQUEST_CHANGES`。
- F1：补入原始 `ACI-0299` 所有者验收 JSON/MD 与 `VR-029902` JSON/MD，保持字节与原始引用哈希一致。
- F2：真实隔离 PostgreSQL `pg_dump -Fc`、AES-256-GCM 加密、`pg_restore` 和 3 条合成记录哈希一致；密文、认证标签、截断、明文摘要、地区和加密策略 6 个负例均在目标库写入前拒绝，逐次查询目标表为零。
- F3：真实 Docker `save`、tar 结构与摘要校验、Ed25519 签名校验、`load` 成功路径；7 个损坏/伪造输入在导入前拒绝，唯一实验镜像标签和相关容器最终为零。
- F4：隔离 PostgreSQL 应用 62 个迁移，验证二次应用幂等、账本摘要篡改强阻断、失败 SQL 事务回滚后无残留表；重复账本行在规划器层强阻断。
- F5：隔离实验按最后受保护写入到加密备份完成计 RPO `0.891s`，按恢复启动到目标库记录核对完成计 RTO `6.617s`，分别低于 `900s`、`14400s`。完整结构化记录见 `ACI-0300-R2-isolated-lab.json`。这些数字仅对应本机隔离合成实验。
- F6：三个实际子进程入口均执行参数凭据检查；`psql -p 5432` 合法端口不再误报，MySQL/MariaDB 附着式 `-pSecret`、`--password`、密码环境赋值参数及运行时已知口令均拒绝。

实际执行：`verify-migration-backup-drill.mjs --self-test` 11 项通过；默认完整实验通过（备份负例 6、镜像负例 7、迁移 62）；`run-recovery-drill.mjs --self-test` 与 `run-migration-lab.mjs --self-test` 通过。其余格式、静态与治理检查结果记录在本轮交接。

边界：仅合成 PostgreSQL 和本机 Docker；未验证真实 Medplum/ERPNext、MariaDB、COS/KMS、远端恢复、生产拓扑或患者数据。实验签名密钥为临时生成，不能代表生产镜像发布信任根。实施者自测不构成独立复核或所有者验收；`GO_LIVE_WITHHELD` 和 `GL-OBS-5DAY` 不变。
