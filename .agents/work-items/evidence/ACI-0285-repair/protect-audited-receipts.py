from pathlib import Path
r=Path.cwd();p=r/'services/integration/src/database/patient-confirmation-gate.ts';s=p.read_text();pos=s.index('  async issue(');s=s[:pos]+'''  private async requireConfirmationAudit(transaction: import("./encounter-note-repository.js").SqlExecutor, row: ReceiptRow): Promise<void> {
    const audited = await transaction.query<{ id: string }>(
      `SELECT id FROM patient_confirmation_audit_event
       WHERE tenant_id = $1 AND clinic_id = $2 AND confirmation_id = $3
         AND actor_id = $4 AND patient_id = $5 AND event_type = 'PATIENT_CONFIRMATION_RECORDED'`,
      [row.tenant_id, row.clinic_id, row.id, row.actor_id, row.patient_id],
    );
    if (!audited.rows.length) throw new AppError(409, "PATIENT_CONFIRMATION_REQUIRED", "患者确认尚未完成审计，不得使用此回执。", false);
  }

'''+s[pos:]
s=s.replace('''      const row = existing.rows[0];
      if (row''','''      const row = existing.rows[0];
      if (row && (row.actor_id !== input.actorId || row.patient_id !== input.patientId)) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "患者确认操作键冲突。", false);
      if (row''',1)
# Both binding entry points protect legacy failed-audit receipts too.
s=s.replace('''      if (row.appointment_idempotency_key_hash) {''','''      await this.requireConfirmationAudit(transaction, row);
      if (row.appointment_idempotency_key_hash) {''',1)
a=s.index('  async bindToAppointment');pos=s.index('      if (row.encounter_idempotency_key_hash) {',a);s=s[:pos]+'      await this.requireConfirmationAudit(transaction, row);\n'+s[pos:]
s=s.replace('return found.rows[0] ? asReceipt(found.rows[0]) : undefined;','const row = found.rows[0];\n      if (row && (row.actor_id !== input.actorId || row.patient_id !== input.patientId)) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "患者确认操作键冲突。", false);\n      return row ? asReceipt(row) : undefined;',1)
p.write_text(s)
# Record proof explicitly in regression seeds; model audit persistence and rollback.
p=r/'services/integration/src/routes/clin-core-chain.test.ts';s=p.read_text();s=s.replace('const rows:any[]=[];let auditFails=false;', 'const rows:any[]=[];const auditRows:any[]=[];let auditFails=false;').replace('const d:any={rows,','const d:any={rows,auditRows,')
s=s.replace("if(sql.includes('INSERT INTO patient_confirmation_audit_event')){if(auditFails)throw Error('injected audit failure');return {rows:[]};}","if(sql.includes('INSERT INTO patient_confirmation_audit_event')){if(auditFails)throw Error('injected audit failure');auditRows.push({id:v[0],tenant_id:v[1],clinic_id:v[2],event_type:v[3],actor_id:v[4],patient_id:v[6],confirmation_id:v[7]});return {rows:[]};}\n if(sql.includes('SELECT id FROM patient_confirmation_audit_event'))return {rows:auditRows.filter(a=>a.tenant_id===v[0]&&a.clinic_id===v[1]&&a.confirmation_id===v[2]&&a.actor_id===v[3]&&a.patient_id===v[4]&&a.event_type==='PATIENT_CONFIRMATION_RECORDED')};")
s=s.replace("r.issue_key_hash===v[2])", "r.issue_key_hash===v[2]&&(!sql.includes('AND EXISTS')||auditRows.some(a=>a.confirmation_id===r.id&&a.event_type==='PATIENT_CONFIRMATION_RECORDED')))")
s=s.replace('const before=structuredClone(rows);','const before=structuredClone(rows);const beforeAudit=structuredClone(auditRows);').replace('rows.splice(0,rows.length,...before);throw e;', 'rows.splice(0,rows.length,...before);auditRows.splice(0,auditRows.length,...beforeAudit);throw e;')
s=s.replace('await gate.issue({', 'await seedConfirmation(gate,{')
pos=s.index('function make(');s=s[:pos]+'''async function seedConfirmation(gate:PostgresPatientConfirmationGate,input:any){return gate.withAuditTransaction(async(g,a)=>{const receipt=await g.issue(input);await a.recordConfirmation({...input,confirmationId:receipt.id,actorRole:'DOCTOR',correlationId:'seed-correlation'});return receipt;});}
'''+s[pos:];p.write_text(s)
p=r/'services/integration/src/database/patient-confirmation-gate.test.ts';s=p.read_text();s=s.replace('const rows: StoredReceipt[] = [];','const rows: StoredReceipt[] = [];\n  const confirmed = new Set<string>();');needle='''      const sql = text.replace(/\s+/g, " ");''';s=s.replace(needle,needle+'''
      if (sql.includes("INSERT INTO patient_confirmation_audit_event")) { if (values[3] === "PATIENT_CONFIRMATION_RECORDED") confirmed.add(values[7] as string); return { rows: [] }; }
      if (sql.includes("SELECT id FROM patient_confirmation_audit_event")) return { rows: confirmed.has(values[2] as string) ? [{ id: "audit-1" }] as Row[] : [] };
''')
# Existing gate tests now seed an actually audited confirmation before testing bindings.
s=s.replace('gate.issue(', 'issueAudited(gate, ')
pos=s.index('const context =');s=s[:pos]+'''async function issueAudited(gate: PostgresPatientConfirmationGate, input: import("../domain/patient-confirmation.js").PatientConfirmationIssueInput) {
  return gate.withAuditTransaction(async (transactionGate, audit) => {
    const receipt = await transactionGate.issue(input);
    await audit.recordConfirmation({ ...input, confirmationId: receipt.id, actorRole: "DOCTOR", correlationId: "gate-test-confirmation" });
    return receipt;
  });
}

'''+s[pos:];p.write_text(s)
