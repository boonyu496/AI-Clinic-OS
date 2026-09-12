# ACI-0191 D-04 规则包会签自验证

日期：2026-09-12

实施者：`cursor@host`

基线：`delivery/dlv00-clean-baseline@93f1db322a44efe14718eaccccf3266430e91ddb`

叠放：ACI-0190 `bee55acb5b86d58df68b05813425004ddc968eb5`

隔离工作树：`C:/Temp/aci0191-d04-rule-signoff`

分支：`cursor/aci-0191-d04-rule-signoff`

## 核对范围

- 按本诊所医生书面会签登记 `clinic.p0.core` v1 精确 contentHash。
- 26 种成人口服药；目录外和未写入规则继续弃答。
- 后续药典/公开用药信息完善必须新 version/hash 再签。
- 未修改 `clinic-p0-core-v1.json` 或 Safety Engine 代码。
- 本会签不是上线、不是自动开方。

## 实际检查

- 规则包 payload contentHash 重算：PASS，declared=recomputed=`fe32095a9043c633df5c9209c9cacc3951951854b6519f0678921ee8f7a3010b`，`coreDrugCodes` 数量=26。
- `clinic-p0-core-v1.json` 文件是否被修改：PASS，相对 `bee55ac` 无 diff；文件字节 SHA-256 仍为 `1137fa764e3fd5c06331739ffe9417fb0ff5b6809f65f1778a1b597f47d92e59`。
- `node .agents/scripts/check-governance.mjs`：PASS，agents=13，schemas=5。
- `node .agents/scripts/check-work-items.mjs`：PASS。
- `node .agents/scripts/check-handoffs.mjs`：PASS，tasks=63。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选文件 Prettier：PASS。
- `git diff --check bee55ac`：PASS。
- 电话号码扫描：候选树未出现所有者提供的原始号码。
- 路径范围：仅 `.agents/work-items/**`、`docs/governance/**`、`docs/README.md`；`AI-HANDOFF.md` 在提交时追加。

未运行业务测试、浏览器 E2E 或真实患者路径，因为本增量只登记会签。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

D-04 当前 hash 已会签，不是生产就绪。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。后续 AI 必须遵守 `docs/governance/D04-P0-RULE-PACK-SIGNOFF.md`，禁止重开医院药事会，禁止改已签 v1 正文。
