# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：无（上一位 codex@host）
- 上岗/最后活动时间：2026-10-10T14:49:21.906229+08:00
- 当前主线任务：ACI0356 / V1 W11 / SCOPE-SCRIBE-04：VR035501 DEFECT01采纳回填、02空状态、03来源文案返修
- 允许修改路径：DoctorWorkspacePanel/working-note-facts/RemoteClinicalScribeCard及对应测试；0356工单/evidence/output/交接/doc、总账/README/路线/.gitattributes/锁；共享业务只读保全
- 起始/review_base SHA：3ad81564344d1eb3a1b4ef4ae24c087c139f09f8；共享35428b94278d3ad40f4ddd38a4dfc4691f713ee5
- 下一步：真实组件链回归→最小修复→Doctor Web单测/全typecheck/build/治理/精确候选；其他AI独立复核，实施者不终验
- 保留边界：旧VR/AP/候选不改；未授权push/merge/deploy/Provider实跑/数据库/真实患者；GO_LIVE_WITHHELD
