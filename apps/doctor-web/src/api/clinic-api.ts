import {
  isDiagnosisCatalogVersion,
  isFormalDiagnosisSearch,
  sameDiagnosisCatalogSelection,
  type DiagnosisCatalogSelection,
  type DiagnosisCatalogVersion,
  type FormalDiagnosisSearch,
} from "./diagnosis-catalog-contract";
import {
  beginDrugErpMappingWrite,
  drugErpMappingWriteBlockedMessage,
  finishKnownDrugErpMappingWrite,
  isDefiniteDrugErpMappingRejection,
  markDrugErpMappingWriteUnknown,
} from "./drug-erp-mapping-write-gate";
import {
  beginEncounterDraftWrite,
  blockedDraftWriteReason,
  confirmEncounterDraftWriteOutcome,
  DRAFT_WRITE_OUTCOME_UNKNOWN,
  draftWritePayloadDigest,
  encounterDraftWriteCopy,
  isDefiniteDraftWriteRejection,
  markEncounterDraftWriteUnverifiable,
  readMedicationCandidateApplyReceipt,
  readPrescriptionDraftSaveReceipt,
  type EncounterDraftWriteKind,
} from "./encounter-draft-write-gate";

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

export interface CompletedEncounter {
  id: string;
  patientId: string;
  status: "finished";
  startedAt: string;
  endedAt: string;
  version: string;
}

export interface PatientConfirmationReceipt {
  id: string;
  patientId: string;
  expiresAt: string;
}

export interface PatientSafetyProfile {
  id: string;
  displayName: string;
  gender?: "male" | "female" | "other" | "unknown";
  birthDate?: string;
  ageYears?: number;
  patientNumber?: string;
  identityConfirmation: "not-recorded" | "recorded";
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

export type ClinicalHistoryAvailability =
  "CONFIRMED_FACT" | "NO_CONFIRMED_RECORD" | "NOT_AVAILABLE" | "PARTIAL_DATA";

export interface ClinicalHistoryFact {
  id: string;
  encounterId?: string;
  summary: string;
  recordedAt?: string;
  statusLabel: string;
  verificationStatus?: string;
  clinicalStatus?: string;
  coding?: Array<{ system: string; code: string; display?: string }>;
}

export interface ClinicalHistorySection {
  availability: ClinicalHistoryAvailability;
  items: ClinicalHistoryFact[];
}

export interface ClinicalHistoryView {
  patientId: string;
  encounterId: string;
  overallAvailability: ClinicalHistoryAvailability;
  allergies: ClinicalHistorySection;
  conditions: ClinicalHistorySection;
  vitalSigns: ClinicalHistorySection;
}

export type ClinicalScribeCapability =
  | {
      state: "READY";
      mode?: "NORMAL";
      manualDraftAllowed?: boolean;
      material: {
        version: string;
        displayText: string;
        contentSha256: string;
        expiresAt?: string;
        syntheticTestOnly: boolean;
      };
    }
  | {
      state:
        | "UNAVAILABLE_CONSENT_MATERIAL"
        | "UNAVAILABLE_STORAGE"
        | "UNAVAILABLE_PROVIDER_SECRET";
      mode?: "MANUAL_WORKFLOW_ONLY";
      manualDraftAllowed?: boolean;
      material: null;
    };

export interface ClinicalScribeSession {
  id: string;
  encounterId: string;
  status: "RECORDING" | "PAUSED" | "STOPPED" | "CONSENT_WITHDRAWN";
  storageState: "READY" | "DELETION_PENDING" | "DELETED";
  version: number;
  startedAt: string;
  updatedAt: string;
  stoppedAt?: string;
  consentWithdrawnAt?: string;
  expiresAt: string;
  consent: {
    materialVersion: string;
    subject: "PATIENT" | "LEGAL_REPRESENTATIVE";
    method: "VERBAL" | "WRITTEN";
    confirmedAt: string;
  };
}

export interface CaptureDeviceView {
  microphoneReady?: boolean;
  id: string;
  state: "READY" | "BUSY" | "OFFLINE" | "REVOKED";
  lastHeartbeatAt: string;
  activeEncounterId?: string;
  activePatientLabel?: string;
  bindingVersion?: number;
}

export interface CaptureCommandView {
  version: number;
  action: "START" | "PAUSE" | "RESUME" | "STOP" | "WITHDRAW_CONSENT";
  encounterId: string;
  sessionId: string;
}

export interface CaptureRunView {
  sessionId: string;
  encounterId: string;
  deviceId: string;
  state:
    | "STARTING"
    | "RECORDING"
    | "PAUSED"
    | "UPLOADING"
    | "TRANSCRIBING"
    | "DRAFTING"
    | "DRAFT_READY"
    | "INTERRUPTED"
    | "FAILED"
    | "CONSENT_WITHDRAWN";
  activeRecordingMs: number;
  lastHeartbeatAt: string;
  commandVersion: number;
  acknowledgedCommandVersion: number;
  commandIssuedAt: string;
  command?: CaptureCommandView;
  failureCode?:
    | "CAPTURE_DRAFT_EMPTY"
    | "CAPTURE_DRAFT_INVALID"
    | "CAPTURE_DRAFT_UNAVAILABLE"
    | "CAPTURE_DEVICE_OFFLINE"
    | "CAPTURE_COMMAND_TIMEOUT"
    | "CAPTURE_ENCOUNTER_CHANGED"
    | "CAPTURE_AUDIO_INCOMPLETE"
    | "CAPTURE_LIMIT_REACHED"
    | "ASR_REJECTED"
    | "ASR_INVALID_RESPONSE";
}

export type ClinicalScribeSpeaker = "DOCTOR" | "PATIENT" | "UNKNOWN";

export interface ClinicalScribeTranscriptSpan {
  id: string;
  startMs: number;
  endMs: number;
  originalText: string;
  revisedText: string;
  speaker: ClinicalScribeSpeaker;
  speakerLabeledByClinician: boolean;
  asrConfidence: number;
  uncertainty: "NONE" | "LOW_CONFIDENCE" | "UNRECOGNIZED" | "AMBIGUOUS";
  reviewStatus: "UNREVIEWED" | "LABELED" | "REVISED";
}

export interface ClinicalScribeTranscript {
  id: string;
  sessionId: string;
  encounterId: string;
  version: number;
  language: string;
  spans: ClinicalScribeTranscriptSpan[];
}

export interface ClinicalScribeNoteDraft {
  id: string;
  sessionId: string;
  encounterId: string;
  formalState: "DRAFT_AI_GENERATED";
  draftOnly: true;
  fields: Array<{
    field: string;
    text: string;
    sourceSpanIds: string[];
    uncertaintyPreserved: boolean;
  }>;
  version: number;
  createdAt: string;
}

export type ClinicalScribeAction =
  "PAUSE" | "RESUME" | "STOP" | "WITHDRAW_CONSENT";

export interface ScribeNoteSource {
  sessionId: string;
  draftId: string;
  version: number;
}

export interface NoteDraftInput {
  scribeSources?: ScribeNoteSource[];
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan?: string;
  expectedVersion?: number;
}

export type EncounterNoteFormalState =
  "blocked" | "confirmed" | "entered_in_error";

export interface EncounterNoteDraft extends Omit<
  NoteDraftInput,
  "expectedVersion"
> {
  id: string;
  encounterId: string;
  patientId: string;
  status: "draft";
  formalState?: EncounterNoteFormalState;
  confirmation?: { currentRevisionNo: number };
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

export interface DrugDoseProfile {
  strengthAmount: string;
  strengthUnit: "mg" | "mcg" | "g" | "mL" | "IU" | "unit";
  dispensingUnit:
    "tablet" | "capsule" | "drop" | "puff" | "mL" | "patch" | "unit";
}

export interface DrugCatalogItem {
  id: string;
  name: string;
  genericName?: string;
  brandName?: string;
  specification?: string;
  manufacturer?: string;
  inventoryItemCode?: string;
  dosageForm?: string;
  category?: string;
  clinicalCode?: string;
  baseStockUnit: string;
  shelfLocation?: string | null | undefined;
  status: "ACTIVE" | "INACTIVE" | "ARCHIVED";
  sourceSystem: "LOCAL_MVP";
  createdAt: string;
  updatedAt: string;
  doseProfile?: DrugDoseProfile;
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
  priceListVersion?: string;
  erpItemCode?: string;
}

export interface BillingChargeLine {
  lineId: string;
  serviceItemId: string;
  serviceCodeSnapshot: string;
  serviceNameSnapshot: string;
  erpItemCode: string;
  priceListVersion: string;
  priceSource: "ERPNEXT_ITEM_PRICE" | "OPENING_RECEIVABLE_IMPORT";
  quantityDecimal: string;
  unitAmountMinor: number;
  lineAmountMinor: number;
}

export interface BillingPayment {
  paymentId: string;
  method: "CASH" | "EXTERNAL_CONFIRMED";
  amountMinor: number;
  receivedAt: string;
  externalChannel?: string;
  externalReference?: string;
}

export interface BillingRefund {
  refundId: string;
  method: "CASH" | "EXTERNAL_CONFIRMED";
  amountMinor: number;
  reason: string;
  reasonCode: "REFUND" | "REVERSAL";
  refundedAt: string;
}

export interface BillingCharge {
  id: string;
  encounterId?: string;
  status: "DRAFT" | "POSTED" | "VOIDED";
  settlementStatus:
    "DRAFT_UNPOSTED" | "UNPAID" | "PARTIALLY_PAID" | "PAID" | "VOIDED";
  currency: string;
  chargeTotalMinor: number;
  postedChargeTotalMinor: number;
  paidTotalMinor: number;
  refundedTotalMinor: number;
  outstandingMinor: number;
  businessDate: string;
  origin?: "VISIT_CHARGE" | "OPENING_RECEIVABLE";
  sourceSystem?: string;
  sourceRecordId?: string;
  patientId?: string;
  creditNote?: string;
  voidReason?: string;
  lines: BillingChargeLine[];
  payments: BillingPayment[];
  refunds: BillingRefund[];
}

export interface EncounterBillingStatus {
  encounterId: string;
  status: "NOT_STARTED" | "DRAFT" | "PAYMENT_DUE" | "PAID" | "VOIDED";
  chargeCount: number;
}

export type BillingExpenseCategory =
  | "OFFICE_SUPPLIES"
  | "UTILITIES"
  | "COURIER"
  | "MEDICAL_SUPPLIES"
  | "MISCELLANEOUS";

export type BillingExpenseStatus = "RECORDED" | "VOIDED";

export interface BillingExpense {
  id: string;
  businessDate: string;
  category: BillingExpenseCategory;
  amountMinor: number;
  currency: string;
  paymentMethod: "CASH" | "EXTERNAL_CONFIRMED";
  payee: string;
  description: string;
  externalChannel?: string | undefined;
  externalReference?: string | undefined;
  status: BillingExpenseStatus;
  recordedAt: string;
  actorId?: string;
  actorRole?: string;
  voidReason?: string | undefined;
  voidedAt?: string | undefined;
}

export interface BillingDailySummary {
  businessDate: string;
  clinicTimezone: string;
  currency: string;
  postedChargeTotalMinor: number;
  postedChargeCount: number;
  voidedChargeCount: number;
  voidedChargeTotalMinor: number;
  receivedTotalMinor: number;
  outstandingTotalMinor: number;
  refundTotalMinor: number;
  expenseTotalMinor?: number;
  netCashDrawerMinor?: number;
  varianceMinor: number;
  varianceAdjusted: false;
  byPaymentMethod: Array<{
    method: "CASH" | "EXTERNAL_CONFIRMED";
    receivedMinor: number;
    refundMinor: number;
    expenseMinor?: number;
    netMinor: number;
  }>;
  byExpenseCategory?: Array<{
    category: BillingExpenseCategory;
    totalMinor: number;
    count: number;
  }>;
}

export type TodayTaskKind =
  | "WAITING_INTAKE"
  | "NOTE_UNSIGNED"
  | "RX_UNSIGNED"
  | "CHARGE_PENDING"
  | "DISPENSE_PENDING"
  | "FOLLOW_UP"
  | "EXCEPTION";

export type TodayTaskExceptionCode =
  "PRINT_FAILED" | "INVENTORY_EXCEPTION" | "RECONCILIATION_FAILED";

export interface TodayTaskBoardItem {
  id: string;
  kind: TodayTaskKind;
  exceptionCode?: TodayTaskExceptionCode;
  sourceKind: string;
  sourceId: string;
  encounterId: string;
  patientId: string;
  openedAt: string;
}

export interface TodayBoardReconciliationHealth {
  businessDate: string;
  isBalanced: boolean;
  status?: "BALANCED" | "IMBALANCED" | "UNAVAILABLE";
  varianceMinor?: number;
  postedChargeCount?: number;
  netCashDrawerMinor?: number;
  unresolvedExceptionCount: number;
}

export interface TodayTaskBoard {
  contractVersion: "aci0183-today-board-v2";
  clinicTimezone: "Asia/Shanghai";
  sourceOfTruth: "PROJECTION_NOT_SYSTEM_OF_RECORD";
  businessDate: string;
  counts: {
    waitingIntake: number;
    noteUnsigned: number;
    rxUnsigned: number;
    chargePending: number;
    dispensePending: number;
    followUp: number;
    exceptions: number;
  };
  buckets: {
    waitingIntake: TodayTaskBoardItem[];
    noteUnsigned: TodayTaskBoardItem[];
    rxUnsigned: TodayTaskBoardItem[];
    chargePending: TodayTaskBoardItem[];
    dispensePending: TodayTaskBoardItem[];
    followUp: TodayTaskBoardItem[];
    exceptions: TodayTaskBoardItem[];
  };
  reconciliationHealth?: TodayBoardReconciliationHealth;
}

export type InventoryReminderKind =
  "NEAR_EXPIRY" | "EXPIRED_AVAILABLE" | "QUARANTINED";

export interface InventoryReminderItem {
  kind: InventoryReminderKind;
  erpItemCode: string;
  batchId: string;
  batchNumber: string;
  warehouseCode: string;
  expiryDate: string;
}

export interface InventoryReminderBoard {
  contractVersion: "aci0184-inventory-reminders-v1";
  clinicTimezone: "Asia/Shanghai";
  sourceOfTruth: "ERPNEXT_MARLEY";
  informationalOnly: true;
  nearExpiryWindowDays: 30;
  asOfDate: string;
  catalogStatus: "CONFIGURED" | "UNCONFIGURED_ITEM_LIST";
  counts: {
    nearExpiry: number;
    expiredAvailable: number;
    quarantined: number;
  };
  reminders: InventoryReminderItem[];
}

export type ClinicDeviceRole =
  | "PRESCRIPTION_PRINTER"
  | "RECEIPT_PRINTER"
  | "LABEL_PRINTER"
  | "BARCODE_SCANNER";

export type LicensedDeviceChannel = "BROWSER_OS_PRINT" | "HID_KEYBOARD_WEDGE";

export interface ClinicDeviceMapping {
  deviceRole: ClinicDeviceRole;
  channel: LicensedDeviceChannel;
  displayLabel?: string;
}

export interface ClinicDeviceMap {
  contractVersion: "aci0132-device-inventory-v1";
  inventoryStrategy: "DEVICE_AGNOSTIC";
  d06bClosed: false;
  mappings: ClinicDeviceMapping[];
  unmappedRoles: ClinicDeviceRole[];
}

export interface PrintJob {
  id: string;
  documentKind: "FORMAL_PRESCRIPTION" | "DISPENSE_LABEL" | "RECEIPT";
  deviceRole: ClinicDeviceRole;
  channel: LicensedDeviceChannel;
  sourceId: string;
  attemptNo: number;
  outcome: "ATTEMPTED" | "SUCCEEDED" | "FAILED";
  mutatesSource: false;
  reprintAuthorized: boolean;
}

export interface BarcodeScanResult {
  scanId: string;
  purpose: "DRUG_LOOKUP" | "BATCH_LOOKUP";
  outcome: "MATCHED" | "UNRECOGNIZED" | "AMBIGUOUS";
  candidates: Array<{ drugId: string; displayName: string }>;
  autoDispense: false;
  autoCharge: false;
  retryable: boolean;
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

const isLiveBoonaiHost =
  typeof window !== "undefined" &&
  (window.location.hostname === "clinic.boonai.cn" ||
    window.location.hostname === "clinic-preview.boonai.cn");

const tenantId =
  import.meta.env.VITE_CLINIC_TENANT_ID ||
  (isLiveBoonaiHost ? "CLN-PROD-001" : "tenant-local");
const clinicId =
  import.meta.env.VITE_CLINIC_ID ||
  (isLiveBoonaiHost ? "CLN-MAIN-001" : "clinic-local");
let staffAccessToken: { value: string; expiresAt: number } | undefined;

/**
 * Keeps the staff bearer in module memory only as a short-lived bootstrap
 * after the OIDC callback. Hard refresh resumes from the HttpOnly session
 * cookie; this value is never written to localStorage or sessionStorage.
 */
export function setClinicApiAccessToken(
  value: string | undefined,
  expiresAt?: number,
): void {
  staffAccessToken =
    value && expiresAt && expiresAt > Date.now()
      ? { value, expiresAt }
      : undefined;
}

export function hasClinicApiAccessToken(): boolean {
  if (!staffAccessToken) return false;
  if (staffAccessToken.expiresAt <= Date.now()) {
    staffAccessToken = undefined;
    return false;
  }
  return true;
}

function authorizationHeader(): Record<string, string> {
  if (!staffAccessToken) return {};
  if (staffAccessToken.expiresAt <= Date.now()) {
    staffAccessToken = undefined;
    return {};
  }
  return { Authorization: `Bearer ${staffAccessToken.value}` };
}

export class ClinicApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status?: number,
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
    credentials: "same-origin",
    ...options,
    headers: {
      Accept: "application/json",
      "x-tenant-id": tenantId,
      "x-clinic-id": clinicId,
      ...options.headers,
      ...authorizationHeader(),
    },
  });
  let payload: T & ApiErrorPayload;
  try {
    payload = (await response.json()) as T & ApiErrorPayload;
  } catch {
    throw new ClinicApiError(
      "REQUEST_FAILED",
      "响应无法解析。未当作已保存。",
      response.status,
    );
  }
  if (!response.ok) {
    throw new ClinicApiError(
      payload.error?.code ?? "REQUEST_FAILED",
      payload.error?.message ?? "请求未完成，请稍后重试。",
      response.status,
    );
  }

