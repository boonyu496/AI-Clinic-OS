import type {
  DoctorWorkspace,
  EncounterHistoryItem,
  PatientSafetyProfile,
} from "../../domain/doctor-workspace.js";
import type {
  EncounterSummary,
  MinimalPatientInput,
  PatientCandidate,
  PatientMatchField,
  PatientSearchCriteria,
  RequestContext,
} from "../../domain/patient.js";
import { AppError } from "../../errors.js";
import type { ClinicalGateway } from "../../ports/clinical-gateway.js";

type SyntheticScope = `${string}:${string}`;

interface SyntheticPatient {
  id: string;
  scope: SyntheticScope;
  displayName: string;
  phone?: string;
  gender?: PatientCandidate["gender"];
  birthDate?: string;
  patientNumber?: string;
}

interface SyntheticEncounter {
  id: string;
  scope: SyntheticScope;
  patientId: string;
  startedAt: string;
}

function scopeOf(context: RequestContext): SyntheticScope {
  return `${context.tenantId}:${context.clinicId}`;
}

function idempotencyOf(
  operation: "patient-create" | "encounter-start",
  context: RequestContext,
  idempotencyKey: string,
): string {
  return `${operation}:${scopeOf(context)}:${idempotencyKey}`;
}

function maskSyntheticPhone(phone: string): string {
  const digits = phone.replaceAll(/\D/g, "");
  if (digits.length < 7) return "****";
  return `${digits.slice(0, 3)}${"*".repeat(digits.length - 7)}${digits.slice(-4)}`;
}

function matchingFields(
  patient: SyntheticPatient,
  criteria: PatientSearchCriteria,
): PatientMatchField[] {
  const fields: PatientMatchField[] = [];
  if (
    criteria.name &&
    patient.displayName
      .toLocaleLowerCase()
      .includes(criteria.name.toLocaleLowerCase())
  ) {
    fields.push("name");
  }
  if (criteria.phone && patient.phone === criteria.phone) fields.push("phone");
  if (
    criteria.patientNumber &&
    patient.patientNumber === criteria.patientNumber
  ) {
    fields.push("patientNumber");
  }
  return fields;
}

function toCandidate(
  patient: SyntheticPatient,
  matchedBy: PatientMatchField[],
): PatientCandidate {
  return {
    id: patient.id,
    displayName: patient.displayName,
    matchedBy,
    requiresHumanConfirmation: true,
    ...(patient.phone
      ? { maskedPhone: maskSyntheticPhone(patient.phone) }
      : {}),
    ...(patient.gender ? { gender: patient.gender } : {}),
    ...(patient.birthDate ? { birthDate: patient.birthDate } : {}),
    ...(patient.patientNumber ? { patientNumber: patient.patientNumber } : {}),
  };
}

function toEncounterSummary(encounter: SyntheticEncounter): EncounterSummary {
  return {
    id: encounter.id,
    patientId: encounter.patientId,
    status: "in-progress",
    startedAt: encounter.startedAt,
  };
}

/**
 * Development/test-only in-process clinical source for synthetic workflow evidence.
 * It is not a FHIR implementation, does not persist clinical facts, and must only be
 * constructed after the server-side synthetic runtime guard has accepted the mode.
 */
export class SyntheticClinicalGateway implements ClinicalGateway {
  private patientSequence = 0;
  private encounterSequence = 0;
  private readonly patients = new Map<string, SyntheticPatient>();
  private readonly encounters = new Map<string, SyntheticEncounter>();
  private readonly patientIdempotency = new Map<string, string>();
  private readonly encounterIdempotency = new Map<string, string>();

  async checkReady(): Promise<void> {}

  async searchPatientCandidates(
    context: RequestContext,
    criteria: PatientSearchCriteria,
  ): Promise<PatientCandidate[]> {
    const scope = scopeOf(context);
    return [...this.patients.values()]
      .filter((patient) => patient.scope === scope)
      .map((patient) => ({
        patient,
        matchedBy: matchingFields(patient, criteria),
      }))
      .filter(({ matchedBy }) => matchedBy.length > 0)
      .sort(({ patient: left }, { patient: right }) =>
        left.id.localeCompare(right.id),
      )
      .map(({ patient, matchedBy }) => toCandidate(patient, matchedBy));
  }

