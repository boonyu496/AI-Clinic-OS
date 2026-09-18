export type AuditCoverageStatus = "IMPLEMENTED" | "GAP_DOCUMENTED";

export interface AuditCoverageEntry {
  family: string;
  event: string;
  status: AuditCoverageStatus;
  sourceFiles: readonly string[];
  failClosedEvidence: string;
  owner?: string;
  stopCondition?: string;
}

export const AUDIT_COVERAGE_CATALOG: readonly AuditCoverageEntry[] = [
  {
    family: "IAM",
    event: "AUTHENTICATION_SUCCEEDED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/database/workspace-access-audit-repository.ts",
      "services/integration/src/app.authentication-audit.test.ts",
    ],
    failClosedEvidence:
      "services/integration/src/app.authentication-audit.test.ts",
  },
  {
    family: "WORKSPACE",
    event: "DOCTOR_WORKSPACE_HISTORY_VIEWED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/database/workspace-access-audit-repository.ts",
      "services/integration/src/routes/doctor-workspace.test.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/doctor-workspace.test.ts",
  },
  {
    family: "ENCOUNTER",
    event: "ENCOUNTER_SUMMARY_VIEWED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/database/encounter-access-audit-repository.ts",
      "services/integration/src/routes/encounters.test.ts",
    ],
    failClosedEvidence: "services/integration/src/routes/encounters.test.ts",
  },
  {
    family: "ENCOUNTER",
    event: "ENCOUNTER_COMPLETED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/database/clinical-write-intent-repository.ts",
      "services/integration/src/application/encounter-completion-application-service.ts",
    ],
    failClosedEvidence:
      "services/integration/src/application/encounter-completion-application-service.test.ts",
  },
  {
    family: "PATIENT_MATCH",
    event: "PATIENT_CONFIRMATION_RECORDED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/database/patient-confirmation-audit-repository.ts",
      "services/integration/src/routes/patients.test.ts",
    ],
    failClosedEvidence: "services/integration/src/routes/patients.test.ts",
  },
  {
    family: "CLINICAL_READ",
    event: "VITAL_SIGNS_VIEWED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/clinical-access-audit-repository.ts",
    ],
    failClosedEvidence:
      "services/integration/src/database/clinical-access-audit-repository.test.ts",
  },
  {
    family: "CLINICAL_READ",
    event: "CLINICAL_HISTORY_VIEWED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/clinical-access-audit-repository.ts",
    ],
    failClosedEvidence:
      "services/integration/src/application/clinical-record-application-service.test.ts",
  },
  {
    family: "CLINICAL_WRITE",
    event: "NOTE_CONFIRM",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/clinical-record-audit-repository.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/clinical-notes.test.ts",
  },
  {
    family: "CLINICAL_NOTE",
    event: "ENCOUNTER_NOTE_DRAFT_SAVED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/database/encounter-note-repository.ts",
    ],
    failClosedEvidence:
      "services/integration/src/database/encounter-note-repository.test.ts",
  },
  {
    family: "SCRIBE",
    event: "SESSION_STARTED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/database/clinical-scribe-repository.ts",
      "services/integration/src/routes/clinical-scribe.test.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/clinical-scribe.test.ts",
  },
  {
    family: "SCRIBE",
    event: "TRANSCRIPT_INGESTED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/database/clinical-scribe-transcript-repository.ts",
    ],
    failClosedEvidence:
      "services/integration/src/database/clinical-scribe-transcript-repository.test.ts",
  },
  {
    family: "KNOWLEDGE",
    event: "KNOWLEDGE_SOURCE_CATALOG_VIEWED",
    status: "GAP_DOCUMENTED",
    sourceFiles: ["services/integration/src/routes/knowledge-sources.ts"],
    failClosedEvidence: "documented-gap",
    owner: "project_owner@ai-clinic-os",
    stopCondition:
      "Clinic-scoped knowledge catalog GET stays an informational read: add an append-only view event before claiming audit coverage, and never fail-closed-block charting, prescribing, billing, or dispensing if that write fails.",
  },
  {
    family: "KNOWLEDGE",
    event: "KNOWLEDGE_RELEASE_REVIEWED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/domain/knowledge-western-ingestion.ts",
      "services/integration/migrations/0049_knowledge_release_review_audit.sql",
    ],
    failClosedEvidence:
      "services/integration/src/routes/knowledge-releases.test.ts",
  },
  {
    family: "KNOWLEDGE",
    event: "KNOWLEDGE_RELEASE_APPROVED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/domain/knowledge-review.ts",
      "services/integration/src/routes/knowledge-releases.test.ts",
      "services/integration/migrations/0050_knowledge_release_review_decision_audit.sql",
    ],
    failClosedEvidence:
      "services/integration/src/routes/knowledge-releases.test.ts",
  },
  {
    family: "KNOWLEDGE",
    event: "KNOWLEDGE_RELEASE_REJECTED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/domain/knowledge-review.ts",
      "services/integration/src/routes/knowledge-releases.test.ts",
      "services/integration/migrations/0050_knowledge_release_review_decision_audit.sql",
    ],
    failClosedEvidence:
      "services/integration/src/routes/knowledge-releases.test.ts",
  },
  {
    family: "KNOWLEDGE",
    event: "KNOWLEDGE_RELEASE_ACTIVATED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/domain/knowledge-review.ts",
      "services/integration/src/domain/knowledge-review-entry.ts",
      "services/integration/src/routes/knowledge-releases.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/knowledge-releases.test.ts",
  },
  {
    family: "KNOWLEDGE",
    event: "KNOWLEDGE_CLINIC_FORMULA_AUTHORED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/domain/knowledge-clinic-formula.ts",
      "services/integration/src/domain/knowledge-clinic-formula-entry.ts",
      "services/integration/src/routes/knowledge-clinic-formulas.ts",
      "services/integration/migrations/0055_knowledge_clinic_formula_author_audit.sql",
      "services/integration/migrations/0056_knowledge_clinic_formula_operation.sql",
      "services/integration/migrations/0057_knowledge_clinic_formula_catalog_lock.sql",
    ],
    failClosedEvidence:
      "services/integration/src/routes/knowledge-clinic-formulas.test.ts",
  },
  {
    family: "KNOWLEDGE",
    event: "KNOWLEDGE_CLINIC_FORMULA_RECONCILED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/domain/knowledge-clinic-formula.ts",
      "services/integration/src/database/knowledge-reference-catalog-repository.ts",
      "services/integration/src/routes/knowledge-clinic-formulas.ts",
      "services/integration/migrations/0057_knowledge_clinic_formula_catalog_lock.sql",
    ],
    failClosedEvidence:
      "services/integration/src/routes/knowledge-clinic-formulas.test.ts",
  },
  {
    family: "KNOWLEDGE",
    event: "KNOWLEDGE_RETRIEVAL_VIEWED",
    status: "GAP_DOCUMENTED",
    sourceFiles: ["services/integration/src/routes/knowledge-retrieval.ts"],
    failClosedEvidence: "documented-gap",
    owner: "project_owner@ai-clinic-os",
    stopCondition:
      "Clinic-scoped knowledge search stays an informational L0 read: add an append-only view event before claiming audit coverage, and never fail-closed-block charting, prescribing, billing, or dispensing if that write fails.",
  },
  {
    family: "AI",
    event: "AI_RUN_CREATED",
    status: "IMPLEMENTED",
    sourceFiles: ["services/integration/src/database/ai-draft-repository.ts"],
    failClosedEvidence:
      "services/integration/src/database/ai-draft-repository.atomic-apply.test.ts",
  },
  {
    family: "AI",
    event: "L4_MEDICATION_CANDIDATE_GENERATED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/routes/medication-candidates.ts",
      "services/integration/src/adapters/medication-candidates/in-memory-medication-candidate-audit-repository.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/medication-candidates.test.ts",
  },
  {
    family: "AI",
    event: "L4_MEDICATION_CANDIDATE_VIEWED",
    status: "GAP_DOCUMENTED",
    sourceFiles: ["services/integration/src/routes/medication-candidates.ts"],
    failClosedEvidence: "documented-gap",
    owner: "project_owner@ai-clinic-os",
    stopCondition:
      "L4 candidate generation already fail-closes on write audit; viewing the returned pack is informational. Do not fail-closed-block charting or manual prescribing if a view event is later added.",
  },
  {
    family: "RX",
    event: "PRESCRIPTION_SIGN",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/clinical-record-audit-repository.ts",
      "services/integration/src/routes/prescriptions.ts",
    ],
    failClosedEvidence: "services/integration/src/routes/prescriptions.test.ts",
  },
  {
    family: "RX",
    event: "PRESCRIPTION_PRINT",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/clinical-record-audit-repository.ts",
    ],
    failClosedEvidence: "services/integration/src/routes/prescriptions.test.ts",
  },
  {
    family: "DISPENSE",
    event: "DISPENSE_VERIFY",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/clinical-record-audit-repository.ts",
      "services/integration/src/routes/dispensing.ts",
    ],
    failClosedEvidence: "services/integration/src/routes/dispensing.test.ts",
  },
  {
    family: "DISPENSE",
    event: "DISPENSE_STOCK_POST",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/clinical-record-audit-repository.ts",
      "services/integration/src/routes/stock-posting.ts",
    ],
    failClosedEvidence: "services/integration/src/routes/stock-posting.test.ts",
  },
  {
    family: "DISPENSE",
    event: "DISPENSE_LABEL_PRINT",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/clinical-record-audit-repository.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/dispense-labels.test.ts",
  },
  {
    family: "BILLING",
    event: "BILLING_CHARGE_POST",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/billing-audit-repository.ts",
      "services/integration/src/routes/billing.ts",
    ],
    failClosedEvidence: "services/integration/src/routes/billing.test.ts",
  },
  {
    family: "BILLING",
    event: "BILLING_DAILY_SUMMARY_READ",
    status: "IMPLEMENTED",
    sourceFiles: ["services/integration/src/ports/billing-audit-repository.ts"],
    failClosedEvidence: "services/integration/src/routes/billing.test.ts",
  },
  {
    family: "OPS",
    event: "TODAY_BOARD_READ",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/today-task-board-audit-repository.ts",
    ],
    failClosedEvidence: "services/integration/src/routes/today-board.test.ts",
  },
  {
    family: "OPS",
    event: "INVENTORY_REMINDER_READ",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/inventory-reminder-audit-repository.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/inventory-reminders.test.ts",
  },
  {
    family: "OPS",
    event: "DEVICE_MAP_WRITE",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/clinic-ops-audit-repository.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/clinic-ops-devices.test.ts",
  },
  {
    family: "OPS",
    event: "BARCODE_SCAN",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/clinic-ops-audit-repository.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/clinic-ops-devices.test.ts",
  },
  {
    family: "OPS",
    event: "CLINICAL_DRUG_ERP_MAPPING_WRITE",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/ports/clinical-drug-erp-mapping-repository.ts",
      "services/integration/src/routes/clinical-drug-erp-mapping.test.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/clinical-drug-erp-mapping.test.ts",
  },
  {
    family: "DISPLAY",
    event: "DISPLAY_PREFERENCE_UPDATED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/domain/display-preferences.ts",
      "services/integration/src/routes/display-preferences.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/display-preferences.test.ts",
  },
  {
    family: "PLATFORM",
    event: "CLINIC_MEDICAL_PROFILE_UPDATED",
    status: "IMPLEMENTED",
    sourceFiles: [
      "services/integration/src/domain/clinic-medical-profile.ts",
      "services/integration/src/routes/clinic-medical-profile.ts",
    ],
    failClosedEvidence:
      "services/integration/src/routes/clinic-medical-profile.test.ts",
  },
  {
    family: "AUDIT_META",
    event: "AUDIT_QUERY_OR_EXPORT",
    status: "GAP_DOCUMENTED",
    sourceFiles: ["docs/10-AUDIT-SPEC.md"],
    failClosedEvidence: "documented-gap",
    owner: "project_owner@ai-clinic-os",
    stopCondition:
      "不得提供审计查询/导出 API，直到存在对查询自身的 append-only 审计与权限门禁。",
  },
];

