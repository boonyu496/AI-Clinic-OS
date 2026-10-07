# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：antigravity@host（已离岗）
- 上岗时间：2026-10-07 10:00 +08:00
- 离岗时间：2026-10-07 10:15 +08:00
- 最后活动时间：2026-10-07 10:15 +08:00
- 当前主线任务：复核通过、所有者授权签收（AP-DRUG-IMPORT-20261007）与现场上线冻结
- 关联工单：用户2026-10-06/07药品导入要求；R3–R8切片现场上线
- 当前工作基线：b1fe6c309534a98288cb434ef8e9d2a712b888f3
- 候选分支：codex/clinic-remediation-review-repair-20261006
- 起始 SHA：b1fe6c309534a98288cb434ef8e9d2a712b888f3
- 允许修改路径：离岗；下一位须按协议重新上岗
- 结果指针：tag: freeze/drug-import-go-live-20261007；docs/governance/DRUG-IMPORT-OWNER-ACCEPTANCE-AND-GO-LIVE-2026-10-07.md
- 完成检查：Integration 51/51，Doctor Web 13/13，前后端 typecheck/build/定向 eslint 均通过，治理全绿
- 剩余风险：基线已冻结，未经所有者授权禁止修改；真实环境需 ERPNext custom_ai_clinic_* 字段
- 下一步明确动作：已打标签冻结发布，交付现场上线试用；后续任务按协议重新上岗