  return payload;
}

const staffWorkspaceRoles = [
  "DOCTOR",
  "NURSE",
  "CLINIC_ADMIN",
  "PLATFORM_ADMIN",
] as const;

export type StaffWorkspaceRole = (typeof staffWorkspaceRoles)[number];

function parseWorkspaceRole(value: unknown): StaffWorkspaceRole | null {
  if (value == null) return null;
  if (
    typeof value === "string" &&
    (staffWorkspaceRoles as readonly string[]).includes(value)
  ) {
    return value as StaffWorkspaceRole;
  }
  throw new ClinicApiError(
    "INVALID_WORKSPACE_ROLE",
    "服务器返回的工作台角色无法识别，系统不会默认进入医生工作台。",
  );
}

export async function createStaffSession(
  mfaCode?: string,
): Promise<StaffSessionView> {
  const response = await apiRequest<{
    data: {
      sessionId: string;
      expiresAt: string;
      workspaceRole?: unknown;
      tenantId?: unknown;
      clinicId?: unknown;
    };
  }>("/v1/staff-identity/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(mfaCode ? { mfaCode } : {}),
  });
  return parseStaffSessionView(response.data);
}

export async function getCurrentStaffSession(): Promise<StaffSessionView> {
  const response = await apiRequest<{
    data: {
      sessionId: string;
      expiresAt?: string;
      status?: string;
      workspaceRole?: unknown;
      tenantId?: unknown;
      clinicId?: unknown;
    };
  }>("/v1/staff-identity/sessions/current");
  return parseStaffSessionView(response.data);
}

export interface StaffSessionView {
  sessionId: string;
  workspaceRole: StaffWorkspaceRole | null;
  tenantId: string;
  clinicId: string;
  operatorDisplayName?: string;
}

function parseStaffSessionView(data: {
  sessionId: string;
  workspaceRole?: unknown;
  tenantId?: unknown;
  clinicId?: unknown;
  operatorDisplayName?: unknown;
}): StaffSessionView {
  const operatorDisplayName =
    typeof data.operatorDisplayName === "string"
      ? data.operatorDisplayName.trim()
      : "";
  return {
    sessionId: data.sessionId,
    workspaceRole: parseWorkspaceRole(data.workspaceRole),
    tenantId: typeof data.tenantId === "string" ? data.tenantId : tenantId,
    clinicId: typeof data.clinicId === "string" ? data.clinicId : clinicId,
    ...(operatorDisplayName ? { operatorDisplayName } : {}),
  };
}

export async function revokeCurrentStaffSession(): Promise<void> {
  await apiRequest<{ data: { status: "REVOKED" } }>(
    "/v1/staff-identity/sessions/current/revoke",
    { method: "POST" },
  );
}

export interface EncounterVitalSign {
  id: string;
  version: string;
  status: "final" | "amended" | "entered-in-error";
  code: string;
  effectiveDateTime: string;
  value?: number;
  unit?: string;
  components?: Array<{
    code: "8480-6" | "8462-4";
    value: number;
    unit: "mm[Hg]";
  }>;
}

export type VitalSignWriteInput =
  | {
      code: "9279-1" | "8867-4" | "2708-6" | "8310-5" | "8302-2" | "29463-7";
      unit: "/min" | "%" | "Cel" | "cm" | "kg";
      value: number;
      effectiveDateTime: string;
    }
  | {
      code: "85354-9";
      effectiveDateTime: string;
      components: Array<{
        code: "8480-6" | "8462-4";
        unit: "mm[Hg]";
        value: number;
      }>;
    };

export async function getEncounterVitalSigns(
  patientId: string,
  encounterId: string,
): Promise<EncounterVitalSign[]> {
  const response = await apiRequest<{ data: { items: EncounterVitalSign[] } }>(
    `/v1/patients/${encodeURIComponent(patientId)}/vital-signs`,
    {
      headers: { "X-Care-Encounter-Id": encounterId },
    },
  );
  return response.data.items;
}

export async function recordEncounterVitalSign(
  encounterId: string,
  vitalSign: VitalSignWriteInput,
  idempotencyKey: string,
): Promise<EncounterVitalSign> {
  const response = await apiRequest<{ data: { item: EncounterVitalSign } }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/vital-signs`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(vitalSign),
    },
  );
  return response.data.item;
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

export type DrugErpMappingOutcome =
  "UNIQUE" | "NOT_MAPPED" | "INACTIVE" | "AMBIGUOUS";

export interface DrugErpMapping {
  id: string;
  catalogItemId: string;
  erpItemCode: string;
  specification: string;
  baseStockUnit: string;
  dispensingUnit: string;
  unitConversionVersion: string;
  status: "ACTIVE" | "INACTIVE";
  mappingVersion: number;
  confirmedAt: string;
}

export interface DrugErpMappingReadResult {
  outcome: DrugErpMappingOutcome;
  mapping: DrugErpMapping | null;
  message: string;
}

function isDrugErpMapping(value: unknown): value is DrugErpMapping {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<DrugErpMapping>;
  return (
    [
      data.id,
      data.catalogItemId,
      data.erpItemCode,
      data.specification,
      data.baseStockUnit,
      data.dispensingUnit,
      data.unitConversionVersion,
      data.confirmedAt,
    ].every((v) => typeof v === "string" && v.trim().length > 0) &&
    (data.status === "ACTIVE" || data.status === "INACTIVE") &&
    Number.isSafeInteger(data.mappingVersion) &&
    (data.mappingVersion ?? 0) > 0
  );
}

export async function getDrugErpItemMapping(
  drugId: string,
): Promise<DrugErpMappingReadResult> {
  const response = await apiRequest<{ data: DrugErpMappingReadResult }>(
    `/v1/drugs/${encodeURIComponent(drugId)}/erp-item-mapping`,
  );
  return response.data;
}

export async function listClinicDrugErpMappings(): Promise<DrugErpMapping[]> {
  const response = await apiRequest<{ data: { mappings: DrugErpMapping[] } }>(
    "/v1/clinic-admin/drug-erp-mappings",
  );
  const mappings = response?.data?.mappings;
  if (!Array.isArray(mappings) || !mappings.every(isDrugErpMapping)) {
    throw new ClinicApiError(
      "DRUG_ERP_MAPPING_UNAVAILABLE",
      "药品映射列表无效，未展示任何映射。",
    );
  }
  return mappings;
}

export interface DrugErpUnitBasis {
  erpItemCode: string;
  baseStockUnit: string;
  dispensingUnit:
    "tablet" | "capsule" | "drop" | "puff" | "mL" | "patch" | "unit";
  unitConversionVersion: string;
  sourceUnit: string;
  factorToBase: string;
  confirmationRequired: true;
}

export async function getClinicDrugErpUnitBasis(
  catalogItemId: string,
  erpItemCode: string,
): Promise<DrugErpUnitBasis> {
  const query = new URLSearchParams({ catalogItemId, erpItemCode });
  const response = await apiRequest<{ data?: unknown }>(
    `/v1/clinic-admin/drug-erp-mappings/unit-basis?${query.toString()}`,
  );
  const data = response?.data as Partial<DrugErpUnitBasis> | undefined;
  const units = ["tablet", "capsule", "drop", "puff", "mL", "patch", "unit"];
  const text = (value: unknown, max: number): value is string =>
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= max &&
    !/[\u0000-\u001f\u007f]/.test(value);
  if (
    !data ||
    data.erpItemCode !== erpItemCode ||
    !text(data.baseStockUnit, 64) ||
    !text(data.sourceUnit, 64) ||
    !text(data.unitConversionVersion, 64) ||
    !units.includes(String(data.dispensingUnit)) ||
    data.confirmationRequired !== true ||
    typeof data.factorToBase !== "string" ||
    !/^(?:0|[1-9]\d{0,47})(?:\.\d{1,18})?$/.test(data.factorToBase) ||
    /^0(?:\.0+)?$/.test(data.factorToBase)
  ) {
    throw new ClinicApiError(
      "DRUG_ERP_UNIT_BASIS_INVALID",
      "单位依据响应不完整，不能确认对应，请重新读取。",
    );
  }
  return {
    erpItemCode,
    baseStockUnit: data.baseStockUnit,
    dispensingUnit: data.dispensingUnit as DrugErpUnitBasis["dispensingUnit"],
    unitConversionVersion: data.unitConversionVersion,
    sourceUnit: data.sourceUnit,
    factorToBase: data.factorToBase,
    confirmationRequired: true,
  };
}

export async function confirmClinicDrugErpMapping(input: {
  catalogItemId: string;
  erpItemCode: string;
  specification: string;
  baseStockUnit: string;
  dispensingUnit:
    "tablet" | "capsule" | "drop" | "puff" | "mL" | "patch" | "unit";
  unitConversionVersion: string;
  humanConfirmedUniqueMapping: true;
}): Promise<DrugErpMapping> {
  const nonce = beginDrugErpMappingWrite();
  if (!nonce)
    throw new ClinicApiError(
      "DRUG_ERP_MAPPING_WRITE_BLOCKED",
      drugErpMappingWriteBlockedMessage(),
    );
  try {
    const response = await apiRequest<{ data: { mapping: DrugErpMapping } }>(
      "/v1/clinic-admin/drug-erp-mappings",
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-correlation-id": nonce,
        },
        body: JSON.stringify(input),
      },
    );
    const mapping = response?.data?.mapping;
    if (
      !mapping ||
      !isDrugErpMapping(mapping) ||
      mapping.status !== "ACTIVE" ||
      !Number.isSafeInteger(mapping.mappingVersion) ||
      mapping.mappingVersion < 1 ||
      mapping.catalogItemId !== input.catalogItemId ||
      mapping.erpItemCode !== input.erpItemCode ||
      mapping.baseStockUnit !== input.baseStockUnit ||
      mapping.dispensingUnit !== input.dispensingUnit ||
      mapping.unitConversionVersion !== input.unitConversionVersion ||
      mapping.specification !== input.specification
    ) {
      throw new ClinicApiError(
        "DRUG_ERP_MAPPING_RESULT_UNKNOWN",
        "未取得可核实的保存回执，请刷新已确认列表核对，勿重复提交。",
      );
    }
    finishKnownDrugErpMappingWrite(nonce);
    return response.data.mapping;
  } catch (error) {
    if (
      error instanceof ClinicApiError &&
      isDefiniteDrugErpMappingRejection(error.code, error.status)
    )
      finishKnownDrugErpMappingWrite(nonce);
    else markDrugErpMappingWriteUnknown(nonce);
    throw error;
  }
}

export async function deactivateClinicDrugErpMapping(
  mappingId: string,
): Promise<DrugErpMapping> {
  const nonce = beginDrugErpMappingWrite();
  if (!nonce)
    throw new ClinicApiError(
      "DRUG_ERP_MAPPING_WRITE_BLOCKED",
      drugErpMappingWriteBlockedMessage(),
    );
  try {
    const response = await apiRequest<{ data: { mapping: DrugErpMapping } }>(
      `/v1/clinic-admin/drug-erp-mappings/${encodeURIComponent(mappingId)}/deactivate`,
      { method: "POST", headers: { "x-correlation-id": nonce } },
    );
    if (
      !isDrugErpMapping(response?.data?.mapping) ||
      response.data.mapping.id !== mappingId ||
      response.data.mapping.status !== "INACTIVE"
    ) {
      throw new ClinicApiError(
        "DRUG_ERP_MAPPING_RESULT_UNKNOWN",
        "未取得可核实的停用回执，请刷新已确认列表核对，勿重复提交。",
      );
    }
    finishKnownDrugErpMappingWrite(nonce);
    return response.data.mapping;
  } catch (error) {
    // Deactivation previously treated every failed receipt as uncertain.
    markDrugErpMappingWriteUnknown(nonce);
    throw error;
  }
}

export interface ShelfLocationRecord {
  drugId: string;
  shelfLocation: string | null;
  displayLocation: string;
  notes?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface DrugCatalogImportDraftRow {
  rowNumber: number;
  rawText: string;
  name: string;
  genericName?: string;
  specification?: string;
  manufacturer?: string;
  dosageForm?: string;
  baseStockUnit: string;
  shelfLocation: string | null;
  autoMatchedLocation?: boolean;
  erpItemCode?: string;
  confidence: number;
  errors: string[];
  status: "VALID" | "WARNING" | "INVALID";
}

export interface IntakeDraftLine {
  id: string;
  rowNumber: number;
  rawText?: string;
  catalogItemId: string | null;
  drugName: string;
  specification?: string | undefined;
  manufacturer?: string | undefined;
  erpItemCode: string;
  batchId: string;
  expiryDate: string;
  quantity: string;
  uom: string;
  unitPrice: string;
  shelfLocation: string | null;
  autoMatchedLocation?: boolean;
  confidence: number;
  matchStatus: "MATCHED" | "AMBIGUOUS" | "UNRESOLVED";
  errors: string[];
}

export interface IntakeDraft {
  id: string;
  draftType: "MANUAL" | "SPREADSHEET" | "OCR_IMAGE";
  status: "DRAFT" | "CONFIRMED" | "POSTED" | "CANCELLED";
  warehouseCode: string;
  supplierName?: string;
  sourceFileName?: string;
  sourceFileSha256?: string;
  lines: IntakeDraftLine[];
  erpStockEntryId?: string;
  purchaseReceipt?: PurchaseIntakeReceipt | undefined;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  version?: number;
  sourceSheetName?: string | undefined;
  sourceAlreadyExists?: boolean;
}

export interface IntakePostingReceipt {
  draftId: string;
  erpStockEntryId: string;
  status: "POSTED";
  warehouseCode: string;
  lineCount: number;
  postedAt: string;
  correlationId: string;
}
export interface DrugImportErpOptions {
  warehouseCode: string;
  warehouseName: string;
  company: string;
  currency: string;
  suppliers: Array<{ code: string; name: string }>;
  items: Array<{
    code: string;
    name: string;
    specification: string;
    manufacturer: string;
    stockUnit: string;
  }>;
}
export type PurchaseIntakeReceipt = {
  draftId: string;
  status: "REVIEW_REQUIRED" | "POSTED";
  purchaseReceiptId: string;
  totalAmount: string;
  currency: string;
  supplierCode?: string;
  stockLedgerEntryIds?: string[];
  verificationHash?: string;
  postedAt?: string;
};
export async function getDrugImportErpOptions(): Promise<DrugImportErpOptions> {
  return (
    await apiRequest<{ data: DrugImportErpOptions }>(
      "/v1/clinic-admin/inventory/intake-options",
    )
  ).data;
}
export async function registerDrugImportSupplier(
  name: string,
): Promise<{ code: string; name: string }> {
  return (
    await apiRequest<{ data: { code: string; name: string } }>(
      "/v1/clinic-admin/inventory/suppliers",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, humanConfirmed: true }),
      },
    )
  ).data;
}

export async function createDrugManual(input: {
  name: string;
  genericName?: string | undefined;
  brandName?: string | undefined;
  specification?: string | undefined;
  manufacturer?: string | undefined;
  dosageForm?: string | undefined;
  category?: string | undefined;
  baseStockUnit: string;
  shelfLocation?: string | null | undefined;
  erpItemCode?: string | undefined;
  dispensingUnit?: string | undefined;
  unitConversionVersion?: string | undefined;
  humanConfirmed: true;
}): Promise<DrugCatalogItem> {
  const response = await apiRequest<{ data: { drug: DrugCatalogItem } }>(
    "/v1/clinic-admin/drugs",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  return response.data.drug;
}

export interface IntakeLayoutDetectionResult {
  headerRowIndex: number;
  headers: string[];
  fieldIndices: Record<string, number | undefined>;
  ignoredColumns: Array<{ index: number; name: string }>;
}

export async function importDrugCatalogDraft(
  type: "SPREADSHEET" | "OCR_IMAGE",
  content?: string,
  matrix?: string[][],
  customMapping?: Record<string, number>,
): Promise<{
  rows: DrugCatalogImportDraftRow[];
  totalCount: number;
  validCount: number;
  layout?: IntakeLayoutDetectionResult;
}> {
  const response = await apiRequest<{
    data: {
      rows: DrugCatalogImportDraftRow[];
      totalCount: number;
      validCount: number;
      layout?: IntakeLayoutDetectionResult;
    };
  }>("/v1/clinic-admin/drugs/import-draft", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, content, matrix, customMapping }),
  });
  return response.data;
}

export async function confirmDrugCatalogImport(
  rows: DrugCatalogImportDraftRow[],
): Promise<{
  createdCount: number;
  items: DrugCatalogItem[];
  existingCount?: number;
  failedRows?: Array<{ rowNumber: number; code: string; message: string }>;
}> {
  const response = await apiRequest<{
    data: {
      createdCount: number;
      items: DrugCatalogItem[];
      existingCount?: number;
      failedRows?: Array<{ rowNumber: number; code: string; message: string }>;
    };
  }>("/v1/clinic-admin/drugs/import-confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rows, humanConfirmed: true }),
  });
  return response.data;
}

export async function getDrugShelfLocation(
  drugId: string,
): Promise<ShelfLocationRecord> {
  const response = await apiRequest<{ data: { record: ShelfLocationRecord } }>(
    `/v1/drugs/${encodeURIComponent(drugId)}/shelf-location`,
  );
  return response.data.record;
}

export async function updateDrugShelfLocation(
  drugId: string,
  shelfLocation: string | null,
  notes?: string,
): Promise<ShelfLocationRecord> {
  const response = await apiRequest<{ data: { record: ShelfLocationRecord } }>(
    `/v1/clinic-admin/drugs/${encodeURIComponent(drugId)}/shelf-location`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shelfLocation, notes, humanConfirmed: true }),
    },
  );
  return response.data.record;
}

export async function parseIntakeDraft(
  type: "SPREADSHEET" | "OCR_IMAGE",
  content?: string,
  matrix?: string[][],
  customMapping?: Record<string, number>,
): Promise<{
  lines: IntakeDraftLine[];
  totalCount: number;
  matchedCount: number;
  layout?: IntakeLayoutDetectionResult;
  inventoryLookupWarning?: string;
}> {
  const response = await apiRequest<{
    data: {
      lines: IntakeDraftLine[];
      totalCount: number;
      matchedCount: number;
      layout?: IntakeLayoutDetectionResult;
      inventoryLookupWarning?: string;
    };
  }>("/v1/clinic-admin/inventory/intake-parse-draft", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, content, matrix, customMapping }),
  });
  return response.data;
}

export async function createIntakeDraft(input: {
  draftType: "MANUAL" | "SPREADSHEET" | "OCR_IMAGE";
  warehouseCode: string;
  supplierName?: string | undefined;
  sourceFileName?: string | undefined;
  sourceFileSha256?: string | undefined;
  sourceSheetName?: string | undefined;
  lines: IntakeDraftLine[];
}): Promise<IntakeDraft> {
  const response = await apiRequest<{ data: { draft: IntakeDraft } }>(
    "/v1/clinic-admin/inventory/intake-draft",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  return response.data.draft;
}
export async function updateIntakeDraft(
  draftId: string,
  expectedVersion: number,
  lines: IntakeDraftLine[],
): Promise<IntakeDraft> {
  return (
    await apiRequest<{ data: { draft: IntakeDraft } }>(
      `/v1/clinic-admin/inventory/intake-drafts/${encodeURIComponent(draftId)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion, lines }),
      },
    )
  ).data.draft;
}

