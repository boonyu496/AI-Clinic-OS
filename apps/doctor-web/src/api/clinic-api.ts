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

export interface AiDraftCandidate {
  schemaVersion: "ai-note-draft-v1";
  subjective: string | null;
  objective: string | null;
  limitations: string[];
}

export type AiDraftReviewAction = "ACCEPTED" | "MODIFIED" | "REJECTED";

export interface AiDraft {
  id: string;
  aiRunId: string;
  encounterId: string;
  patientId: string;
  version: 1;
  candidate: AiDraftCandidate;
  reviewState: "PENDING_REVIEW" | AiDraftReviewAction;
  draftOnly: true;
  formalState: "blocked";
  createdAt: string;
  reviewedAt?: string;
}

export interface DrugCatalogItem {
  id: string;
  name: string;
  genericName?: string;
  brandName?: string;
  specification?: string;
  dosageForm?: string;
  category?: string;
  baseStockUnit: string;
  status: "ACTIVE" | "INACTIVE" | "ARCHIVED";
  sourceSystem: "LOCAL_MVP";
  createdAt: string;
  updatedAt: string;
}

export interface InventoryStatusSnapshot {
  drugId: string;
  status: "IN_STOCK" | "OUT_OF_STOCK" | "NOT_TRACKED" | "UNAVAILABLE";
  source: {
    system: "LOCAL_MVP_STATUS";
    label: string;
  } | null;
  sourceUpdatedAt: string | null;
  validUntil: string | null;
  evaluatedAt: string;
}

export interface BillableServiceItem {
  id: string;
  code: string;
  displayName: string;
  active: boolean;
  currency: string;
  defaultUnitAmountMinor: number;
  providerReference: string;
}

export interface ClinicProfile {
  displayName: string;
  shortName?: string;
  timezone?: string;
  phone?: string;
  addressText?: string;
}

export interface ClinicProfileReadResult {
  state: "configured" | "not-configured";
  profile: ClinicProfile | null;
}

export interface StaffRosterEntry {
  membershipId: string;
  displayName?: string;
  roles: Array<"DOCTOR" | "NURSE" | "CLINIC_ADMIN">;
  qualificationSummary: "physician-confirmed" | "not-confirmed";
  status: "active";
}

export interface StaffRosterView {
  state: "available" | "empty";
  staff: StaffRosterEntry[];
  asOf: string;
}

export interface WorkspaceCapabilityScope {
  drugCatalogVisible: boolean;
  inventoryStatusVisible: boolean;
  billingShellVisible: boolean;
}

export interface WorkspaceCapabilityScopeReadResult {
  state: "configured" | "implicit-default";
  scope: WorkspaceCapabilityScope;
}

export type DisplayFontSize = "STANDARD" | "LARGE" | "EXTRA_LARGE";

export interface DisplayPreferences {
  fontSize: DisplayFontSize;
  bodyFontSizePx: 14 | 16 | 18;
  version: number;
  source: "DEFAULT" | "PERSISTED";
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
  };
}

const tenantId = import.meta.env.VITE_CLINIC_TENANT_ID || "tenant-local";
const clinicId = import.meta.env.VITE_CLINIC_ID || "clinic-local";

export class ClinicApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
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

export async function verifyDoctorWorkspaceAccess(): Promise<void> {
  await apiRequest<{ data: { workspace: { id: "doctor" } } }>(
    "/v1/internal-workspaces/doctor",
  );
}

export async function getDisplayPreferences(): Promise<DisplayPreferences> {
  const response = await apiRequest<{ data: DisplayPreferences }>(
    "/v1/display-preferences",
  );
  return response.data;
}

export async function updateDisplayPreferences(
  fontSize: DisplayFontSize,
  expectedVersion: number,
  idempotencyKey: string,
): Promise<DisplayPreferences> {
  const response = await apiRequest<{ data: DisplayPreferences }>(
    "/v1/display-preferences",
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ fontSize, expectedVersion }),
    },
  );
  return response.data;
}

