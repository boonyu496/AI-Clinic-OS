# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：无（上一主体 codex@host）
- 最后活动/离岗时间：2026-10-09T16:15:23.756010+08:00
- 当前主线任务：AP034401签收b131；ACI0345实际受控push/PR/CI完成待独立复核
- review_base：b1311178a5c39b30ecafd990f5552f25ad7060b7
- 新Candidate：.agents/work-items/evidence/ACI-0345-candidate.json；准确Parent/tree路径见pin
- 结果：draft PR3 https://github.com/boonyu496/AI-Clinic-OS/pull/3 head精确b131+原27freeze ref回读一致；AgentGovernance37903005931/ImmutableRelease37903006047实际success
- 结果指针：.agents/work-items/evidence/ACI-0345-final-check.json、handoffs/ACI-0345.md、docs/governance/ACI-0345-CONTROLLED-REMOTE-PR-CI.md
- 下一步：另一AI以b131 fresh exact复核新345执行metadata/真实remote证据；通过owner签收；管理员核验main ruleset/required检查与审查要求，再由owner具体授权合并；不推新345或自动merge
- 剩余：保护/规则403 UNVERIFIED，尚未merge；W04/W12资料许可临床PARTIAL，真实配置/签名/批次/DB恢复/临床runtime/生产授权未齐，GO_LIVE_WITHHELD
- 保护：共享HEAD/index/业务控制/AP-VR/旧tag/registry/selector保持，未main写入/merge/auto-merge/保护修改/部署/SSH/Provider/Patient/生产DB/Clinic服务操作
- 数据归属/临床安全：Medplum/ERP/知识、医师确认/tenant/权限/审计不变
