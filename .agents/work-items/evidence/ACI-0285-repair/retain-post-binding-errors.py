from pathlib import Path
p=Path('services/integration/src/routes/encounters.ts');s=p.read_text(encoding='utf-8');a=s.index('    } catch (error) {',s.index('    let encounter;'));b=s.index('      throw new AppError(',a);s=s[:a]+'    } catch {\n'+s[b:];p.write_text(s,encoding='utf-8')
p=Path('services/integration/src/adapters/medplum/medplum-clinical-gateway.ts');s=p.read_text(encoding='utf-8')
s=s.replace('    this.requireScopedPatientResponse(context, created);','''    this.requireScopedPatientResponse(context, created);
    if (!created.meta?.tag?.some(tag => tag.system === REQUEST_TAG_SYSTEM && tag.code === idempotencyCode)) {
      throw new AppError(502, "CLINICAL_PLATFORM_RESPONSE_INVALID", "临床平台返回的建档操作引用不一致。", false);
    }''')
s=s.replace('    if (patient.resourceType !== "Patient" || patient.id !== patientId) {','    this.requireScopedPatientResponse(context, patient);\n    if (patient.id !== patientId) {')
s=s.replace('      !hasScope(patient, context)\n','      !hasScope(patient, context) ||\n      patient.meta?.tag?.filter(tag => tag.system === SCOPE_TAG_SYSTEM).length !== 1\n')
s=s.replace('      !hasScope(encounter, context)\n','      !hasScope(encounter, context) ||\n      encounter.meta?.tag?.filter(tag => tag.system === SCOPE_TAG_SYSTEM).length !== 1\n',1)
p.write_text(s,encoding='utf-8')