export async function searchDrugs(query?: string): Promise<DrugCatalogItem[]> {
  const search = new URLSearchParams();
  if (query) search.set("q", query);
  const suffix = search.size > 0 ? `?${search.toString()}` : "";
  const response = await apiRequest<{ data: { drugs: DrugCatalogItem[] } }>(
    `/v1/drugs${suffix}`,
  );
  return response.data.drugs;
}

export async function getDrug(drugId: string): Promise<DrugCatalogItem> {
  const response = await apiRequest<{ data: { drug: DrugCatalogItem } }>(
    `/v1/drugs/${encodeURIComponent(drugId)}`,
  );
  return response.data.drug;
}

export async function getInventoryStatus(
  drugId: string,
): Promise<InventoryStatusSnapshot> {
  const response = await apiRequest<{
    data: { inventoryStatus: InventoryStatusSnapshot };
  }>(`/v1/drugs/${encodeURIComponent(drugId)}/inventory-status`);
  return response.data.inventoryStatus;
}

export async function getBillableServiceItems(): Promise<
  BillableServiceItem[]
> {
  const response = await apiRequest<{
    data: { serviceItems: BillableServiceItem[] };
  }>("/v1/billing/service-items?active=true");
  return response.data.serviceItems;
}

export async function getClinicProfile(): Promise<ClinicProfileReadResult> {
  const response = await apiRequest<{
    data: { profile: ClinicProfileReadResult };
  }>("/v1/clinic-admin/profile");
  return response.data.profile;
}

export async function getStaffRoster(): Promise<StaffRosterView> {
  const response = await apiRequest<{ data: { staff: StaffRosterView } }>(
    "/v1/clinic-admin/staff",
  );
  return response.data.staff;
}

export async function getWorkspaceCapabilityScope(): Promise<WorkspaceCapabilityScopeReadResult> {
  const response = await apiRequest<{
    data: { capabilityScope: WorkspaceCapabilityScopeReadResult };
  }>("/v1/clinic-admin/capability-scope");
  return response.data.capabilityScope;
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

export async function generateAiDraft(
  encounterId: string,
  syntheticNarrative: string,
  idempotencyKey: string,
): Promise<AiDraft> {
  const response = await apiRequest<{ data: { draft: AiDraft } }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/ai-drafts`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ syntheticNarrative }),
    },
  );
  return response.data.draft;
}

export async function getPendingAiDraft(
  encounterId: string,
): Promise<AiDraft | undefined> {
  const response = await apiRequest<{ data: { draft: AiDraft | null } }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/ai-drafts/pending`,
  );
  return response.data.draft ?? undefined;
}

export async function getAiDraft(
  encounterId: string,
  aiDraftId: string,
): Promise<AiDraft> {
  const response = await apiRequest<{ data: { draft: AiDraft } }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/ai-drafts/${encodeURIComponent(aiDraftId)}`,
  );
  return response.data.draft;
}

export async function reviewAiDraft(
  encounterId: string,
  aiDraftId: string,
  input: {
    action: AiDraftReviewAction;
    expectedDraftVersion: number;
    reasonCode?: string;
    modifiedCandidate?: AiDraftCandidate;
  },
  idempotencyKey: string,
): Promise<AiDraft> {
  const response = await apiRequest<{ data: { draft: AiDraft } }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/ai-drafts/${encodeURIComponent(aiDraftId)}/review`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return response.data.draft;
}

export async function applyAiDraftToNoteDraft(
  encounterId: string,
  aiDraftId: string,
  expectedDraftVersion: number,
  note: NoteDraftInput,
  idempotencyKey: string,
): Promise<EncounterNoteDraft> {
  const response = await apiRequest<{ data: { note: EncounterNoteDraft } }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/ai-drafts/${encodeURIComponent(aiDraftId)}/apply-to-note-draft`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ expectedDraftVersion, note }),
    },
  );
  return response.data.note;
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
