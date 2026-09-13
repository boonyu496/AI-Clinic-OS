# ACI-0203 T-06 生产平台装配自验证（实施者，不是独立验收）

- 实施者：`cursor@host`
- 建议独立复核者：`antigravity@host`（非 `cursor@host`）
- 交付基线：`delivery/dlv00-clean-baseline@7ec7a63ef69567783bebd480a01d96483b343f3f`
- 隔离工作树：`C:/Temp/aci0203-t06-platform`
- 隔离分支：`cursor/aci-0203-t06-platform`
- 时间：2026-09-13 +08:00
- 证据上限：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`

## 已证明的软件行为

- 主运行针脚为成都 `ap-chengdu` Docker Compose；Kubernetes、生产 DNS 与现场装配保持禁止/WITHHELD。
- 六件套组件：Medplum、ERPNext/Marley、PostgreSQL、Dex、Integration、clinic ERP 映射。缺件时写入失败关闭。
- 实验室 fixture `AI Clinic Synthetic` 不得当生产映射；凭据只登记版本，密钥材料被拒绝。
- 北京预览站升生产被拒绝。真实患者导入返回 `T07_REQUIRED`。
- 合成认证/contract/幂等/对账/降级只记录 `TESTED`，`productionReady: false`。
- 未 SSH 成都或北京主机，未改 DNS，未重开 D-02，未勾选 T-06 完成。

## 实际检查

- `corepack pnpm --filter @ai-clinic/integration run test:production-platform`：1 file / 9 tests PASS。
- `corepack pnpm --filter @ai-clinic/integration typecheck`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选源码与文档 Prettier：PASS。
- 治理三检：`check-governance.mjs` PASS；`check-work-items.mjs` PASS；`check-handoffs.mjs` PASS（tasks=71）。

## 未运行、未证明或未授权

- 未登录或装配成都生产 CVM。
- 未把北京预览站升为生产，未改 `clinic.boonai.cn` DNS。
- 未导入真实患者数据。
- 未自我最终验收、merge、push 或 deploy。
- T-06 复选框保持未勾选。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

T-06 复选框不得关闭。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。
