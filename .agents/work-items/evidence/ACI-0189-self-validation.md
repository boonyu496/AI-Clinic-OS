# ACI-0189 D-01 人员模型冻结自验证

日期：2026-09-12

实施者：`cursor@host`

基线：`delivery/dlv00-clean-baseline@93f1db322a44efe14718eaccccf3266430e91ddb`

叠放：ACI-0188 `ead44b3b29f7ec441fe4f7ad8a23c6e3b581f1ae`

隔离工作树：`C:/Temp/aci0189-d01-staffing-model`

分支：`cursor/aci-0189-d01-staffing-model`

## 核对范围

- 按项目所有者书面确认冻结 P0 人员模型，并写成后续 AI 可遵守的文档工单。
- 每诊所 1 名有证医生；有护士才加护士；其余职责可兼任；医师专属动作不可委派。
- 后续 AI 入口为 `docs/governance/D01-P0-STAFFING-MODEL.md`；机检冻结 `reopen=FORBIDDEN`。
- 运行时资格校验属 T-01；第 13.2 节属上线门禁；二者都不是重开 D-01 的理由。
- 未关闭 D-02/D-04，未修改业务代码，未改 DNS，未使用真实数据，未启动试点。

## 实际检查

- `node .agents/scripts/check-governance.mjs`：PASS，agents=13，schemas=5。
- `node .agents/scripts/check-work-items.mjs`：PASS。
- `node .agents/scripts/check-handoffs.mjs`：PASS，tasks=61。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选文件 Prettier：PASS。
- `git diff --check ead44b3`：PASS（修掉头信息尾随空格后）。
- 电话号码扫描：候选树未出现所有者提供的原始号码。
- 路径范围：仅 `.agents/work-items/**`、`docs/governance/**`、`docs/README.md`；`AI-HANDOFF.md` 在提交时追加。

未运行业务测试、浏览器 E2E、真实平台集成或恢复演练，因为本增量只冻结治理模型。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

D-01 人员模型已冻结，不是生产就绪。D-02/D-04 仍未关闭。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。后续 AI 必须遵守冻结文件，禁止重开医院编制。
