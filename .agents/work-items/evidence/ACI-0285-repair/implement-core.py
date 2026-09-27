from pathlib import Path
root=Path.cwd()
p=root/'services/integration/src/ports/patient-confirmation-gate.ts';s=p.read_text();s='import type { PatientConfirmationAuditRepository } from "./patient-confirmation-audit-repository.js";\n'+s;s=s.replace('export interface PatientConfirmationGate {','''export interface PatientConfirmationGate {
  /** The callback and both repositories MUST share one database transaction. */
  withAuditTransaction?<T>(
    work: (gate: PatientConfirmationGate, audit: PatientConfirmationAuditRepository) => Promise<T>,
  ): Promise<T>;
  readEncounterRequest?(input: PatientConfirmationEncounterBindingInput): Promise<{ encounterId: string | null }>;
''');p.write_text(s)
p=root/'services/integration/src/database/patient-confirmation-gate.ts';s=p.read_text();s='import { PostgresPatientConfirmationAuditRepository } from "./patient-confirmation-audit-repository.js";\nimport type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";\n'+s
needle='  async issue(\n';pos=s.index(needle)
s=s[:pos]+'''  async withAuditTransaction<T>(work: (gate: PatientConfirmationGate, audit: PatientConfirmationAuditRepository) => Promise<T>): Promise<T> {
    return this.database.transaction(async (transaction) => {
      const scopedDatabase: TransactionalSqlExecutor = {
        query: (text, values) => transaction.query(text, values),
        transaction: (nestedWork) => nestedWork(transaction),
      };
      return work(new PostgresPatientConfirmationGate(scopedDatabase, this.now), new PostgresPatientConfirmationAuditRepository(transaction));
    });
  }

  async readEncounterRequest(input: PatientConfirmationEncounterBindingInput): Promise<{ encounterId: string | null }> {
    const found = await this.database.query<ReceiptRow>(
      `SELECT id, tenant_id, clinic_id, actor_id, patient_id,
              encounter_idempotency_key_hash, encounter_id,
              appointment_idempotency_key_hash, appointment_id, expires_at
       FROM patient_confirmation_receipt
       WHERE tenant_id = $1 AND clinic_id = $2 AND id = $3`,
      [input.context.tenantId, input.context.clinicId, input.confirmationId],
    );
    const row = found.rows[0];
    if (!row || row.actor_id !== input.actorId || row.patient_id !== input.patientId || row.encounter_idempotency_key_hash !== hashKey(input.encounterIdempotencyKey)) {
      throw new AppError(409, "PATIENT_CONFIRMATION_REQUIRED", "未找到当前用户与患者的原接诊操作，请保留原操作键核对。", false);
    }
    return { encounterId: row.encounter_id };
  }

'''+s[pos:]
s=s.replace('if (row && !isExpired(row, now)) {','if (row && (!isExpired(row, now) || row.encounter_idempotency_key_hash || row.appointment_idempotency_key_hash)) {')
s=s.replace('if (!row || isExpired(row, now)) {','if (!row || (isExpired(row, now) && row.encounter_idempotency_key_hash !== encounterKeyHash)) {',1)
# Serialise operations for the same scope/key. Index is the final concurrency backstop.
needle='''    await this.database.transaction(async (transaction) => {
      const found = await transaction.query<ReceiptRow>('''
replacement='''    await this.database.transaction(async (transaction) => {
      await transaction.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        JSON.stringify([input.context.tenantId, input.context.clinicId, input.encounterIdempotencyKey]),
      ]);
      const operation = await transaction.query<ReceiptRow>(
        `SELECT id, patient_id, actor_id FROM patient_confirmation_receipt
         WHERE tenant_id = $1 AND clinic_id = $2 AND encounter_idempotency_key_hash = $3`,
        [input.context.tenantId, input.context.clinicId, encounterKeyHash],
      );
      if (operation.rows.some((row) => row.id !== input.confirmationId)) {
        throw new AppError(409, "IDEMPOTENCY_CONFLICT", "此操作键已绑定其他患者确认；不能改变患者或确认回执。", false);
      }
      const found = await transaction.query<ReceiptRow>('''
