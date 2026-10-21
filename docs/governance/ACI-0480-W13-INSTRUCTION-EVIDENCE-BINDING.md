# ACI0480：W13同版说明书证据与候选绑定

codex@host | 2026-10-21T06:15:25.584Z | DRAFT / READY_FOR_IMPLEMENTATION，非发布批准。
cursor@host | 2026-10-21 | 受控最小实施已写入允许路径；非发布/非临床/非生产验收。Codex exact 独立复核与固定安全套件仍待 RAM 门槛后执行。

依据V1 W13/REQ-W13/RX-01/G1-03-B、接受0288、ADR057，以及0476原owner缺来源不阻手工/下一W13合同与本轮owner继续授权。原来源不足只限制其发布和临床可选，不冻结其他普通工程。

观察到接口在提出后另按drugCode取当前说明书，可能换版本；新证据hash只覆盖code/name/version，既有domain evidence也遗漏原件hash。此后继仅修该绑定，不扩大医疗行为权限。

## 实施边界（API 兼容 / 来源与医师确认）

- Enrichment：`routes/medication-candidates` 在提出后调用纯 helper `application/medication-candidate-instruction-binding`，仅在已加载的 `reviewedInstructions` 内按候选 evidence 的 instructionId/releaseId/version 与 tenant/clinic/drugCode 精确匹配；不再 `findActiveDrugInstruction(drugCode)` 取 latest。
- 原件与结构 hash：`buildMedicationInstructionEvidence` / `medicationInstructionStructuredContentSha256` 用现有可选 provenance（sourceFileSha256/sourceUrl/reviewedBy/reviewedAt）；`contentSha256` 绑定剂量/适应证/禁忌等结构化内容，不得把 code/name/version 弱 hash 称作原件 hash。缺原件 hash、错 scope、歧义或多版本冲突 → `NOT_ESTABLISHED`（不可靠 catalogBoundUsage）。
- 许可/独审：仍由既有 loader 与 `knowledge-provenance` 验证器负责；本切片不改迁移/新 schema/私有来源写入口，不放宽校验。
- 保留中央药品匹配、确认诊断、确定性 Safety/run/audit、apply 草稿/幂等 CAS 与既有负例；不开 Rx 签署/发药或自动剂量。proposer 版本记为 `clinical-knowledge-proposer-v1.w13-instruction-evidence`。
- 蒋尔雄已审 owner 声明仅覆盖已登记材料版本，不自动批准后取得原件，不宣称实际包装/拆零比。W12 缺来源维持 draft、手工可用；不把 W12/W13 视已闭或生产就绪。

## 合同要点（原文约束）

- Bind WESTERN_DRUG enrichment to the same authoritative already-reviewed instruction identified by exact instructionId/releaseId/version and tenant/clinic/product code, not a second latest-by-code lookup. Missing, conflicting, ambiguous or mismatched binding yields nonselectable/NOT_ESTABLISHED or structured abstention; never substitute a newer or other source.
- Preserve separate source-file SHA256/source URL/reviewer/time using existing optional KnowledgeEvidencePackItem provenance fields. Never call a hash of name/code/version an original source hash. Structured evidence contentSha256 binds actual authoritative structured content including dosage, indications and contraindications, with a documented stable canonical definition; raw sourceFileSha256 remains distinct and exact.
- Only explicit authoritative structured instruction values may populate existing catalogBoundUsage. No default dose/route/frequency/course, no use of public identity/narrative/AI/user header as a reviewed instruction; keep source licensing/currentness/independent-review checks in the loader, and never relax accepted knowledge-provenance validators.
- Retain real default knowledge proposer, server-side clinical/principal scope, confirmed diagnoses, deterministic Safety Engine before selectable candidates, durable run/audit, snapshot, original operation idempotency/CAS and draft-only apply; no auto MedicationRequest/sign/dispense, no inventory/price-driven recommendation.
- Keep original duplicate evidence historical behaviors compatible where valid; produce coherent evidence for exact bound version and propagate original provenance, without adding sensitive source bodies or patient content to ordinary logs. Do not turn original file hash into a misleading full-system source acceptance.
- Author negative/positive tests for same code different versions, lookup changing after proposal, wrong tenant/clinic/code/version/hash, ambiguous originals, missing raw hash, evidence roundtrip and dosage mutation under same name/version. Preserve valid original tests; source-less/identity-only/Safety unavailable cases still abstain. Codex executes new exact affected regression and fixed clinical safety suite after RAM gate.
- Change proposer behavior version for the governed successor where appropriate; accepted0288/predecessor d43218f1/0478/0479 source, migrations and evidence immutable. Document scope/API compatibility/source & clinician confirmation boundaries. No new service, migration, privileged connection, role or dependency.
- Owner doctor-review statement is recorded as received and requires linking the actual reviewed material versions, not automatically approving later acquired files. W12 missing sources stay draft and manual care remains available; no W12 or W13 full-card/clinical/production claim.

资源：新clone开始E>=20/RAM>=1，正式安装/测试RAM>=2/C>=3/D>=10。本机inactive R1/R6 ignored node_modules缓存共约652MiB定点回收，源/.git/探针/证据hash保持，旧fixture/volume/用户应用保留。Cursor实施；Codex新exact独立复核。来源许可取得工作持续，医生蒋尔雄已审核的owner声明原文单独登记，不伪造原件或物理包装观察。
