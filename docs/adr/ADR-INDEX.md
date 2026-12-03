# AI Clinic OS Architecture Decision Record Index

- **状态：** `PROPOSED_GOVERNANCE_INDEX`
- **日期：** 2026-08-20（GMT+8）
- **关联阶段：** Stage 02 Gate 0 — Release and Governance Lock
- **目的：** 把现有架构 BASELINE 及其需要长期治理的决策，组织为可审查的 ADR 索引；本索引不改变数据所有权、接口、权限、运行时或生产配置。

> 本索引和下列 ADR 均处于 `Proposed`，不应被表述为新近“已接受”或“已实现”的平台事实。其作用是让项目所有者能够在进入 WP-01 前明确接受、修订或拒绝每项架构决定。

## Decision Portfolio

| ADR                                                                          | 决策主题                                  | 现有事实来源                                                                   | 状态                                               | 要求的决策人                                                     |
| ---------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------- | ---------------------------------------------------------------- |
| [ADR-001](./ADR-001-DATA-OWNERSHIP.md)                                       | Data Ownership                            | `docs/01-*`、`docs/02-*`、`AGENTS.md`                                          | `Proposed`                                         | 项目所有者 + 数据/临床治理责任人                                 |
| [ADR-002](./ADR-002-TENANT-CLINIC-BOUNDARY.md)                               | Tenant / Clinic Boundary                  | `AGENTS.md`、`docs/02-*`、`docs/09-*`                                          | `Proposed`                                         | 项目所有者 + 安全/权限责任人                                     |
| [ADR-003](./ADR-003-MEDPLUM-FHIR-RESPONSIBILITY.md)                          | Medplum/FHIR Responsibility               | `docs/01-*`、`docs/02-*`、`docs/03-*`                                          | `Proposed`                                         | 项目所有者 + 临床数据责任人                                      |
| [ADR-004](./ADR-004-ERPNEXT-MARLEY-RESPONSIBILITY.md)                        | ERPNext / Marley Responsibility           | `docs/01-*`、`docs/02-*`、`docs/04-*`                                          | `Proposed`                                         | 项目所有者 + 经营数据责任人                                      |
| [ADR-005](./ADR-005-INTEGRATION-BOUNDARY.md)                                 | Integration Boundary                      | `docs/01-*`、`docs/05-*`、`AGENTS.md`                                          | `Proposed`                                         | 项目所有者 + 安全/集成责任人                                     |
| [ADR-006](./ADR-006-WP-MVP-01A-LOCAL-DRUG-CATALOG-READ-MODEL.md)             | WP-MVP-01A Local Drug Catalog Read Model  | `WP-MVP-01-Drug-Management-Architecture-Decision.md`、`docs/02-*`、`AGENTS.md` | `Accepted — WP-MVP-01A scope only`                 | 项目所有者（已通过本工作包实施指令）                             |
| [ADR-007](./ADR-007-SERVER-SIDE-PATIENT-CONFIRMATION-RECEIPT.md)             | Server-side Patient Confirmation Receipt  | `AGENTS.md`、`docs/02-*`、`docs/09-*`、ACI-0133 独立复审                       | `Accepted — ACI-0112 development/test scope only`  | 项目所有者（已通过 ACI-0112 实施指令）；候选仍需其他 AI 独立复审 |
| [ADR-008](./ADR-008-VITAL-SIGNS-ALLERGY-SAFETY-CONTRACT.md)                  | Vital Signs / Allergy Safety Contract     | FHIR R4、`AGENTS.md`、`docs/03-*`、`docs/09-*`、ACI-0114                       | `Accepted — core contract only`                    | 临床安全负责人；业务代码仍需非实施者独立复核                     |
| [ADR-008 补充 01](./ADR-008-ADDENDUM-01-CORRECTION-AND-CARE-RELATIONSHIP.md) | Correction / Care Relationship            | ADR-008、`docs/05-*`、`docs/09-*`、`docs/10-*`、ACI-0114                       | `Proposed — STOP_NO_WRITE`                         | 临床安全负责人 + 非 codex@vm/codex@host 独立复核                 |
| [ADR-009](./ADR-009-CLINICAL-SCRIBE-CONSENT-AND-AUDIO-LIFECYCLE.md)          | Clinical Scribe Consent / Audio Lifecycle | `AGENTS.md`、`docs/05-*`、`docs/09-*`、`docs/10-*`、ACI-0117                   | `Accepted — development/test only; runtime locked` | 项目所有者；生产放行另需临床隐私负责人 + 非实施者独立复核        |
| [ADR-010](./ADR-010-DRUG-DOSE-MODEL-AND-MIGRATION-REMAP.md)                  | Drug Dose Model / 0004–0005 Remap         | `AGENTS.md`、ADR-006、`docs/05-*`、ACI-0121                                    | `Accepted — ACI-0121 development/test scope only`  | 项目所有者（已通过 ACI-0121 实施指令）；候选仍需其他 AI 独立复审 |
| [ADR-011](./ADR-011-DETERMINISTIC-SAFETY-ENGINE-AND-D04-RULE-LICENSE.md)     | Deterministic Safety Engine / D-04 Pack   | `AGENTS.md`、D-04、ADR-006、ADR-010、ACI-0122                                  | `Accepted — ACI-0122 development/test scope only`  | 项目所有者（已通过 ACI-0122 实施指令）；候选仍需其他 AI 独立复审 |
| [ADR-012](./ADR-012-PRESCRIPTION-DRAFT-AND-EXPLICIT-SIGN.md)                 | Prescription Draft / Explicit Sign        | `AGENTS.md`、ADR-011、ACI-0123、签方 UI 文案门禁                               | `Accepted — ACI-0123 development/test scope only`  | 项目所有者（已通过 ACI-0123 实施指令）；候选仍需其他 AI 独立复审 |
| [ADR-013](./ADR-013-FORMAL-PRESCRIPTION-PRINT-AND-D05-FIELD-LIST.md)         | Formal Prescription Print / D-05 Fields   | `AGENTS.md`、D-05、ADR-012、ACI-0124                                           | `Accepted — ACI-0124 development/test scope only`  | 项目所有者（已通过 ACI-0124 实施指令）；候选仍需其他 AI 独立复审 |
| [ADR-014](./ADR-014-ERP-BATCH-FEFO-AND-ITEM-SCOPED-UNIT-CONVERSION.md)       | ERP Batch FEFO / Item-scoped UOM          | `AGENTS.md`、`docs/04-*`、ADR-004、ADR-005、ACI-0125                           | `Accepted — ACI-0125 development/test scope only`  | 项目所有者（已批准单位换算门禁）；候选仍需其他 AI 独立复审       |
| [ADR-015](./ADR-015-DISPENSE-VERIFICATION-AND-SOLO-NURSE-SECOND-CHECK.md)    | Dispense Verification / SOLO+Nurse Check  | `AGENTS.md`、ADR-012、ADR-014、ACI-0126、aci0126-dispense-policy-v1            | `Accepted — ACI-0126 development/test scope only`  | 项目所有者（已批准发药制度并领取执行）；候选仍需其他 AI 独立复审 |
| [ADR-016](./ADR-016-STOCK-POSTING-AND-ERP-FHIR-IDEMPOTENT-SEAM.md)           | Stock Posting / ERP+FHIR Idempotent Seam  | `AGENTS.md`、ADR-004、ADR-015、ACI-0127                                        | `Accepted — ACI-0127 development/test scope only`  | 项目所有者（已领取执行）；候选仍需其他 AI 独立复审               |
| [ADR-017](./ADR-017-DISPENSE-LABEL-PRINT-AND-LICENSED-LEAFLET.md)            | Dispense Label Print / Licensed Leaflet   | `AGENTS.md`、D-05、ADR-013、ADR-016、ACI-0128                                  | `Accepted — ACI-0128 development/test scope only`  | 项目所有者（已领取执行）；候选仍需其他 AI 独立复审               |
| [ADR-018](./ADR-018-BILLING-CHARGE-PAYMENT-AND-ITEM-PRICE.md)                | Billing Charge / Payment / Item Price     | `AGENTS.md`、ADR-004、OPS-01、ACI-0129                                         | `Accepted — ACI-0129 development/test scope only`  | 项目所有者（已领取执行并绑定价目来源）；候选仍需其他 AI 独立复审 |