export async function listIntakeDrafts(
  limit = 20,
  offset = 0,
): Promise<IntakeDraft[]> {
  const response = await apiRequest<{ data: { drafts: IntakeDraft[] } }>(
    `/v1/clinic-admin/inventory/intake-drafts?limit=${limit}&offset=${offset}`,
  );
  return response.data.drafts;
}

export async function getIntakeDraft(draftId: string): Promise<IntakeDraft> {
  const response = await apiRequest<{ data: { draft: IntakeDraft } }>(
    `/v1/clinic-admin/inventory/intake-drafts/${encodeURIComponent(draftId)}`,
  );
  return response.data.draft;
}

export async function postIntakeDraft(input: {
  draftId: string;
  idempotencyKey: string;
  warehouseCode: string;
  supplierCode?: string;
  approvedTotal?: string;
  lines: Array<{
    drugName: string;
    erpItemCode: string;
    batchId: string;
    expiryDate: string;
    quantity: string;
    uom: string;
    unitPrice: string;
    shelfLocation?: string | null | undefined;
  }>;
  humanConfirmed: true;
}): Promise<IntakePostingReceipt | PurchaseIntakeReceipt> {
  const response = await apiRequest<{
    data: { receipt: IntakePostingReceipt | PurchaseIntakeReceipt };
  }>("/v1/clinic-admin/inventory/intake-post", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return response.data.receipt;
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

export async function createBillingCharge(
  input: {
    encounterId?: string | undefined;
    patientId?: string | undefined;
    creditNote?: string | undefined;
    businessDate: string;
    currency: string;
    lines: Array<{ serviceItemId: string; quantityDecimal: string }>;
  },
  idempotencyKey: string,
): Promise<BillingCharge> {
  const response = await apiRequest<{ data: { charge: BillingCharge } }>(
    "/v1/billing/charges",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return response.data.charge;
}

export async function getEncounterBillingStatus(
  encounterId: string,
): Promise<EncounterBillingStatus> {
  const response = await apiRequest<{
    data: { status: EncounterBillingStatus };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/billing-status`);
  return response.data.status;
}

export async function postBillingCharge(
  chargeId: string,
  idempotencyKey: string,
): Promise<BillingCharge> {
  const response = await apiRequest<{ data: { charge: BillingCharge } }>(
    `/v1/billing/charges/${encodeURIComponent(chargeId)}/post`,
    {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
    },
  );
  return response.data.charge;
}

export async function recordBillingPayment(
  chargeId: string,
  input: {
    method: "CASH" | "EXTERNAL_CONFIRMED";
    amountMinor: number;
    externalChannel?: string | undefined;
    externalReference?: string | undefined;
  },
  idempotencyKey: string,
): Promise<BillingCharge> {
  const response = await apiRequest<{ data: { charge: BillingCharge } }>(
    `/v1/billing/charges/${encodeURIComponent(chargeId)}/payments`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return response.data.charge;
}

export async function recordBillingRefund(
  chargeId: string,
  input: {
    method: "CASH" | "EXTERNAL_CONFIRMED";
    amountMinor: number;
    reason: string;
    reasonCode?: "REFUND" | "REVERSAL";
  },
  idempotencyKey: string,
): Promise<BillingCharge> {
  const response = await apiRequest<{ data: { charge: BillingCharge } }>(
    `/v1/billing/charges/${encodeURIComponent(chargeId)}/refunds`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return response.data.charge;
}

export async function voidBillingCharge(
  chargeId: string,
  input: { reason: string; reasonCode?: "VOID" | "REVERSAL" },
  idempotencyKey: string,
): Promise<BillingCharge> {
  const response = await apiRequest<{ data: { charge: BillingCharge } }>(
    `/v1/billing/charges/${encodeURIComponent(chargeId)}/void`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return response.data.charge;
}

export async function getBillingDailySummary(
  date: string,
): Promise<BillingDailySummary> {
  const response = await apiRequest<{
    data: { dailySummary: BillingDailySummary };
  }>(`/v1/billing/daily-summary?date=${encodeURIComponent(date)}`);
  return response.data.dailySummary;
}

export async function recordBillingExpense(
  input: {
    businessDate: string;
    category: BillingExpenseCategory;
    amountMinor: number;
    currency?: string | undefined;
    paymentMethod: "CASH" | "EXTERNAL_CONFIRMED";
    payee: string;
    description: string;
    externalChannel?: string | undefined;
    externalReference?: string | undefined;
  },
  idempotencyKey: string,
): Promise<BillingExpense> {
  const response = await apiRequest<{ data: { expense: BillingExpense } }>(
    "/v1/billing/expenses",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return response.data.expense;
}

export async function getBillingExpenses(params?: {
  date?: string;
  status?: BillingExpenseStatus;
}): Promise<BillingExpense[]> {
  const query = new URLSearchParams();
  if (params?.date) query.set("date", params.date);
  if (params?.status) query.set("status", params.status);
  const qs = query.toString();
  const response = await apiRequest<{ data: { expenses: BillingExpense[] } }>(
    `/v1/billing/expenses${qs ? `?${qs}` : ""}`,
  );
  return response.data.expenses;
}

export type BillingExpenseReconciliationStatus =
  "RECORDED" | "ERP_POSTED" | "ERP_OUTCOME_UNKNOWN" | "NOT_FOUND";

export interface BillingExpenseReconciliation {
  status: BillingExpenseReconciliationStatus;
  expense?: BillingExpense;
  writerKey?: string;
  clientKey?: string;
  erpDocumentId?: string;
}

/**
 * 按原客户端幂等键只读核对支出写入状态（VR-029303 修复 #6）。
 * 纯只读；NOT_FOUND 不代表"未写入"，仅表示无从核实。
 */
export async function reconcileBillingExpenseByKey(
  operationKey: string,
): Promise<BillingExpenseReconciliation> {
  const response = await apiRequest<{
    data: { reconciliation: BillingExpenseReconciliation };
  }>(
    `/v1/billing/expenses/by-operation-key?key=${encodeURIComponent(operationKey)}`,
  );
  return response.data.reconciliation;
}

export async function voidBillingExpense(
  expenseId: string,
  input: { reason: string },
  idempotencyKey: string,
): Promise<BillingExpense> {
  const response = await apiRequest<{ data: { expense: BillingExpense } }>(
    `/v1/billing/expenses/${encodeURIComponent(expenseId)}/void`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return response.data.expense;
}

export async function getTodayTaskBoard(
  date?: string,
): Promise<TodayTaskBoard> {
  const suffix = date ? `?date=${encodeURIComponent(date)}` : "";
  const response = await apiRequest<{ data: { board: TodayTaskBoard } }>(
    `/v1/ops/today-board${suffix}`,
  );
  return response.data.board;
}

export async function getTodayBoardReconciliation(
  date?: string,
): Promise<TodayBoardReconciliationHealth | null> {
  const suffix = date ? `?date=${encodeURIComponent(date)}` : "";
  const response = await apiRequest<{
    data: { reconciliationHealth: TodayBoardReconciliationHealth | null };
  }>(`/v1/ops/today-board/reconciliation${suffix}`);
  return response.data.reconciliationHealth;
}

export async function getInventoryReminders(): Promise<InventoryReminderBoard> {
  const response = await apiRequest<{
    data: { board: InventoryReminderBoard };
  }>("/v1/ops/inventory-reminders");
  return response.data.board;
}

export async function getDeviceMap(): Promise<ClinicDeviceMap> {
  const response = await apiRequest<{ data: { deviceMap: ClinicDeviceMap } }>(
    "/v1/ops/device-map",
  );
  return response.data.deviceMap;
}

export async function putDeviceMap(
  mappings: ClinicDeviceMapping[],
  idempotencyKey: string,
): Promise<ClinicDeviceMap> {
  const response = await apiRequest<{ data: { deviceMap: ClinicDeviceMap } }>(
    "/v1/ops/device-map",
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ mappings }),
    },
  );
  return response.data.deviceMap;
}

export async function getFailedPrintJobs(): Promise<PrintJob[]> {
  const response = await apiRequest<{ data: { printJobs: PrintJob[] } }>(
    "/v1/ops/print-jobs?outcome=FAILED",
  );
  return response.data.printJobs ?? [];
}

export async function retryPrintJob(
  jobId: string,
  idempotencyKey: string,
): Promise<PrintJob> {
  const response = await apiRequest<{ data: { printJob: PrintJob } }>(
    `/v1/ops/print-jobs/${encodeURIComponent(jobId)}/retry`,
    {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
    },
  );
  return response.data.printJob;
}

export async function scanBarcode(
  rawInput: string,
  purpose: "DRUG_LOOKUP" | "BATCH_LOOKUP",
): Promise<BarcodeScanResult> {
  const response = await apiRequest<{ data: { scan: BarcodeScanResult } }>(
    "/v1/ops/barcode-scans",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rawInput, purpose }),
    },
  );
  return response.data.scan;
}

export async function importOpeningReceivable(
  input: {
    sourceSystem: string;
    sourceId: string;
    amountMinor: number;
    currency: string;
    businessDate: string;
    patientId?: string;
  },
  idempotencyKey: string,
): Promise<BillingCharge> {
  const response = await apiRequest<{ data: { charge: BillingCharge } }>(
    "/v1/billing/opening-receivables",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return response.data.charge;
}

export async function getClinicProfile(): Promise<ClinicProfileReadResult> {
  const response = await apiRequest<{
    data: { profile: ClinicProfileReadResult };
  }>("/v1/clinic-admin/profile");
  return response.data.profile;
}

export type ClinicMedicineType = "WESTERN" | "TCM" | "INTEGRATED";
export type ClinicRxMode =
  | "WESTERN_RX"
  | "TCM_PATENT_RX"
  | "TCM_HERBAL_RX"
  | "ACUPUNCTURE"
  | "MOXIBUSTION";

export interface ClinicSafetyRulePackBinding {
  packId: string;
  signed: boolean;
  productionPinned: boolean;
}

export interface ClinicMedicalProfileView {
  configured: boolean;
  medicineType: ClinicMedicineType | null;
  rxModes: ClinicRxMode[];
  knowledgeDomains: string[];
  safetyRulePacks: ClinicSafetyRulePackBinding[];
  knowledgeProfileId: string | null;
  diagnosisSystems: string[];
  unconfiguredBanner: string | null;
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface ClinicMedicalProfilePendingWrite {
  status: "IN_PROGRESS" | "OUTCOME_UNKNOWN";
  idempotencyKey: string;
  actorId: string;
  medicineType: ClinicMedicineType;
  createdAt: string;
}

export interface ClinicMedicalProfileOperationView {
  receipt: {
    idempotencyKey: string;
    payloadHash: string;
    status: "SUCCEEDED" | "OUTCOME_UNKNOWN";
    medicineType: ClinicMedicineType;
    version: number;
    createdAt: string;
  };
  profile: ClinicMedicalProfileView | null;
  currentProfile: ClinicMedicalProfileView;
  historical: boolean;
}

export async function getClinicMedicalProfile(): Promise<ClinicMedicalProfileView> {
  const response = await apiRequest<{
    data: { profile: ClinicMedicalProfileView };
  }>("/v1/clinic/medical-profile");
  return response.data.profile;
}

export async function getPlatformClinicMedicalProfile(input: {
  tenantId: string;
  clinicId: string;
}): Promise<{
  profile: ClinicMedicalProfileView;
  pendingWrite: ClinicMedicalProfilePendingWrite | null;
}> {
  const response = await apiRequest<{
    data: {
      profile: ClinicMedicalProfileView;
      pendingWrite: ClinicMedicalProfilePendingWrite | null;
    };
  }>(
    `/v1/platform-admin/tenants/${encodeURIComponent(input.tenantId)}/clinics/${encodeURIComponent(input.clinicId)}/medical-profile`,
  );
  return {
    profile: response.data.profile,
    pendingWrite: response.data.pendingWrite ?? null,
  };
}

export async function putPlatformClinicMedicalProfile(input: {
  tenantId: string;
  clinicId: string;
  medicineType: ClinicMedicineType;
  expectedVersion: number;
  idempotencyKey: string;
}): Promise<{
  profile: ClinicMedicalProfileView;
  currentProfile?: ClinicMedicalProfileView;
  replayed: boolean;
  historical?: boolean;
}> {
  const response = await apiRequest<{
    data: {
      profile: ClinicMedicalProfileView;
      currentProfile?: ClinicMedicalProfileView;
      replayed: boolean;
      historical?: boolean;
    };
  }>(
    `/v1/platform-admin/tenants/${encodeURIComponent(input.tenantId)}/clinics/${encodeURIComponent(input.clinicId)}/medical-profile`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        medicineType: input.medicineType,
        expectedVersion: input.expectedVersion,
      }),
    },
  );
  return response.data;
}

export async function getPlatformClinicMedicalProfileOperation(input: {
  tenantId: string;
  clinicId: string;
  idempotencyKey: string;
}): Promise<ClinicMedicalProfileOperationView> {
  const response = await apiRequest<{
    data: ClinicMedicalProfileOperationView;
  }>(
    `/v1/platform-admin/tenants/${encodeURIComponent(input.tenantId)}/clinics/${encodeURIComponent(input.clinicId)}/medical-profile/operations/${encodeURIComponent(input.idempotencyKey)}`,
  );
  return response.data;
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

export type ClinicProviderSecretKind = "ASR_TRANSCRIPTION" | "LLM_NOTE_DRAFT";
export type PlatformProviderVendor =
  "IFLYTEK" | "DEEPSEEK" | "OPENAI_COMPATIBLE";
export type ClinicCapabilityState =
  "AVAILABLE" | "UNAVAILABLE" | "DEGRADED" | "DISABLED";

export interface ClinicCapabilityStatusView {
  kind: ClinicProviderSecretKind;
  state: ClinicCapabilityState;
  vendorDisplayName: string | null;
  version: number | null;
  updatedAt: string | null;
}

export type PlatformClinicStatus =
  "PENDING_CONFIGURATION" | "ACTIVE" | "SUSPENDED";

export interface PlatformClinicRecord {
  tenantId: string;
  clinicId: string;
  tenantDisplayName: string;
  clinicDisplayName: string;
  timezone: string;
  status: PlatformClinicStatus;
  statusVersion: number;
  binding: {
    medplumOrganizationRef: string | null;
    erpCompanyRef: string | null;
    verifiedAt: string | null;
    provenance:
      "PLATFORM_MANAGED_UNVERIFIED" | "PLATFORM_VERIFIED" | "LEGACY_UNVERIFIED";
  };
  suspensionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClinicScribeRuntimeStatus {
  asrConfigured: boolean;
  llmConfigured: boolean;
  asr: ClinicCapabilityStatusView;
  llm: ClinicCapabilityStatusView;
  consentApproved: boolean;
  processingRegion: "CN";
  runtimeLocked: boolean;
}

export async function getClinicScribeRuntime(): Promise<ClinicScribeRuntimeStatus> {
  const response = await apiRequest<{ data: ClinicScribeRuntimeStatus }>(
    "/v1/clinic-admin/scribe-runtime",
  );
  return response.data;
}

export async function putPlatformProviderSecret(input: {
  kind: ClinicProviderSecretKind;
  vendor: PlatformProviderVendor;
  processingRegion: "CN";
  endpoint?: string;
  appId?: string;
  apiKey?: string;
  apiSecret?: string;
  model?: string;
  targetTenantId: string;
  assignClinicId: string;
}): Promise<{
  kind: ClinicProviderSecretKind;
  vendor: PlatformProviderVendor;
  configured: true;
  version: number;
  assigned: boolean;
  displayName: string;
}> {
  const response = await apiRequest<{
    data: {
      kind: ClinicProviderSecretKind;
      vendor: PlatformProviderVendor;
      configured: true;
      version: number;
      assigned: boolean;
      displayName: string;
    };
  }>("/v1/platform-admin/provider-secrets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return response.data;
}

export async function getPlatformClinics(): Promise<
  Array<{
    tenantId: string;
    clinicId: string;
    asr: ClinicCapabilityStatusView;
    llm: ClinicCapabilityStatusView;
  }>
> {
  const response = await apiRequest<{
    data: {
      clinics: Array<{
        tenantId: string;
        clinicId: string;
        asr: ClinicCapabilityStatusView;
        llm: ClinicCapabilityStatusView;
      }>;
    };
  }>("/v1/platform-admin/clinics");
  return response.data.clinics;
}

export async function getPlatformTenantClinics(): Promise<
  PlatformClinicRecord[]
> {
  const response = await apiRequest<{
    data: { clinics: PlatformClinicRecord[] };
  }>("/v1/platform-admin/tenants");
  return response.data.clinics;
}

export async function createPlatformTenantClinic(input: {
  tenantId: string;
  clinicId: string;
  tenantDisplayName: string;
  clinicDisplayName: string;
  timezone: string;
  idempotencyKey: string;
}): Promise<{ clinic: PlatformClinicRecord; replayed: boolean }> {
  const response = await apiRequest<{
    data: { clinic: PlatformClinicRecord; replayed: boolean };
  }>("/v1/platform-admin/tenants", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": input.idempotencyKey,
    },
    body: JSON.stringify({
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      tenantDisplayName: input.tenantDisplayName,
      clinicDisplayName: input.clinicDisplayName,
      timezone: input.timezone,
    }),
  });
  return response.data;
}

export async function bindPlatformClinicExternalSystems(input: {
  tenantId: string;
  clinicId: string;
  medplumOrganizationRef: string;
  erpCompanyRef: string;
  expectedVersion: number;
}): Promise<PlatformClinicRecord> {
  const response = await apiRequest<{
    data: { clinic: PlatformClinicRecord };
  }>(
    `/v1/platform-admin/tenants/${encodeURIComponent(input.tenantId)}/clinics/${encodeURIComponent(input.clinicId)}/bindings`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        medplumOrganizationRef: input.medplumOrganizationRef,
        erpCompanyRef: input.erpCompanyRef,
        expectedVersion: input.expectedVersion,
      }),
    },
  );
  return response.data.clinic;
}

export async function verifyPlatformClinicBindings(input: {
  tenantId: string;
  clinicId: string;
  expectedVersion: number;
  verificationNote: string;
}): Promise<PlatformClinicRecord> {
  const response = await apiRequest<{
    data: { clinic: PlatformClinicRecord };
  }>(
    `/v1/platform-admin/tenants/${encodeURIComponent(input.tenantId)}/clinics/${encodeURIComponent(input.clinicId)}/bindings/verify`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expectedVersion: input.expectedVersion,
        verificationNote: input.verificationNote,
      }),
    },
  );
  return response.data.clinic;
}

export async function transitionPlatformClinic(input: {
  tenantId: string;
  clinicId: string;
  transition: "activate" | "suspend" | "restore";
  expectedVersion: number;
  reason: string;
}): Promise<PlatformClinicRecord> {
  const response = await apiRequest<{
    data: { clinic: PlatformClinicRecord };
  }>(
    `/v1/platform-admin/tenants/${encodeURIComponent(input.tenantId)}/clinics/${encodeURIComponent(input.clinicId)}/${input.transition}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expectedVersion: input.expectedVersion,
        reason: input.reason,
      }),
    },
  );
  return response.data.clinic;
}