  async getPatientCandidate(
    context: RequestContext,
    patientId: string,
  ): Promise<PatientCandidate> {
    const patient = this.patients.get(patientId);
    if (!patient || patient.scope !== scopeOf(context)) {
      throw new AppError(
        404,
        "PATIENT_NOT_FOUND",
        "未找到当前诊所范围内的患者。",
      );
    }

    return toCandidate(patient, []);
  }

  async registerPatient(
    context: RequestContext,
    input: MinimalPatientInput,
    idempotencyKey: string,
  ): Promise<PatientCandidate> {
    const key = idempotencyOf("patient-create", context, idempotencyKey);
    const existingId = this.patientIdempotency.get(key);
    if (existingId) {
      const existing = this.patients.get(existingId);
      if (existing) return toCandidate(existing, []);
    }

    const patient: SyntheticPatient = {
      id: `synthetic-patient-${++this.patientSequence}`,
      scope: scopeOf(context),
      displayName: input.name,
      ...(input.phone ? { phone: input.phone } : {}),
      ...(input.gender ? { gender: input.gender } : {}),
      ...(input.birthDate ? { birthDate: input.birthDate } : {}),
      ...(input.patientNumber ? { patientNumber: input.patientNumber } : {}),
    };
    this.patients.set(patient.id, patient);
    this.patientIdempotency.set(key, patient.id);
    return toCandidate(patient, []);
  }

  async startEncounter(
    context: RequestContext,
    patientId: string,
    idempotencyKey: string,
  ): Promise<EncounterSummary> {
    const key = idempotencyOf("encounter-start", context, idempotencyKey);
    const existingId = this.encounterIdempotency.get(key);
    if (existingId) {
      const existing = this.encounters.get(existingId);
      if (existing) return toEncounterSummary(existing);
    }

    const patient = this.patients.get(patientId);
    if (!patient || patient.scope !== scopeOf(context)) {
      throw new AppError(
        404,
        "PATIENT_NOT_FOUND",
        "未找到当前诊所范围内的患者。",
      );
    }

    const encounter: SyntheticEncounter = {
      id: `synthetic-encounter-${++this.encounterSequence}`,
      scope: scopeOf(context),
      patientId,
      startedAt: new Date().toISOString(),
    };
    this.encounters.set(encounter.id, encounter);
    this.encounterIdempotency.set(key, encounter.id);
    return toEncounterSummary(encounter);
  }

  async getEncounter(
    context: RequestContext,
    encounterId: string,
  ): Promise<EncounterSummary> {
    const encounter = this.encounters.get(encounterId);
    if (!encounter || encounter.scope !== scopeOf(context)) {
      throw new AppError(
        404,
        "ENCOUNTER_NOT_FOUND",
        "未找到当前诊所范围内的接诊记录。",
      );
    }
    return toEncounterSummary(encounter);
  }

  async getDoctorWorkspace(
    context: RequestContext,
    encounterId: string,
  ): Promise<DoctorWorkspace> {
    const currentEncounter = await this.getEncounter(context, encounterId);
    const patient = this.patients.get(currentEncounter.patientId);
    if (!patient || patient.scope !== scopeOf(context)) {
      throw new AppError(
        404,
        "PATIENT_NOT_FOUND",
        "未找到当前诊所范围内的患者。",
      );
    }

    const history: EncounterHistoryItem[] = [...this.encounters.values()]
      .filter(
        (encounter) =>
          encounter.scope === scopeOf(context) &&
          encounter.patientId === patient.id &&
          encounter.id !== currentEncounter.id,
      )
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt))
      .map((encounter) => ({
        id: encounter.id,
        status: "in-progress",
        startedAt: encounter.startedAt,
        encounterType: "synthetic-ambulatory",
      }));

    const safetyProfile: PatientSafetyProfile = {
      id: patient.id,
      displayName: patient.displayName,
      identityConfirmation: "not-recorded",
      ...(patient.gender ? { gender: patient.gender } : {}),
      ...(patient.birthDate ? { birthDate: patient.birthDate } : {}),
      ...(patient.patientNumber
        ? { patientNumber: patient.patientNumber }
        : {}),
    };

    return {
      patient: safetyProfile,
      currentEncounter,
      clinicId: context.clinicId,
      history,
    };
  }
}
