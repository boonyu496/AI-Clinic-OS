# ACI-0478：平台药品参考持久化与可信调用

状态：候选实现（cursor@host R2 源码）；未宣称 TESTED / INTEGRATION-VERIFIED / PRODUCTION-READY。

## 范围

- 平台通用说明书版本（作用域 `PLATFORM`）：身份 + 版本元数据 + 可选正文；缺合法正文保持 `DRAFT`，不伪造发布。
- 诊所调用：可信 `PHYSICIAN.practitionerReference` 与 `ClinicalGateway.getEncounter` 就诊范围；`idempotency-key` 幂等；调用与审计同事务。
- 诊所私有补充：tenant/clinic 隔离，不回写平台行；普通诊所发布平台内容被拒绝。
- 迁移：`0081` 字节不改；加法 `0082_platform_drug_reference_audit.sql`。
- 装配：真实 `server.ts` 在有 `DATABASE_URL` 时注入 `PostgresPlatformDrugReferenceStore`；缺配置 503；内存实现仅测试显式注入。

## 非目标

不发明来源许可或临床批准；不启用未审 ACTIVE 正文；不改诊所范围 0048 知识表；不运行本文件作为验收证据。