export async function assignPlatformClinicCapability(input: {
  tenantId: string;
  clinicId: string;
  kind: ClinicProviderSecretKind;
}): Promise<ClinicCapabilityStatusView> {
  const response = await apiRequest<{
    data: ClinicCapabilityStatusView;
  }>(
    `/v1/platform-admin/tenants/${encodeURIComponent(input.tenantId)}/clinics/${encodeURIComponent(input.clinicId)}/capabilities`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: input.kind }),
    },
  );
  return response.data;
}

export async function getPlatformClinicCapabilityStatus(input: {
  tenantId: string;
  clinicId: string;
}): Promise<{
  asrConfigured: boolean;
  llmConfigured: boolean;
  asr: ClinicCapabilityStatusView;
  llm: ClinicCapabilityStatusView;
}> {
  const response = await apiRequest<{
    data: {
      asrConfigured: boolean;
      llmConfigured: boolean;
      asr: ClinicCapabilityStatusView;
      llm: ClinicCapabilityStatusView;
    };
  }>(
    `/v1/platform-admin/tenants/${encodeURIComponent(input.tenantId)}/clinics/${encodeURIComponent(input.clinicId)}/capabilities`,
  );
  return response.data;
}

export async function setPlatformClinicCapabilityEnabled(input: {
  tenantId: string;
  clinicId: string;
  kind: ClinicProviderSecretKind;
  enabled: boolean;
}): Promise<ClinicCapabilityStatusView> {
  const operation = input.enabled ? "restore" : "disable";
  const response = await apiRequest<{ data: ClinicCapabilityStatusView }>(
    `/v1/platform-admin/tenants/${encodeURIComponent(input.tenantId)}/clinics/${encodeURIComponent(input.clinicId)}/capabilities/${input.kind}/${operation}`,
    { method: "POST" },
  );
  return response.data;
}

export async function registerClinicScribeConsentMaterial(input: {
  version: string;
  displayText: string;
  clinicDoctorConfirmed: true;
}): Promise<{
  version: string;
  contentSha256: string;
  syntheticTestOnly: boolean;
}> {
  const response = await apiRequest<{
    data: {
      version: string;
      contentSha256: string;
      syntheticTestOnly: boolean;
    };
  }>("/v1/clinic-admin/scribe-consent-material", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return response.data;
}

export async function confirmPatient(
  patientId: string,
  idempotencyKey: string,
): Promise<PatientConfirmationReceipt> {
  const response = await apiRequest<{
    data: { confirmation: PatientConfirmationReceipt };
  }>(`/v1/patients/${encodeURIComponent(patientId)}/confirm`, {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
  });
  return response.data.confirmation;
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

export async function getTodayBoardVisitHeaders(
  encounterIds: readonly string[],
): Promise<
  Array<{
    encounterId: string;
    patient: PatientSafetyProfile;
    encounter: EncounterSummary;
  }>
> {
  const response = await apiRequest<{
    data: {
      headers: Array<{
        encounterId: string;
        patient: PatientSafetyProfile;
        encounter: EncounterSummary;
      }>;
    };
  }>("/v1/doctor-workspace/visit-headers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ encounterIds }),
  });
  if (!Array.isArray(response.data?.headers))
    throw new Error("接诊摘要响应格式不正确。");
  const requested = new Set(encounterIds);
  return response.data.headers.filter(
    (item) =>
      requested.has(item.encounterId) &&
      item.encounter.id === item.encounterId &&
      item.encounter.patientId === item.patient.id,
  );
}

function historyFact(
  id: string,
  summary: string,
  recordedAt: string | undefined,
  statusLabel: string,
): ClinicalHistoryFact {
  return { id, summary, ...(recordedAt ? { recordedAt } : {}), statusLabel };
}

export async function getClinicalHistory(
  encounterId: string,
): Promise<ClinicalHistoryView> {
  const response = await apiRequest<{ data: { history: RawClinicalHistory } }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/clinical-history`,
  );
  return toClinicalHistoryView(response.data.history);
}

export interface ConfirmConditionInput {
  code: Array<{ system: string; code: string; display?: string }>;
  note?: string;
  catalogSelection?: DiagnosisCatalogSelection;
}

export type DiagnosisMaterialKind =
  "QUALIFICATION" | "PHYSICIAN_SUITABILITY" | "SOURCE_USE";
export interface DiagnosisMaterialInput {
  kind: DiagnosisMaterialKind;
  statement: string;
  limitations: string;
  evidenceLocation: string;
  recheckAt: string;
}
export interface DiagnosisMaterialRecord {
  id: string;
  scope: { tenantId: string; clinicId: string };
  actorId: string;
  actorRole: "DOCTOR" | "CLINIC_ADMIN";
  source: {
    registryId: string;
    datasetVersion: string;
    sourceSha256: string;
    previewSha256: string;
  };
  input: DiagnosisMaterialInput;
  state: "DRAFT_ONLY";
  usableForFormalDiagnosis: false;
  submittedAt: string;
}
export interface DiagnosisMaterialContext {
  actorId: string;
  actorDisplayName: string;
  actorRole: "DOCTOR" | "CLINIC_ADMIN";
  scope: DiagnosisMaterialRecord["scope"];
  source: DiagnosisMaterialRecord["source"];
  allowedKinds: DiagnosisMaterialKind[];
  drafts: DiagnosisMaterialRecord[];
  state: "DRAFT_ONLY";
  usableForFormalDiagnosis: false;
}
const materialKinds = ["QUALIFICATION", "PHYSICIAN_SUITABILITY", "SOURCE_USE"];
function materialRecordMatches(
  record: DiagnosisMaterialRecord,
  context: DiagnosisMaterialContext,
): boolean {
  return (
    !!record &&
    record.state === "DRAFT_ONLY" &&
    record.usableForFormalDiagnosis === false &&
    typeof record.id === "string" &&
    !!record.id &&
    ["DOCTOR", "CLINIC_ADMIN"].includes(record.actorRole) &&
    record.actorId === context.actorId &&
    record.scope?.tenantId === context.scope.tenantId &&
    record.scope?.clinicId === context.scope.clinicId &&
    record.source?.registryId === context.source.registryId &&
    record.source.datasetVersion === context.source.datasetVersion &&
    record.source.sourceSha256 === context.source.sourceSha256 &&
    record.source.previewSha256 === context.source.previewSha256 &&
    !!record.input &&
    materialKinds.includes(record.input.kind) &&
    [
      record.input.statement,
      record.input.limitations,
      record.input.evidenceLocation,
      record.input.recheckAt,
    ].every((v) => typeof v === "string") &&
    Number.isFinite(Date.parse(record.input.recheckAt)) &&
    Number.isFinite(Date.parse(record.submittedAt))
  );
}
export async function getDiagnosisMaterialContext(): Promise<DiagnosisMaterialContext> {
  const c = await apiRequest<DiagnosisMaterialContext>(
    "/v1/diagnosis-catalog/material-drafts",
  );
  if (
    !c ||
    c.state !== "DRAFT_ONLY" ||
    c.usableForFormalDiagnosis !== false ||
    typeof c.actorId !== "string" ||
    !c.actorId ||
    typeof c.actorDisplayName !== "string" ||
    !["DOCTOR", "CLINIC_ADMIN"].includes(c.actorRole) ||
    !c.scope?.tenantId ||
    !c.scope.clinicId ||
    !c.source?.registryId ||
    !c.source.datasetVersion ||
    !/^[a-f0-9]{64}$/.test(c.source.sourceSha256) ||
    !/^[a-f0-9]{64}$/.test(c.source.previewSha256) ||
    !Array.isArray(c.allowedKinds) ||
    !c.allowedKinds.every((k) => materialKinds.includes(k)) ||
    !Array.isArray(c.drafts) ||
    !c.drafts.every((d) => materialRecordMatches(d, c))
  )
    throw new ClinicApiError(
      "DIAGNOSIS_MATERIAL_RESPONSE_UNVERIFIED",
      "资料读取结果无法核实，请重新读取。",
      503,
    );
  return c;
}
export async function submitDiagnosisMaterialDraft(
  context: DiagnosisMaterialContext,
  input: DiagnosisMaterialInput,
  key: string,
) {
  const result = await apiRequest<{
    draft: DiagnosisMaterialRecord;
    replayed: boolean;
  }>("/v1/diagnosis-catalog/material-drafts", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": key,
      "x-expected-actor-id": context.actorId,
      "x-expected-tenant-id": context.scope.tenantId,
      "x-expected-clinic-id": context.scope.clinicId,
    },
    body: JSON.stringify(input),
  });
  if (
    !result ||
    typeof result.replayed !== "boolean" ||
    !materialRecordMatches(result.draft, context) ||
    ![
      "kind",
      "statement",
      "limitations",
      "evidenceLocation",
      "recheckAt",
    ].every(
      (k) =>
        result.draft.input[k as keyof DiagnosisMaterialInput] ===
        input[k as keyof DiagnosisMaterialInput],
    )
  )
    throw new ClinicApiError(
      "DIAGNOSIS_MATERIAL_RESPONSE_UNVERIFIED",
      "原资料提交响应无法核实，请保留原编号核对。",
      503,
    );
  return result;
}

export async function listDiagnosisCatalogVersions(): Promise<
  DiagnosisCatalogVersion[]
> {
  const response = await apiRequest<{
    releases: unknown;
    usableForFormalDiagnosis: boolean;
  }>("/v1/diagnosis-catalog/releases");
  if (
    !response ||
    response.usableForFormalDiagnosis !== false ||
    !Array.isArray(response.releases) ||
    !response.releases.every(isDiagnosisCatalogVersion)
  )
    throw new ClinicApiError(
      "DIAGNOSIS_CATALOG_RESPONSE_UNVERIFIED",
      "目录版本响应无法核实，请刷新目录。",
      503,
    );
  return response.releases;
}

export async function searchFormalDiagnosisCatalog(
  release: DiagnosisCatalogVersion,
  query: string,
): Promise<FormalDiagnosisSearch> {
  const response = await apiRequest<unknown>(
    `/v1/diagnosis-catalog/releases/${encodeURIComponent(release.id)}/formal-codes?${new URLSearchParams({ q: query })}`,
  );
  if (!isFormalDiagnosisSearch(response, release))
    throw new ClinicApiError(
      "DIAGNOSIS_CATALOG_RESPONSE_UNVERIFIED",
      "诊断检索响应与目录版本不一致，请刷新目录后重新检索。",
      503,
    );
  return response;
}

export async function confirmEncounterCondition(
  encounterId: string,
  input: ConfirmConditionInput,
  operationKey = `cond-${crypto.randomUUID()}`,
): Promise<ClinicalHistoryFact> {
  if (!operationKey.trim())
    throw new ClinicApiError("VALIDATION_ERROR", "诊断确认原操作键缺失。", 400);
  const response = await apiRequest<{
    data: {
      item: {
        id: string;
        version: string;
        encounterId?: string;
        verificationStatus: string;
        clinicalStatus?: string;
        code: Array<{
          system: string;
          code: string;
          display?: string;
          version?: string;
        }>;
        catalogSelection?: unknown;
        recordedDate?: string;
      };
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/conditions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": operationKey,
    },
    body: JSON.stringify({
      encounterId,
      code: input.code,
      clinicalStatus: "active",
      verificationStatus: "confirmed",
      ...(input.note ? { note: input.note } : {}),
      ...(input.catalogSelection
        ? { catalogSelection: input.catalogSelection }
        : {}),
    }),
  });
  const item = response.data.item;
  const codingKeys = (codes: readonly { system: string; code: string }[]) =>
    codes.map((c) => JSON.stringify([c.system, c.code])).sort();
  if (
    !item ||
    typeof item.id !== "string" ||
    !item.id.trim() ||
    typeof item.version !== "string" ||
    !item.version.trim() ||
    item.encounterId !== encounterId ||
    item.verificationStatus !== "confirmed" ||
    item.clinicalStatus !== "active" ||
    !Array.isArray(item.code) ||
    !item.code.every(
      (c) => c && typeof c.system === "string" && typeof c.code === "string",
    ) ||
    JSON.stringify(codingKeys(item.code)) !==
      JSON.stringify(codingKeys(input.code)) ||
    (input.catalogSelection &&
      (!sameDiagnosisCatalogSelection(
        input.catalogSelection,
        item.catalogSelection,
      ) ||
        item.code.length !== 1 ||
        item.code[0]?.display !== input.code[0]?.display ||
        item.code[0]?.version !== input.catalogSelection.datasetVersion))
  )
    throw new ClinicApiError(
      "CLINICAL_CONFIRMATION_RESPONSE_UNVERIFIED",
      "诊断确认响应无法核实。请保留原操作键重新核对，不要重新签署。",
      503,
    );
  const display = item.code.map((c) => c.display || c.code).join(", ");
  return {
    id: item.id,
    summary: display || "未命名诊断",
    ...(item.recordedDate ? { recordedAt: item.recordedDate } : {}),
    statusLabel: item.verificationStatus === "confirmed" ? "已确认" : "待确认",
  };
}

export interface ConfirmSafetyFactsInput {
  facts: Array<
    | "NOT_PREGNANT_OR_LACTATING"
    | "HEPATIC_NOT_IMPAIRED"
    | "RENAL_NOT_IMPAIRED"
    | "RED_FLAG_REVIEWED_NONE"
  >;
  noKnownAllergy?: boolean;
  effectiveDateTime?: string;
  note?: string;
}

export async function confirmEncounterSafetyFacts(
  encounterId: string,
  input: ConfirmSafetyFactsInput,
  idempotencyKey: string,
): Promise<{
  observations: Array<{ id: string; status: string }>;
  allergy?: { id: string; verificationStatus: string };
}> {
  const response = await apiRequest<{
    data: {
      observations: Array<{ id: string; status: string }>;
      allergy?: { id: string; verificationStatus: string };
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/safety-observations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(input),
  });
  return response.data;
}

export async function getClinicalScribeCapability(
  encounterId: string,
): Promise<ClinicalScribeCapability> {
  const response = await apiRequest<{
    data: { capability: ClinicalScribeCapability };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/clinical-scribe/capability`,
  );
  return response.data.capability;
}

export async function getClinicalScribeSession(
  encounterId: string,
): Promise<ClinicalScribeSession | null> {
  const response = await apiRequest<{
    data: { session: ClinicalScribeSession | null };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/clinical-scribe/session`,
  );
  return response.data.session;
}

export async function getClinicalScribeSessionHistory(
  encounterId: string,
): Promise<ClinicalScribeSession[]> {
  const response = await apiRequest<{
    data: { sessions: ClinicalScribeSession[] };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/clinical-scribe/sessions`,
  );
  if (
    !Array.isArray(response.data?.sessions) ||
    response.data.sessions.some(
      (s) =>
        !s ||
        typeof s.id !== "string" ||
        s.encounterId !== encounterId ||
        !["RECORDING", "PAUSED", "STOPPED", "CONSENT_WITHDRAWN"].includes(
          s.status,
        ),
    )
  )
    throw new Error("问诊记录响应不完整，请稍后重试。");
  return response.data.sessions;
}

export async function getClinicalScribeSessionState(
  encounterId: string,
): Promise<{
  session: ClinicalScribeSession | null;
  capture: CaptureRunView | null;
}> {
  const response = await apiRequest<{
    data: {
      session: ClinicalScribeSession | null;
      capture: CaptureRunView | null;
    };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/clinical-scribe/session`,
  );
  return response.data;
}

export async function armClinicalScribeCaptureDevice(
  deviceId: string,
): Promise<CaptureDeviceView> {
  const response = await apiRequest<{ data: { device: CaptureDeviceView } }>(
    "/v1/clinical-scribe/capture-devices/arm",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId }),
    },
  );
  return response.data.device;
}

export async function getCurrentClinicalScribeCaptureDevice(): Promise<CaptureDeviceView | null> {
  const response = await apiRequest<{
    data: { device: CaptureDeviceView | null };
  }>("/v1/clinical-scribe/capture-devices/current");
  return response.data.device;
}

/**
 * 脱敏处理患者姓名（保护隐私红线）
 * - 长度 <= 1: "王" -> "王*"
 * - 长度 == 2: "张三" -> "张*"
 * - 长度 >= 3: "李小明" -> "李*明"，"欧阳修远" -> "欧**远"
 * - 只接受单字边界与连续星号形式；伪脱敏文本重新遮蔽
 */
export function maskPatientName(name: string): string {
  const chars = Array.from(name.trim().replace(/\s+/gu, ""));
  if (!chars.length) return "";
  const compact = chars.join("");
  if (/^[\p{L}\p{N}]\*{1,64}[\p{L}\p{N}]?$/u.test(compact)) return compact;
  if (chars.length <= 2) return `${chars[0]}*`;
  return `${chars[0]}${"*".repeat(Math.min(64, chars.length - 2))}${chars[chars.length - 1]}`;
}

export function maskPatientLabel(label: string): string {
  const [name, ...metadata] = label.trim().split(/\s*·\s*/u);
  if (!name) return "";
  const suffix = metadata.join(" · ");
  const safeSuffix = /^(?:(?:男|女|未知)(?: \d{1,3}岁)?|门诊)$/u.test(suffix);
  return maskPatientName(name) + (safeSuffix ? ` · ${suffix}` : "");
}

export async function setActiveClinicalScribeEncounter(input: {
  deviceId: string;
  expectedBindingVersion: number;
  encounterId?: string;
  patientLabel?: string;
}): Promise<CaptureDeviceView | null> {
  const response = await apiRequest<{
    data: { device: CaptureDeviceView | null };
  }>("/v1/clinical-scribe/capture-devices/active-encounter", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return response.data.device;
}

export async function getCurrentClinicalScribeCaptureRun(): Promise<CaptureRunView | null> {
  const response = await apiRequest<{
    data: { capture: CaptureRunView | null };
  }>("/v1/clinical-scribe/capture-runs/current");
  return response.data.capture;
}

export async function releaseStaleEmptyClinicalScribeCapture(
  sessionId: string,
): Promise<CaptureRunView> {
  const response = await apiRequest<{
    data: { capture: CaptureRunView };
  }>("/v1/clinical-scribe/capture-runs/stale-empty/release", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId }),
  });
  return response.data.capture;
}

export async function getClinicalScribeCaptureRun(
  encounterId: string,
  sessionId: string,
): Promise<CaptureRunView | null> {
  const response = await apiRequest<{
    data: { capture: CaptureRunView | null };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/clinical-scribe/sessions/${encodeURIComponent(sessionId)}/capture`,
  );
  return response.data.capture;
}

