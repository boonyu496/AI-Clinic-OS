# codex@host | ACI-0314 R2候选固化返修范围

- 原独立报告：VR-031401 / CONDITIONAL_PASS保留；唯一技术收口阻断是缺精确候选和隔离复现，不新增业务修复。
- Parent：35428b94278d3ad40f4ddd38a4dfc4691f713ee5；新分支：codex/aci-0314-request-fulfillment-r2。
- 原11文件的6个可执行/契约核心文件（3脚本、Schema、workflow、package）必须与原指纹byte hash完全相同；仅治理任务/交接元数据沿R2授权更新。
- 只拷11文件不完整：实际验证还读取计划/原需求/测试回执/历史claim原件/交接。补充下列25文件原始闭包，其中ACI-0288如已在Parent且hash一致，不产生差异。历史0310/0311只作为opaque raw claim，不移植业务代码或升格历史证据。
- 原WorkItem、原AO/TR/指纹与原VR不覆盖；原WorkItem单独归档，当前任务只更新R2合同、实际验证主体和待验状态。最终候选SHA通过提交之后的外部pin记录绑定；候选自己的提交对象不内嵌自身SHA，避免循环自引用。
- 独立复核应以外部pin指定exact SHA detached检出，按实际changed_paths和Parent验证；仅本实施者隔离自测不算最终独立PASS。
- 未push，远端Actions仍NOT_RUN；W01/W02仍未实施；临床事实、ERP经营、知识、权限和生产均无变更。

## 原始验证闭包

- `.agents/schemas/request-fulfillment-ledger.schema.json`
- `.agents/scripts/check-request-fulfillment.mjs`
- `.agents/scripts/request-fulfillment.mjs`
- `.agents/scripts/request-fulfillment.test.mjs`
- `.agents/work-items/ACI-0288.json`
- `.agents/work-items/ACI-0310.json`
- `.agents/work-items/ACI-0311.json`
- `.agents/work-items/ACI-0314.json`
- `.agents/work-items/agent-outputs/ACI-0314.json`
- `.agents/work-items/evidence/ACI-0313-owner-request.md`
- `.agents/work-items/evidence/ACI-0314-final-tests.txt`
- `.agents/work-items/evidence/ACI-0314-implementation-tests.json`
- `.agents/work-items/evidence/ACI-0314-owner-request.md`
- `.agents/work-items/evidence/ACI-0314-plan-recheck.md`
- `.agents/work-items/handoffs/ACI-0310.md`
- `.agents/work-items/handoffs/ACI-0311.md`
- `.agents/work-items/handoffs/ACI-0314.md`
- `.agents/work-items/handoffs/HANDOFF-INDEX.md`
- `.agents/work-items/task-requests/ACI-0314.json`
- `.github/workflows/agent-governance.yml`
- `docs/governance/ACI-0313-EXECUTION-QUEUE.json`
- `docs/governance/ACI-0313-FINAL-IMPLEMENTATION-PLAN.md`
- `docs/governance/ACI-0314-REQUEST-FULFILLMENT-GATE.md`
- `docs/governance/REQUEST-FULFILLMENT-LEDGER.json`
- `package.json`

## R2新增治理支持

- ACI-0314-r2-owner-request.md、本范围文件、原WorkItem归档、原指纹与VR-031401原件。
- R2 TaskRequest/AgentOutput与当前W00 WorkItem/交接。
- 新复制的Markdown引用支持是证据和导航，不作为额外产品实现；切片安装使用Parent的pnpm-lock，不能复制共享脏锁。
- 原0314指令快照已按raw hash冻结且含尾部空行；沿既有.gitattributes单路径证据保留模式，仅对该原件关闭whitespace改写要求，不修改原件，不豁免代码或测试检查。
