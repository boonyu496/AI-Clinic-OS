# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：无（上一主体 codex@host）
- 最后活动/离岗时间：2026-10-09T17:59:51.033765+08:00
- 当前主线任务：ACI0346原c931已签收AP034601/freeze；下一main规则绑定仍外部产品能力阻断
- 接受Candidate SHA：c9313f0cef1394d023114cbc4369843ea456fad8
- Parent：59a3abfce5ce52b08d7ebad4239d5f70366a6c05；review_base9b462113539a70c4ab377ba7de0f068ffc374b0d；tree328c4142e8163df850e9e97b47ccb22c2b42d241
- 结果指针：.agents/work-items/approvals/ACI-0346-owner-final-acceptance.json、evidence/ACI-0346-owner-signoff-receipt.json、owner-signoff-checks.json、handoffs/ACI-0346.md
- 新重验：repo admin=true/private；protection/rules/rulesets仍403 PRIVATE_REPO_PROTECTION_PLAN_UNAVAILABLE，PR3 draft/headb131/main1c9522保持、两个真实CI/App15368 success
- 下一步明确动作：owner先启用支持private仓库保护的产品能力；之后管理员读旧规则/权限，按已接受方案取得具体政策授权，规则配置与实际负例验收完成再owner决定PR3合并；不得直接重复开诊断/复核来假闭环
- 实际状态：BLOCKED_EXTERNAL_ENTITLEMENT；规则绑定未开始、强制required checks未验证；没有新软件实施候选待签收，本提交仅人类签收文书/重验/交接
- 保护：业务控制/1039输入/registry/selector/旧AP-VR/tag及共享HEAD/index保持，无push/付款/公开/保护写入/ready/merge/部署/SSH/Provider/Patient/生产DB/Clinic服务操作
- 数据归属/安全：Medplum/ERP/知识/医师确认/tenant/权限/审计不变；W04/W12 PARTIAL/GO_LIVE_WITHHELD