export async function heartbeatClinicalScribeCaptureDevice(input: {
  deviceId: string;
  signal?: AbortSignal;
  microphoneReady?: boolean;
  acknowledgement?: {
    sessionId?: string;
    encounterId?: string;
    commandVersion: number;
    state:
      | "RECORDING"
      | "PAUSED"
      | "UPLOADING"
      | "INTERRUPTED"
      | "FAILED"
      | "CONSENT_WITHDRAWN";
    activeRecordingMs: number;
  };
}): Promise<{ device: CaptureDeviceView; run?: CaptureRunView }> {
  const response = await apiRequest<{
    data: { device: CaptureDeviceView; run?: CaptureRunView };
  }>(
    `/v1/clinical-scribe/capture-devices/${encodeURIComponent(input.deviceId)}/heartbeat`,
    {
      method: "POST",
      ...(input.signal ? { signal: input.signal } : {}),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        microphoneReady: input.microphoneReady === true,
        ...(input.acknowledgement
          ? { acknowledgement: input.acknowledgement }
          : {}),
      }),
    },
  );
  return response.data;
}

export async function startClinicalScribeSession(input: {
  encounterId: string;
  idempotencyKey: string;
  consent: {
    materialVersion: string;
    materialContentSha256: string;
    subject: "PATIENT" | "LEGAL_REPRESENTATIVE";
    method: "VERBAL" | "WRITTEN";
    confirmedAt: string;
    explicitlyConfirmed: true;
  };
  captureDeviceId?: string;
}): Promise<ClinicalScribeSession> {
  const response = await apiRequest<{
    data: { session: ClinicalScribeSession; replayed: boolean };
  }>(
    `/v1/encounters/${encodeURIComponent(input.encounterId)}/clinical-scribe/sessions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        consent: input.consent,
        ...(input.captureDeviceId
          ? { captureDeviceId: input.captureDeviceId }
          : {}),
      }),
    },
  );
  return response.data.session;
}

async function blobBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const result = String(reader.result);
      const separator = result.indexOf(",");
      if (separator < 0) reject(new Error("录音编码失败。"));
      else resolve(result.slice(separator + 1));
    });
    reader.addEventListener("error", () => reject(new Error("录音读取失败。")));
    reader.readAsDataURL(blob);
  });
}

export async function uploadClinicalScribeAudioChunk(input: {
  encounterId: string;
  sessionId: string;
  deviceId: string;
  sequence: number;
  durationMs: number;
  contentSha256: string;
  blob: Blob;
}): Promise<void> {
  const base64 = await blobBase64(input.blob);
  await apiRequest(
    `/v1/encounters/${encodeURIComponent(input.encounterId)}/clinical-scribe/sessions/${encodeURIComponent(input.sessionId)}/audio-chunks/${input.sequence}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: input.deviceId,
        durationMs: input.durationMs,
        contentSha256: input.contentSha256,
        base64,
      }),
    },
  );
}

export async function finalizeClinicalScribeCapture(input: {
  encounterId: string;
  sessionId: string;
  deviceId: string;
}): Promise<CaptureRunView> {
  const response = await apiRequest<{ data: { capture: CaptureRunView } }>(
    `/v1/encounters/${encodeURIComponent(input.encounterId)}/clinical-scribe/sessions/${encodeURIComponent(input.sessionId)}/audio/finalize`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: input.deviceId }),
    },
  );
  return response.data.capture;
}

export async function transitionClinicalScribeSession(input: {
  encounterId: string;
  sessionId: string;
  action: ClinicalScribeAction;
  expectedVersion: number;
  idempotencyKey: string;
}): Promise<ClinicalScribeSession> {
  const response = await apiRequest<{
    data: { session: ClinicalScribeSession; replayed: boolean };
  }>(
    `/v1/encounters/${encodeURIComponent(input.encounterId)}/clinical-scribe/sessions/${encodeURIComponent(input.sessionId)}/actions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        action: input.action,
        expectedVersion: input.expectedVersion,
      }),
    },
  );
  return response.data.session;
}

export async function deleteClinicalScribeAudio(input: {
  encounterId: string;
  sessionId: string;
}): Promise<ClinicalScribeSession> {
  const response = await apiRequest<{
    data: { session: ClinicalScribeSession };
  }>(
    `/v1/encounters/${encodeURIComponent(input.encounterId)}/clinical-scribe/sessions/${encodeURIComponent(input.sessionId)}/delete-audio`,
    {
      method: "POST",
    },
  );
  return response.data.session;
}

export async function uploadClinicalScribeAudio(input: {
  encounterId: string;
  sessionId: string;
  blob: Blob;
  fileName: string;
  idempotencyKey: string;
}): Promise<void> {
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const result = String(reader.result);
      const separator = result.indexOf(",");
      if (separator < 0) {
        reject(new Error("录音编码失败。"));
        return;
      }
      resolve(result.slice(separator + 1));
    });
    reader.addEventListener("error", () => reject(new Error("录音读取失败。")));
    reader.readAsDataURL(input.blob);
  });
  await apiRequest(
    `/v1/encounters/${encodeURIComponent(input.encounterId)}/clinical-scribe/sessions/${encodeURIComponent(input.sessionId)}/audio`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        contentType: input.blob.type || "audio/webm",
        fileName: input.fileName,
        base64,
      }),
    },
  );
}

export async function getClinicalScribeTranscript(
  encounterId: string,
  sessionId: string,
): Promise<ClinicalScribeTranscript | null> {
  const response = await apiRequest<{
    data: { transcript: ClinicalScribeTranscript | null };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/clinical-scribe/sessions/${encodeURIComponent(sessionId)}/transcript`,
  );
  return response.data.transcript;
}

export async function transcribeClinicalScribeSession(input: {
  encounterId: string;
  sessionId: string;
  idempotencyKey: string;
  durationMs: number;
  contentType: string;
}): Promise<ClinicalScribeTranscript> {
  const response = await apiRequest<{
    data: { transcript: ClinicalScribeTranscript; replayed: boolean };
  }>(
    `/v1/encounters/${encodeURIComponent(input.encounterId)}/clinical-scribe/sessions/${encodeURIComponent(input.sessionId)}/transcript`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        durationMs: input.durationMs,
        contentType: input.contentType,
      }),
    },
  );
  return response.data.transcript;
}

export async function labelClinicalScribeSpeaker(input: {
  encounterId: string;
  sessionId: string;
  spanId: string;
  speaker: ClinicalScribeSpeaker;
  expectedVersion: number;
}): Promise<ClinicalScribeTranscript> {
  const response = await apiRequest<{
    data: { transcript: ClinicalScribeTranscript };
  }>(
    `/v1/encounters/${encodeURIComponent(input.encounterId)}/clinical-scribe/sessions/${encodeURIComponent(input.sessionId)}/transcript/spans/${encodeURIComponent(input.spanId)}/speaker`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        speaker: input.speaker,
        expectedVersion: input.expectedVersion,
      }),
    },
  );
  return response.data.transcript;
}

export async function getClinicalScribeNoteDraft(
  encounterId: string,
  sessionId: string,
): Promise<ClinicalScribeNoteDraft | null> {
  const response = await apiRequest<{
    data: { noteDraft: ClinicalScribeNoteDraft | null };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/clinical-scribe/sessions/${encodeURIComponent(sessionId)}/note-draft`,
  );
  return response.data.noteDraft;
}

export async function generateClinicalScribeNoteDraft(input: {
  encounterId: string;
  sessionId: string;
  idempotencyKey: string;
}): Promise<ClinicalScribeNoteDraft> {
  const response = await apiRequest<{
    data: { noteDraft: ClinicalScribeNoteDraft; replayed: boolean };
  }>(
    `/v1/encounters/${encodeURIComponent(input.encounterId)}/clinical-scribe/sessions/${encodeURIComponent(input.sessionId)}/note-draft`,
    {
      method: "POST",
      headers: { "Idempotency-Key": input.idempotencyKey },
    },
  );
  return response.data.noteDraft;
}

interface RawCoded {
  system: string;
  code: string;
  display?: string;
}

interface RawClinicalHistory {
  patientId: string;
  encounterId: string;
  overallAvailability: ClinicalHistoryAvailability;
  allergies: {
    availability: ClinicalHistoryAvailability;
    items: Array<{
      id: string;
      recordedDate?: string;
      verificationStatus: string;
      noKnownAllergy?: boolean;
      code: RawCoded[];
    }>;
  };
  conditions: {
    availability: ClinicalHistoryAvailability;
    items: Array<{
      id: string;
      encounterId?: string;
      recordedDate?: string;
      verificationStatus: string;
      clinicalStatus?: string;
      code: RawCoded[];
    }>;
  };
  vitalSigns: {
    availability: ClinicalHistoryAvailability;
    items: Array<{
      id: string;
      effectiveDateTime?: string;
      status: string;
      code: string;
      value?: number;
      unit?: string;
      components?: Array<{ code: string; value: number; unit: string }>;
    }>;
  };
}

function codedSummary(
  coding: RawCoded[] | undefined,
  fallback: string,
): string {
  const first = coding?.[0];
  if (!first) return fallback;
  return first.display ?? `${first.system}|${first.code}`;
}

function toClinicalHistoryView(raw: RawClinicalHistory): ClinicalHistoryView {
  return {
    patientId: raw.patientId,
    encounterId: raw.encounterId,
    overallAvailability: raw.overallAvailability,
    allergies: {
      availability: raw.allergies.availability,
      items: raw.allergies.items.map((item) =>
        historyFact(
          item.id,
          item.noKnownAllergy
            ? "已确认无已知过敏"
            : codedSummary(item.code, "过敏记录"),
          item.recordedDate,
          item.verificationStatus,
        ),
      ),
    },
    conditions: {
      availability: raw.conditions.availability,
      items: raw.conditions.items.map((item) => ({
        ...historyFact(
          item.id,
          codedSummary(item.code, "已确认病史"),
          item.recordedDate,
          item.verificationStatus === "confirmed" &&
            item.clinicalStatus === "active"
            ? "已确认"
            : "待确认",
        ),
        ...(item.encounterId ? { encounterId: item.encounterId } : {}),
        verificationStatus: item.verificationStatus,
        ...(item.clinicalStatus ? { clinicalStatus: item.clinicalStatus } : {}),
        coding: item.code,
      })),
    },
    vitalSigns: {
      availability: raw.vitalSigns.availability,
      items: raw.vitalSigns.items.map((item) =>
        historyFact(
          item.id,
          item.components?.length
            ? `血压 ${item.components.map((component) => `${component.value}${component.unit}`).join(" / ")}`
            : `${item.code}${item.value !== undefined ? ` ${item.value}${item.unit ?? ""}` : ""}`,
          item.effectiveDateTime,
          item.status,
        ),
      ),
    },
  };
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

export async function confirmEncounterNote(
  encounterId: string,
  idempotencyKey: string,
): Promise<EncounterNoteDraft> {
  const response = await apiRequest<{
    data: {
      note: EncounterNoteDraft;
      revision: { revisionNo: number };
      replayed: boolean;
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/note-confirm`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({}),
  });
  return response.data.note;
}

export interface NoteCorrectionInput {
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan?: string;
  reasonCode: "SUPPLEMENTARY_INFO" | "CLINICAL_CORRECTION" | "TYPO_FIX";
  reasonDetail: string;
  expectedRevisionNo: number;
}
export interface EncounterNoteRevisionView {
  id: string;
  noteId: string;
  encounterId: string;
  patientId: string;
  revisionNo: number;
  createdAt: string;
}
export async function correctEncounterNote(
  encounterId: string,
  input: NoteCorrectionInput,
  idempotencyKey: string,
): Promise<EncounterNoteDraft> {
  const controller = new AbortController();
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let response: { data: { note: EncounterNoteDraft } };
  try {
    response = await Promise.race([
      apiRequest<{ data: { note: EncounterNoteDraft } }>(
        `/v1/encounters/${encodeURIComponent(encounterId)}/note-corrections`,
        {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify(input),
        },
      ),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(() => {
          controller.abort();
          reject(
            new ClinicApiError(
              "CLINICAL_WRITE_OUTCOME_UNKNOWN",
              "补正回执超时，请保留原操作编号并核对结果。",
              503,
            ),
          );
        }, 30_000);
      }),
    ]);
  } finally {
    clearTimeout(deadline);
  }
  const note = response?.data?.note;
  if (
    !note ||
    note.encounterId !== encounterId ||
    typeof note.id !== "string" ||
    typeof note.patientId !== "string" ||
    !Number.isInteger(note.version) ||
    note.version < 1 ||
    note.formalState !== "confirmed" ||
    !Number.isInteger(note.confirmation?.currentRevisionNo) ||
    (note.confirmation?.currentRevisionNo ?? -1) <= input.expectedRevisionNo ||
    [note.subjective, note.objective, note.assessment, note.plan].some(
      (field) => field !== undefined && typeof field !== "string",
    )
  )
    throw new ClinicApiError(
      "INVALID_CORRECTION_RESPONSE",
      "补正回执不能核实，请保留原操作编号。",
      502,
    );
  return note;
}
export async function getEncounterNoteRevisions(
  encounterId: string,
): Promise<EncounterNoteRevisionView[]> {
  const response = await apiRequest<{
    data: { revisions: EncounterNoteRevisionView[] };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/note-revisions`);
  if (
    !Array.isArray(response?.data?.revisions) ||
    response.data.revisions.some(
      (r) =>
        !r ||
        r.encounterId !== encounterId ||
        !Number.isInteger(r.revisionNo) ||
        r.revisionNo < 0,
    )
  )
    throw new ClinicApiError(
      "INVALID_CORRECTION_RESPONSE",
      "正式修订回执不能核实。",
      502,
    );
  return response.data.revisions;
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
  confirmationId: string,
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
    body: JSON.stringify({ patientId, confirmationId }),
  });
  return response.data.encounter;
}

export type AppointmentStatus = "booked" | "arrived" | "cancelled";

export interface AppointmentSummary {
  id: string;
  patient: PatientCandidate;
  status: AppointmentStatus;
  scheduledStart: string;
  scheduledEnd: string;
  reasonCode: "NEW_CONCERN" | "FOLLOW_UP" | "ROUTINE" | "OTHER";
  cancellationCode?:
    "PATIENT_REQUEST" | "CLINIC_REQUEST" | "DUPLICATE" | "OTHER";
  version: string;
}

function validatedAppointment(value: unknown): AppointmentSummary {
  if (typeof value !== "object" || value === null) {
    throw new ClinicApiError(
      "APPOINTMENT_RESPONSE_INVALID",
      "预约服务返回了无法识别的数据。",
    );
  }
  const candidate = value as Partial<AppointmentSummary>;
  const patient = candidate.patient as Partial<PatientCandidate> | undefined;
  const validCancellationCode =
    candidate.cancellationCode === undefined ||
    ["PATIENT_REQUEST", "CLINIC_REQUEST", "DUPLICATE", "OTHER"].includes(
      candidate.cancellationCode,
    );
  if (
    typeof candidate.id !== "string" ||
    !patient ||
    typeof patient.id !== "string" ||
    typeof patient.displayName !== "string" ||
    !["booked", "arrived", "cancelled"].includes(candidate.status ?? "") ||
    typeof candidate.scheduledStart !== "string" ||
    !Number.isFinite(Date.parse(candidate.scheduledStart)) ||
    typeof candidate.scheduledEnd !== "string" ||
    !Number.isFinite(Date.parse(candidate.scheduledEnd)) ||
    !["NEW_CONCERN", "FOLLOW_UP", "ROUTINE", "OTHER"].includes(
      candidate.reasonCode ?? "",
    ) ||
    !validCancellationCode ||
    typeof candidate.version !== "string"
  ) {
    throw new ClinicApiError(
      "APPOINTMENT_RESPONSE_INVALID",
      "预约服务返回了无法识别的数据。",
    );
  }
  return candidate as AppointmentSummary;
}

export async function listAppointments(
  date: string,
): Promise<AppointmentSummary[]> {
  const response = await apiRequest<{
    data: { appointments: AppointmentSummary[] };
  }>(`/v1/appointments?date=${encodeURIComponent(date)}`);
  if (!Array.isArray(response.data?.appointments)) {
    throw new ClinicApiError(
      "APPOINTMENT_RESPONSE_INVALID",
      "预约服务返回了无法识别的数据。",
    );
  }
  return response.data.appointments.map(validatedAppointment);
}

export async function createAppointment(
  input: {
    patientId: string;
    confirmationId: string;
    scheduledStart: string;
    durationMinutes: number;
    reasonCode: AppointmentSummary["reasonCode"];
  },
  idempotencyKey: string,
): Promise<AppointmentSummary> {
  const response = await apiRequest<{
    data: { appointment: AppointmentSummary };
  }>("/v1/appointments", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(input),
  });
  return validatedAppointment(response.data?.appointment);
}

export async function markAppointmentArrived(
  appointmentId: string,
  expectedVersion: string,
  idempotencyKey: string,
): Promise<AppointmentSummary> {
  const response = await apiRequest<{
    data: { appointment: AppointmentSummary };
  }>(`/v1/appointments/${encodeURIComponent(appointmentId)}/arrive`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ expectedVersion }),
  });
  return validatedAppointment(response.data?.appointment);
}

export async function cancelAppointment(
  appointmentId: string,
  expectedVersion: string,
  cancellationCode: NonNullable<AppointmentSummary["cancellationCode"]>,
  idempotencyKey: string,
): Promise<AppointmentSummary> {
  const response = await apiRequest<{
    data: { appointment: AppointmentSummary };
  }>(`/v1/appointments/${encodeURIComponent(appointmentId)}/cancel`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ expectedVersion, cancellationCode }),
  });
  return validatedAppointment(response.data?.appointment);
}

export type FollowUpStatus = "requested" | "completed" | "cancelled";

export interface FollowUpSummary {
  id: string;
  patient: PatientCandidate;
  encounterId: string;
  status: FollowUpStatus;
  dueAt: string;
  reasonCode:
    "MEDICATION_REVIEW" | "RESULT_REVIEW" | "SYMPTOM_CHECK" | "ROUTINE";
  cancellationCode?: "NO_LONGER_NEEDED" | "DUPLICATE" | "ENTERED_IN_ERROR";
  version: string;
}

function validatedFollowUp(value: unknown): FollowUpSummary {
  if (typeof value !== "object" || value === null) {
    throw new ClinicApiError(
      "FOLLOW_UP_RESPONSE_INVALID",
      "随访服务返回了无法识别的数据。",
    );
  }
  const candidate = value as Partial<FollowUpSummary>;
  const patient = candidate.patient as Partial<PatientCandidate> | undefined;
  if (
    typeof candidate.id !== "string" ||
    !patient ||
    typeof patient.id !== "string" ||
    typeof patient.displayName !== "string" ||
    typeof candidate.encounterId !== "string" ||
    !["requested", "completed", "cancelled"].includes(candidate.status ?? "") ||
    typeof candidate.dueAt !== "string" ||
    !Number.isFinite(Date.parse(candidate.dueAt)) ||
    ![
      "MEDICATION_REVIEW",
      "RESULT_REVIEW",
      "SYMPTOM_CHECK",
      "ROUTINE",
    ].includes(candidate.reasonCode ?? "") ||
    (candidate.cancellationCode !== undefined &&
      !["NO_LONGER_NEEDED", "DUPLICATE", "ENTERED_IN_ERROR"].includes(
        candidate.cancellationCode,
      )) ||
    typeof candidate.version !== "string"
  ) {
    throw new ClinicApiError(
      "FOLLOW_UP_RESPONSE_INVALID",
      "随访服务返回了无法识别的数据。",
    );
  }
  return candidate as FollowUpSummary;
}

export async function listFollowUps(date: string): Promise<FollowUpSummary[]> {
  const response = await apiRequest<{
    data: { followUps: FollowUpSummary[] };
  }>(`/v1/follow-ups?date=${encodeURIComponent(date)}`);
  if (!Array.isArray(response.data?.followUps)) {
    throw new ClinicApiError(
      "FOLLOW_UP_RESPONSE_INVALID",
      "随访服务返回了无法识别的数据。",
    );
  }
  return response.data.followUps.map(validatedFollowUp);
}

export async function createFollowUp(
  input: {
    patientId: string;
    encounterId: string;
    dueAt: string;
    reasonCode: FollowUpSummary["reasonCode"];
  },
  idempotencyKey: string,
): Promise<FollowUpSummary> {
  const response = await apiRequest<{ data: { followUp: FollowUpSummary } }>(
    "/v1/follow-ups",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return validatedFollowUp(response.data?.followUp);
}

async function transitionFollowUp(
  followUpId: string,
  action: "complete" | "cancel",
  input: { expectedVersion: string; cancellationCode?: string },
  idempotencyKey: string,
): Promise<FollowUpSummary> {
  const response = await apiRequest<{ data: { followUp: FollowUpSummary } }>(
    `/v1/follow-ups/${encodeURIComponent(followUpId)}/${action}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return validatedFollowUp(response.data?.followUp);
}

export function completeFollowUp(
  followUpId: string,
  expectedVersion: string,
  idempotencyKey: string,
): Promise<FollowUpSummary> {
  return transitionFollowUp(
    followUpId,
    "complete",
    { expectedVersion },
    idempotencyKey,
  );
}

export function cancelFollowUp(
  followUpId: string,
  expectedVersion: string,
  cancellationCode: NonNullable<FollowUpSummary["cancellationCode"]>,
  idempotencyKey: string,
): Promise<FollowUpSummary> {
  return transitionFollowUp(
    followUpId,
    "cancel",
    { expectedVersion, cancellationCode },
    idempotencyKey,
  );
}

export async function completeEncounter(
  encounterId: string,
  idempotencyKey: string,
): Promise<{ encounter: CompletedEncounter; replayed: boolean }> {
  const response = await apiRequest<{
    data: { encounter: CompletedEncounter; replayed: boolean };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/complete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ acknowledged: true }),
  });
  return response.data;
}

