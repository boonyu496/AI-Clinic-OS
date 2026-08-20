export interface PatientCandidate {
  id: string;
  displayName: string;
  maskedPhone?: string;
  gender?: "male" | "female" | "other" | "unknown";
  birthDate?: string;
  patientNumber?: string;
  matchedBy: Array<"name" | "phone" | "patientNumber">;
  requiresHumanConfirmation: true;
}

export interface EncounterSummary {
  id: string;
  patientId: string;
  status: "in-progress";
  startedAt: string;
}

export interface PatientSafetyProfile {
  id: string;
  displayName: string;
  gender?: "male" | "female" | "other" | "unknown";
  birthDate?: string;
  ageYears?: number;
  patientNumber?: string;
  identityConfirmation: "not-recorded";
}

export interface WorkspaceHistoryItem {
  id: string;
  status: string;
  startedAt?: string;
  encounterType?: string;
  clinicianDisplay?: string;
  draftStatus: "draft-present" | "no-working-draft";
}

export interface DoctorWorkspace {
  patient: PatientSafetyProfile;
  currentEncounter: EncounterSummary;
  clinicId: string;
  history: WorkspaceHistoryItem[];
}

export interface NoteDraftInput {
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan?: string;
  expectedVersion?: number;
}

export interface EncounterNoteDraft extends Omit<
  NoteDraftInput,
  "expectedVersion"
> {
  id: string;
  encounterId: string;
  patientId: string;
  status: "draft";
  version: number;
  updatedAt: string;
}

export interface DiagnosisDraftInput {
  display: string;
  code?: string;
  codingSystem?: string;
  comment?: string;
  expectedVersion?: number;
}

export interface DiagnosisDraft extends Omit<
  DiagnosisDraftInput,
  "expectedVersion"
> {
  id: string;
  encounterId: string;
  patientId: string;
  status: "draft";
  version: number;
  updatedAt: string;
}

export interface FormalDiagnosisConfirmationGate {
  state: "FORMAL_DIAGNOSIS_CONFIRMATION_BLOCKED";
  message: string;
}

export type MedicationDoseUnit =
  | "mg"
  | "mcg"
  | "g"
  | "mL"
  | "tablet"
  | "capsule"
  | "drop"
  | "puff"
  | "unit"
  | "UNKNOWN_UNIT";

export type MedicationFrequency =
  | "ONCE_DAILY"
  | "TWICE_DAILY"
  | "THREE_TIMES_DAILY"
  | "EVERY_6_HOURS"
  | "EVERY_8_HOURS"
  | "EVERY_12_HOURS"
  | "AS_NEEDED";

export interface PrescriptionMedicationItemInput {
  id: string;
  medicationName?: string;
  medicationCode?: string;
  codingSystem?: string;
  strength?: string;
  dose?: number;
  doseUnit?: MedicationDoseUnit;
  route?: string;
  frequency?: MedicationFrequency;
  durationDays?: number;
  quantity?: number;
  instructions?: string;
}

export interface PrescriptionDraftInput {
  items: PrescriptionMedicationItemInput[];
  expectedVersion?: number;
}

export interface PrescriptionDraft extends Omit<
  PrescriptionDraftInput,
  "expectedVersion"
> {
  id: string;
  encounterId: string;
  patientId: string;
  status: "draft";
  version: number;
  updatedAt: string;
}

export interface PrescriptionSafetyFinding {
  code: string;
  severity: "INFO" | "WARNING" | "BLOCKER";
  title: string;
  message: string;
  itemId: string;
  blocking: boolean;
  source: "DETERMINISTIC_STRUCTURE_RULE";
}

export interface NotAvailableSafetyCheck {
  code: string;
  title: string;
  message: string;
}

export interface PrescriptionSafetyResult {
  ruleSetVersion: "prescription-structural-v1";
  findings: PrescriptionSafetyFinding[];
  blockingFindings: PrescriptionSafetyFinding[];
  warnings: PrescriptionSafetyFinding[];
  notAvailableChecks: NotAvailableSafetyCheck[];
}

export interface FormalPrescriptionSigningGate {
  state: "FORMAL_PRESCRIPTION_SIGNING_BLOCKED";
  message: string;
  reasons: string[];
}

export interface PatientSearchInput {
  name?: string;
  phone?: string;
  patientNumber?: string;
}

export interface PatientRegistrationInput extends PatientSearchInput {
  name: string;
  gender?: "male" | "female" | "other" | "unknown";
  birthDate?: string;
}

interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
    correlationId?: string;
  };
}

const tenantId = import.meta.env.VITE_CLINIC_TENANT_ID || "tenant-local";
const clinicId = import.meta.env.VITE_CLINIC_ID || "clinic-local";

