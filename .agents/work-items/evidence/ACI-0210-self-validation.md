# ACI-0210 R1 治理自验证

日期：2026-09-13

实施者：`cursor@host`

工作分支：`cursor/aci-0209-doctor-pilot-r0`

## 核对范围

- D-03 仍在唯一人类决策包第 6 节。
- 密钥仅 `PLATFORM_ADMIN`；诊所管理员只读脱敏状态。
- ADR-031 为 Proposed。
- 未创建 `D03-P0-*.md`。
- 未改 `clinic-p0-core-v1.json`。
- 未改 `services/integration`。

## 实际检查

- 决策包第 6 节状态：`ENABLE_LATER / RUNTIME_LOCKED / KEYS_VIA_PLATFORM_ADMIN / OWNER_APPROVED / DO_NOT_REOPEN / NOT_GO_LIVE`。
- ADR-031 文内状态：`Proposed — ACI-0210 governance candidate; not runtime-migrated`。
- `git diff --name-only -- services/integration`：空。
- `clinic-p0-core-v1.json`：未修改。
- 未创建 `D03-P0-*.md`。
- `node .agents/scripts/check-governance.mjs`：PASS，agents=13，schemas=5。
- `node .agents/scripts/check-work-items.mjs`：PASS。
- `node .agents/scripts/check-handoffs.mjs`：PASS，tasks=84。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- `git diff --check`：PASS。
- focused Prettier：PASS。

未运行 Integration 权限负向套件：属于 ACI-0211，当前 BLOCKED。

证据上限：`IMPLEMENTED_CANDIDATE` / `AWAITING_VALIDATION`。ADR 不是 Accepted。不是 `PRODUCTION-READY`。