export interface PrescriptionLineInput {
  lineId: string;
  catalogItemId: string;
  drugCode: string;
  drugDisplayName: string;
  allergenCodes: string[];
  doseAmount: string;
  doseUnit: "mg" | "mcg" | "g" | "mL" | "IU" | "unit";
  doseUnitLabel?: string;
  route: "oral" | "iv" | "im" | "sc" | "topical" | "inhale" | "rectal";
  routeLabel?: string;
  frequency: "once" | "bid" | "tid" | "qid" | "qhs" | "prn" | "q8h";
  frequencyLabel?: string;
  durationDays: string;
  totalQuantity: string;
  dispensingUnit:
    "tablet" | "capsule" | "drop" | "puff" | "mL" | "patch" | "unit";
  dispensingUnitLabel?: string;
}

export interface PrescriptionUiCopy {
  draftStatus: string;
  aiDraftStatus: string;
  signedStatus: string;
  declinedStatus: string;
  saveAction: string;
  evaluateAction: string;
  signAction: string;
  declineAction: string;
  signConfirmPrompt: string;
  blockedCannotSign: string;
  abstainAckRequired: string;
  drugNotCoveredAckRequired?: string;
  evaluationPass?: string;
  evaluationBlocked?: string;
  evaluationAbstained?: string;
  nurseCannotSign: string;
  adminCannotSign: string;
  aiCannotSign: string;
  qualificationRequired: string;
  printAction: string;
  printLargeFontAction?: string;
  previewAction: string;
  verifyAction?: string;
  verifyConfirmPrompt?: string;
  postAction?: string;
  postConfirmPrompt?: string;
  labelPrintAction?: string;
  leafletAction?: string;
}

export interface FefoAllocationIdentity {
  sourceVersion: string;
  validUntil: string;
  asOfDate: string;
  batchId: string;
  batchNumber: string;
  warehouseCode: string;
  expiryDate: string;
  allocatedBaseQuantity: string;
  baseStockUnit: string;
  conversionTableVersion: string;
}

export interface FefoAllocationPreview {
  batchId: string;
  batchNumber: string;
  warehouseCode: string;
  locationCode: string | null;
  expiryDate: string;
  allocatedBaseQuantity: string;
  availableBaseQuantity: string;
  baseStockUnit: string;
}

export interface FefoPreviewLine {
  lineId: string;
  mappingOutcome: string;
  requestedQuantity: string;
  requestedUnit: string;
  preview: {
    allocationStatus: string;
    allocations: FefoAllocationPreview[];
    excludedBatches: Array<{ batchId: string; reason: string }>;
    remainingBaseQuantity: string | null;
  } | null;
  recommendedIdentity: FefoAllocationIdentity | null;
  block: { code: string; message: string } | null;
}

export interface DispenseFefoPreview {
  outcome: "READY" | "NOT_READY" | "UNAVAILABLE";
  lines: FefoPreviewLine[];
}

export interface DispenseLineConfirmation {
  lineId: string;
  drugCode: string;
  drugDisplayName: string;
  erpItemCode: string;
  requestedQuantity: string;
  requestedUnit: string;
  selectedBatchId: string;
  selectedExpiryDate: string;
  actualBaseQuantity: string;
  fefoAllocationIdentity: FefoAllocationIdentity;
  scannedBarcode: string;
  barcodeScanProof: string;
  barcodeVerificationStatus?:
    "MATCHED" | "MISMATCH" | "AMBIGUOUS" | "NOT_SCANNED";
  barcodeVerifiedAt?: string;
}

export async function scanDispenseBarcode(
  encounterId: string,
  input: { rawBarcode: string; lineId?: string },
): Promise<{
  scannedBarcode: string;
  scanProof: string;
  outcome: "MATCHED" | "MISMATCH" | "AMBIGUOUS" | "UNRECOGNIZED";
  lineId?: string;
  drugCode?: string;
  drugDisplayName?: string;
  candidates?: Array<{
    lineId: string;
    drugCode: string;
    drugDisplayName: string;
  }>;
  message: string;
}> {
  const response = await apiRequest<{
    data: {
      scannedBarcode: string;
      scanProof: string;
      outcome: "MATCHED" | "MISMATCH" | "AMBIGUOUS" | "UNRECOGNIZED";
      lineId?: string;
      drugCode?: string;
      drugDisplayName?: string;
      candidates?: Array<{
        lineId: string;
        drugCode: string;
        drugDisplayName: string;
      }>;
      message: string;
    };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/dispense-barcode-scan`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  return response.data;
}

export interface DispenseVerification {
  id: string;
  encounterId: string;
  patientId: string;
  verificationKind: "SELF_DISPENSE_VERIFIED" | "NURSE_DISPENSE_VERIFIED";
  actorRole: "DOCTOR" | "NURSE";
  stockPostingStatus:
    | "NOT_POSTED"
    | "POSTING"
    | "POSTED"
    | "PARTIALLY_DISPENSED"
    | "RETURNED"
    | "CANCELLED"
    | "FAILED"
    | "COMPENSATED"
    | "PENDING_RECONCILIATION";
  stockMutated: boolean;
  verifiedAt: string;
}

export async function getDispenseVerification(
  encounterId: string,
  operationKey?: string,
): Promise<{
  verification: DispenseVerification | null;
  operationReconciliationStatus?: "CONFIRMED" | "UNRESOLVED";
  uiCopy: PrescriptionUiCopy;
  gate: { allowed: boolean; code: string; message: string };
  fefoPreview?: DispenseFefoPreview;
}> {
  const response = await apiRequest<{
    data: {
      verification: DispenseVerification | null;
      operationReconciliationStatus?: "CONFIRMED" | "UNRESOLVED";
      uiCopy: PrescriptionUiCopy;
      gate: { allowed: boolean; code: string; message: string };
      fefoPreview?: DispenseFefoPreview;
    };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/dispense-verification`,
    {
      ...(operationKey ? { headers: { "Idempotency-Key": operationKey } } : {}),
    },
  );
  return response.data;
}

export async function confirmDispenseVerification(
  encounterId: string,
  input: {
    confirmedPatientId: string;
    lines: DispenseLineConfirmation[];
    secondVerificationAcknowledged: true;
  },
  idempotencyKey: string,
): Promise<DispenseVerification> {
  const response = await apiRequest<{
    data: { verification: DispenseVerification };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/dispense-verification`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(input),
    },
  );
  return response.data.verification;
}

export interface StockPosting {
  id: string;
  encounterId?: string;
  operation: "DEDUCT" | "RETURN" | "CANCEL_REMAINDER";
  status: DispenseVerification["stockPostingStatus"];
  stockMutated: boolean;
  erpDocumentId?: string;
  lines?: Array<{
    selectedBatchId: string;
    fefoAllocationIdentity?: FefoAllocationIdentity;
  }>;
}

export async function getStockPostings(encounterId: string): Promise<{
  postings: StockPosting[];
  stockPostingStatus: DispenseVerification["stockPostingStatus"];
  stockMutated: boolean;
  uiCopy: PrescriptionUiCopy;
}> {
  const response = await apiRequest<{
    data: {
      postings: StockPosting[];
      stockPostingStatus: DispenseVerification["stockPostingStatus"];
      stockMutated: boolean;
      uiCopy: PrescriptionUiCopy;
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/stock-postings`);
  return response.data;
}

export async function postStockDeduction(
  encounterId: string,
  input: {
    operation: "DEDUCT" | "RETURN" | "CANCEL_REMAINDER";
    postingKind?: "FULL" | "PARTIAL";
    relatedPostingId?: string;
    reasonCode?: string;
    acknowledged: true;
    lines: Array<{
      lineId: string;
      erpItemCode: string;
      selectedBatchId: string;
      selectedExpiryDate: string;
      actualBaseQuantity: string;
      fefoAllocationIdentity: FefoAllocationIdentity;
    }>;
  },
  idempotencyKey: string,
): Promise<{
  posting: StockPosting;
  stockPostingStatus: DispenseVerification["stockPostingStatus"];
  stockMutated: boolean;
}> {
  const response = await apiRequest<{
    data: {
      posting: StockPosting;
      stockPostingStatus: DispenseVerification["stockPostingStatus"];
      stockMutated: boolean;
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/stock-postings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(input),
  });
  return response.data;
}

export interface PrescriptionSafetyFinding {
  checkKind: string;
  outcome: "PASS" | "BLOCK" | "ABSTAIN";
  code: string;
  message: string;
  drugCodes: string[];
  lineIds: string[];
}

export interface PrescriptionSafetyEvaluationSummary {
  overallOutcome: "PASS" | "BLOCKED" | "ABSTAINED";
  findings: PrescriptionSafetyFinding[];
}

export interface SafetyFactFamilySummary {
  id: string;
  label: string;
  status: "CONFIRMED" | "NOT_ESTABLISHED" | "CONFLICT" | "EXPIRED";
  statusLabel: string;
  detail: string;
}

export interface SafetyFactSnapshotSummary {
  capturedAt: string;
  timeZone: string;
  birthDate?: string;
  ageYears?: number;
  families: SafetyFactFamilySummary[];
  incompleteFamilies: string[];
  coverageComplete: boolean;
  inputHash: string;
}

export interface PrescriptionCopiedFrom {
  encounterId: string;
  prescriptionId: string;
  version: number;
}

export interface PrescriptionDraft {
  id: string;
  encounterId: string;
  patientId: string;
  status: "DRAFT" | "DRAFT_AI_GENERATED" | "SIGNED" | "DECLINED";
  version: number;
  lines: PrescriptionLineInput[];
  signGate: { allowed: boolean; code: string; message: string };
  boundSafety?: {
    overallOutcome: "PASS" | "BLOCKED" | "ABSTAINED";
    snapshot?: SafetyFactSnapshotSummary;
  };
  provenance?: {
    copiedFrom?: PrescriptionCopiedFrom;
  };
  uiCopy: PrescriptionUiCopy;
  updatedAt: string;
}

export async function getPrescriptionDraft(encounterId: string): Promise<{
  prescription: PrescriptionDraft | null;
  uiCopy: PrescriptionUiCopy;
}> {
  const response = await apiRequest<{
    data: {
      prescription: PrescriptionDraft | null;
      uiCopy: PrescriptionUiCopy;
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/prescription-draft`);
  return response.data;
}

function occupyEncounterDraftWrite(
  encounterId: string,
  operationKey: string,
  kind: EncounterDraftWriteKind,
  payloadDigest?: string,
): void {
  const blocked = blockedDraftWriteReason(encounterId);
  if (blocked) {
    throw new ClinicApiError(DRAFT_WRITE_OUTCOME_UNKNOWN, blocked);
  }
  if (
    !beginEncounterDraftWrite({
      encounterId,
      operationKey,
      kind,
      ...(payloadDigest ? { payloadDigest } : {}),
    })
  ) {
    throw new ClinicApiError(
      DRAFT_WRITE_OUTCOME_UNKNOWN,
      blockedDraftWriteReason(encounterId) ?? encounterDraftWriteCopy.blocked,
    );
  }
}

function settleEncounterDraftWriteFailure(
  encounterId: string,
  operationKey: string,
  kind: EncounterDraftWriteKind,
  error: unknown,
): void {
  if (isDefiniteDraftWriteRejection(error)) {
    confirmEncounterDraftWriteOutcome(encounterId, operationKey);
    return;
  }
  markEncounterDraftWriteUnverifiable({ encounterId, operationKey, kind });
}

export async function savePrescriptionDraft(
  encounterId: string,
  lines: PrescriptionLineInput[],
  idempotencyKey: string,
  options?: {
    expectedVersion?: number;
    copiedFrom?: PrescriptionCopiedFrom | null;
  },
): Promise<PrescriptionDraft> {
  occupyEncounterDraftWrite(
    encounterId,
    idempotencyKey,
    "rx-draft",
    draftWritePayloadDigest({
      lines,
      expectedVersion: options?.expectedVersion,
      copiedFrom: options?.copiedFrom,
    }),
  );
  try {
    const response = await apiRequest<{
      data: { prescription: PrescriptionDraft };
    }>(`/v1/encounters/${encodeURIComponent(encounterId)}/prescription-draft`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        lines,
        ...(options?.expectedVersion !== undefined
          ? { expectedVersion: options.expectedVersion }
          : {}),
        ...(options && "copiedFrom" in options
          ? { copiedFrom: options.copiedFrom }
          : {}),
      }),
    });
    const parsed = readPrescriptionDraftSaveReceipt(response);
    if (!parsed.ok) {
      throw new ClinicApiError(
        DRAFT_WRITE_OUTCOME_UNKNOWN,
        `${parsed.reason}。未当作已保存。`,
      );
    }
    confirmEncounterDraftWriteOutcome(encounterId, idempotencyKey);
    return response.data.prescription;
  } catch (error) {
    settleEncounterDraftWriteFailure(
      encounterId,
      idempotencyKey,
      "rx-draft",
      error,
    );
    throw error;
  }
}

export async function evaluatePrescriptionDraft(
  encounterId: string,
  idempotencyKey: string,
  expectedVersion?: number,
): Promise<{
  prescription: PrescriptionDraft;
  evaluation?: PrescriptionSafetyEvaluationSummary;
  snapshot?: SafetyFactSnapshotSummary;
}> {
  const response = await apiRequest<{
    data: {
      prescription: PrescriptionDraft;
      evaluation?: PrescriptionSafetyEvaluationSummary;
      snapshot?: SafetyFactSnapshotSummary;
    };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/prescription-draft/evaluate`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(
        expectedVersion !== undefined ? { expectedVersion } : {},
      ),
    },
  );
  return response.data;
}

