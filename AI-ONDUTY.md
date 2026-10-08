# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：codex@host
- 上岗时间：2026-10-08T14:29:14.4365115+08:00
- 最后活动时间：2026-10-08T06:45:41.109Z
- 当前主线任务：按所有者直接指令签收 ACI-0319/W07；领取 V1 W11 的 varchar 修补与真实隔离数据库验证切片 ACI-0320
- 起始 SHA：35428b94278d3ad40f4ddd38a4dfc4691f713ee5（共享）；隔离接受基线 1d8fe38edea54f217d8f8055e80c0c106cb41343
- 允许修改路径：AI-ONDUTY.md、AI-HANDOFF.md、.agents/work-items/ACI-0319.json、.agents/work-items/handoffs/ACI-0319.md、.agents/work-items/handoffs/HANDOFF-INDEX.md、.agents/work-items/approvals/ACI-0319-owner-final-acceptance.json、.agents/work-items/evidence/ACI-0319-accepted-freeze.json、.agents/work-items/evidence/ACI-0319-pre-acceptance-work-item.json、.agents/work-items/*/ACI-0320*、.agents/work-items/ACI-0320.json、docs/governance/REQUEST-FULFILLMENT-LEDGER.json、docs/governance/NEXT-TASK-ROADMAP.md、docs/governance/ACI-0320-*、docs/README.md、docs/05-CLINICAL-SCRIBE-ROAMING-SYNC-R2.md、docs/16-TEST-STRATEGY.md；新隔离工作树允许 services/integration/src/database/clinical-scribe-capture-repository.ts、services/integration/src/database/clinical-scribe-capture-binding.postgres.test.ts、.gitattributes（仅新证据字节保管）
- 保护边界：共享业务/index原样保全；旧候选/AP/VR/tag不改；不合并/推送/部署/SSH，不真实患者/经营/管理员写入；新HIGH候选需其他AI复核
- 下一步：核VR/raw refs/83文件，登记AP-031901；隔离领取W11最小切片，实体设备/真实ASR待独立适用门禁

- 离岗说明：隔离业务实施与检查结束，精确候选在本次提交后由外链pin登记；共享元数据登记完毕后同步释放根锁。
- 下一步明确动作：非实施者独立复核ACI-0320/W11软件子项；完整W11保留设备/实际ASR门禁。