| [ADR-019](./ADR-019-VOID-REFUND-REVERSAL-AND-DAILY-CLOSE.md) | Void / Refund / Reversal / Daily Close | `AGENTS.md`、ADR-004、ADR-018、交付计划 §7.4、ACI-0130、ACI-0293 | `Accepted — ACI-0130; 补篇 01 双口径由 APR-ACI0293 所有者裁定批准` | 项目所有者（已裁定业务归属日与钱箱流水日双口径并存）；候选仍需其他 AI 独立复审 |
| [ADR-020](./ADR-020-TODAY-TASK-BOARD-PROJECTION.md) | Today Task Board Projection | `AGENTS.md`、交付计划 §7.4、ACI-0131、ACI-0170、ACI-0183 | `Accepted — ACI-0131 domain; ACI-0170 assembly; ACI-0183 overlay candidate` | 项目所有者（已领取继续下一阶段）；候选仍需其他 AI 独立复审 |
| [ADR-021](./ADR-021-DEVICE-AGNOSTIC-PRINT-SCAN-AND-OPENING-AR.md) | Device-agnostic Print/Scan / Opening AR | `AGENTS.md`、D-06B、DLV00 设备初盘、ACI-0132 | `Accepted — ACI-0132 development/test scope only` | 项目所有者（已领取继续完成并绑定设备无关清单）；候选仍需其他 AI 独立复审 |
| [ADR-022](./ADR-022-AUDIT-COVERAGE-AND-SENSITIVE-LOG-SCAN.md) | Audit Coverage / Sensitive Log Scan | `AGENTS.md`、`docs/10-*`、CHK-06/CHK-10、ACI-0142 | `Accepted — ACI-0142 development/test scope only` | 项目所有者（已领取继续执行 SEC-01）；候选仍需其他 AI 独立复审 |
| [ADR-023](./ADR-023-TLS-SECRET-LIFECYCLE-AND-RECOVERY-DRILL.md) | TLS / Secret Lifecycle / Recovery Drill | `AGENTS.md`、`docs/15-*`、SEC-01、ACI-0134 | `Accepted — ACI-0134 development/test scope only` | 项目所有者（已领取执行 ACI-0134）；恢复结果仍需人类接受，候选需其他 AI 独立复审 |
| [ADR-024](./ADR-024-MINIMAL-MIGRATION-RECONCILE-AND-ROLLBACK.md) | Minimal Migration / Reconcile / Rollback | `AGENTS.md`、ADR-010、ADR-014、MIG-01、ACI-0135 | `Accepted — ACI-0135 development/test scope only` | 项目所有者（已领取执行 ACI-0135）；迁移回滚评审仍需人类接受，候选需其他 AI 独立复审 |
| [ADR-025](./ADR-025-SYNTHETIC-P0-REHEARSAL-AND-CLINIC-TRAINING.md) | Synthetic P0 Rehearsal / Clinic Training | `AGENTS.md`、交付计划 §11.1、REL-01、ACI-0136 | `Accepted — ACI-0136 development/test scope only` | 项目所有者（已领取执行 ACI-0136）；彩排通过判定仍需人类接受，候选需其他 AI 独立复审 |
| [ADR-026](./ADR-026-PAPER-CONTINUITY-AND-PILOT-MONITOR.md) | Paper Continuity / Pilot Monitor | `AGENTS.md`、交付计划 §12/§13.1、REL-01、ACI-0137 | `Accepted — ACI-0137 development/test scope only` | 项目所有者（已领取执行 ACI-0137）；试点启动签字仍需人类接受，候选需其他 AI 独立复审 |
| [ADR-027](./ADR-027-GO-LIVE-AND-ROLLBACK-DECISION-PACK.md) | Go-live / Rollback Decision Pack | `AGENTS.md`、交付计划 §13.2、REL-01、ACI-0138 | `Accepted — ACI-0138 development/test scope only` | 项目所有者（已领取执行 ACI-0138）；正式上线签字仍需人类接受，候选需其他 AI 独立复审 |
| [ADR-028](./ADR-028-FIRST-PARTY-P0-CORE-SAFETY-RULE-PACK.md) | First-party P0 Core Safety Rule Pack | `AGENTS.md`、ADR-011、D-04、ACI-0155 | `Accepted — ACI-0155 development/test scope only` | 项目所有者（已通过 ACI-0155 立项指令）；候选仍需其他 AI 独立复审 |
| [ADR-029](./ADR-029-DURABLE-PATIENT-CONFIRMATION-RECEIPT.md) | Durable Patient Confirmation Receipt | ADR-007、`AGENTS.md`、ACI-0168 | `Accepted — ACI-0168 candidate; independent review still required` | 项目所有者（已通过进入下一项任务指令）；候选仍需其他 AI 独立复审 |
| [ADR-030](./ADR-030-INVENTORY-EXPIRY-REMINDERS.md) | Inventory Expiry Reminders | `AGENTS.md`、交付计划 §7.4、ADR-016、ACI-0184 | `Accepted — ACI-0184 overlay candidate` | 项目所有者（已领取继续下一阶段）；候选仍需其他 AI 独立复审 |
| [ADR-031](./ADR-031-PLATFORM-ADMIN-PROVIDER-SECRETS-AND-CLINIC-CAPABILITY.md) | Platform Admin Provider Secrets / Clinic Capability | D-03 2026-09-13 修正、ADR-002、ACI-0199、ACI-0210、ACI-0211 | `Accepted — ACI-0211 development/test implementation only` | 项目所有者已授权实施；独立复核延后到统一复核；不得标生产就绪 |
| [ADR-032](./ADR-032-CLINICAL-DRUG-ERP-ITEM-MAPPING.md) | Clinical Drug / ERP Item Mapping | DR-09、ADR-004、ADR-006、ACI-0215 | `Accepted — ACI-0215 development/test implementation only` | 项目所有者已授权实施；独立复核延后到统一复核；不得标生产就绪 |
| [ADR-033](./ADR-033-PLATFORM-TENANT-CLINIC-LIFECYCLE-AND-PROVIDER-RUNTIME.md) | Platform Tenant/Clinic Lifecycle and Provider Runtime | ADR-002、ADR-009、ADR-031、ACI-0224 | `Accepted — ACI-0224 local implementation only` | 项目所有者已授权实施；租户隔离/迁移/审计需非实施者独立复核 |
| [ADR-034](./ADR-034-REMOTE-H5-CLINICAL-SCRIBE-CAPTURE.md) | Remote H5 Clinical Scribe Capture | ACI-0226、SCRIBE-01 | `Accepted for implementation; independent review still required` | 项目所有者；候选须 exact SHA 独立复核与 Android Edge 真机验收 |
| [ADR-035](./ADR-035-L4-MEDICATION-CANDIDATES.md) | L4 Medication Candidates | `docs/07-*`、ADR-011、ADR-028、Knowledge Phase 1 | `Accepted — software slice only (ACI-0232/0233)` | 项目所有者接受软件切片；中药包未会签、不得标生产就绪 |
| [ADR-036](./ADR-036-CLINIC-MEDICAL-PROFILE.md) | Clinic Medical Type Profile | ADR-002、ADR-035、`docs/implementation_plan.md` §8、ACI-0234 | `Accepted — WP-4.1 software slice only` | 项目所有者（已通过 Phase 4 执行指令）；候选须其他 AI 独立复核 |
| [ADR-037](./ADR-037-CLINIC-AUTHORED-FORMULA.md) | Clinic-authored Formula | ADR-036、ACI-0230、`docs/implementation_plan.md` §9、ACI-0235 | `Accepted — WP-4.2 formula software slice only` | 项目所有者（已通过 继续执行4.2 指令）；候选须其他 AI 独立复核 |
| [ADR-038](./ADR-038-OFFICIAL-NEDL-IDENTITY-INGEST.md) | Official NEDL identity ingest | ADR-001、`docs/06-*`、WP-2.1、ACI-0236 | `Accepted — official identity software slice only` | 项目所有者（已选择官方基药身份 DRAFT 导入）；候选须其他 AI 独立复核；不是 794 种已填充 |

