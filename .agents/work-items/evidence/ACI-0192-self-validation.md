# ACI-0192 人类决策包单一入口自验证

日期：2026-09-12

实施者：`cursor@host`

基线：`delivery/dlv00-clean-baseline@93f1db322a44efe14718eaccccf3266430e91ddb`

叠放：ACI-0191 `5699cf1b7d81b394a473197b9b7dcdb3e931257e`

隔离工作树：`C:/Temp/aci0192-human-decision-pack-unify`

分支：`cursor/aci-0192-human-decision-pack-unify`

## 核对范围

- 把 D-01/D-02/D-04 三个分文件并入 `HUMAN-DECISION-PACK-D01-D02-D04.md`。
- 删除三个分入口。冻结内容与已会签 hash 不变。
- 后续 H 项也写进同一文件。
- 未修改 `clinic-p0-core-v1.json`。不是上线。

## 实际检查

- 分文件已删除：`D01-P0-STAFFING-MODEL.md`、`D02-P0-OPS-MODEL.md`、`D04-P0-RULE-PACK-SIGNOFF.md`。
- 决策包仍含 D-01 1 医+可选护士、D-02 Dex/成都+上海、D-04 contentHash `fe32095a9043c633df5c9209c9cacc3951951854b6519f0678921ee8f7a3010b` 与弃答。
- `clinic-p0-core-v1.json` 文件是否被修改：PASS，相对 `5699cf1` 无 diff；文件字节 SHA-256 仍为 `1137fa764e3fd5c06331739ffe9417fb0ff5b6809f65f1778a1b597f47d92e59`。
- `node .agents/scripts/check-governance.mjs`：PASS，agents=13，schemas=5。
- `node .agents/scripts/check-work-items.mjs`：PASS。
- `node .agents/scripts/check-handoffs.mjs`：PASS，tasks=64。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选文件 Prettier：PASS。
- `git diff --check 5699cf1`：PASS。
- 电话号码扫描：候选树未出现所有者提供的原始号码。
- 路径范围：仅 `.agents/work-items/**`、`docs/governance/**`、`docs/README.md`；`AI-HANDOFF.md` 在提交时追加。

未运行业务测试、浏览器 E2E 或真实患者路径，因为本增量只收束文档入口。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

D-01/D-02/D-04 现在只有一份后续 AI 入口。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。本收束不是生产就绪。
