# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：—
- 上岗时间：—
- 离岗时间：2026-10-04 11:54 +08:00
- 最后活动时间：2026-10-04 11:54 +08:00
- 当前主线任务：二次验证one-time-code诱发Windows凭据弹窗0x80190001彻底根除与全链路登录闭环验证已全部完成
- 关联工单：ACI-0304
- 当前工作基线：`1c9522e60d0894de447ddf71324cc75f0e9a301c`
- 允许修改路径：AI-ONDUTY.md、AI-HANDOFF.md、C:\Temp\ai-clinic-os-handoff.md、.agents/work-items/**、apps/doctor-web/**、infra/docker/**、docs/**
- 起始 SHA：`1c9522e60d0894de447ddf71324cc75f0e9a301c`
- 完成检查：PIN输入框彻底移除one-time-code；增加防系统/密码插件劫持属性；前端重构部署82.156.85.60；实机测试从输入账号到填入TOTP并成功登入工作台100%全通。
- 结果指针：`AI-HANDOFF.md`、`C:\Temp\ai-clinic-os-handoff.md`
- 剩余风险：真实双机生产连续 5 日观察期（GL-OBS-5DAY）持续中。
- 下一步明确动作：门诊使用端可随时在浏览器中访问 https://clinic.boonai.cn 进行无弹窗顺畅登录。
