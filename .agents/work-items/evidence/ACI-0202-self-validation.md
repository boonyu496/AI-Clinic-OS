# ACI-0202 T-05 异地隔离恢复自验证（实施者，不是独立验收）

- 实施者：`cursor@host`
- 建议独立复核者：`antigravity@host`（非 `cursor@host`）
- 交付基线：`delivery/dlv00-clean-baseline@7ec7a63ef69567783bebd480a01d96483b343f3f`
- 隔离工作树：`C:/Temp/aci0202-t05-restore`
- 隔离分支：`cursor/aci-0202-t05-restore`
- 时间：2026-09-13 +08:00
- 证据上限：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`

## 已证明的软件行为

- 主运行针脚为成都 `ap-chengdu`，备份针脚为上海 `ap-shanghai`，加密 `AES-256-GCM`；KMS 与对象存储保持 `WITHHELD`。
- 临床 / 经营 / Integration 三套信封分系统隔离恢复；混装信封失败关闭。
- 隔离实验室只读恢复；生产目标恢复被拒绝。
- 散列不一致、纸质未对账、last-write-wins 均失败关闭。
- 人类授权后的恢复写入仍标为 `RESUME_WRITES_SYNTHETIC_ONLY`，`productionReady: false`。
- 生产环境 RPO/RTO 宣称与 `PRODUCTION-READY` 宣称被拒绝。
- 未连接上海 COS 或生产 KMS，未重开 D-02，未勾选 T-05 完成。

## 实际检查

- `corepack pnpm --filter @ai-clinic/integration run test:offsite-restore`：1 file / 8 tests PASS。
- `corepack pnpm --filter @ai-clinic/integration typecheck`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选源码与文档 Prettier：PASS。
- 治理三检：`check-governance.mjs` PASS；`check-work-items.mjs` PASS；`check-handoffs.mjs` PASS（tasks=71）。

## 未运行、未证明或未授权

- 未接通上海 COS、生产 KMS 或实测生产 RPO/RTO。
- 未导入真实患者数据，未对 Medplum/ERPNext 做全量异地恢复。
- 未自我最终验收、merge、push 或 deploy。
- T-05 复选框保持未勾选。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

T-05 复选框不得关闭。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。
