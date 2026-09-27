from pathlib import Path
p=Path('services/integration/src/routes/appointments.test.ts');s=p.read_text(encoding='utf-8').replace('import type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";', 'import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";').replace('import("../ports/patient-confirmation-gate.js").PatientConfirmationGate', 'PatientConfirmationGate');p.write_text(s,encoding='utf-8')
p=Path('services/integration/src/routes/clin-core-chain.test.ts');s=p.read_text(encoding='utf-8').replace('d.rows[0].','d.rows[0]!.');p.write_text(s,encoding='utf-8')
p=Path('services/integration/src/app.test.ts');s=p.read_text(encoding='utf-8');s=s.replace('patientConfirmationGate: {} as PatientConfirmationGate,','patientConfirmationGate: { withAuditTransaction: vi.fn() } as unknown as PatientConfirmationGate,')
s=s.replace('''      patientConfirmationGate: {
        issue: vi.fn(),
        bindToEncounter:''','''      patientConfirmationGate: {
        withAuditTransaction: async (work) => work(appOptions.patientConfirmationGate!, appOptions.patientConfirmationAuditRepository!),
        issue: vi.fn(),
        bindToEncounter:''')
start=s.index('    const app = buildApp({',s.index('    const startEncounter = vi.fn().mockResolvedValue({'))
end=s.index('    apps.push(app);',start)
block=s[start:end].replace('    const app = buildApp({','    const appOptions: Parameters<typeof buildApp>[0] = {',1).replace('    });\n','    };\n    const app = buildApp(appOptions);\n')
s=s[:start]+block+s[end:];p.write_text(s,encoding='utf-8')
