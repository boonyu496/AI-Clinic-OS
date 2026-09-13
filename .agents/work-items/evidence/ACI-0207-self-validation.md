# ACI-0207 T-10 发布工件自验证（实施者，不是独立验收）

- 实施者：`cursor@host`
- 建议独立复核者：`antigravity@host`
- 交付基线：`delivery/dlv00-clean-baseline@7ec7a63ef69567783bebd480a01d96483b343f3f`
- 隔离工作树：`C:/Temp/aci0207-t10-release`
- 隔离分支：`cursor/aci-0207-t10-release`
- 时间：2026-09-13 +08:00
- 证据上限：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`；当前 RC 审计上限 `TESTED`

## 已证明的软件行为

- 历史 ACI-0151/0152 保持 THEN-only。
- 镜像 digest、SBOM、许可证清单 WITHHELD。
- 迁移清单目录化 `0001`～`0029`，不是冻结生产镜像。
- T-10 完成与 `PRODUCTION-READY` 宣称被拒绝。
- 未勾选 T-10 完成。

## 实际检查

- `test:release-supply-chain`：1 file / 4 tests PASS。
- integration typecheck PASS。
- `scan:sensitive-logs` PASS。
- 治理三检 PASS（tasks=71）。
- `corepack pnpm audit:dependencies`（`pnpm audit --prod --audit-level=high`）：`No known vulnerabilities found`，EXIT 0。上限 `TESTED`。

## 未运行 / 未产出

- 未生成随 RC 冻结的 SBOM。
- 未固定生产镜像 digest。
- 未冻结第三方许可证清单。

## 结论

`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。T-10 复选框不得关闭。不得写成 `PRODUCTION-READY`。