s=s.replace(needle,replacement,1);p.write_text(s)
# Require an explicit transactional capability. There is no sequential production fallback.
for file in ['patients.ts','encounters.ts']:
 p=root/'services/integration/src/routes'/file;s=p.read_text();s=s.replace('''      options.patientConfirmationGate,
      "PATIENT_CONFIRMATION_GATE_UNCONFIGURED",''','''      options.patientConfirmationGate?.withAuditTransaction ? options.patientConfirmationGate : undefined,
      "PATIENT_CONFIRMATION_GATE_UNCONFIGURED",''');p.write_text(s)
p=root/'services/integration/src/routes/patients.ts';s=p.read_text();a=s.index('    const confirmation =\n');b=s.index('\n    return {\n      data: { confirmation }',a)
s=s[:a]+'''    const confirmation = await confirmationDependencies.patientConfirmationGate.withAuditTransaction!(async (gate, audit) => {
      const receipt = await gate.issue({
        context: dependencies.context, patientId, actorId: principal.id,
        idempotencyKey: confirmationKey, confirmationId,
      });
      await requireAuditWrite(() => audit.recordConfirmation({
        context: dependencies.context, patientId, actorId: principal.id,
        actorRole: auditActorRole(principal, dependencies.context),
        confirmationId: receipt.id, correlationId: request.id,
      }), "PATIENT_CONFIRMATION_AUDIT_FAILED", "患者确认审计暂时不可用，确认回执未生效。");
      return receipt;
    });
'''+s[b:];p.write_text(s)
p=root/'services/integration/src/routes/encounters.ts';s=p.read_text();a=s.index('    await confirmationDependencies.patientConfirmationGate.bindToEncounter({');b=s.index('    if (options.todayTaskProjectionRepository)',a)
s=s[:a]+'''    await confirmationDependencies.patientConfirmationGate.withAuditTransaction!(async (gate, audit) => {
      await gate.bindToEncounter({
        context: dependencies.context, patientId: input.patientId,
        actorId: principal.id, confirmationId: input.confirmationId, encounterIdempotencyKey,
      });
      await requireAuditWrite(() => audit.recordEncounterBinding({
        context: dependencies.context, patientId: input.patientId, actorId: principal.id,
        actorRole: auditActorRole(principal, dependencies.context), confirmationId: input.confirmationId,
        correlationId: request.id, encounterIdempotencyKey,
      }), "PATIENT_CONFIRMATION_BINDING_AUDIT_FAILED", "患者确认绑定审计暂时不可用，未创建接诊。");
    });
    let encounter;
    try {
      encounter = await dependencies.gateway.startEncounter(dependencies.context, input.patientId, encounterIdempotencyKey);
      await confirmationDependencies.patientConfirmationGate.attachBoundEncounter({
        context: dependencies.context, patientId: input.patientId, actorId: principal.id,
        confirmationId: input.confirmationId, encounterId: encounter.id,
      });
    } catch (error) {
      if (error instanceof AppError && (error.code === "IDEMPOTENCY_CONFLICT" || error.code === "PATIENT_NOT_FOUND")) throw error;
      throw new AppError(503, "ENCOUNTER_START_OUTCOME_UNKNOWN", "接诊结果尚未核实，请保留原操作键与患者确认回执，先核对原操作，勿另建接诊。", false);
    }
'''+s[b:]
# Original operation lookup never creates a new external Encounter.
pos=s.index('  app.get("/v1/encounters/:encounterId"')
s=s[:pos]+'''  app.post("/v1/encounters/start/reconcile", async (request) => {
    const dependencies = resolveAuthorizedDependencies(request, options, authorizationActionIds.ENCOUNTER_CREATE);
    const principal = await dependencies.principalResolver.resolve(request);
    requireAllowed(dependencies.authorizationService, principal, dependencies.action, dependencies.context);
    const { patientConfirmationGate: gate, patientConfirmationAuditRepository: audit } = resolveConfirmationDependencies(options);
    const input = startEncounterSchema.parse(request.body);
    const key = idempotencyKey(request);
    const lookup = requireConfigured(gate.readEncounterRequest?.bind(gate), "ENCOUNTER_RECONCILIATION_UNCONFIGURED", "接诊原操作核对尚未配置。");
    const find = requireConfigured(dependencies.gateway.findStartedEncounter?.bind(dependencies.gateway), "ENCOUNTER_RECONCILIATION_UNCONFIGURED", "接诊原操作核对尚未配置。");
    await lookup({ context: dependencies.context, patientId: input.patientId, actorId: principal.id, confirmationId: input.confirmationId, encounterIdempotencyKey: key });
    const encounter = await find(dependencies.context, input.patientId, key);
    await requireAuditWrite(() => audit.recordEncounterReconciliation!({
      context: dependencies.context, patientId: input.patientId, actorId: principal.id,
      actorRole: auditActorRole(principal, dependencies.context), confirmationId: input.confirmationId,
      correlationId: request.id, encounterIdempotencyKey: key,
    }), "ENCOUNTER_RECONCILIATION_AUDIT_FAILED", "接诊核对审计失败，未返回核对结果。");
    if (!encounter) return { data: { status: "CONFIRMED_ABSENT" as const }, correlationId: request.id };
    await gate.attachBoundEncounter({ context: dependencies.context, patientId: input.patientId, actorId: principal.id, confirmationId: input.confirmationId, encounterId: encounter.id });
    return { data: { status: "SUCCEEDED" as const, encounter }, correlationId: request.id };
  });

'''+s[pos:];p.write_text(s)
# Reconciliation audit is append-only, each correlation has its own event reference.
p=root/'services/integration/src/ports/patient-confirmation-audit-repository.ts';s=p.read_text().replace('export interface PatientConfirmationAuditRepository {','export interface PatientConfirmationAuditRepository {\n  recordEncounterReconciliation?(input: PatientConfirmationEncounterBindingAuditInput): Promise<void>;');p.write_text(s)
p=root/'services/integration/src/database/patient-confirmation-audit-repository.ts';s=p.read_text();pos=s.index('  async recordConfirmation(');s=s[:pos]+'''  async recordEncounterReconciliation(input: PatientConfirmationEncounterBindingAuditInput): Promise<void> {
    await this.database.query(
      `INSERT INTO patient_confirmation_audit_event (
         id, tenant_id, clinic_id, event_type, actor_id, actor_role, patient_id,
         confirmation_id, correlation_id, resource_hash
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [randomUUID(), input.context.tenantId, input.context.clinicId,
       "PATIENT_CONFIRMATION_ENCOUNTER_RECONCILED", input.actorId, input.actorRole,
       input.patientId, input.confirmationId, input.correlationId, referenceHash(input, "encounter-bound")],
    );
  }

'''+s[pos:];p.write_text(s)
p=root/'services/integration/src/ports/clinical-gateway.ts';s=p.read_text().replace('export interface ClinicalGateway {','export interface ClinicalGateway {\n  findStartedEncounter?(context: RequestContext, patientId: string, idempotencyKey: string): Promise<EncounterSummary | undefined>;');p.write_text(s)
# Migration preserves historical data, fails safely if operator must resolve duplicates.
p=root/'services/integration/migrations/0064_clin_core_operation_integrity.sql';p.write_text('''-- ACI-0285: scope + operation-key uniqueness. No rows deleted or rewritten.
-- Historical duplicates: unique-index creation fails; reconcile under human
-- clinical/audit review before reapplying. Never silently choose a receipt.
CREATE UNIQUE INDEX patient_confirmation_encounter_operation_unique
  ON patient_confirmation_receipt (tenant_id, clinic_id, encounter_idempotency_key_hash)
  WHERE encounter_idempotency_key_hash IS NOT NULL;
-- Reconciliation is a sensitive read; keep each audit attempt append-only.
-- Existing original confirmation events keep their former dedup semantics.
ALTER TABLE patient_confirmation_audit_event
  DROP CONSTRAINT patient_confirmation_audit_event_tenant_id_clinic_id_event_ty_key;
CREATE UNIQUE INDEX patient_confirmation_original_audit_unique
  ON patient_confirmation_audit_event (tenant_id, clinic_id, event_type, actor_id, patient_id, confirmation_id)
  WHERE event_type <> 'PATIENT_CONFIRMATION_ENCOUNTER_RECONCILED';
-- Rollback: block rollback if duplicate reconciliation rows would violate the
-- original constraint. Do not delete audit history. Then DROP both new indexes
-- and restore the original UNIQUE constraint under reviewed maintenance.
''')