## Acceptance Protocol

每份 ADR 必须由指定决策人审查，并将状态更新为 `Accepted`、`Rejected` 或 `Superseded`。接受一份 ADR 至少要求明确：适用范围、数据所有权影响、权限/安全影响、临床安全影响、运营成本、迁移步骤、回滚原则和验证证据。对来源于 `DRAFT` 文档的内容，不得将草案转述为已经验证的运行时行为。

任何导致数据所有权、租户模型、平台直连方式、正式临床确认、患者匹配、审计不变量或知识隔离变化的后续提案，都必须以新的 ADR 或对已接受 ADR 的明确修订处理，不能作为业务实现中的附带修改。

## Gate 0 Relationship

建立 ADR 索引并不自动放行 WP-01。Gate 0 还需要关闭 Release Freeze、验证环境和不可变工件治理的未决项；详细状态见 [Gate 0 Closure Report](../../AI_CLINIC_OS_STAGE02_GATE0_CLOSURE_REPORT.md)。

[ADR-049账号材料草稿](ADR-049-DIAGNOSIS-MATERIAL-DRAFT-INTAKE.md) | DRAFT / ACI0373 | 账户绑定DRAFT_ONLY收集，不替代正式准入或真实会签

- [ADR050 worker只观察取证](ADR-050-WORKER-LOCAL-READONLY-EVIDENCE.md)：DRAFT/ACI0411软件实现待独立安全复核；真实ERP设施未部署、缺口未闭环。

