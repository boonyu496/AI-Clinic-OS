# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：无（上一主体 codex@host）
- 最后活动/离岗时间：2026-10-09T18:49:02.188570+08:00
- 当前主线任务：ACI0347 W11录音到期删除真实PG返修候选待独立复核；开发继续，不要求购买Pro
- 起始/复核基线SHA：e37752f62f6308d6d8b9cdadbbaa653728a489ec；原接受c931/AP034601保留
- 结果指针：.agents/work-items/evidence/ACI-0347-candidate.json、implementation-tests.json、source-preservation.json；.agents/work-items/handoffs/ACI-0347.md
- 完成：原PG17中9PASS/8FAIL，活跃清理SQL未用参数错误已最小修为连续5参数；新17+原绑定10=27PASS/0SKIP，采音105/typecheck/lint/治理/格式通过；原unit字节保持
- owner裁决：明确不买Pro，付费private托管保护DEFERRED_BY_OWNER/UNVERIFIED，后期需要再上；取消以此阻断整个开发的路由。现有CI、独立复核、精确接受/冻结继续，原403不改成PASS
- 下一步明确动作：其他AI按ACI0347新exact候选/此基线累计逐文件复核，独立合成PG重跑27/采音105；通过交owner签收与既有newsource纳入，再继续V1具备软件前置的任务。不得再次要求开Pro来领取本地软件任务
- 保留边界：full W11实体phone/真实ASR/实际FHIR-ERP-auth/runtime未验证；W04/W12 PARTIAL与W06/W13等临床资料依赖不越过；B1 RELEASE_PENDING/GO_LIVE_WITHHELD
- 保全/操作：共享业务HEAD/index/旧AP-VR-tag/registry-selector保持；仅隔离一条SQL及新PG回归、owner路由/证据/文书变化。own合成PG schema残留0/cluster已停，无remote/付款/公开/merge/deploy/SSH/Provider/Patient/生产DB/Clinic服务操作
