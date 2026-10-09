# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：无（上一主体 codex@host）
- 最后活动/离岗时间：2026-10-09T20:58:11.919432+08:00
- 当前主线任务：AP034901接受exact b7/独立VR034901；ACI0350完整清单受控激活及30任务8批次就绪核对完成，待不同AI exact复核
- 起始/review_base SHA：b7e8a583bc552709641ed50f90d343e42371e31f；新Candidate/实际Parent/tree见ACI0350-candidate.json
- 结果指针：.agents/work-items/evidence/ACI-0350-candidate.json、implementation-tests.json、readiness/result.json、source-preservation.json、final-check.json；handoffs/ACI-0350.md
- 完成：31真实接受/39必交/876业务、163控制/190原件/31原审核工单保持；仅隔离本清单自身AP034901激活，实际source gate PASS LOCAL_SOURCE_ONLY，13真实AP-Git拒绝/Linux161/5schema/治理格式ledger通过；全30任务8批次不抬级
- 保全：旧registry/custody/AP-VR/tag与控制接受链保留，原selector字节snapshot；共享selector/源/HEAD/index保持，历史总账缺口不覆盖
- 下一步明确动作：其他AI以b7为review_base fresh exact累计复核39/876/163/190原件及本AP激活、13拒绝、30任务8批次和共享保全；PASS交owner签收本0350。随后按readiness真实前置继续已授权软件切片，不借AP034901签收后继SHA
- GitHub Pro：OPTIONAL_NOT_A_GATE，不能阻断任何开发测试交付发布；历史403保持，真实托管保护UNVERIFIED不虚称已安装
- 临床/生产边界：完整W11实体/真实ASR/auth/runtime，W04/W12 PARTIAL及W06/W13/W16依赖、许可/配置知识规则/签名/生产恢复/真实工件/runtime和具体发布授权分别满足，GO_LIVE_WITHHELD
- 操作/安全：业务控制schema/API/migration/依赖0改，无build/remote/CI触发/merge/push/deploy/SSH/Provider/Patient/生产DB/Clinic操作；Medplum/ERP/知识/确认/tenant/权限/审计保持
