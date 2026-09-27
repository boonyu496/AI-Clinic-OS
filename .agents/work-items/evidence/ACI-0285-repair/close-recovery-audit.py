from pathlib import Path
p=Path('services/integration/src/database/patient-confirmation-gate.ts')
s=p.read_text(encoding='utf-8')
s=s.replace('    return { encounterId: row.encounter_id };','''    await this.requireConfirmationAudit(this.database, row);
    const bindingAudit = await this.database.query<{ id: string }>(
      `SELECT id FROM patient_confirmation_audit_event
       WHERE tenant_id = $1 AND clinic_id = $2 AND confirmation_id = $3
         AND actor_id = $4 AND patient_id = $5
         AND event_type = 'PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST'`,
      [row.tenant_id, row.clinic_id, row.id, row.actor_id, row.patient_id],
    );
    if (!bindingAudit.rows.length) throw new AppError(409, "ENCOUNTER_START_OUTCOME_UNKNOWN", "原接诊绑定缺少审计证据，请保留原操作交由受控核对。", false);
    return { encounterId: row.encounter_id };''')
p.write_text(s,encoding='utf-8')
p=Path('services/integration/src/routes/encounters.ts');s=p.read_text(encoding='utf-8').replace('    await lookup({ context:', '    const original = await lookup({ context:')
s=s.replace('    const encounter = await find(dependencies.context, input.patientId, key);','''    const encounter = await find(dependencies.context, input.patientId, key);
    if (original.encounterId && original.encounterId !== encounter?.id) {
      throw new AppError(503, "ENCOUNTER_START_OUTCOME_UNKNOWN", "平台查询结果与原接诊引用不一致，请保留原操作并交由受控核对。", false);
    }''')
p.write_text(s,encoding='utf-8')
p=Path('services/integration/src/routes/clin-core-chain.test.ts');s=p.read_text(encoding='utf-8')
s=s.replace("a.event_type==='PATIENT_CONFIRMATION_RECORDED')};", "a.event_type===(sql.includes(\"event_type = 'PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST'\")?'PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST':'PATIENT_CONFIRMATION_RECORDED'))};")
s=s.replace('async function seedConfirmation(', '''async function seedBinding(gate:PostgresPatientConfirmationGate,input:import('../domain/patient-confirmation.js').PatientConfirmationEncounterBindingInput){return gate.withAuditTransaction(async(g,a)=>{await g.bindToEncounter(input);await a.recordEncounterBinding({...input,actorRole:'DOCTOR',correlationId:'seed-binding'});});}
async function seedConfirmation(''')
s=s.replace("await gate.bindToEncounter({context:scope,patientId:'synthetic-p1',actorId:'reviewer-synthetic',confirmationId:receipt,encounterIdempotencyKey:'absent-enc'});", "await seedBinding(gate,{context:scope,patientId:'synthetic-p1',actorId:'reviewer-synthetic',confirmationId:receipt,encounterIdempotencyKey:'absent-enc'});")
for key in ['scope-enc','audit-enc']:
 s=s.replace("await gate.bindToEncounter({context:scope,patientId:'synthetic-p1',actorId:'reviewer-synthetic',confirmationId:receipt,encounterIdempotencyKey:'"+key+"'});", "await seedBinding(gate,{context:scope,patientId:'synthetic-p1',actorId:'reviewer-synthetic',confirmationId:receipt,encounterIdempotencyKey:'"+key+"'});")
s=s.replace('const {gate}=make(d);await seedConfirmation', 'const gate=new PostgresPatientConfirmationGate(d);await seedConfirmation')
p.write_text(s,encoding='utf-8')
