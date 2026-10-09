# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：无（上一主体 codex@host）
- 最后活动/离岗时间：2026-10-09T22:23:30.137288+08:00
- 当前主线任务：AP035001接受精确0eec/VR035001；ACI0351 W02/W24 并发稳定性后继与精确源构建恢复实施自测完成，待不同AI exact独立复核
- 起始/review_base SHA：0eec72752d06df103b157b75fe4eabb4ea4f893f；新Candidate/Parent/tree见ACI0351-candidate.json
- 结果指针：.agents/work-items/evidence/ACI-0351-candidate.json、implementation-tests.json、tests/build-result.json、tests/material-index.json、final-check.json；handoffs/ACI-0351.md
- 完成：原接受源两次默认verify UI10再2失败保留、单独build PASS；新后继唯一dev maxWorkers2、不改断言/timeout/运行源码；fresh exact后继原pnpm verify PASS含build，2328 PASS/94skip；两套运行产物逐文件hash相同
- 恢复：实际旧接受源/AP外置只读原件、34freeze/无alternates/fsck、6 custody拒绝；新bundle及zip2201文件hash/篡改拒绝，旧AP接受新源拒绝/旧清单SCOPE_SOURCE_BYTES保持。初次新task缺索引/新bundle缺tagrefs与harness错码期望保留并纠正，不弱化生产门禁
- 保全：原registry/selector/custody/AP-VR/tag与共享源HEAD/index保留；仅隔离新测试配置1行，业务运行/控制/schema/API/migration/依赖0改，旧source/AP不替代新接受
- 下一步明确动作：其他AI以0eec为review_base fresh exact累计核AP035001/37及新配置/原FAIL和新全verify/94skip/实际包与原件恢复/所有保全；PASS交owner AP035101。然后新接受后继纳入受控source/scope，不复用旧AP或借本地包发布；按真实前置继续软件/交付准备
- GitHub Pro：OPTIONAL_NOT_A_GATE，任何开发测试交付发布均不能恢复付费前置；旧403/托管保护UNVERIFIED保留
- 临床/生产：完整W11实体ASR/auth/runtime、W04/W12 PARTIAL及依赖、许可/配置规则/实际镜像与签名/生产DB恢复/runtime与具体发布授权分别满足，GO_LIVE_WITHHELD；本地编译/source恢复非正式release或DB恢复
- 操作：无remote Git操作/CI触发/merge/push/deploy/SSH/Provider/Patient/生产DB/Clinic操作；依赖审计注册库查询不等于Clinic访问；Medplum/ERP/知识/确认/tenant/权限/审计保持