- ADR050后续owner决定：DEPLOY041101基于VR041101仅批准ec968完整observer实际部署/取证，已执行。原ADR050 DRAFT原件不改，见[实际部署证据](../governance/ACI-0411-W12-REAL-ERP-EVIDENCE.md)。此决定不批准整体历史/临床上线。

- [ADR051 请求局部观察/原生快照补证](ADR-051-REQUEST-EVIDENCE-AND-NATIVE-SNAPSHOT.md)：DRAFT/同一ACI0411 R2；新受控能力未安装，无新增DB连接，不覆盖ADR050或V1原件。

- [ADR052 原生一致性取证作业](ADR-052-NATIVE-CONSISTENT-EVIDENCE-JOB.md)：DRAFT / ACI0411 R5；一次受控 native dump 与新cutoff/R4值对账，新增执行须独立审查及owner明确授权，不改变历史门禁。

- [ADR053 原身份InnoDB事务快照候选](ADR-053-INNODB-TRANSACTION-EVIDENCE.md)：DRAFT/ACI0411 R6，只选事务路线，不扩权/全局锁/重启/执行；并发DDL条件未证，整体门禁保持。

- [ADR054 R6非快照对象披露](ADR-054-R6-NON-SNAPSHOT-OBJECTS.md)：DRAFT/ACI0411 R6-R1，ADR053后继；固定放行3张Frappe MyISAM表与InnoDB序列语句并标“不在快照内”，合同表仍须InnoDB，不改argv/权限，整体门禁保持。

- [ADR055 同一归档权限证据离线投影](ADR-055-R6-PERMISSION-EVIDENCE-PROJECTION.md)：DRAFT/ACI0411 R6-R2，ADR054后继；同一归档离线读DocPerm/DocShare/Server Script，只出计数与承诺，不新run，整体门禁保持。

- [ADR056 平台药品参考与诊所调用](ADR-056-PLATFORM-DRUG-REFERENCE-CALL.md)：所有者 2026-10-20 指示的策略切片。药品身份保存一份，诊所调用时留下诊所、医师和就诊；诊所用法不写回平台行。不改 0048，不发布 ACTIVE，不共享患者、处方或库存。

- [ADR-057 平台通用知识与诊所私有知识](ADR-057-PLATFORM-AND-CLINIC-KNOWLEDGE.md)：所有者方向决定；后继实现待核，替代ADR-056平台仅身份范围。

- [ADR-058：平台来源核验与诊所临床纳入分开](ADR-058-PLATFORM-SOURCE-VERIFICATION-AND-CLINIC-ADOPTION.md) — DRAFT后继合同，owner职责方向已收到，代码/独立复核未完成。
