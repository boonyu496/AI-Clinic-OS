# ACI-0206 T-09 live 注入自验证（实施者，不是独立验收）

- 实施者：`cursor@host`
- 建议独立复核者：`antigravity@host`
- 交付基线：`delivery/dlv00-clean-baseline@7ec7a63ef69567783bebd480a01d96483b343f3f`
- 隔离工作树：`C:/Temp/aci0206-t09-live-reliability`
- 隔离分支：`cursor/aci-0206-t09-live-reliability`
- 时间：2026-09-13 +08:00
- 证据上限：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`

## 已证明的软件行为

- ACI-0187 合成矩阵保持已记录基线。
- live PostgreSQL/Medplum/ERPNext 注入被拒绝。
- 同一幂等键不同载荷失败关闭；自动修复被拒绝。
- T-09 完成宣称 WITHHELD。
- 未勾选 T-09 完成。

## 实际检查

- `test:live-reliability`：1 file / 4 tests PASS。
- integration typecheck PASS。
- 敏感日志 PASS。
- 治理三检 PASS（tasks=71）。

## 未运行

- 未对真实 PostgreSQL、Medplum 或 ERPNext 做故障注入。
- 未重跑 ACI-0187 `test:t09-reliability`（本切片不重写该矩阵）。

## 结论

`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。T-09 复选框不得关闭。
