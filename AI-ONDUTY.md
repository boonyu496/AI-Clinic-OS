# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：codex@host
- 上岗时间：2026-10-08T14:51:10.3857700+08:00
- 最后活动时间：2026-10-08T07:20:04.897Z
- 离岗时间：2026-10-08T07:20:04.897Z
- 当前主线任务：ACI-0321 / W11手机STOP确认与上传阻塞软件返修完成，待累计独立复核
- 关联工单：ACI-0321（原ACI-0320后继）
- 起始/Parent SHA：34b0aab3d2f4b72eb882ac1d7ddebc3e904a1e13
- 累计review_base SHA：1d8fe38edea54f217d8f8055e80c0c106cb41343
- Candidate SHA：见共享 .agents/work-items/evidence/ACI-0321-candidate.json 外链pin
- 允许修改路径：本工单allowed_paths；业务仅隔离树手机采音页与相邻回归；共享业务/index不改，旧AP/VR/tag/迁移不改。
- 完成检查：前端46、后端143、type/build/lint/format、strict Schema3、治理四检及需求本地检查PASS；PG本轮不重复，待累计复核实跑。
- 结果指针：AI-HANDOFF.md最后记录、.agents/work-items/handoffs/ACI-0321.md、docs/governance/ACI-0321-SCRIBE-STOP-UPLOAD-REPAIR.md
- 剩余风险：真实手机零分片根因未确认；实体PC/手机/弱网/后台/ASR/删除/OIDC/runtime未验证；完整W11 PARTIAL，GO_LIVE_WITHHELD。
- 下一步明确动作：其他AI按精确新Candidate/Parent及累计review_base逐路径复核0320+0321，重跑独立PG10和本后继回归；再由所有者决定签收。
- 所有权/权限/审计/临床安全：Medplum临床事实源、Integration采音工作层；同意/租户/诊所/审计/空音频拒绝/人工确认不变，无真实临床/ERP/provider写入。
- 保护边界：无push/merge/deploy/SSH、无旧候选改写，无本轮新增Clinic/PG服务。