export async function signPrescription(
  encounterId: string,
  idempotencyKey: string,
  acknowledgment?: {
    acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED";
    acknowledgmentText: string;
  },
  expectedVersion?: number,
): Promise<PrescriptionDraft> {
  const response = await apiRequest<{
    data: { prescription: PrescriptionDraft };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/prescription-sign`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({
      ...(acknowledgment ?? {}),
      ...(expectedVersion !== undefined ? { expectedVersion } : {}),
    }),
  });
  return response.data.prescription;
}

export async function declinePrescription(
  encounterId: string,
  reasonCode: string,
  reasonDetail: string | undefined,
  idempotencyKey: string,
): Promise<PrescriptionDraft> {
  const response = await apiRequest<{
    data: { prescription: PrescriptionDraft };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/prescription-draft/decline`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ reasonCode, reasonDetail }),
    },
  );
  return response.data.prescription;
}

export interface PrescriptionPrintOptions {
  mode?: "standard" | "large_font";
}

export async function previewPrescriptionPrint(
  encounterId: string,
  options?: PrescriptionPrintOptions,
): Promise<{ html: string; document: { documentTitle: string } }> {
  const query = options?.mode
    ? `?mode=${encodeURIComponent(options.mode)}`
    : "";
  const response = await apiRequest<{
    data: { html: string; document: { documentTitle: string } };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/prescription-print${query}`,
  );
  return response.data;
}

export async function printPrescription(
  encounterId: string,
  idempotencyKey: string,
  options?: PrescriptionPrintOptions,
): Promise<{
  html: string;
  mode?: string;
  document: { documentTitle: string };
  uiCopy?: Record<string, string>;
}> {
  const response = await apiRequest<{
    data: {
      html: string;
      mode?: string;
      document: { documentTitle: string };
      uiCopy?: Record<string, string>;
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/prescription-print`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(options?.mode ? { mode: options.mode } : {}),
  });
  return response.data;
}

export async function printDispenseLabel(
  encounterId: string,
  idempotencyKey: string,
): Promise<{ html: string; document: { documentTitle: string } }> {
  const response = await apiRequest<{
    data: { html: string; document: { documentTitle: string } };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/dispense-labels`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({}),
  });
  return response.data;
}

export async function getDispenseLeaflets(encounterId: string): Promise<{
  leaflets: Array<{
    available: boolean;
    title?: string;
    usageSummary?: string;
    contraindicationSummary?: string;
    cautionSummary?: string;
    publisher?: string;
    publicationDate?: string | null;
    applicability?: string;
    sourceVersion?: string;
    archiveReference?: string | null;
    sourceUrl?: string | null;
    chapter?: string | null;
    pageOrParagraph?: string | null;
    reviewer?: string | null;
    message?: string;
    isPatientRecord: false;
  }>;
  isPatientRecord: false;
}> {
  const response = await apiRequest<{
    data: {
      leaflets: Array<{
        available: boolean;
        title?: string;
        usageSummary?: string;
        contraindicationSummary?: string;
        cautionSummary?: string;
        publisher?: string;
        publicationDate?: string | null;
        applicability?: string;
        sourceVersion?: string;
        archiveReference?: string | null;
        sourceUrl?: string | null;
        chapter?: string | null;
        pageOrParagraph?: string | null;
        reviewer?: string | null;
        message?: string;
        isPatientRecord: false;
      }>;
      isPatientRecord: false;
    };
  }>(`/v1/encounters/${encodeURIComponent(encounterId)}/dispense-leaflets`);
  return response.data;
}

export interface KnowledgeSource {
  id: string;
  knowledgeDomain: string;
  sourceKind: string;
  title: string;
  publisher: string;
  version: string;
  publicationDate: string | null;
  applicability: string;
  licenseKind: string;
  sourceUrl: string | null;
  archiveReference: string | null;
  chapter: string | null;
  pageOrParagraph: string | null;
  reviewer: string | null;
  documentStatus: string;
  isPatientRecord: false;
}

export interface PlatformKnowledgeSource {
  sourceId: string;
  versionId: string;
  sourceKind: string;
  title: string;
  publisher: string;
  versionLabel: string;
  effectiveDate: string | null;
  validUntil: string | null;
  applicability: string;
  contentSha256: string | null;
  chapter: string | null;
  pageOrParagraph: string | null;
  sourceUrl: string | null;
  licenseKind: string | null;
  licenseScope: string | null;
  licenseStatus: string;
  reviewStatus: string;
  publicationStatus: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  ownershipScope: "PLATFORM";
  isPatientRecord: false;
  isSyntheticTestOnly: boolean;
}

export interface PlatformKnowledgeSourceCatalogView {
  state:
    | "ready"
    | "not-configured"
    | "stale"
    | "conflict"
    | "insufficient"
    | "unavailable";
  sources: PlatformKnowledgeSource[];
  abstention: { code: string; message: string } | null;
  ownershipScope: "PLATFORM";
  isPatientRecord: false;
}

export interface KnowledgeSourceCatalogView {
  state:
    | "ready"
    | "not-configured"
    | "stale"
    | "conflict"
    | "insufficient"
    | "unavailable";
  sources: KnowledgeSource[];
  abstention: { code: string; message: string } | null;
  isPatientRecord: false;
  platformSources?: PlatformKnowledgeSourceCatalogView;
}

export async function getKnowledgeSources(): Promise<KnowledgeSourceCatalogView> {
  const response = await apiRequest<{ data: KnowledgeSourceCatalogView }>(
    "/v1/knowledge/sources",
  );
  return response.data;
}

export type ClinicPlatformSourceAdoptionCatalogKind =
  | "PLATFORM_PHARMACOPOEIA"
  | "PLATFORM_OFFICIAL_GUIDANCE"
  | "PLATFORM_CLASSIC"
  | "PLATFORM_PRODUCT_INSTRUCTION";

export type ClinicPlatformSourceAdoptionStatus =
  "PENDING" | "ADOPTED" | "REJECTED" | "REVOKED";

export type ClinicPlatformSourceAdoptionDecision =
  "ADOPT" | "REJECT" | "REVOKE";

export interface ClinicPlatformSourceAdoptionPlatformGate {
  currentlyEligible: boolean;
  ready: boolean;
  catalogState: string;
  abstentionCode: string | null;
  abstentionMessage: string | null;
  reason: string | null;
}

export interface ClinicPlatformSourceAdoption {
  catalogKind: ClinicPlatformSourceAdoptionCatalogKind;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  status: ClinicPlatformSourceAdoptionStatus;
  revision: number;
  applicability: string | null;
  decisionNote: string | null;
  practitionerReference: string | null;
  actorId: string | null;
  decidedAt: string | null;
  effectiveForClinic: boolean;
  clinicalSuggestionsEnabled: false;
  platformGate: ClinicPlatformSourceAdoptionPlatformGate;
  ownershipScope: "CLINIC";
  isPatientRecord: false;
}

export interface ClinicPlatformSourceAdoptionListView {
  adoptions: ClinicPlatformSourceAdoption[];
  clinicalSuggestionsEnabled: false;
  isPatientRecord: false;
  notice: string;
}

export interface ClinicPlatformSourceAdoptionDecideRequest {
  catalogKind: ClinicPlatformSourceAdoptionCatalogKind;
  sourceId: string;
  versionId: string;
  contentSha256: string;
  decision: ClinicPlatformSourceAdoptionDecision;
  expectedStatus: ClinicPlatformSourceAdoptionStatus;
  expectedRevision: number;
  applicability: string;
  decisionNote?: string;
}

export interface ClinicPlatformSourceAdoptionDecideView {
  ok: true;
  replayed: boolean;
  decisionReceipt: {
    operationId: string;
    decision: ClinicPlatformSourceAdoptionDecision;
    toStatus: ClinicPlatformSourceAdoptionStatus;
    toRevision: number;
  };
  currentDecision: ClinicPlatformSourceAdoption;
  clinicalSuggestionsEnabled: false;
  isPatientRecord: false;
  notice: string;
}

export interface PlatformProductInstructionVersion {
  catalogKind: "PLATFORM_PRODUCT_INSTRUCTION";
  sourceId: string;
  versionId: string;
  contentSha256: string;
  approvalNumber: string;
  genericName: string;
  dosageForm: string;
  strength: string;
  manufacturer: string;
  versionLabel: string;
  platformGate: ClinicPlatformSourceAdoptionPlatformGate;
}

export interface PlatformProductInstructionVersionListView {
  versions: PlatformProductInstructionVersion[];
  clinicalSuggestionsEnabled: false;
  isPatientRecord: false;
}

export async function listClinicPlatformSourceAdoptions(input?: {
  catalogKind?: ClinicPlatformSourceAdoptionCatalogKind;
}): Promise<ClinicPlatformSourceAdoptionListView> {
  const query = input?.catalogKind
    ? `?catalogKind=${encodeURIComponent(input.catalogKind)}`
    : "";
  const response = await apiRequest<{
    data: ClinicPlatformSourceAdoptionListView;
  }>(`/v1/clinic/platform-source-adoptions${query}`);
  return response.data;
}

export async function listPlatformProductInstructionVersions(input?: {
  referenceId?: string;
}): Promise<PlatformProductInstructionVersionListView> {
  const query = input?.referenceId
    ? `?referenceId=${encodeURIComponent(input.referenceId)}`
    : "";
  const response = await apiRequest<{
    data: PlatformProductInstructionVersionListView;
  }>(
    `/v1/clinic/platform-source-adoptions/product-instruction-versions${query}`,
  );
  return response.data;
}

export async function decideClinicPlatformSourceAdoption(
  body: ClinicPlatformSourceAdoptionDecideRequest,
  idempotencyKey: string,
): Promise<ClinicPlatformSourceAdoptionDecideView> {
  const response = await apiRequest<{
    data: ClinicPlatformSourceAdoptionDecideView;
  }>("/v1/clinic/platform-source-adoptions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(body),
  });
  return response.data;
}

export type ClinicInstructionOriginMappingStatus = "BOUND" | "REVOKED";

export type ClinicInstructionOriginMappingDecision = "CONFIRM" | "REVOKE";

export interface ClinicInstructionOriginMapping {
  knowledgeReleaseId: string;
  instructionId: string;
  status: ClinicInstructionOriginMappingStatus | null;
  revision: number;
  unbound: boolean;
  catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" | null;
  sourceId: string | null;
  versionId: string | null;
  contentSha256: string | null;
  practitionerReference: string | null;
  actorId: string | null;
  decidedAt: string | null;
  currentlyEffective: boolean;
  platformGate: ClinicPlatformSourceAdoptionPlatformGate | null;
  clinicalSuggestionsEnabled: false;
  ownershipScope: "CLINIC";
  isPatientRecord: false;
  notice: string;
}

export interface ClinicInstructionOriginMappingGetView {
  mapping: ClinicInstructionOriginMapping;
  clinicalSuggestionsEnabled: false;
  isPatientRecord: false;
  notice: string;
}

export type ClinicInstructionOriginMappingConfirmRequest = {
  knowledgeReleaseId: string;
  instructionId: string;
  decision: "CONFIRM";
  expectedRevision: number;
  sourceId: string;
  versionId: string;
  contentSha256: string;
};

export type ClinicInstructionOriginMappingRevokeRequest = {
  knowledgeReleaseId: string;
  instructionId: string;
  decision: "REVOKE";
  expectedRevision: number;
};

export type ClinicInstructionOriginMappingDecideRequest =
  | ClinicInstructionOriginMappingConfirmRequest
  | ClinicInstructionOriginMappingRevokeRequest;

export interface ClinicInstructionOriginMappingDecideView {
  ok: true;
  replayed: boolean;
  decisionReceipt: {
    operationId: string;
    decision: ClinicInstructionOriginMappingDecision;
    toStatus: ClinicInstructionOriginMappingStatus;
    toRevision: number;
    knowledgeReleaseId: string;
    instructionId: string;
  };
  currentMapping: ClinicInstructionOriginMapping;
  clinicalSuggestionsEnabled: false;
  isPatientRecord: false;
  notice: string;
}

export async function getClinicInstructionOriginMapping(input: {
  knowledgeReleaseId: string;
  instructionId: string;
}): Promise<ClinicInstructionOriginMappingGetView> {
  const query = `?knowledgeReleaseId=${encodeURIComponent(input.knowledgeReleaseId)}&instructionId=${encodeURIComponent(input.instructionId)}`;
  const response = await apiRequest<{
    data: ClinicInstructionOriginMappingGetView;
  }>(
    `/v1/clinic/platform-source-adoptions/instruction-origin-mappings${query}`,
  );
  return response.data;
}

export async function decideClinicInstructionOriginMapping(
  body: ClinicInstructionOriginMappingDecideRequest,
  idempotencyKey: string,
): Promise<ClinicInstructionOriginMappingDecideView> {
  const response = await apiRequest<{
    data: ClinicInstructionOriginMappingDecideView;
  }>("/v1/clinic/platform-source-adoptions/instruction-origin-mappings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(body),
  });
  return response.data;
}

export type ClinicProductInstructionClinicalScopeStatus =
  "CONFIRMED" | "REVOKED";

export type ClinicProductInstructionClinicalScopeDecision =
  "CONFIRM" | "REVOKE";

export interface ClinicProductInstructionClinicalScope {
  knowledgeReleaseId: string;
  instructionId: string;
  status: ClinicProductInstructionClinicalScopeStatus | null;
  revision: number;
  unbound: boolean;
  catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" | null;
  sourceId: string | null;
  versionId: string | null;
  contentSha256: string | null;
  mappingRevision: number | null;
  instructionStructuredContentSha256: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  indicationIcd10Codes: readonly string[];
  scopePayloadSha256: string | null;
  practitionerReference: string | null;
  actorId: string | null;
  decidedAt: string | null;
  effectiveForClinic: boolean;
  clinicalSuggestionsEnabled: false;
  ownershipScope: "CLINIC";
  isPatientRecord: false;
  notice: string;
}

export interface ClinicProductInstructionClinicalScopeAuthoritySnapshot {
  knowledgeReleaseId: string;
  instructionId: string;
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
  reviewedBy: string | null;
  reviewedAt: string | null;
  instructionStructuredContentSha256: string;
  supportedIndicationIcd10Codes: readonly string[];
  genericName: string;
  manufacturer: string | null;
  strength: string | null;
  dosageForm: string | null;
  versionLabel: string;
  sourceFileSha256: string | null;
  mappingStatus: "BOUND" | "REVOKED" | null;
  mappingRevision: number | null;
  catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" | null;
  sourceId: string | null;
  versionId: string | null;
  contentSha256: string | null;
  adoptionEffectiveForClinic: boolean;
}

export interface ClinicProductInstructionClinicalScopeGetView {
  scope: ClinicProductInstructionClinicalScope;
  authoritySnapshot: ClinicProductInstructionClinicalScopeAuthoritySnapshot | null;
  clinicalSuggestionsEnabled: false;
  isPatientRecord: false;
  notice?: string;
}

export type ClinicProductInstructionClinicalScopeConfirmRequest = {
  knowledgeReleaseId: string;
  instructionId: string;
  decision: "CONFIRM";
  expectedRevision: number;
  expectedMappingRevision: number;
  expectedInstructionStructuredContentSha256: string;
  expectedReviewedBy: string;
  expectedReviewedAt: string;
  indicationIcd10Codes: string[];
};

export type ClinicProductInstructionClinicalScopeRevokeRequest = {
  knowledgeReleaseId: string;
  instructionId: string;
  decision: "REVOKE";
  expectedRevision: number;
};

export type ClinicProductInstructionClinicalScopeDecideRequest =
  | ClinicProductInstructionClinicalScopeConfirmRequest
  | ClinicProductInstructionClinicalScopeRevokeRequest;

export interface ClinicProductInstructionClinicalScopeDecideView {
  ok: true;
  replayed: boolean;
  decisionReceipt: {
    operationId: string;
    decision: ClinicProductInstructionClinicalScopeDecision;
    toStatus: ClinicProductInstructionClinicalScopeStatus;
    toRevision: number;
    knowledgeReleaseId: string;
    instructionId: string;
  };
  currentScope: ClinicProductInstructionClinicalScope;
  clinicalSuggestionsEnabled: false;
  isPatientRecord: false;
  notice: string;
}

export async function getClinicProductInstructionClinicalScope(input: {
  knowledgeReleaseId: string;
  instructionId: string;
}): Promise<ClinicProductInstructionClinicalScopeGetView> {
  const query = `?knowledgeReleaseId=${encodeURIComponent(input.knowledgeReleaseId)}&instructionId=${encodeURIComponent(input.instructionId)}`;
  const response = await apiRequest<{
    data: ClinicProductInstructionClinicalScopeGetView;
  }>(
    `/v1/clinic/platform-source-adoptions/instruction-clinical-scopes${query}`,
  );
  return response.data;
}

export async function decideClinicProductInstructionClinicalScope(
  body: ClinicProductInstructionClinicalScopeDecideRequest,
  idempotencyKey: string,
): Promise<ClinicProductInstructionClinicalScopeDecideView> {
  const response = await apiRequest<{
    data: ClinicProductInstructionClinicalScopeDecideView;
  }>("/v1/clinic/platform-source-adoptions/instruction-clinical-scopes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(body),
  });
  return response.data;
}

export function mapPlatformSourceKindToAdoptionCatalogKind(
  sourceKind: string,
): Exclude<
  ClinicPlatformSourceAdoptionCatalogKind,
  "PLATFORM_PRODUCT_INSTRUCTION"
> | null {
  switch (sourceKind) {
    case "PHARMACOPOEIA":
      return "PLATFORM_PHARMACOPOEIA";
    case "OFFICIAL_GUIDANCE":
      return "PLATFORM_OFFICIAL_GUIDANCE";
    case "CLASSIC":
      return "PLATFORM_CLASSIC";
    default:
      return null;
  }
}

export interface KnowledgeReleaseSummary {
  id: string;
  datasetId: string;
  title: string;
  sourceKind: string;
  licenseKind: string;
  rowCount: number;
  status: string;
  reviewStatus: string;
  importedAt: string;
  reviewedAt: string | null;
  publishedClinicScoped: boolean;
  isPatientRecord: false;
  isL4: false;
}

export interface KnowledgeReviewIdentityRow {
  kind: "drug" | "herb" | "formula" | "classic" | "diagnosis" | "acupoint";
  code: string;
  displayName: string;
  reviewStatus?: string;
}

export interface KnowledgeReleaseListView {
  releases: KnowledgeReleaseSummary[];
  isPatientRecord: false;
  isL4: false;
}

export interface KnowledgeReleaseDetailView {
  release: KnowledgeReleaseSummary;
  identityRows: KnowledgeReviewIdentityRow[];
  isPatientRecord: false;
  isL4: false;
}

export async function listKnowledgeReleases(): Promise<KnowledgeReleaseListView> {
  const response = await apiRequest<{ data: KnowledgeReleaseListView }>(
    "/v1/knowledge/releases",
  );
  return response.data;
}

export interface KnowledgeDrugInstructionIndication {
  text: string;
  icd10Code?: string;
}

export interface KnowledgeDrugInstructionListItem {
  id: string;
  releaseId: string;
  drugCode: string;
  genericName: string;
  manufacturer: string | null;
  strength: string | null;
  dosageForm: string | null;
  versionLabel: string;
  reviewStatus: "DRAFT" | "APPROVED" | "REJECTED";
  reviewedBy: string | null;
  reviewedAt: string | null;
  sourceFileSha256: string | null;
  indications: readonly KnowledgeDrugInstructionIndication[];
  approvalNumber: string | null;
}

export interface KnowledgeDrugInstructionListView {
  instructions: KnowledgeDrugInstructionListItem[];
  isPatientRecord: false;
  isL4: false;
}

export async function listKnowledgeReleaseDrugInstructions(
  releaseId: string,
): Promise<KnowledgeDrugInstructionListView> {
  const response = await apiRequest<{ data: KnowledgeDrugInstructionListView }>(
    `/v1/knowledge/releases/${encodeURIComponent(releaseId)}/drug-instructions`,
  );
  return response.data;
}

export async function getKnowledgeRelease(
  releaseId: string,
): Promise<KnowledgeReleaseDetailView> {
  const response = await apiRequest<{ data: KnowledgeReleaseDetailView }>(
    `/v1/knowledge/releases/${encodeURIComponent(releaseId)}`,
  );
  return response.data;
}

export async function reviewKnowledgeRelease(
  releaseId: string,
  decision: "APPROVE" | "REJECT",
  auditId: string,
): Promise<KnowledgeReleaseSummary> {
  const response = await apiRequest<{
    data: {
      release: KnowledgeReleaseSummary;
      isPatientRecord: false;
      isL4: false;
    };
  }>(`/v1/knowledge/releases/${encodeURIComponent(releaseId)}/review`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision, auditId }),
  });
  return response.data.release;
}

export async function publishKnowledgeRelease(
  releaseId: string,
  auditId: string,
): Promise<KnowledgeReleaseSummary> {
  const response = await apiRequest<{
    data: {
      release: KnowledgeReleaseSummary;
      isPatientRecord: false;
      isL4: false;
    };
  }>(`/v1/knowledge/releases/${encodeURIComponent(releaseId)}/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ auditId }),
  });
  return response.data.release;
}

