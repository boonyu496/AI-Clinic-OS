# ACI0481：来源核验与诊所临床纳入职责合同

codex@host | 2026-10-21T06:47:03.922Z | DRAFT / READY_FOR_IMPLEMENTATION_DESIGN，实际业务代码尚未实现。

映射V1 W12/REQ-W12/KNOW-01/G1-03-A，并影响W13临床候选资格。原0480只修同版证据绑定，继续独立复核，不把本新业务门禁塞入原0480。

用户方向与边界见ADR058及owner-domain-direction.json，术语见CONTEXT.md。

- Platform source verification and clinic clinical adoption are separately named/statused; no platform owner/physician approval is asserted for all tenants.
- Shared originals retain publisher/version/raw SHA/source kind/usage-rights/currentness metadata; no copying unlicensed body or self-generated high-risk medical content as reviewed.
- Clinic adoption binds trusted tenant/clinic/source/version/qualified physician, applicability and append-only audited decision. Other clinics and new versions remain pending; no universal admin enable.
- L0 allowed source browsing does not auto-enable L3/L4. Missing/rejected/revoked/expired/conflicted clinic or platform eligibility abstains, while manual workflows remain available. Formal prescribing/dispensing still requires existing per-patient doctor confirmation and safety.
- Shared original, tenant-private adoption/supplement, FHIR clinical facts and ERP/physical pack facts keep their separate owners. No source donation or safety/qualification/tenant boundary weakening.
- Contract-only change in this stage; implementation paths/API/schema/migration/compatibility and actor permissions must be frozen under this controlled successor before Cursor business coding. New exact independent safety review and proportional regressions required; no old source/status semantic relabeling.

已知代码差异：0478平台来源的reviewStatus/clinicallyUsable和0479平台目录ready只证明其已实现的限定范围；尚无本新合同证明的按诊所版本纳入门禁，不把现有PASS升级为本合同已实现。下一阶段只读核0480独立结果后，针对现有platform-drug-reference/知识审核/权限与持久化入口冻结最小垂直实现路径，再交Cursor。来源采集不再要求owner为平台逐份做临床纳入；医生审核通过诊所自身工作流关联版本。
