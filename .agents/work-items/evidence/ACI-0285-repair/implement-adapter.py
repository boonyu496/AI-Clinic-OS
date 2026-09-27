from pathlib import Path
r=Path.cwd()
p=r/'services/integration/migrations/0064_clin_core_operation_integrity.sql';s=p.read_text();s=s[:s.index('-- Reconciliation is')]+'''-- Separate append-only reconciliation events preserve the original audit's
-- deduplication contract. Only IDs/hashes, no demographics or FHIR JSON.
CREATE TABLE patient_confirmation_reconciliation_audit_event (
  id UUID PRIMARY KEY,
  tenant_id VARCHAR(132) NOT NULL,
  clinic_id VARCHAR(132) NOT NULL,
  event_type VARCHAR(96) NOT NULL,
  actor_id VARCHAR(256) NOT NULL,
  actor_role VARCHAR(96) NOT NULL,
  patient_id VARCHAR(128) NOT NULL,
  confirmation_id UUID NOT NULL,
  correlation_id VARCHAR(128) NOT NULL,
  resource_hash CHAR(64) NOT NULL,
  result VARCHAR(32) NOT NULL CHECK (result IN ('FOUND', 'ABSENT')),
  encounter_id VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((result = 'FOUND') = (encounter_id IS NOT NULL))
);
CREATE INDEX patient_confirmation_reconciliation_scope_idx
  ON patient_confirmation_reconciliation_audit_event (tenant_id, clinic_id, patient_id, created_at DESC);
-- Rollback before shared acceptance: DROP this new table only if empty.
-- If audit rows exist, retain them and disable new endpoint through rollback
-- of application code; do not delete audit history. DROP operation index only
-- after application rollback and reviewed duplicate-operation risk assessment.
''';p.write_text(s)
p=r/'services/integration/src/ports/patient-confirmation-audit-repository.ts';s=p.read_text().replace('recordEncounterReconciliation?(input: PatientConfirmationEncounterBindingAuditInput)', 'recordEncounterReconciliation?(input: PatientConfirmationEncounterBindingAuditInput & { result: "FOUND" | "ABSENT"; encounterId?: string })');p.write_text(s)
p=r/'services/integration/src/database/patient-confirmation-audit-repository.ts';s=p.read_text().replace('async recordEncounterReconciliation(input: PatientConfirmationEncounterBindingAuditInput)', 'async recordEncounterReconciliation(input: PatientConfirmationEncounterBindingAuditInput & { result: "FOUND" | "ABSENT"; encounterId?: string })');a=s.index('  async recordEncounterReconciliation');b=s.index('  async recordConfirmation',a);part=s[a:b].replace('INSERT INTO patient_confirmation_audit_event','INSERT INTO patient_confirmation_reconciliation_audit_event').replace('confirmation_id, correlation_id, resource_hash\n','confirmation_id, correlation_id, resource_hash, result, encounter_id\n').replace('VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)','VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)').replace('referenceHash(input, "encounter-bound")],','referenceHash(input, "encounter-bound"), input.result, input.encounterId ?? null],');s=s[:a]+part+s[b:];p.write_text(s)
p=r/'services/integration/src/routes/encounters.ts';s=p.read_text().replace('const encounter = await find(dependencies.context, input.patientId, key);','const reconcileAudit = requireConfigured(audit.recordEncounterReconciliation?.bind(audit), "ENCOUNTER_RECONCILIATION_UNCONFIGURED", "接诊核对审计尚未配置。");\n    const encounter = await find(dependencies.context, input.patientId, key);').replace('() => audit.recordEncounterReconciliation!({','() => reconcileAudit({').replace('correlationId: request.id, encounterIdempotencyKey: key,','correlationId: request.id, encounterIdempotencyKey: key,\n      result: encounter ? "FOUND" : "ABSENT", ...(encounter ? { encounterId: encounter.id } : {}),');p.write_text(s)
p=r/'services/integration/src/adapters/medplum/medplum-clinical-gateway.ts';s=p.read_text();s=s.replace('''    return patients.map((patient) =>
      this.toCandidate(patient, matchFields(criteria)),
    );''','''    for (const patient of patients) this.requireScopedPatientResponse(context, patient);
    return patients.map((patient) => this.toCandidate(patient, matchFields(criteria)));''',1)
