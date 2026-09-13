# ACI-0209 R0 自验证

日期：2026-09-13

实施者：`cursor@host`

干净起点：`270aa1ea33aae1bb8a08afe01900e9612ba7a776`

UI 候选：`cursor/doctor-web-figma-pilot-20260913` @ `9610c872ab11d2eb015f082b189c338f7e778c4e`

工作分支：`cursor/aci-0209-doctor-pilot-r0`

## 核对范围

- 保护 cursor@host 未提交 Doctor Web 候选。
- 固定干净起始 SHA。
- 建立 ACI-0210 / ACI-0211。
- 不迁移密钥运行时代码。

## 实际检查

- `git diff --name-only -- services/integration apps/doctor-web/src/auth/oidc-client.ts`：空（无运行时密钥代码、无 oidc-client 改动）。
- 未创建 `D03-P0-*.md`。
- `node .agents/scripts/check-governance.mjs`：PASS，agents=13，schemas=5。
- `node .agents/scripts/check-work-items.mjs`：PASS。
- `node .agents/scripts/check-handoffs.mjs`：PASS，tasks=84。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- `git diff --check`：PASS。
- focused Prettier：PASS（本切片改动文件 unchanged after write）。

未运行应用单测、E2E 或生产构建：R0 不把已归档 UI 重标为新的运行时验收，也不迁移 Integration。

证据上限：`IMPLEMENTED_CANDIDATE` / `AWAITING_VALIDATION`。不是独立复核，不是 `PRODUCTION-READY`。
