# ACI-0190 D-02 运维模型冻结自验证

日期：2026-09-12

实施者：`cursor@host`

基线：`delivery/dlv00-clean-baseline@93f1db322a44efe14718eaccccf3266430e91ddb`

叠放：ACI-0189 `381a04154324921573259f647b9a59d0945e88ee`

隔离工作树：`C:/Temp/aci0190-d02-ops-model`

分支：`cursor/aci-0190-d02-ops-model`

## 核对范围

- 按项目所有者书面确认冻结 P0 运维模型，并写成后续 AI 可遵守的文档工单。
- 与 D-01 同一人兼任；腾讯云现有标准账号/条款；成都主运行 + 上海加密备份；生产员工 IdP 为 Dex。
- 后续 AI 入口为 `docs/governance/D02-P0-OPS-MODEL.md`；机检冻结 `reopen=FORBIDDEN`，`deployment_authorization=WITHHELD`。
- 实验室 Dex 不是生产 Dex；恢复演练属 T-05；本冻结不改 DNS、不关闭 D-04。
- 未修改业务代码，未改 DNS，未使用真实数据，未启动试点。

## 实际检查

- `node .agents/scripts/check-governance.mjs`：PASS，agents=13，schemas=5。
- `node .agents/scripts/check-work-items.mjs`：PASS。
- `node .agents/scripts/check-handoffs.mjs`：PASS，tasks=62。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选文件 Prettier：PASS。
- `git diff --check 381a041`：PASS。
- 电话号码扫描：候选树未出现所有者提供的原始号码。
- 路径范围：仅 `.agents/work-items/**`、`docs/governance/**`、`docs/README.md`；`AI-HANDOFF.md` 在提交时追加。

未运行业务测试、浏览器 E2E、真实平台集成或恢复演练，因为本增量只冻结治理模型。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

D-02 运维模型已冻结，不是生产就绪，不是 Dex 已上线。D-04 仍未关闭。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。后续 AI 必须遵守冻结文件，禁止重开医院运维编制。
