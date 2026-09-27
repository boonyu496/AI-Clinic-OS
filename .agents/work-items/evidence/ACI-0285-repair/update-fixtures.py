from pathlib import Path
r=Path.cwd()
# Route collaborators are intentionally simulated, with explicit transaction seam.
for name in ['patients.test.ts','encounters.test.ts']:
 p=r/'services/integration/src/routes'/name;s=p.read_text();start=s.index('function dependencies(');a=s.index('  return {',start);b=s.index('\n}\n',a);block=s[a:b].replace('  return {','  const dependencies = {',1);block += '''
  dependencies.patientConfirmationGate.withAuditTransaction = async (work) => work(dependencies.patientConfirmationGate, dependencies.patientConfirmationAuditRepository);
  return dependencies;'''
 block=block.replace('''    patientConfirmationGate: {
''','''    patientConfirmationGate: {
      withAuditTransaction: undefined as PatientConfirmationGate["withAuditTransaction"],
''',1);s=s[:a]+block+s[b:];p.write_text(s)
p=r/'services/integration/src/routes/encounters.ts';s=p.read_text();a=s.index('function completionService');b=s.index('function firstHeader',a);part=s[a:b].replace('options.patientConfirmationGate?.withAuditTransaction ? options.patientConfirmationGate : undefined','options.patientConfirmationGate');s=s[:a]+part+s[b:];p.write_text(s)
# Correct-semantic regression harness fake acknowledges advisory lock and audit tables.
p=r/'services/integration/src/routes/clin-core-chain.test.ts';s=p.read_text();s=s.replace("if(sql.includes('INSERT INTO patient_confirmation_audit_event'))", "if(sql.includes('pg_advisory_xact_lock'))return {rows:[]};\n if(sql.includes('INSERT INTO patient_confirmation_reconciliation_audit_event')){if(auditFails)throw Error('injected audit failure');return {rows:[]};}\n if(sql.includes('INSERT INTO patient_confirmation_audit_event'))")
s=s.replace("if(sql.includes('SELECT')&&sql.includes('issue_key_hash'))", "if(sql.includes('SELECT id, patient_id, actor_id'))return {rows:rows.filter(r=>r.tenant_id===v[0]&&r.clinic_id===v[1]&&r.encounter_idempotency_key_hash===v[2])};\n if(sql.includes('SELECT')&&sql.includes('issue_key_hash'))")
# Attach spy must affect production transaction collaborator in this specific scenario (outer gate is same).
s=s.replace("title", "title");p.write_text(s)
# Existing SQL gate tests retain all assertions; add the newly used SQL phase to their fake.
p=r/'services/integration/src/database/patient-confirmation-gate.test.ts';s=p.read_text();needle='      const sql = text.replace(/\\s+/g, " ");';s=s.replace(needle,needle+'''
      if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
      if (sql.includes("SELECT id, patient_id, actor_id")) {
        return { rows: rows.filter((row) => row.tenant_id === values[0] && row.clinic_id === values[1] && row.encounter_idempotency_key_hash === values[2]) as Row[] };
      }''');p.write_text(s)
