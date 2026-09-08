# ADR-022：审计覆盖汇总与敏感日志扫描门禁

- **状态：** `Accepted — ACI-0142 development/test scope only`
- **日期：** 2026-09-08
- **关联工作包：** SEC-01 ACI-0142
- **决策依据：** 项目所有者书面指令「开始继续执行SECSEC-01」。交付队列人类门禁为「安全审查签字」，本切片只授权 development/test 覆盖汇总与日志扫描，不构成生产安全签字。候选仍须非实施者独立复核。队列原稿编号 `ACI-0133` 已用于 salvage 评估，实现工单为 `ACI-0142`。

## 背景与问题

W12–14 的 SEC-01 是汇总而非首次实现审计/脱敏/权限。各业务包已增量交付敏感读写审计与 fail-closed，但缺少一份可测试的覆盖目录，也缺少阻止普通日志写入 PHI/secret 的 CI 门禁。若把 TLS/备份/端口扫描混进本切片，会超出 2–5 日单一垂直结果。

## 决策

1. **覆盖目录是证据，不是第二套审计存储。** `AUDIT_COVERAGE_CATALOG` 列出既有事件、源文件与 fail-closed 测试。缺口必须带 owner 与停止条件。本切片不新开临床或财务状态机。
2. **运营日志与审计分离。** 运营日志 best-effort，失败不得阻断诊疗，也不得替代审计写入。高风险正式动作仍在审计失败时 503 fail-closed。
3. **普通日志必须脱敏。** Pino redaction paths 覆盖 authorization、cookie、token、password、`DATABASE_URL`。意外错误不写 stack；消息经 `redactSensitiveText`。
4. **扫描门禁失败即失败。** `pnpm scan:sensitive-logs` 扫描 `apps/`、`services/`、`packages/` 生产源，禁止 `console.log/info/debug`、请求体 JSON.stringify、连接串口令与 JWT 字面量。夹具含合成 PHI 必须失败。门禁接入 `pnpm verify` 与 CI。
5. **CHK 遗留分流。** 本切片关闭审计覆盖汇总与敏感日志扫描遗留。TLS/secret/备份/端口扫描留给 ACI-0134；迁移回滚留给 ACI-0135。
6. **审计查询/导出仍禁止。** 规范要求查询审计自身也要审计；在该事件落地前不得提供审计导出 API。

## 备选方案与取舍

| 方案                          | 结论 | 原因                             |
| ----------------------------- | ---- | -------------------------------- |
| 本切片补齐全部缺失审计事件    | 拒绝 | 超出汇总范围，会新开状态机       |
| 把 TLS/备份/端口扫描一并做完  | 拒绝 | 属于 ACI-0134                    |
| 运营日志失败关闭请求          | 拒绝 | 日志不得阻断手工就诊             |
| 允许 console.log 再靠人工审   | 拒绝 | CHK-06/10 要求扫描门禁           |
| 整分支吸收 observability 抢救 | 拒绝 | 含过期处方草稿，只能吸收脱敏日志 |

## 数据、权限、临床安全与运营影响

临床事实仍在 Medplum，经营事实仍在 ERPNext。覆盖目录与运营日志不是患者记录。权限与审计 fail-closed 语义不变。护士仍不能签方。本切片不授权生产启用。

## 迁移、回滚与验证证据

- 无数据库迁移。
- 验证：覆盖目录源文件存在且含事件名；扫描夹具失败/干净树通过；授权头与 cookie 不出现在普通日志；typecheck/lint/test/build/治理三检。不得声称 INTEGRATION-VERIFIED、E2E-VERIFIED 或 PRODUCTION-READY。
