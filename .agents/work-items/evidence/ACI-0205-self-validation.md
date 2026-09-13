# ACI-0205 T-08 现场走查自验证（实施者，不是独立验收）

- 实施者：`cursor@host`
- 建议独立复核者：`antigravity@host`
- 交付基线：`delivery/dlv00-clean-baseline@7ec7a63ef69567783bebd480a01d96483b343f3f`
- 隔离工作树：`C:/Temp/aci0205-t08-walkthrough`
- 隔离分支：`cursor/aci-0205-t08-walkthrough`
- 时间：2026-09-13 +08:00
- 证据上限：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`

## 已证明的软件行为

- D-06B 保持设备无关。型号绑定与厂商 SDK 被拒绝。
- 扫码自动发药/收费被拒绝。打印重试不得改写来源。
- 医生签字与现场完成宣称 WITHHELD。
- 未勾选 T-08 完成。

## 实际检查

- `test:field-walkthrough`：1 file / 4 tests PASS。
- integration typecheck PASS。
- 敏感日志 PASS。
- 治理三检 PASS（tasks=71）。

## 未运行

- 未接真实打印机/扫码枪，未获医生现场签字。

## 结论

`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。T-08 复选框不得关闭。
