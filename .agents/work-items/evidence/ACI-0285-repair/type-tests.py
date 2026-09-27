from pathlib import Path
p=Path('services/integration/src/routes/clin-core-chain.test.ts');s=p.read_text(encoding='utf-8')
s='''import type { Patient, Encounter } from "@medplum/fhirtypes";
import type { SqlExecutor, TransactionalSqlExecutor } from "../database/encounter-note-repository.js";
import type { PatientConfirmationIssueInput, PatientConfirmationEncounterBindingInput } from "../domain/patient-confirmation.js";
import type { AuthenticatedPrincipal, ClinicRole } from "../domain/authorization.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { MedplumTransport } from "../adapters/medplum/medplum-clinical-gateway.js";
'''+s
s=s.replace('function principal(role = "DOCTOR", qualified = true)', 'function principal(role: ClinicRole = "DOCTOR", qualified = true): AuthenticatedPrincipal')
s=s.replace('status: "in-progress",','status: "in-progress" as const,')
s=s.replace('const rows: any[]', 'const rows: Record<string, unknown>[]').replace('const auditRows: any[]','const auditRows: Record<string, unknown>[]')
s=s.replace('const d: any = {', 'const d: TransactionalSqlExecutor & {rows: typeof rows; auditRows: typeof auditRows; setAuditFail:(x:boolean)=>boolean} = {')
s=s.replace('query: async (sql: string, v: any[]) => {','''query: async <Row>(sql: string, v: readonly unknown[]) => ({rows: (await execute(sql,v)).rows as Row[]}),
    transaction: async <T>(fn: (transaction: SqlExecutor) => Promise<T>): Promise<T> => {
      const before=structuredClone(rows);const beforeAudit=structuredClone(auditRows);
      try {return await fn(d);} catch(error){rows.splice(0,rows.length,...before);auditRows.splice(0,auditRows.length,...beforeAudit);throw error;}
    },
  };
  async function execute(sql: string, v: readonly unknown[]): Promise<{rows: unknown[]}> {''')
a=s.index('    transaction: async (fn: any) => {');b=s.index('  return d;',a)
s=s[:a]+s[b:]
s=s.replace('    },\n  return d;', '    }\n  return d;')
s=s.replace('rows.find((r) => r.id === v[3]).encounter_idempotency_key_hash', 'rows.find((r) => r.id === v[3])!.encounter_idempotency_key_hash')
s=s.replace('input: import("../domain/patient-confirmation.js").PatientConfirmationEncounterBindingInput', 'input: PatientConfirmationEncounterBindingInput').replace('input: any,','input: PatientConfirmationIssueInput,')
s=s.replace('function make(d: any, role = "DOCTOR", qualified = true, g = gateway())', 'function make(d: TransactionalSqlExecutor, role: ClinicRole = "DOCTOR", qualified = true, g = gateway())')
s=s.replace('clinicalGateway: g as any,', 'clinicalGateway: g as ClinicalGateway,').replace('principal(role, qualified) as any','principal(role, qualified)')
s=s.replace('const { app, gate } = make(d);\n      try {\n        const r', 'const { app } = make(d);\n      try {\n        const r')
s=s.replace('let query: any;', 'let query: Record<string,string|number> | undefined;').replace('const transport: any =', 'const transport: Pick<MedplumTransport, "searchPatients"> =').replace('async (q: any)', 'async (q: Record<string,string|number>)')
s=s.replace('new MedplumClinicalGateway(transport,', 'new MedplumClinicalGateway(transport as MedplumTransport,').replace('expect(query._tag)', 'expect(query?._tag)')
s=s.replace('const patients: any =', 'const patients: Record<string,Patient & {id:string}> =').replace('let stored: any;', 'let stored: (Encounter & {id:string}) | undefined;').replace('const t: any =', 'const t: Pick<MedplumTransport,"readPatient"|"conditionalCreateEncounter"> =').replace('patients[id],','patients[id]!,').replace('async (e: any)', 'async (e: Encounter)')
s=s.replace('new MedplumClinicalGateway(t,','new MedplumClinicalGateway(t as MedplumTransport,').replace('expect(stored.subject.reference)', 'expect(stored?.subject?.reference)')
s=s.replace('async (fn: any) =>', 'async <T>(fn: (transaction:SqlExecutor)=>Promise<T>):Promise<T> =>')
p.write_text(s,encoding='utf-8')
for file,path,typename in [
 ('services/integration/src/database/patient-confirmation-gate.ts','./encounter-note-repository.js','SqlExecutor'),
 ('services/integration/src/database/patient-confirmation-gate.test.ts','../domain/patient-confirmation.js','PatientConfirmationIssueInput'),
 ('services/integration/src/routes/appointments.test.ts','../ports/patient-confirmation-audit-repository.js','PatientConfirmationAuditRepository')]:
 p=Path(file);s=p.read_text(encoding='utf-8');s=s.replace('import("'+path+'").'+typename,typename);s='import type { '+typename+' } from "'+path+'";\n'+s;p.write_text(s,encoding='utf-8')