# Same resource validator on patient GET and create responses.
s=s.replace('''    if (!hasScope(patient, context)) {''','''    if (patient.resourceType !== "Patient" || patient.id !== patientId || !hasScope(patient, context)) {''',1)
s=s.replace('''    return this.toCandidate(created, []);
  }

  async startEncounter''','''    this.requireScopedPatientResponse(context, created);
    const originalPayload = (value: Patient) => JSON.stringify({
      name: value.name, telecom: value.telecom ?? [], gender: value.gender ?? null,
      birthDate: value.birthDate ?? null, identifier: value.identifier ?? [],
    });
    if (originalPayload(created) !== originalPayload(patient)) {
      throw new AppError(409, "IDEMPOTENCY_CONFLICT", "此建档操作键已用于不同患者资料，不能改变原请求。", false);
    }
    return this.toCandidate(created, []);
  }

  async startEncounter''')
a=s.index('''    return {
      id: created.id,
      patientId: patient.id,
      status: "in-progress",''',s.index('  async startEncounter('));b=s.index('\n  private async readAppointmentWithScope(',a)
s=s[:a]+'''    return this.validateStartedEncounter(context, patientId, created);
  }

  private requireScopedPatientResponse(context: RequestContext, patient: IdentifiedPatient): void {
    if (!patient || patient.resourceType !== "Patient" || !patient.id || !/^[A-Za-z0-9.-]{1,64}$/.test(patient.id) || !hasScope(patient, context)) {
      throw new AppError(502, "CLINICAL_PLATFORM_RESPONSE_INVALID", "临床平台返回了无效或越范围的患者记录。", false);
    }
  }

  private validateStartedEncounter(context: RequestContext, patientId: string, encounter: IdentifiedEncounter): EncounterSummary {
    if (!encounter || encounter.resourceType !== "Encounter" || !encounter.id || !/^[A-Za-z0-9.-]{1,64}$/.test(encounter.id) || !hasScope(encounter, context)) {
      throw new AppError(502, "CLINICAL_PLATFORM_RESPONSE_INVALID", "临床平台返回了无效或越范围的接诊记录。", false);
    }
    if (encounter.subject?.reference !== `Patient/${patientId}`) {
      throw new AppError(409, "IDEMPOTENCY_CONFLICT", "此接诊操作键已绑定其他患者，不能改变患者。", false);
    }
    if (encounter.status !== "in-progress" || !encounter.period?.start || !Number.isFinite(Date.parse(encounter.period.start))) {
      throw new AppError(502, "CLINICAL_PLATFORM_RESPONSE_INVALID", "临床平台返回了不完整或状态不一致的接诊记录。", false);
    }
    return { id: encounter.id, patientId, status: "in-progress", startedAt: encounter.period.start };
  }

  async findStartedEncounter(context: RequestContext, patientId: string, idempotencyKey: string): Promise<EncounterSummary | undefined> {
    await this.readPatientWithScope(context, patientId);
    const operation = requestCode("encounter-start", context, idempotencyKey);
    const matches = await this.fromMedplum(() => this.transport.searchEncounters({
      _tag: `${REQUEST_TAG_SYSTEM}|${operation}`, _count: 2,
    }));
    if (matches.length > 1) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "原接诊操作存在冲突，须人工核对。", false);
    if (!matches.length) return undefined;
    const found = matches[0]!;
    if (!found.meta?.tag?.some((tag) => tag.system === REQUEST_TAG_SYSTEM && tag.code === operation)) {
      throw new AppError(502, "CLINICAL_PLATFORM_RESPONSE_INVALID", "临床平台返回的接诊不属于原操作。", false);
    }
    return this.validateStartedEncounter(context, patientId, found);
  }
'''+s[b:];p.write_text(s)
# Model output is explicitly a separate lower evidence tier.
p=r/'infra/operations/pre-pilot-gates/verify-clin-core-e2e.mjs';s=p.read_text().replace('SYNTHETIC_AND_CONTRACT_VERIFIED','MODEL_SELF_TEST_ONLY').replace('CLIN_CORE_E2E_VERIFICATION','CLIN_CORE_MODEL_SELF_TEST');s=s.replace('"src/routes/encounters.test.ts",','"src/routes/encounters.test.ts",\n      "src/routes/clin-core-chain.test.ts",\n      "src/adapters/medplum/medplum-clinical-gateway.test.ts",\n      "src/database/patient-confirmation-gate.test.ts",\n      "src/database/patient-confirmation-audit-repository.test.ts",\n      "src/routes/clinical-records.test.ts",')
s=s.replace('if (confirmationReceipt.isExpired) {','if (confirmationReceipt.isExpired || (confirmationReceipt.expiresAt && Date.parse(confirmationReceipt.expiresAt) <= Date.now())) {');p.write_text(s)
