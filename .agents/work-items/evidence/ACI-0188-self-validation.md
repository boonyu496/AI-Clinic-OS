# ACI-0188 D-01 补充事实自验证

日期：2026-09-12

实施者：`cursor@host`

基线：`delivery/dlv00-clean-baseline@93f1db322a44efe14718eaccccf3266430e91ddb`

隔离工作树：`C:/Temp/aci0188-d01-facts`

分支：`cursor/aci-0188-d01-facts`

## 核对范围

- 按项目所有者书面调度接管在岗锁，登记 D-01 补充事实。
- 替补联系方式只保存受控会话引用；仓库只记录夜间窗口 `21:00–08:00`（Asia/Shanghai）。
- 所有者“所有权限”登记为运营停写、接管和发布控制；不包含签病历、开方或发药。
- 所有者“允许”登记为临床负责人任职授权；不是执业资格种类/范围/证明。
- D-01 保持 `OWNER_CONFIRMED_PARTIAL / ESCALATION_CHANNEL_RECORDED / NOT_CLOSED`。
- 未关闭 D-02/D-04，未修改业务代码，未改 DNS，未使用真实数据，未启动试点。

## 实际检查

- `node .agents/scripts/check-governance.mjs`：PASS，agents=13，schemas=5。
- `node .agents/scripts/check-work-items.mjs`：PASS。
- `node .agents/scripts/check-handoffs.mjs`：PASS，tasks=60。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选文件 Prettier：PASS。
- `git diff --check 93f1db3`：PASS。
- 电话号码扫描：候选树未出现所有者提供的原始号码。
- 路径范围：仅 `.agents/work-items/**`、`docs/governance/**`、`docs/README.md`；`AI-HANDOFF.md` 在提交时追加。

未运行业务测试、浏览器 E2E、真实平台集成或恢复演练，因为本增量只登记治理事实。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

D-01 仍未关闭。仍缺执业资格证明、白天替补覆盖和第 13.2 节联合签字安排。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。
