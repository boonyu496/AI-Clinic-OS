# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：无（上一主体 codex@host）
- 最后活动/离岗时间：2026-10-09T17:09:19.998372+08:00
- 当前主线任务：AP034501签收exact9b；ACI0346管理员main保护核验/403根因及具体方案完成，待独立复核
- review_base：9b462113539a70c4ab377ba7de0f068ffc374b0d
- 新Candidate：.agents/work-items/evidence/ACI-0346-candidate.json；Parent/tree/exact路径见pin
- 结果：repo admin=true，三个main protection/rules/rulesets403均PRIVATE_REPO_PROTECTION_PLAN_UNAVAILABLE；PR3 draft/headb131/main1c9522/27ref不变、两个真实CI/App15368回读
- 结果指针：.agents/work-items/evidence/ACI-0346-final-check.json、handoffs/ACI-0346.md、docs/governance/ACI-0346-MAIN-PROTECTION-MERGE-PREFLIGHT.md
- 下一步：另一AI fresh exact复核346；owner启用支持私有仓库保护的产品能力，管理员读原规则/配置差异及权限，owner具体授权规则与PR3合并；8负例按安全单独授权范围复验后真实合并仍需精确head/base
- 实际阻断：main required checks/rules强制BLOCKED_EXTERNAL_ENTITLEMENT/UNVERIFIED；不得因绿CI直接merge或临时公开仓库；W04/W12 PARTIAL，临床/配置签名/恢复/批次/runtime/生产授权GO_LIVE_WITHHELD
- 保护：共享HEAD/index/业务控制/AP-VR/旧tag/registry/selector保持，无remote写入/PR改变/merge/保护修改/账号付款/公开/部署/SSH/Provider/Patient/生产DB/Clinic服务操作
- 数据归属/安全：Medplum/ERP/知识、医师确认/tenant/权限/审计不变