export const CHK_LEFTOVERS = [
  {
    id: "CHK-06/10-AUDIT-COVERAGE",
    status: "CLOSED_BY_ACI0142_CATALOG",
    owner: "cursor@host",
    note: "敏感读写已有审计事件与 fail-closed 测试；本切片只汇总，不新开状态机。",
  },
  {
    id: "CHK-06/10-SENSITIVE-LOG-SCAN",
    status: "CLOSED_BY_ACI0142_SCAN_GATE",
    owner: "cursor@host",
    note: "pnpm scan:sensitive-logs 接入 verify/CI；夹具含合成 PHI 必须失败。",
  },
  {
    id: "CHK-SEC-TLS-BACKUP-PORTSCAN",
    status: "OPEN",
    owner: "project_owner@ai-clinic-os",
    stopCondition: "留给 ACI-0134；本切片不得声称端口扫描或恢复演练通过。",
  },
  {
    id: "CHK-MIG-ROLLBACK",
    status: "OPEN",
    owner: "project_owner@ai-clinic-os",
    stopCondition: "留给 ACI-0135。",
  },
  {
    id: "CHK-PLATFORM-NOT-PROVISIONED",
    status: "OPEN",
    owner: "project_owner@ai-clinic-os",
    stopCondition:
      "真实 Medplum/ERPNext/OIDC 仍 NOT_PROVISIONED；不得声称 INTEGRATION-VERIFIED。",
  },
] as const;

export const REQUIRED_AUDIT_FAMILIES = [
  "IAM",
  "WORKSPACE",
  "ENCOUNTER",
  "PATIENT_MATCH",
  "CLINICAL_READ",
  "CLINICAL_WRITE",
  "SCRIBE",
  "KNOWLEDGE",
  "AI",
  "RX",
  "DISPENSE",
  "BILLING",
  "OPS",
] as const;
