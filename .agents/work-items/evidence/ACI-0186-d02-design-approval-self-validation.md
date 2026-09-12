# ACI-0186 D-02 设计批准增量自验证

日期：2026-09-12

实施者：codex@host

批准登记提交：`5378128a65e5b6d89f981e23a0636048c223f254`

事实校正提交：`1d8b3511c13117d05d273e3f7745fc49d1b9aba2`

前一候选：`a6cd9fd46c820252fce2d155e32f264a91f7a907`

## 核对范围

- 忠实登记项目所有者本轮“同意该方案”的书面决定，并以所附上一轮 Codex 总结界定批准内容。
- 将成都 `ap-chengdu` 主区、上海 `ap-shanghai` 独立加密备份、`clinic.boonai.cn` 生产域名候选、OIDC Authorization Code + PKCE + TOTP，以及 P0 告警 15 分钟内确认目标标为 `OWNER_APPROVED_DESIGN` 或 `OWNER_APPROVED_TARGET`。
- 设计批准不等于证据闭环。具体生产 IdP、账号恢复/撤销/审计导出、供应商合同责任、DNS/证书职责接受、替补权限和备份恢复演练仍未建立。
- 未购买或修改云资源，未登录服务器，未修改 DNS，未签发或部署证书，未使用真实数据，未启动试点，未合入或推送。

## 实际检查

- `node .agents/scripts/check-governance.mjs`：PASS，agents=13，schemas=5。
- `node .agents/scripts/check-work-items.mjs`：PASS。
- `node .agents/scripts/check-handoffs.mjs`：PASS，tasks=59。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- Prettier 对批准增量文件执行检查：PASS。
- `git diff --check`：PASS。
- 精确路径检查：批准增量仅触及 ACI-0186 允许的 `.agents/work-items/**`、`docs/governance/**`、`docs/README.md` 和 `AI-HANDOFF.md`。

未运行全量业务测试、浏览器 E2E、真实平台集成或恢复演练，因为本增量只登记治理决定，不改变运行时代码或基础设施；这些未运行项也不能被本自验证替代。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / OWNER_APPROVED_DESIGN / AWAITING_INDEPENDENT_VALIDATION`。

D-02 仍为 `EVIDENCE_OPEN / NOT_CLOSED`，ACI-0186 仍须由非 `codex@host` 主体对精确候选签发独立 ValidationReport。D-01 替补权限与 D-04 资格/精确规则包专业会签仍未完成；真实数据、生产 DNS、部署和试点继续失败关闭。