export class ClinicApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly correlationId?: string,
  ) {
    super(message);
    this.name = "ClinicApiError";
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      Accept: "application/json",
      "x-tenant-id": tenantId,
      "x-clinic-id": clinicId,
      ...options.headers,
    },
  });
  const payload = (await response.json()) as T & ApiErrorPayload;
  if (!response.ok) {
    throw new ClinicApiError(
      payload.error?.code ?? "REQUEST_FAILED",
      payload.error?.message ?? "请求未完成，请稍后重试。",
      payload.error?.correlationId ??
        response.headers?.get?.("x-correlation-id") ??
        undefined,
    );
  }

  return payload;
}

export async function searchPatients(
  input: PatientSearchInput,
): Promise<PatientCandidate[]> {
  const query = new URLSearchParams();
  if (input.name) query.set("name", input.name);
  if (input.phone) query.set("phone", input.phone);
  if (input.patientNumber) query.set("patientNumber", input.patientNumber);

  const response = await apiRequest<{
    data: { candidates: PatientCandidate[] };
  }>(`/v1/patients/search?${query.toString()}`);
  return response.data.candidates;
}

export async function registerPatient(
  input: PatientRegistrationInput,
  idempotencyKey: string,
): Promise<PatientCandidate> {
  const response = await apiRequest<{
    data: { patient: PatientCandidate };
  }>("/v1/patients", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(input),
  });
  return response.data.patient;
}

export async function getDoctorWorkspace(
  encounterId: string,
): Promise<DoctorWorkspace> {
  const response = await apiRequest<{ data: { workspace: DoctorWorkspace } }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/workspace`,
  );
  return response.data.workspace;
}

export async function getEncounterNoteDraft(
  encounterId: string,
): Promise<EncounterNoteDraft | undefined> {
  const response = await apiRequest<{
    data: { note: EncounterNoteDraft | null };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/note-draft`);
  return response.data.note ?? undefined;
}

export async function saveEncounterNoteDraft(
  encounterId: string,
  input: NoteDraftInput,
  idempotencyKey: string,
): Promise<EncounterNoteDraft> {
  const response = await apiRequest<{ data: { note: EncounterNoteDraft } }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/note-draft`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return response.data.note;
}

export async function getDiagnosisDraft(encounterId: string): Promise<{
  diagnosis: DiagnosisDraft | undefined;
  formalConfirmation: FormalDiagnosisConfirmationGate;
}> {
  const response = await apiRequest<{
    data: {
      diagnosis: DiagnosisDraft | null;
      formalConfirmation: FormalDiagnosisConfirmationGate;
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/diagnosis-draft`);
  return {
    diagnosis: response.data.diagnosis ?? undefined,
    formalConfirmation: response.data.formalConfirmation,
  };
}

export async function saveDiagnosisDraft(
  encounterId: string,
  input: DiagnosisDraftInput,
  idempotencyKey: string,
): Promise<{
  diagnosis: DiagnosisDraft;
  formalConfirmation: FormalDiagnosisConfirmationGate;
}> {
  const response = await apiRequest<{
    data: {
      diagnosis: DiagnosisDraft;
      formalConfirmation: FormalDiagnosisConfirmationGate;
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/diagnosis-draft`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(input),
  });
  return response.data;
}

export async function getPrescriptionDraft(encounterId: string): Promise<{
  prescription: PrescriptionDraft | undefined;
  safety: PrescriptionSafetyResult;
  formalSigning: FormalPrescriptionSigningGate;
}> {
  const response = await apiRequest<{
    data: {
      prescription: PrescriptionDraft | null;
      safety: PrescriptionSafetyResult;
      formalSigning: FormalPrescriptionSigningGate;
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/prescription-draft`);
  return {
    prescription: response.data.prescription ?? undefined,
    safety: response.data.safety,
    formalSigning: response.data.formalSigning,
  };
}

export async function savePrescriptionDraft(
  encounterId: string,
  input: PrescriptionDraftInput,
  idempotencyKey: string,
): Promise<{
  prescription: PrescriptionDraft;
  safety: PrescriptionSafetyResult;
  formalSigning: FormalPrescriptionSigningGate;
}> {
  const response = await apiRequest<{
    data: {
      prescription: PrescriptionDraft;
      safety: PrescriptionSafetyResult;
      formalSigning: FormalPrescriptionSigningGate;
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/prescription-draft`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(input),
  });
  return response.data;
}

export async function startEncounter(
  patientId: string,
  idempotencyKey: string,
): Promise<EncounterSummary> {
  const response = await apiRequest<{
    data: { encounter: EncounterSummary };
  }>("/v1/encounters", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ patientId }),
  });
  return response.data.encounter;
}
