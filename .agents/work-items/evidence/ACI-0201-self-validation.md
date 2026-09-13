# ACI-0201 T-04 监控告警运营自验证（实施者，不是独立验收）

- 实施者：`cursor@host`
- 建议独立复核者：`antigravity@host`（非 `cursor@host`）
- 交付基线：`delivery/dlv00-clean-baseline@7ec7a63ef69567783bebd480a01d96483b343f3f`
- 隔离工作树：`C:/Temp/aci0201-t04-alert-ops`
- 隔离分支：`cursor/aci-0201-t04-alert-ops`
- 时间：2026-09-13 +08:00
- 证据上限：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`

## 已证明的软件行为

- 最小目录覆盖审计失败、`CLINICAL_WRITE_OUTCOME_UNKNOWN`、库存/收费 UNKNOWN、备份失败、磁盘压力和证书到期。
- 同一人兼任确认仍须留下停写记录；夜间替补不能做 L5；15 分钟后升级 `alternate-escalation-contact-01`（仅停写）。
- 告警记录 append-only、365 天、无 PHI；证件号形态演练载荷被拒绝。
- 生产 webhook/短信返回 `UNAVAILABLE_PRODUCTION_CHANNEL`。合成演练不宣称 `PRODUCTION-READY`。
- 未写入电话号码，未重开 D-02，未装配 Prometheus/Kubernetes。

## 实际检查

- `corepack pnpm --filter @ai-clinic/integration run test:alert-ops`：1 file / 8 tests PASS。
- `corepack pnpm --filter @ai-clinic/integration typecheck`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选源码与文档 Prettier：PASS。
- 治理三检：`check-governance.mjs` PASS；`check-work-items.mjs` PASS；`check-handoffs.mjs` PASS（tasks=71）。

## 未运行、未证明或未授权

- 未接通生产监控通道、短信或 webhook。
- 未实测 15 分钟 SLA、真实磁盘/证书探针或上海备份失败注入（备份演练仍属 T-05）。
- 未自我最终验收、merge、push 或 deploy。
- T-04 复选框保持未勾选。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

T-04 复选框不得关闭。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。