export interface ClinicFormulaHerbIdentity {
  kind: "herb";
  code: string;
  displayName: string;
  sourceReleaseId: string;
  sourceRowId: string;
  sourceVersionLabel: string;
  ambiguousCode?: boolean;
  reviewStatus?: string;
}

export interface ClinicFormulaPendingWrite {
  status: "IN_PROGRESS" | "OUTCOME_UNKNOWN" | "SUCCEEDED";
  auditId: string;
  releaseId: string;
  payloadHash: string;
  actorId: string;
  formulaCode: string;
  createdAt: string;
}

export interface ClinicFormulaReceiptSummary {
  auditId: string;
  releaseId: string;
  payloadHash: string;
  status: "SUCCEEDED" | "OUTCOME_UNKNOWN" | "CONFIRMED_ABSENT";
  formulaCode?: string;
  createdAt?: string;
  actorId?: string;
}

export interface ClinicFormulaWriteGateView {
  pendingWrite: ClinicFormulaPendingWrite | null;
  isOwn: boolean;
  ownLatestReceipt: ClinicFormulaReceiptSummary | null;
}

export interface ClinicFormulaOperationView {
  receipt: ClinicFormulaReceiptSummary;
  pendingWrite: ClinicFormulaPendingWrite | null;
  isOwn?: boolean;
}

export interface ClinicAuthoredFormulaView {
  release: KnowledgeReleaseSummary;
  formula: {
    formulaCode: string;
    formulaName: string;
    composition: Array<{
      herbCode: string;
      role: string;
      sourceReleaseId?: string;
      sourceRowId?: string;
      sourceVersionLabel?: string;
    }>;
    sourceType: "CLINIC";
    reviewStatus: string;
  };
  replayed?: boolean;
  isPatientRecord: false;
  isL4: false;
}

export async function listClinicFormulaHerbIdentities(): Promise<
  ClinicFormulaHerbIdentity[]
> {
  const response = await apiRequest<{
    data: {
      herbs: ClinicFormulaHerbIdentity[];
      isPatientRecord: false;
      isL4: false;
    };
  }>("/v1/knowledge/clinic-formulas/herb-identities");
  return response.data.herbs;
}

export async function getClinicFormulaPendingWrite(): Promise<ClinicFormulaWriteGateView> {
  const response = await apiRequest<{
    data: ClinicFormulaWriteGateView & {
      isPatientRecord: false;
      isL4: false;
    };
  }>("/v1/knowledge/clinic-formulas/pending-write");
  return {
    pendingWrite: response.data.pendingWrite ?? null,
    isOwn: Boolean(response.data.isOwn),
    ownLatestReceipt: response.data.ownLatestReceipt ?? null,
  };
}

export async function getClinicFormulaOperation(input: {
  auditId: string;
  releaseId: string;
  payloadHash: string;
}): Promise<ClinicFormulaOperationView> {
  const params = new URLSearchParams({
    releaseId: input.releaseId,
    payloadHash: input.payloadHash,
  });
  const response = await apiRequest<{ data: ClinicFormulaOperationView }>(
    `/v1/knowledge/clinic-formulas/operations/${encodeURIComponent(input.auditId)}?${params.toString()}`,
  );
  return response.data;
}

export async function reconcileClinicFormulaAbsent(input: {
  auditId: string;
  releaseId: string;
  payloadHash: string;
}): Promise<ClinicFormulaOperationView> {
  const response = await apiRequest<{ data: ClinicFormulaOperationView }>(
    `/v1/knowledge/clinic-formulas/operations/${encodeURIComponent(input.auditId)}/reconcile`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        releaseId: input.releaseId,
        payloadHash: input.payloadHash,
      }),
    },
  );
  return response.data;
}

export async function authorClinicFormula(input: {
  releaseId: string;
  auditId: string;
  formulaCode: string;
  formulaName: string;
  composition: Array<{
    herbCode: string;
    role: "JUN" | "CHEN" | "ZUO" | "SHI";
    sourceReleaseId: string;
    sourceRowId: string;
    sourceVersionLabel: string;
  }>;
}): Promise<ClinicAuthoredFormulaView> {
  const response = await apiRequest<{ data: ClinicAuthoredFormulaView }>(
    "/v1/knowledge/clinic-formulas",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": input.auditId,
      },
      body: JSON.stringify(input),
    },
  );
  return response.data;
}

export interface KnowledgeEvidencePackItem {
  evidenceId: string;
  chunkId: string;
  knowledgeDomain: string;
  sourceType: string;
  title: string;
  version: string;
  displayLabel: string;
  snippet: string;
  code: string;
  identityKind: KnowledgeReviewIdentityRow["kind"];
  releaseId: string;
  contentSha256: string;
  originalSource: string;
  keywordScore: number;
  vectorScore: number | null;
  weightedScore: number;
  isL4Candidate: false;
  assistanceOnly: true;
}

export interface KnowledgeSearchView {
  state: "ready" | "empty" | "insufficient";
  profile: { profileId: string; name: string };
  items: KnowledgeEvidencePackItem[];
  abstention: { code: string; message: string } | null;
  retrievalMode: "HYBRID" | "KEYWORD_ONLY";
  embedding: {
    available: boolean;
    model: string | null;
    syntheticTestOnly: boolean;
  };
  isPatientRecord: false;
  isL4: false;
  assistanceOnly: true;
}

export async function searchClinicKnowledge(
  query: string,
  options?: { domain?: string; profileId?: string },
): Promise<KnowledgeSearchView> {
  const response = await apiRequest<{ data: KnowledgeSearchView }>(
    "/v1/knowledge/search",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        ...(options?.domain ? { domain: options.domain } : {}),
        ...(options?.profileId ? { profileId: options.profileId } : {}),
      }),
    },
  );
  return response.data;
}

export interface MedicationCandidateView {
  state: "ready" | "abstained" | "degraded";
  draftOnly: true;
  formalState: "blocked";
  isL4: true;
  assistanceOnly: true;
  knowledgeDegraded: boolean;
  abstention: { code: string; message: string } | null;
  candidates: Array<{
    candidateId: string;
    kind: "WESTERN_DRUG" | "TCM_HERB" | "TCM_FORMULA";
    displayName: string;
    selectable: boolean;
    draftOnly: true;
    formalState: "blocked";
    safety: { l4Overall: string; l4SafetyPassed: boolean };
    evidence: Array<{ displayLabel?: string; sourceType?: string }>;
  }>;
}

export async function requestMedicationCandidates(
  encounterId: string,
): Promise<MedicationCandidateView> {
  const response = await apiRequest<{ data: MedicationCandidateView }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/medication-candidates`,
    { method: "POST" },
  );
  return response.data;
}

export async function applyMedicationCandidate(
  encounterId: string,
  candidateId: string,
  idempotencyKey: string,
  expectedVersion = 0,
): Promise<{
  signed: false;
  draftOnly: true;
  formalState: "blocked";
  prescription: { id: string; encounterId: string; version: number };
}> {
  occupyEncounterDraftWrite(
    encounterId,
    idempotencyKey,
    "l4-apply",
    draftWritePayloadDigest({ candidateId, expectedVersion }),
  );
  try {
    const response = await apiRequest<unknown>(
      `/v1/encounters/${encodeURIComponent(encounterId)}/medication-candidates/${encodeURIComponent(candidateId)}/apply`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ expectedVersion }),
      },
    );
    const parsed = readMedicationCandidateApplyReceipt(response);
    if (!parsed.ok) {
      throw new ClinicApiError(
        DRAFT_WRITE_OUTCOME_UNKNOWN,
        `${parsed.reason}。未当作已保存。`,
      );
    }
    confirmEncounterDraftWriteOutcome(encounterId, idempotencyKey);
    return parsed.value;
  } catch (error) {
    settleEncounterDraftWriteFailure(
      encounterId,
      idempotencyKey,
      "l4-apply",
      error,
    );
    throw error;
  }
}

export async function lookupMedicationCandidateApplyReceipt(
  encounterId: string,
  idempotencyKey: string,
): Promise<{
  receipt: {
    idempotencyKey: string;
    payloadHash: string;
    status: "SUCCEEDED" | "OUTCOME_UNKNOWN";
    candidateId: string;
    draftVersion: number | null;
    createdAt: string;
  };
  prescription: { id: string; encounterId: string; version: number } | null;
}> {
  const response = await apiRequest<{
    data: {
      receipt: {
        idempotencyKey: string;
        payloadHash: string;
        status: "SUCCEEDED" | "OUTCOME_UNKNOWN";
        candidateId: string;
        draftVersion: number | null;
        createdAt: string;
      };
      prescription: { id: string; encounterId: string; version: number } | null;
    };
  }>(
    `/v1/encounters/${encodeURIComponent(encounterId)}/medication-candidate-apply-operations/${encodeURIComponent(idempotencyKey)}`,
  );
  return response.data;
}

export type DisplayFontScale = "standard" | "large" | "extra-large";

export interface DisplayPreferences {
  fontScale: DisplayFontScale;
  label: string;
  baseFontSizePx: number;
  factor: string;
  version: number;
  updatedAt: string | null;
  source: "default" | "stored";
  contractVersion: string;
}

export async function getDisplayPreferences(): Promise<DisplayPreferences> {
  const response = await apiRequest<{
    data: { preferences: DisplayPreferences };
  }>("/v1/display-preferences");
  return response.data.preferences;
}

export async function updateDisplayPreferences(
  input: { fontScale: DisplayFontScale; expectedVersion: number },
  idempotencyKey: string,
): Promise<DisplayPreferences> {
  const response = await apiRequest<{
    data: { preferences: DisplayPreferences };
  }>("/v1/display-preferences", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(input),
  });
  return response.data.preferences;
}

export type ClinicOperatingMode = "ACTIVE" | "STOP_WRITE" | "READ_ONLY";

export type PaperDocType =
  | "PAPER-VISIT"
  | "PAPER-RX"
  | "PAPER-CHARGE"
  | "PAPER-DISPENSE"
  | "PAPER-RECONCILE";

export type PaperReconciliationStatus =
  "MATCHED" | "DISCREPANCY_FLAGGED" | "RESOLVED";

export interface StopWriteLatchState {
  tenantId: string;
  clinicId: string;
  mode: ClinicOperatingMode;
  latchedAt?: string | undefined;
  latchedBy?: { id: string; role: string; name: string } | undefined;
  reason?: string | undefined;
  transitionedToReadOnlyAt?: string | undefined;
  transitionedToReadOnlyBy?:
    { id: string; role: string; name: string } | undefined;
  releasedAt?: string | undefined;
  releasedBy?: { id: string; role: string; name: string } | undefined;
  releaseNote?: string | undefined;
  updatedAt: string;
}

export interface PaperVisitDetails {
  chiefComplaint: string;
  vitalSignsSummary: string;
  physicianSignature: string;
}

export interface PaperRxLine {
  drugCode: string;
  quantity: number;
  dosageInstruction: string;
}

export interface PaperRxDetails {
  lines: PaperRxLine[];
  physicianSignature: string;
}

export interface PaperChargeItem {
  itemId: string;
  quantity: number;
  amountCents: number;
}

export interface PaperChargeDetails {
  items: PaperChargeItem[];
  totalAmountCents: number;
  settledAmountCents: number;
}

export interface PaperDispenseLine {
  drugCode: string;
  batchNumber: string;
  quantity: number;
}

export interface PaperDispenseDetails {
  lines: PaperDispenseLine[];
  dispensedAt: string;
  secondaryChecker: string;
}

export interface PaperReconcileDetails {
  targetDate: string;
  expectedTotalCents: number;
  actualSettledCents: number;
  reconciledBy: string;
}

export type PaperBusinessDetails =
  | PaperVisitDetails
  | PaperRxDetails
  | PaperChargeDetails
  | PaperDispenseDetails
  | PaperReconcileDetails;

export interface PaperReconciliationRecord {
  id: string;
  tenantId: string;
  clinicId: string;
  paperDocType: PaperDocType;
  paperSerialNo: string;
  electronicReferenceId: string;
  patientIdentifier: string;
  businessDetails?: PaperBusinessDetails | undefined;
  status: PaperReconciliationStatus;
  discrepancyNote?: string | undefined;
  officialReceiptId?: string | undefined;
  correctionReferenceId?: string | undefined;
  adjudicationReason?: string | undefined;
  reconciledBy: { id: string; role: string; name: string };
  reconciledAt: string;
  createdAt: string;
}

export interface PaperReconciliationDoctorSignOff {
  signedDoctorId: string;
  signedDoctorName: string;
  signedAt: string;
  signOffNote: string;
  summaryHash: string;
}

export interface PaperReconciliationSummary {
  tenantId: string;
  clinicId: string;
  mode: ClinicOperatingMode;
  totalRecords: number;
  byDocType: Record<PaperDocType, number>;
  matchedCount: number;
  discrepancyCount: number;
  resolvedCount: number;
  signOff: PaperReconciliationDoctorSignOff | null;
  canReleaseLatch: boolean;
}

export async function getStopWriteStatus(): Promise<StopWriteLatchState> {
  const response = await apiRequest<{ state: StopWriteLatchState }>(
    "/v1/ops/stop-write/status",
  );
  return response.state;
}

export async function latchStopWrite(
  reason: string,
): Promise<StopWriteLatchState> {
  const response = await apiRequest<{
    success: boolean;
    message: string;
    state: StopWriteLatchState;
  }>("/v1/ops/stop-write/latch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  });
  return response.state;
}

export async function transitionStopWriteToReadOnly(
  note?: string,
): Promise<StopWriteLatchState> {
  const response = await apiRequest<{
    success: boolean;
    message: string;
    state: StopWriteLatchState;
  }>("/v1/ops/stop-write/transition-to-read-only", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ note }),
  });
  return response.state;
}

export async function releaseStopWrite(
  releaseNote: string,
): Promise<StopWriteLatchState> {
  const response = await apiRequest<{
    success: boolean;
    message: string;
    state: StopWriteLatchState;
  }>("/v1/ops/stop-write/release", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ releaseNote }),
  });
  return response.state;
}

export async function recordPaperReconciliation(input: {
  paperDocType: PaperDocType;
  paperSerialNo: string;
  electronicReferenceId: string;
  patientIdentifier: string;
  businessDetails: PaperBusinessDetails;
  status?: PaperReconciliationStatus | undefined;
  discrepancyNote?: string | undefined;
}): Promise<PaperReconciliationRecord> {
  const response = await apiRequest<{
    success: boolean;
    record: PaperReconciliationRecord;
  }>("/v1/ops/paper-reconciliation/records", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return response.record;
}

export async function listPaperReconciliationRecords(): Promise<
  PaperReconciliationRecord[]
> {
  const response = await apiRequest<{ records: PaperReconciliationRecord[] }>(
    "/v1/ops/paper-reconciliation/records",
  );
  return response.records;
}

export async function getPaperReconciliationSummary(): Promise<PaperReconciliationSummary> {
  const response = await apiRequest<{ summary: PaperReconciliationSummary }>(
    "/v1/ops/paper-reconciliation/summary",
  );
  return response.summary;
}

export async function signOffPaperReconciliation(
  signOffNote: string,
): Promise<PaperReconciliationSummary> {
  const response = await apiRequest<{
    success: boolean;
    message: string;
    summary: PaperReconciliationSummary;
  }>("/v1/ops/paper-reconciliation/sign-off", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ signOffNote }),
  });
  return response.summary;
}
