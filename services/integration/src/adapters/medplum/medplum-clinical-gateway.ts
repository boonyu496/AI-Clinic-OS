import { createHash } from "node:crypto";
import {
  CONDITION_CATALOG_SELECTION_EXTENSION,
  diagnosisCatalogSelectionSchema,
} from "../../domain/diagnosis-catalog-admission.js";
import {
  canonicalJson,
  hashCanonicalJson,
} from "../../domain/canonical-json-hash.js";
import {
  isNotFound,
  MedplumClient,
  OperationOutcomeError,
} from "@medplum/core";
import type {
  AllergyIntolerance,
  Appointment,
  Condition,
  DocumentReference,
  Encounter,
  MedicationDispense,
  MedicationRequest,
  Observation,
  OperationOutcome,
  Patient,
  Task,
} from "@medplum/fhirtypes";
import {
  appointmentCancellationCodes,
  appointmentReasonCodes,
  clinicDateRange,
  type AppointmentCreateCommand,
  type AppointmentListQuery,
  type AppointmentSummary,
  type AppointmentTransitionCommand,
} from "../../domain/appointment.js";
import {
  followUpCancellationCodes,
  followUpReasonCodes,
  type FollowUpCreateCommand,
  type FollowUpListQuery,
  type FollowUpSummary,
  type FollowUpTransitionCommand,
} from "../../domain/follow-up.js";
import type {
  ConditionDto,
  ConditionRecordInput,
} from "../../domain/clinical-history.js";
import type { MedicationRequestDto } from "../../domain/medication-record.js";
import {
  SAFETY_FACT_REVIEW_SYSTEM,
  type SafetyObservationDto,
} from "../../domain/safety-fact-snapshot.js";
import type {
  AllergyCorrectionInput,
  AllergyDto,
  AllergyRecordInput,
  AllergyVerificationInput,
  ClinicalActor,
  SafetyFactCode,
  VitalSignCorrectionInput,
  VitalSignDto,
  VitalSignInput,
} from "../../domain/clinical-records.js";
import {
  assertEffectiveTimeAllowed,
  isNoKnownAllergyCoding,
  NO_KNOWN_ALLERGY,
  safetyFactCodeDisplayMap,
} from "../../domain/clinical-records.js";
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
import type {
  ClinicalGateway,
  CompleteEncounterInput,
  CompletedEncounter,
  EncounterLifecycle,
  FormalMedicationRequestSyncInput,
  FormalMedicationRequestSyncResult,
  FormalNoteSyncInput,
  FormalNoteSyncResult,
  MedicationDispenseQueryInput,
  MedicationDispenseSyncInput,
  MedicationDispenseSyncResult,
} from "../../ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "../../ports/clinical-record-gateway.js";

const SCOPE_TAG_SYSTEM = "https://ai-clinic.local/fhir/tag/clinic-scope";
const REQUEST_TAG_SYSTEM = "https://ai-clinic.local/fhir/tag/idempotency";
const LOINC_SYSTEM = "http://loinc.org";
const UCUM_SYSTEM = "http://unitsofmeasure.org";
const OBSERVATION_CATEGORY_SYSTEM =
  "http://terminology.hl7.org/CodeSystem/observation-category";
const ALLERGY_CLINICAL_STATUS_SYSTEM =
  "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical";
const ALLERGY_VERIFICATION_STATUS_SYSTEM =
  "http://terminology.hl7.org/CodeSystem/allergyintolerance-verification";
const CONDITION_CLINICAL_STATUS_SYSTEM =
  "http://terminology.hl7.org/CodeSystem/condition-clinical";
const CONDITION_VERIFICATION_STATUS_SYSTEM =
  "http://terminology.hl7.org/CodeSystem/condition-ver-status";
const AMBULATORY_CLASS_SYSTEM =
  "http://terminology.hl7.org/CodeSystem/v3-ActCode";
const APPOINTMENT_REASON_SYSTEM =
  "https://ai-clinic.local/fhir/CodeSystem/appointment-reason";
const APPOINTMENT_CANCELLATION_SYSTEM =
  "https://ai-clinic.local/fhir/CodeSystem/appointment-cancellation";
const FOLLOW_UP_REASON_SYSTEM =
  "https://ai-clinic.local/fhir/CodeSystem/follow-up-reason";
const FOLLOW_UP_CANCELLATION_SYSTEM =
  "https://ai-clinic.local/fhir/CodeSystem/follow-up-cancellation";

type IdentifiedPatient = Patient & { id: string };
type IdentifiedEncounter = Encounter & { id: string };
type IdentifiedObservation = Observation & { id: string };
type IdentifiedAllergy = AllergyIntolerance & { id: string };
type IdentifiedCondition = Condition & { id: string };
type IdentifiedDocumentReference = DocumentReference & { id: string };
type IdentifiedMedicationRequest = MedicationRequest & { id: string };
type IdentifiedMedicationDispense = MedicationDispense & { id: string };
type IdentifiedAppointment = Appointment & { id: string };
type IdentifiedTask = Task & { id: string };

export interface MedplumTransport {
  checkReady(): Promise<void>;
  searchPatients(
    query: Record<string, string | number>,
  ): Promise<IdentifiedPatient[]>;
  searchEncounters(
    query: Record<string, string | number>,
  ): Promise<IdentifiedEncounter[]>;
  readPatient(id: string): Promise<IdentifiedPatient>;
  readEncounter(id: string): Promise<IdentifiedEncounter>;
  conditionalCreatePatient(
    patient: Patient,
    query: string,
  ): Promise<IdentifiedPatient>;
  conditionalCreateEncounter(
    encounter: Encounter,
    query: string,
  ): Promise<IdentifiedEncounter>;
  updateEncounter?(
    encounter: IdentifiedEncounter,
    version: string,
  ): Promise<IdentifiedEncounter>;
  searchObservations(
    query: Record<string, string | number>,
  ): Promise<IdentifiedObservation[]>;
  readObservation(id: string): Promise<IdentifiedObservation>;
  conditionalCreateObservation(
    observation: Observation,
    query: string,
  ): Promise<IdentifiedObservation>;
  updateObservation(
    observation: IdentifiedObservation,
    version: string,
  ): Promise<IdentifiedObservation>;
  searchAllergies(
    query: Record<string, string | number>,
  ): Promise<IdentifiedAllergy[]>;
  searchConditions(
    query: Record<string, string | number>,
  ): Promise<IdentifiedCondition[]>;
  conditionalCreateCondition(
    condition: Condition,
    query: string,
  ): Promise<IdentifiedCondition>;
  readAllergy(id: string): Promise<IdentifiedAllergy>;
  conditionalCreateAllergy(
    allergy: AllergyIntolerance,
    query: string,
  ): Promise<IdentifiedAllergy>;
  updateAllergy(
    allergy: IdentifiedAllergy,
    version: string,
  ): Promise<IdentifiedAllergy>;
  searchDocumentReferences(
    query: Record<string, string | number>,
  ): Promise<IdentifiedDocumentReference[]>;
  createDocumentReference(
    docRef: DocumentReference,
  ): Promise<IdentifiedDocumentReference>;
  updateDocumentReference(
    docRef: IdentifiedDocumentReference,
  ): Promise<IdentifiedDocumentReference>;
  searchMedicationRequests(
    query: Record<string, string | number>,
  ): Promise<IdentifiedMedicationRequest[]>;
  createMedicationRequest(
    request: MedicationRequest,
  ): Promise<IdentifiedMedicationRequest>;
  conditionalCreateMedicationRequest(
    request: MedicationRequest,
    query: string,
  ): Promise<IdentifiedMedicationRequest>;
  searchMedicationDispenses?(
    query: Record<string, string | number>,
  ): Promise<IdentifiedMedicationDispense[]>;
  createMedicationDispense?(
    dispense: MedicationDispense,
  ): Promise<IdentifiedMedicationDispense>;
  searchAppointments(query: URLSearchParams): Promise<IdentifiedAppointment[]>;
  readAppointment(id: string): Promise<IdentifiedAppointment>;
  conditionalCreateAppointment(
    appointment: Appointment,
    query: string,
  ): Promise<IdentifiedAppointment>;
  updateAppointment(
    appointment: IdentifiedAppointment,
    version: string,
  ): Promise<IdentifiedAppointment>;
  searchTasks(query: URLSearchParams): Promise<IdentifiedTask[]>;
  readTask(id: string): Promise<IdentifiedTask>;
  conditionalCreateTask(task: Task, query: string): Promise<IdentifiedTask>;
  updateTask(task: IdentifiedTask, version: string): Promise<IdentifiedTask>;
}

export interface MedplumGatewayConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  patientNumberSystem: string;
}

class AuthenticatedMedplumTransport implements MedplumTransport {
  private loginPromise: Promise<void> | undefined;
  private readonly client: MedplumClient;

  constructor(
    baseUrl: string,
    private readonly clientId: string,
    private readonly clientSecret: string,
  ) {
    this.client = new MedplumClient({
      authCredentialsMethod: "header",
      baseUrl,
      clientId,
      clientSecret,
    });
  }

  private authenticate(): Promise<void> {
    if (!this.loginPromise) {
      this.loginPromise = this.client
        .startClientLogin(this.clientId, this.clientSecret)
        .then(() => undefined)
        .catch((error: unknown) => {
          this.loginPromise = undefined;
          throw error;
        });
    }

    return this.loginPromise;
  }

  async checkReady(): Promise<void> {
    await this.authenticate();
    await this.client.searchResources("Patient", { _count: 0 });
  }

  async searchPatients(
    query: Record<string, string | number>,
  ): Promise<IdentifiedPatient[]> {
    await this.authenticate();
    return [...(await this.client.searchResources("Patient", query))];
  }

  async searchEncounters(
    query: Record<string, string | number>,
  ): Promise<IdentifiedEncounter[]> {
    await this.authenticate();
    return [...(await this.client.searchResources("Encounter", query))];
  }

  async readPatient(id: string): Promise<IdentifiedPatient> {
    await this.authenticate();
    return this.client.readResource("Patient", id);
  }

  async readEncounter(id: string): Promise<IdentifiedEncounter> {
    await this.authenticate();
    return this.client.readResource("Encounter", id);
  }

  async conditionalCreatePatient(
    patient: Patient,
    query: string,
  ): Promise<IdentifiedPatient> {
    await this.authenticate();
    return this.client.createResourceIfNoneExist(patient, query);
  }

  async conditionalCreateEncounter(
    encounter: Encounter,
    query: string,
  ): Promise<IdentifiedEncounter> {
    await this.authenticate();
    return this.client.createResourceIfNoneExist(encounter, query);
  }

  async updateEncounter(
    encounter: IdentifiedEncounter,
    version: string,
  ): Promise<IdentifiedEncounter> {
    return this.client.updateResource(encounter, {
      headers: { "If-Match": `W/\"${version}\"` },
    });
  }

  async searchObservations(
    query: Record<string, string | number>,
  ): Promise<IdentifiedObservation[]> {
    await this.authenticate();
    return [...(await this.client.searchResources("Observation", query))];
  }

  async readObservation(id: string): Promise<IdentifiedObservation> {
    await this.authenticate();
    return this.client.readResource("Observation", id);
  }

  async conditionalCreateObservation(
    observation: Observation,
    query: string,
  ): Promise<IdentifiedObservation> {
    await this.authenticate();
    return this.client.createResourceIfNoneExist(observation, query);
  }

  async updateObservation(
    observation: IdentifiedObservation,
    version: string,
  ): Promise<IdentifiedObservation> {
    await this.authenticate();
    return this.client.updateResource(observation, {
      headers: { "If-Match": `W/"${version}"` },
    });
  }

  async searchAllergies(
    query: Record<string, string | number>,
  ): Promise<IdentifiedAllergy[]> {
    await this.authenticate();
    return [
      ...(await this.client.searchResources("AllergyIntolerance", query)),
    ];
  }

  async searchConditions(
    query: Record<string, string | number>,
  ): Promise<IdentifiedCondition[]> {
    await this.authenticate();
    return [...(await this.client.searchResources("Condition", query))];
  }

  async conditionalCreateCondition(
    condition: Condition,
    query: string,
  ): Promise<IdentifiedCondition> {
    await this.authenticate();
    return this.client.createResourceIfNoneExist(condition, query);
  }

  async readAllergy(id: string): Promise<IdentifiedAllergy> {
    await this.authenticate();
    return this.client.readResource("AllergyIntolerance", id);
  }

  async conditionalCreateAllergy(
    allergy: AllergyIntolerance,
    query: string,
  ): Promise<IdentifiedAllergy> {
    await this.authenticate();
    return this.client.createResourceIfNoneExist(allergy, query);
  }

  async updateAllergy(
    allergy: IdentifiedAllergy,
    version: string,
  ): Promise<IdentifiedAllergy> {
    await this.authenticate();
    return this.client.updateResource(allergy, {
      headers: { "If-Match": `W/\"${version}\"` },
    });
  }

  async searchDocumentReferences(
    query: Record<string, string | number>,
  ): Promise<IdentifiedDocumentReference[]> {
    await this.authenticate();
    return [
      ...(await this.client.searchResources("DocumentReference", query)),
    ] as IdentifiedDocumentReference[];
  }

  async createDocumentReference(
    docRef: DocumentReference,
  ): Promise<IdentifiedDocumentReference> {
    await this.authenticate();
    const created = await this.client.createResource(docRef);
    if (!created.id) throw new Error("Created DocumentReference missing id");
    return created as IdentifiedDocumentReference;
  }

  async updateDocumentReference(
    docRef: IdentifiedDocumentReference,
  ): Promise<IdentifiedDocumentReference> {
    await this.authenticate();
    const updated = await this.client.updateResource(docRef);
    if (!updated.id) throw new Error("Updated DocumentReference missing id");
    return updated as IdentifiedDocumentReference;
  }

  async searchMedicationRequests(
    query: Record<string, string | number>,
  ): Promise<IdentifiedMedicationRequest[]> {
    await this.authenticate();
    return [
      ...(await this.client.searchResources("MedicationRequest", query)),
    ] as IdentifiedMedicationRequest[];
  }

  async createMedicationRequest(
    request: MedicationRequest,
  ): Promise<IdentifiedMedicationRequest> {
    await this.authenticate();
    const created = await this.client.createResource(request);
    if (!created.id) throw new Error("Created MedicationRequest missing id");
    return created as IdentifiedMedicationRequest;
  }

  async conditionalCreateMedicationRequest(
    request: MedicationRequest,
    query: string,
  ): Promise<IdentifiedMedicationRequest> {
    await this.authenticate();
    const created = await this.client.createResourceIfNoneExist(request, query);
    if (!created.id) throw new Error("Created MedicationRequest missing id");
    return created as IdentifiedMedicationRequest;
  }

  async searchMedicationDispenses(
    query: Record<string, string | number>,
  ): Promise<IdentifiedMedicationDispense[]> {
    await this.authenticate();
    return [
      ...(await this.client.searchResources("MedicationDispense", query)),
    ] as IdentifiedMedicationDispense[];
  }

  async createMedicationDispense(
    dispense: MedicationDispense,
  ): Promise<IdentifiedMedicationDispense> {
    await this.authenticate();
    const created = await this.client.createResource(dispense);
    if (!created.id) throw new Error("Created MedicationDispense missing id");
    return created as IdentifiedMedicationDispense;
  }

  async searchAppointments(
    query: URLSearchParams,
  ): Promise<IdentifiedAppointment[]> {
    await this.authenticate();
    return [
      ...(await this.client.searchResources("Appointment", query)),
    ] as IdentifiedAppointment[];
  }

  async readAppointment(id: string): Promise<IdentifiedAppointment> {
    await this.authenticate();
    return this.client.readResource("Appointment", id);
  }

  async conditionalCreateAppointment(
    appointment: Appointment,
    query: string,
  ): Promise<IdentifiedAppointment> {
    await this.authenticate();
    return this.client.createResourceIfNoneExist(appointment, query);
  }

  async updateAppointment(
    appointment: IdentifiedAppointment,
    version: string,
  ): Promise<IdentifiedAppointment> {
    await this.authenticate();
    return this.client.updateResource(appointment, {
      headers: { "If-Match": `W/\"${version}\"` },
    });
  }

  async searchTasks(query: URLSearchParams): Promise<IdentifiedTask[]> {
    await this.authenticate();
    return [
      ...(await this.client.searchResources("Task", query)),
    ] as IdentifiedTask[];
  }

  async readTask(id: string): Promise<IdentifiedTask> {
    await this.authenticate();
    return this.client.readResource("Task", id);
  }

  async conditionalCreateTask(
    task: Task,
    query: string,
  ): Promise<IdentifiedTask> {
    await this.authenticate();
    return this.client.createResourceIfNoneExist(task, query);
  }

  async updateTask(
    task: IdentifiedTask,
    version: string,
  ): Promise<IdentifiedTask> {
    await this.authenticate();
    return this.client.updateResource(task, {
      headers: { "If-Match": `W/\"${version}\"` },
    });
  }
}

function scopeCode(context: RequestContext): string {
  return `${context.tenantId}:${context.clinicId}`;
}

function requestCode(
  operation:
    | "patient-create"
    | "encounter-start"
    | "appointment-create"
    | "appointment-arrive"
    | "appointment-cancel"
    | "follow-up-create"
    | "follow-up-complete"
    | "follow-up-cancel",
  context: RequestContext,
  idempotencyKey: string,
): string {
  return createHash("sha256")
    .update(`${operation}:${scopeCode(context)}:${idempotencyKey}`)
    .digest("hex");
}

function conditionalTagQuery(system: string, code: string): string {
  return new URLSearchParams({ _tag: `${system}|${code}` }).toString();
}

function patientDisplayName(patient: Patient): string {
  const preferred = patient.name?.find((name) => name.text)?.text?.trim();
  if (preferred) {
    return preferred;
  }

  const name = patient.name?.[0];
  const assembled =
    `${name?.family ?? ""}${name?.given?.join("") ?? ""}`.trim();
  return assembled || "未命名患者";
}

export function maskPhone(phone: string): string {
  const digits = phone.replaceAll(/\D/g, "");
  if (digits.length < 7) {
    return "****";
  }

  return `${digits.slice(0, 3)}${"*".repeat(digits.length - 7)}${digits.slice(-4)}`;
}

function matchFields(criteria: PatientSearchCriteria): PatientMatchField[] {
  const fields: PatientMatchField[] = [];
  if (criteria.patientNumber) fields.push("patientNumber");
  if (criteria.phone) fields.push("phone");
  if (criteria.name) fields.push("name");
  return fields;
}

function hasScope(
  resource: { meta?: { tag?: Array<{ system?: string; code?: string }> } },
  context: RequestContext,
): boolean {
  return Boolean(
    resource.meta?.tag?.some(
      (tag) =>
        tag.system === SCOPE_TAG_SYSTEM && tag.code === scopeCode(context),
    ),
  );
}

function encounterPatientId(encounter: Encounter): string | undefined {
  const reference = encounter.subject?.reference;
  return reference?.startsWith("Patient/")
    ? reference.slice("Patient/".length)
    : undefined;
}

function toEncounterSummary(encounter: IdentifiedEncounter): EncounterSummary {
  const patientId = encounterPatientId(encounter);
  if (!patientId || encounter.status !== "in-progress") {
    throw new AppError(
      409,
      "ENCOUNTER_NOT_ACTIVE",
      "当前 Encounter 不处于可用接诊状态。",
      false,
    );
  }

  return {
    id: encounter.id,
    patientId,
    status: "in-progress",
    startedAt: encounter.period?.start ?? new Date().toISOString(),
  };
}

function toEncounterLifecycle(
  encounter: IdentifiedEncounter,
): EncounterLifecycle {
  const patientId = encounterPatientId(encounter);
  if (
    !patientId ||
    (encounter.status !== "in-progress" && encounter.status !== "finished")
  ) {
    throw new AppError(
      409,
      "ENCOUNTER_NOT_ACTIVE",
      "当前 Encounter 不处于可完成的接诊状态。",
      false,
    );
  }
  return {
    id: encounter.id,
    patientId,
    status: encounter.status,
    startedAt: encounter.period?.start ?? new Date().toISOString(),
    ...(encounter.period?.end ? { endedAt: encounter.period.end } : {}),
    version: resourceVersion(encounter),
  };
}

function toCompletedEncounter(
  encounter: IdentifiedEncounter,
): CompletedEncounter {
  const lifecycle = toEncounterLifecycle(encounter);
  if (lifecycle.status !== "finished" || !lifecycle.endedAt) {
    throw new AppError(
      502,
      "CLINICAL_PLATFORM_INVALID_RESPONSE",
      "临床数据平台未返回完整的接诊完成状态。",
      false,
    );
  }
  return { ...lifecycle, status: "finished", endedAt: lifecycle.endedAt };
}

function toPatientSafetyProfile(
  patient: IdentifiedPatient,
  patientNumberSystem: string,
): PatientSafetyProfile {
  const patientNumber = patient.identifier?.find(
    (identifier) => identifier.system === patientNumberSystem,
  )?.value;

  return {
    id: patient.id,
    displayName: patientDisplayName(patient),
    identityConfirmation: "not-recorded",
    ...(patient.gender ? { gender: patient.gender } : {}),
    ...(patient.birthDate ? { birthDate: patient.birthDate } : {}),
    ...(patientNumber ? { patientNumber } : {}),
  };
}

function toEncounterHistoryItem(
  encounter: IdentifiedEncounter,
): EncounterHistoryItem {
  const encounterType = encounter.class?.display ?? encounter.class?.code;
  return {
    id: encounter.id,
    status: encounter.status,
    ...(encounter.period?.start ? { startedAt: encounter.period.start } : {}),
    ...(encounterType ? { encounterType } : {}),
  };
}

function historyTimestamp(encounter: EncounterHistoryItem): number {
  return encounter.startedAt ? Date.parse(encounter.startedAt) || 0 : 0;
}

function isMedplumNotFound(error: unknown): boolean {
  if (error instanceof OperationOutcomeError && error.outcome) {
    return (
      isNotFound(error.outcome) ||
      error.outcome.id === "not-found" ||
      Boolean(error.outcome.issue?.some((issue) => issue.code === "not-found"))
    );
  }

  if (typeof error === "object" && error !== null) {
    const candidate = error as {
      status?: unknown;
      statusCode?: unknown;
      response?: { status?: unknown };
      outcome?: OperationOutcome;
    };
    if (
      candidate.status === 404 ||
      candidate.statusCode === 404 ||
      candidate.response?.status === 404
    ) {
      return true;
    }
    if (candidate.outcome) {
      if (
        isNotFound(candidate.outcome) ||
        candidate.outcome.id === "not-found" ||
        Boolean(
          candidate.outcome.issue?.some((issue) => issue.code === "not-found"),
        )
      ) {
        return true;
      }
    }
  }

  return false;
}

function isMedplumVersionConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as {
    status?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown };
    outcome?: OperationOutcome;
  };
  return (
    candidate.status === 409 ||
    candidate.status === 412 ||
    candidate.statusCode === 409 ||
    candidate.statusCode === 412 ||
    candidate.response?.status === 409 ||
    candidate.response?.status === 412 ||
    Boolean(
      candidate.outcome?.issue?.some(
        (issue) => issue.code === "conflict" || issue.code === "business-rule",
      ),
    )
  );
}

function resourceVersion(resource: { meta?: { versionId?: string } }): string {
  const version = resource.meta?.versionId;
  if (!version) {
    throw new AppError(
      502,
      "CLINICAL_PLATFORM_INVALID_RESPONSE",
      "临床数据平台返回了无法验证版本的资源。",
      false,
    );
  }
  return version;
}

function referenceId(
  reference: string | undefined,
  resourceType: string,
): string | undefined {
  const prefix = `${resourceType}/`;
  return reference?.startsWith(prefix)
    ? reference.slice(prefix.length)
    : undefined;
}

function codingCode(
  coding: readonly { system?: string; code?: string }[] | undefined,
  system: string,
): string | undefined {
  return coding?.find((item) => item.system === system)?.code;
}

function invalidClinicalResponse(): never {
  throw new AppError(
    502,
    "CLINICAL_PLATFORM_INVALID_RESPONSE",
    "临床数据平台返回了不符合已批准契约的资源。",
    false,
  );
}

function hasVitalSignsCategory(observation: IdentifiedObservation): boolean {
  return (
    observation.category?.some(
      (category) =>
        codingCode(category.coding, OBSERVATION_CATEGORY_SYSTEM) ===
        "vital-signs",
    ) === true
  );
}

function toSafetyObservationDto(
  observation: IdentifiedObservation,
): SafetyObservationDto {
  return {
    id: observation.id,
    ...(observation.meta?.versionId
      ? { version: observation.meta.versionId }
      : {}),
    status: observation.status ?? "unknown",
    code: (observation.code?.coding ?? [])
      .filter(
        (
          coding,
        ): coding is { system: string; code: string; display?: string } =>
          typeof coding.system === "string" &&
          coding.system.length > 0 &&
          typeof coding.code === "string" &&
          coding.code.length > 0,
      )
      .map((coding) => ({
        system: coding.system,
        code: coding.code,
        ...(coding.display ? { display: coding.display } : {}),
      })),
    ...(typeof observation.effectiveDateTime === "string"
      ? { effectiveDateTime: observation.effectiveDateTime }
      : {}),
  };
}

function toVitalSignDto(observation: IdentifiedObservation): VitalSignDto {
  const version = resourceVersion(observation);
  const code = codingCode(observation.code?.coding, LOINC_SYSTEM);
  const patientId = referenceId(observation.subject?.reference, "Patient");
  const encounterId = referenceId(
    observation.encounter?.reference,
    "Encounter",
  );
  const hasVitalSignsCategory = observation.category?.some(
    (category) =>
      codingCode(category.coding, OBSERVATION_CATEGORY_SYSTEM) ===
      "vital-signs",
  );
  const performerReference = observation.performer?.[0]?.reference;
  const effective = observation.effectiveDateTime;
  if (
    !code ||
    !patientId ||
    !encounterId ||
    !hasVitalSignsCategory ||
    !performerReference?.startsWith("PractitionerRole/") ||
    !effective ||
    !["final", "amended", "entered-in-error"].includes(observation.status)
  ) {
    return invalidClinicalResponse();
  }

  if (code === "85354-9") {
    const components = observation.component?.map((component) => {
      const componentCode = codingCode(component.code?.coding, LOINC_SYSTEM);
      const quantity = component.valueQuantity;
      if (
        (componentCode !== "8480-6" && componentCode !== "8462-4") ||
        quantity?.system !== UCUM_SYSTEM ||
        quantity.code !== "mm[Hg]" ||
        quantity.unit !== "mm[Hg]" ||
        typeof quantity.value !== "number" ||
        !Number.isFinite(quantity.value)
      ) {
        return invalidClinicalResponse();
      }
      return {
        code: componentCode as "8480-6" | "8462-4",
        value: quantity.value,
        unit: "mm[Hg]" as const,
      };
    });
    if (
      !components ||
      components.length !== 2 ||
      new Set(components.map((item) => item.code)).size !== 2
    ) {
      return invalidClinicalResponse();
    }
    return {
      id: observation.id,
      version,
      status: observation.status as VitalSignDto["status"],
      code,
      effectiveDateTime: effective,
      performerReference,
      components,
    };
  }

  const canonicalUnits: Record<string, string> = {
    "9279-1": "/min",
    "8867-4": "/min",
    "2708-6": "%",
    "8310-5": "Cel",
    "8302-2": "cm",
    "29463-7": "kg",
  };
  const expectedUnit = canonicalUnits[code];
  const quantity = observation.valueQuantity;
  if (
    !expectedUnit ||
    quantity?.system !== UCUM_SYSTEM ||
    quantity.code !== expectedUnit ||
    quantity.unit !== expectedUnit ||
    typeof quantity.value !== "number" ||
    !Number.isFinite(quantity.value)
  ) {
    return invalidClinicalResponse();
  }
  return {
    id: observation.id,
    version,
    status: observation.status as VitalSignDto["status"],
    code,
    effectiveDateTime: effective,
    performerReference,
    value: quantity.value,
    unit: expectedUnit,
  };
}

function allergyStatusCode(
  concept: { coding?: Array<{ system?: string; code?: string }> } | undefined,
  system: string,
): string | undefined {
  return codingCode(concept?.coding, system);
}

function toAllergyDto(allergy: IdentifiedAllergy): AllergyDto {
  const version = resourceVersion(allergy);
  const patientId = referenceId(allergy.patient?.reference, "Patient");
  const recorderReference = allergy.recorder?.reference;
  const verificationStatus = allergyStatusCode(
    allergy.verificationStatus,
    ALLERGY_VERIFICATION_STATUS_SYSTEM,
  );
  const clinicalStatus = allergyStatusCode(
    allergy.clinicalStatus,
    ALLERGY_CLINICAL_STATUS_SYSTEM,
  );
  const coding = allergy.code?.coding
    ?.filter(
      (item): item is { system: string; code: string; display?: string } =>
        Boolean(item.system && item.code),
    )
    .map((item) => ({
      system: item.system,
      code: item.code,
      ...(item.display ? { display: item.display } : {}),
    }));
  if (
    !patientId ||
    !recorderReference?.startsWith("PractitionerRole/") ||
    !allergy.recordedDate ||
    !coding?.length ||
    !verificationStatus ||
    !["unconfirmed", "confirmed", "refuted", "entered-in-error"].includes(
      verificationStatus,
    ) ||
    (verificationStatus === "entered-in-error"
      ? Boolean(clinicalStatus)
      : !clinicalStatus) ||
    (clinicalStatus &&
      !["active", "inactive", "resolved"].includes(clinicalStatus))
  ) {
    return invalidClinicalResponse();
  }
  return {
    id: allergy.id,
    version,
    ...(clinicalStatus
      ? {
          clinicalStatus: clinicalStatus as Exclude<
            AllergyDto["clinicalStatus"],
            undefined
          >,
        }
      : {}),
    verificationStatus: verificationStatus as AllergyDto["verificationStatus"],
    code: coding,
    recordedDate: allergy.recordedDate,
    recorderReference,
    noKnownAllergy: isNoKnownAllergyCoding(coding),
  };
}

function toConditionDto(condition: IdentifiedCondition): ConditionDto {
  const provenance =
    condition.extension?.filter(
      (e) => e.url === CONDITION_CATALOG_SELECTION_EXTENSION,
    ) ?? [];
  if (provenance.length > 1) return invalidClinicalResponse();
  let catalogSelection: ConditionDto["catalogSelection"];
  if (provenance.length) {
    try {
      catalogSelection = diagnosisCatalogSelectionSchema.parse(
        JSON.parse(provenance[0]!.valueString ?? ""),
      );
    } catch {
      return invalidClinicalResponse();
    }
  }
  const version = resourceVersion(condition);
  const patientId = referenceId(condition.subject?.reference, "Patient");
  const encounterId = referenceId(condition.encounter?.reference, "Encounter");
  const verificationStatus = allergyStatusCode(
    condition.verificationStatus,
    CONDITION_VERIFICATION_STATUS_SYSTEM,
  );
  const clinicalStatus = allergyStatusCode(
    condition.clinicalStatus,
    CONDITION_CLINICAL_STATUS_SYSTEM,
  );
  const coding = condition.code?.coding
    ?.filter(
      (
        item,
      ): item is {
        system: string;
        code: string;
        display?: string;
        version?: string;
      } => Boolean(item.system && item.code),
    )
    .map((item) => ({
      system: item.system,
      code: item.code,
      ...(item.version ? { version: item.version } : {}),
      ...(item.display ? { display: item.display } : {}),
    }));
  if (
    !patientId ||
    !coding?.length ||
    !verificationStatus ||
    ![
      "unconfirmed",
      "provisional",
      "differential",
      "confirmed",
      "refuted",
      "entered-in-error",
    ].includes(verificationStatus) ||
    (clinicalStatus &&
      ![
        "active",
        "recurrence",
        "relapse",
        "inactive",
        "remission",
        "resolved",
      ].includes(clinicalStatus))
  ) {
    return invalidClinicalResponse();
  }
  return {
    id: condition.id,
    version,
    ...(catalogSelection ? { catalogSelection } : {}),
    ...(encounterId ? { encounterId } : {}),
    ...(clinicalStatus
      ? {
          clinicalStatus: clinicalStatus as Exclude<
            ConditionDto["clinicalStatus"],
            undefined
          >,
        }
      : {}),
    verificationStatus:
      verificationStatus as ConditionDto["verificationStatus"],
    code: coding,
    ...(condition.recordedDate ? { recordedDate: condition.recordedDate } : {}),
  };
}

function requestTag(context: RequestContext, reference: string) {
  return [
    { system: SCOPE_TAG_SYSTEM, code: scopeCode(context) },
    { system: REQUEST_TAG_SYSTEM, code: reference },
  ];
}

function appointmentPatientId(appointment: Appointment): string | undefined {
  const references = appointment.participant
    .map((participant) => participant.actor?.reference)
    .filter((reference): reference is string => Boolean(reference))
    .filter((reference) => reference.startsWith("Patient/"));
  if (references.length !== 1) return undefined;
  return references[0]?.slice("Patient/".length);
}

function appointmentConceptCode(
  codings: Appointment["appointmentType"] | Appointment["cancelationReason"],
  system: string,
): string | undefined {
  return codings?.coding?.find((coding) => coding.system === system)?.code;
}

function taskConceptCode(
  concept: Task["code"] | Task["statusReason"],
  system: string,
): string | undefined {
  return concept?.coding?.find((coding) => coding.system === system)?.code;
}

function toMedicationRequestDto(
  request: IdentifiedMedicationRequest,
): MedicationRequestDto {
  const version = resourceVersion(request);
  const encounterId = referenceId(request.encounter?.reference, "Encounter");
  const coding = request.medicationCodeableConcept?.coding?.find(
    (item) => typeof item.code === "string" && item.code.trim().length > 0,
  );
  let drugCode = coding?.code?.trim() ?? "";
  if (!drugCode && request.medicationReference?.identifier?.value) {
    drugCode = request.medicationReference.identifier.value.trim();
  }
  const drugDisplayName =
    request.medicationCodeableConcept?.text ??
    coding?.display ??
    request.medicationReference?.display;

  return {
    id: request.id,
    ...(version ? { version } : {}),
    ...(encounterId ? { encounterId } : {}),
    status: request.status ?? "unknown",
    ...(request.intent ? { intent: request.intent } : {}),
    drugCode,
    ...(drugDisplayName ? { drugDisplayName } : {}),
    ...(request.authoredOn ? { authoredOn: request.authoredOn } : {}),
  };
}

export class MedplumClinicalGateway
  implements ClinicalGateway, ClinicalRecordGateway
{
  constructor(
    private readonly transport: MedplumTransport,
    private readonly patientNumberSystem: string,
  ) {}

  private async fromMedplum<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      throw new AppError(
        502,
        "CLINICAL_PLATFORM_ERROR",
        "临床数据平台暂时无法完成请求。",
        false,
        { cause: error },
      );
    }
  }

  async checkReady(): Promise<void> {
    try {
      await this.transport.checkReady();
    } catch (error) {
      throw new AppError(
        503,
        "CLINICAL_PLATFORM_UNAVAILABLE",
        "临床数据平台尚未就绪。",
        true,
        { cause: error },
      );
    }
  }

  async searchPatientCandidates(
    context: RequestContext,
    criteria: PatientSearchCriteria,
  ): Promise<PatientCandidate[]> {
    const query: Record<string, string | number> = {
      _count: 10,
      _sort: "-_lastUpdated",
      _tag: `${SCOPE_TAG_SYSTEM}|${scopeCode(context)}`,
    };
    if (criteria.name) query.name = criteria.name;
    if (criteria.phone) query.telecom = criteria.phone;
    if (criteria.patientNumber) {
      query.identifier = `${this.patientNumberSystem}|${criteria.patientNumber}`;
    }

    const patients = await this.fromMedplum(() =>
      this.transport.searchPatients(query),
    );
    return patients.map((patient) =>
      this.toCandidate(patient, matchFields(criteria)),
    );
  }

  private async readEncounterWithScope(
    context: RequestContext,
    encounterId: string,
  ): Promise<IdentifiedEncounter> {
    let encounter: IdentifiedEncounter;
    try {
      encounter = await this.fromMedplum(() =>
        this.transport.readEncounter(encounterId),
      );
    } catch (error) {
      if (
        isMedplumNotFound(error) ||
        (error instanceof AppError && isMedplumNotFound(error.cause))
      ) {
        throw new AppError(
          404,
          "ENCOUNTER_NOT_FOUND",
          "未找到当前诊所范围内的接诊记录。",
          false,
          { cause: error },
        );
      }
      throw error;
    }

    if (!hasScope(encounter, context) || !encounterPatientId(encounter)) {
      throw new AppError(
        404,
        "ENCOUNTER_NOT_FOUND",
        "未找到当前诊所范围内的接诊记录。",
      );
    }

    return encounter;
  }

  private async readPatientWithScope(
    context: RequestContext,
    patientId: string,
  ): Promise<IdentifiedPatient> {
    let patient: IdentifiedPatient;
    try {
      patient = await this.fromMedplum(() =>
        this.transport.readPatient(patientId),
      );
    } catch (error) {
      if (
        isMedplumNotFound(error) ||
        (error instanceof AppError && isMedplumNotFound(error.cause))
      ) {
        throw new AppError(
          404,
          "PATIENT_NOT_FOUND",
          "未找到当前诊所范围内的患者。",
          false,
          { cause: error },
        );
      }
      throw error;
    }

    if (!hasScope(patient, context)) {
      throw new AppError(
        404,
        "PATIENT_NOT_FOUND",
        "未找到当前诊所范围内的患者。",
      );
    }

    return patient;
  }

  async getPatientCandidate(
    context: RequestContext,
    patientId: string,
  ): Promise<PatientCandidate> {
    const patient = await this.readPatientWithScope(context, patientId);
    return this.toCandidate(patient, []);
  }

  async registerPatient(
    context: RequestContext,
    input: MinimalPatientInput,
    idempotencyKey: string,
  ): Promise<PatientCandidate> {
    const idempotencyCode = requestCode(
      "patient-create",
      context,
      idempotencyKey,
    );
    const patient: Patient = {
      resourceType: "Patient",
      meta: {
        tag: [
          { system: SCOPE_TAG_SYSTEM, code: scopeCode(context) },
          { system: REQUEST_TAG_SYSTEM, code: idempotencyCode },
        ],
      },
      name: [{ text: input.name }],
      ...(input.phone
        ? {
            telecom: [
              {
                system: "phone" as const,
                value: input.phone,
                use: "mobile" as const,
              },
            ],
          }
        : {}),
      ...(input.gender ? { gender: input.gender } : {}),
      ...(input.birthDate ? { birthDate: input.birthDate } : {}),
      ...(input.patientNumber
        ? {
            identifier: [
              { system: this.patientNumberSystem, value: input.patientNumber },
            ],
          }
        : {}),
    };

    const created = await this.fromMedplum(() =>
      this.transport.conditionalCreatePatient(
        patient,
        conditionalTagQuery(REQUEST_TAG_SYSTEM, idempotencyCode),
      ),
    );
    return this.toCandidate(created, []);
  }

  async startEncounter(
    context: RequestContext,
    patientId: string,
    idempotencyKey: string,
  ): Promise<EncounterSummary> {
    const patient = await this.readPatientWithScope(context, patientId);

    const startedAt = new Date().toISOString();
    const idempotencyCode = requestCode(
      "encounter-start",
      context,
      idempotencyKey,
    );
    const encounter: Encounter = {
      resourceType: "Encounter",
      status: "in-progress",
      class: {
        system: AMBULATORY_CLASS_SYSTEM,
        code: "AMB",
        display: "ambulatory",
      },
      subject: { reference: `Patient/${patient.id}` },
      period: { start: startedAt },
      meta: {
        tag: [
          { system: SCOPE_TAG_SYSTEM, code: scopeCode(context) },
          { system: REQUEST_TAG_SYSTEM, code: idempotencyCode },
        ],
      },
    };

    const created = await this.fromMedplum(() =>
      this.transport.conditionalCreateEncounter(
        encounter,
        conditionalTagQuery(REQUEST_TAG_SYSTEM, idempotencyCode),
      ),
    );
    return {
      id: created.id,
      patientId: patient.id,
      status: "in-progress",
      startedAt: created.period?.start ?? startedAt,
    };
  }

  private async readAppointmentWithScope(
    context: RequestContext,
    appointmentId: string,
  ): Promise<IdentifiedAppointment> {
    let appointment: IdentifiedAppointment;
    try {
      appointment = await this.fromMedplum(() =>
        this.transport.readAppointment(appointmentId),
      );
    } catch (error) {
      if (
        isMedplumNotFound(error) ||
        (error instanceof AppError && isMedplumNotFound(error.cause))
      ) {
        throw new AppError(
          404,
          "APPOINTMENT_NOT_FOUND",
          "未找到当前诊所范围内的预约。",
          false,
        );
      }
      throw error;
    }
    if (!hasScope(appointment, context) || !appointmentPatientId(appointment)) {
      throw new AppError(
        404,
        "APPOINTMENT_NOT_FOUND",
        "未找到当前诊所范围内的预约。",
        false,
      );
    }
    return appointment;
  }

  private async toAppointmentSummary(
    context: RequestContext,
    appointment: IdentifiedAppointment,
  ): Promise<AppointmentSummary> {
    const patientId = appointmentPatientId(appointment);
    const reasonCode = appointmentConceptCode(
      appointment.appointmentType,
      APPOINTMENT_REASON_SYSTEM,
    );
    const version = appointment.meta?.versionId;
    if (
      !hasScope(appointment, context) ||
      !patientId ||
      !["booked", "arrived", "cancelled"].includes(appointment.status) ||
      !appointment.start ||
      !appointment.end ||
      !version ||
      !reasonCode ||
      !appointmentReasonCodes.includes(
        reasonCode as (typeof appointmentReasonCodes)[number],
      )
    ) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_RESPONSE_INVALID",
        "临床数据平台返回了不完整或越界的预约记录。",
        false,
      );
    }
    const cancellationCode = appointmentConceptCode(
      appointment.cancelationReason,
      APPOINTMENT_CANCELLATION_SYSTEM,
    );
    if (
      cancellationCode &&
      !appointmentCancellationCodes.includes(
        cancellationCode as (typeof appointmentCancellationCodes)[number],
      )
    ) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_RESPONSE_INVALID",
        "临床数据平台返回了未知的预约取消原因。",
        false,
      );
    }
    const patient = await this.readPatientWithScope(context, patientId);
    if (patient.id !== patientId) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_RESPONSE_INVALID",
        "临床数据平台返回了与预约患者引用不一致的记录。",
        false,
      );
    }
    return {
      id: appointment.id,
      patient: this.toCandidate(patient, []),
      status: appointment.status as AppointmentSummary["status"],
      scheduledStart: appointment.start,
      scheduledEnd: appointment.end,
      reasonCode: reasonCode as AppointmentSummary["reasonCode"],
      ...(cancellationCode
        ? {
            cancellationCode:
              cancellationCode as (typeof appointmentCancellationCodes)[number],
          }
        : {}),
      version,
    };
  }

  async listAppointments(
    context: RequestContext,
    query: AppointmentListQuery,
  ): Promise<AppointmentSummary[]> {
    const range = clinicDateRange(query.date);
    const search = new URLSearchParams({
      _count: "100",
      _sort: "date",
      _tag: `${SCOPE_TAG_SYSTEM}|${scopeCode(context)}`,
    });
    search.append("date", `ge${range.start}`);
    search.append("date", `lt${range.end}`);
    if (query.status) search.set("status", query.status);
    const appointments = await this.fromMedplum(() =>
      this.transport.searchAppointments(search),
    );
    const summaries = await Promise.all(
      appointments.map((appointment) =>
        this.toAppointmentSummary(context, appointment),
      ),
    );
    return summaries.filter(
      (appointment) =>
        Date.parse(appointment.scheduledStart) >= Date.parse(range.start) &&
        Date.parse(appointment.scheduledStart) < Date.parse(range.end),
    );
  }

  async createAppointment(
    input: AppointmentCreateCommand,
  ): Promise<AppointmentSummary> {
    const patient = await this.readPatientWithScope(
      input.context,
      input.patientId,
    );
    const idempotencyCode = requestCode(
      "appointment-create",
      input.context,
      input.idempotencyKey,
    );
    const appointment: Appointment = {
      resourceType: "Appointment",
      status: "booked",
      start: input.scheduledStart,
      end: input.scheduledEnd,
      appointmentType: {
        coding: [{ system: APPOINTMENT_REASON_SYSTEM, code: input.reasonCode }],
      },
      participant: [
        { actor: { reference: `Patient/${patient.id}` }, status: "accepted" },
      ],
      meta: {
        tag: [
          { system: SCOPE_TAG_SYSTEM, code: scopeCode(input.context) },
          { system: REQUEST_TAG_SYSTEM, code: idempotencyCode },
        ],
      },
    };
    const created = await this.fromMedplum(() =>
      this.transport.conditionalCreateAppointment(
        appointment,
        conditionalTagQuery(REQUEST_TAG_SYSTEM, idempotencyCode),
      ),
    );
    const summary = await this.toAppointmentSummary(input.context, created);
    const hasRequestTag = created.meta?.tag?.some(
      (tag) =>
        tag.system === REQUEST_TAG_SYSTEM && tag.code === idempotencyCode,
    );
    if (
      !hasRequestTag ||
      summary.patient.id !== input.patientId ||
      summary.status !== "booked" ||
      Date.parse(summary.scheduledStart) !== Date.parse(input.scheduledStart) ||
      Date.parse(summary.scheduledEnd) !== Date.parse(input.scheduledEnd) ||
      summary.reasonCode !== input.reasonCode
    ) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_RESPONSE_INVALID",
        "临床数据平台未返回与预约请求一致的记录。",
        false,
      );
    }
    return summary;
  }

  async getAppointment(
    context: RequestContext,
    appointmentId: string,
  ): Promise<AppointmentSummary> {
    return this.toAppointmentSummary(
      context,
      await this.readAppointmentWithScope(context, appointmentId),
    );
  }

  async transitionAppointment(
    input: AppointmentTransitionCommand,
  ): Promise<AppointmentSummary> {
    const current = await this.readAppointmentWithScope(
      input.context,
      input.appointmentId,
    );
    const currentPatientId = appointmentPatientId(current);
    const idempotencyCode = requestCode(
      input.targetStatus === "arrived"
        ? "appointment-arrive"
        : "appointment-cancel",
      input.context,
      [
        input.idempotencyKey,
        input.appointmentId,
        input.targetStatus,
        input.cancellationCode ?? "",
      ].join(":"),
    );
    const isExactReplay =
      current.status === input.targetStatus &&
      current.meta?.tag?.some(
        (tag) =>
          tag.system === REQUEST_TAG_SYSTEM && tag.code === idempotencyCode,
      );
    if (isExactReplay) {
      return this.toAppointmentSummary(input.context, current);
    }
    if (current.status === input.targetStatus) {
      throw new AppError(
        409,
        "APPOINTMENT_IDEMPOTENCY_CONFLICT",
        "该预约已由另一项请求完成相同状态转换。",
        false,
      );
    }
    if (
      !currentPatientId ||
      current.meta?.versionId !== input.expectedVersion
    ) {
      throw new AppError(
        409,
        "APPOINTMENT_VERSION_CONFLICT",
        "预约已被其他用户更新，请刷新后重试。",
        false,
      );
    }
    let updated: IdentifiedAppointment = {
      ...current,
      status: input.targetStatus,
      meta: {
        ...current.meta,
        tag: [
          ...(current.meta?.tag ?? []),
          { system: REQUEST_TAG_SYSTEM, code: idempotencyCode },
        ],
      },
    };
    if (input.targetStatus === "cancelled") {
      if (!input.cancellationCode) {
        throw new AppError(
          400,
          "APPOINTMENT_CANCELLATION_REASON_REQUIRED",
          "取消预约必须提供原因代码。",
          false,
        );
      }
      updated = {
        ...updated,
        cancelationReason: {
          coding: [
            {
              system: APPOINTMENT_CANCELLATION_SYSTEM,
              code: input.cancellationCode,
            },
          ],
        },
      };
    }
    let result: IdentifiedAppointment;
    try {
      result = await this.fromMedplum(() =>
        this.transport.updateAppointment(updated, input.expectedVersion),
      );
    } catch (error) {
      const cause = error instanceof AppError ? error.cause : error;
      const status =
        typeof cause === "object" && cause !== null && "status" in cause
          ? Number((cause as { status?: unknown }).status)
          : undefined;
      if (status === 409 || status === 412) {
        throw new AppError(
          409,
          "APPOINTMENT_VERSION_CONFLICT",
          "预约已被其他用户更新，请刷新后重试。",
          false,
        );
      }
      throw error;
    }
    const summary = await this.toAppointmentSummary(input.context, result);
    if (
      summary.patient.id !== currentPatientId ||
      summary.status !== input.targetStatus ||
      !result.meta?.tag?.some(
        (tag) =>
          tag.system === REQUEST_TAG_SYSTEM && tag.code === idempotencyCode,
      ) ||
      (input.targetStatus === "cancelled" &&
        summary.cancellationCode !== input.cancellationCode)
    ) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_RESPONSE_INVALID",
        "临床数据平台未返回与状态更新一致的预约记录。",
        false,
      );
    }
    return summary;
  }

  private async readTaskWithScope(
    context: RequestContext,
    followUpId: string,
  ): Promise<IdentifiedTask> {
    let task: IdentifiedTask;
    try {
      task = await this.fromMedplum(() => this.transport.readTask(followUpId));
    } catch (error) {
      if (
        isMedplumNotFound(error) ||
        (error instanceof AppError && isMedplumNotFound(error.cause))
      ) {
        throw new AppError(
          404,
          "FOLLOW_UP_NOT_FOUND",
          "未找到当前诊所范围内的随访。",
          false,
        );
      }
      throw error;
    }
    if (task.id !== followUpId) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_RESPONSE_INVALID",
        "临床数据平台返回了与请求不一致的随访记录。",
        false,
      );
    }
    if (
      !hasScope(task, context) ||
      !referenceId(task.for?.reference, "Patient") ||
      !referenceId(task.encounter?.reference, "Encounter")
    ) {
      throw new AppError(
        404,
        "FOLLOW_UP_NOT_FOUND",
        "未找到当前诊所范围内的随访。",
        false,
      );
    }
    return task;
  }

  private async toFollowUpSummary(
    context: RequestContext,
    task: IdentifiedTask,
  ): Promise<FollowUpSummary> {
    const patientId = referenceId(task.for?.reference, "Patient");
    const encounterId = referenceId(task.encounter?.reference, "Encounter");
    const reasonCode = taskConceptCode(task.code, FOLLOW_UP_REASON_SYSTEM);
    const cancellationCode = taskConceptCode(
      task.statusReason,
      FOLLOW_UP_CANCELLATION_SYSTEM,
    );
    const dueAt = task.restriction?.period?.end;
    const version = task.meta?.versionId;
    if (
      !hasScope(task, context) ||
      !patientId ||
      !encounterId ||
      task.intent !== "plan" ||
      !["requested", "completed", "cancelled"].includes(task.status) ||
      !dueAt ||
      !version ||
      !reasonCode ||
      (task.status === "cancelled") !== Boolean(cancellationCode) ||
      !followUpReasonCodes.includes(
        reasonCode as (typeof followUpReasonCodes)[number],
      )
    ) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_RESPONSE_INVALID",
        "临床数据平台返回了不完整或越界的随访记录。",
        false,
      );
    }
    if (
      cancellationCode &&
      !followUpCancellationCodes.includes(
        cancellationCode as (typeof followUpCancellationCodes)[number],
      )
    ) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_RESPONSE_INVALID",
        "临床数据平台返回了未知的随访取消原因。",
        false,
      );
    }
    const patient = await this.readPatientWithScope(context, patientId);
    if (patient.id !== patientId) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_RESPONSE_INVALID",
        "临床数据平台返回了与随访患者引用不一致的记录。",
        false,
      );
    }
    return {
      id: task.id,
      patient: this.toCandidate(patient, []),
      encounterId,
      status: task.status as FollowUpSummary["status"],
      dueAt,
      reasonCode: reasonCode as FollowUpSummary["reasonCode"],
      ...(cancellationCode
        ? {
            cancellationCode:
              cancellationCode as (typeof followUpCancellationCodes)[number],
          }
        : {}),
      version,
    };
  }

  async listFollowUps(
    context: RequestContext,
    query: FollowUpListQuery,
  ): Promise<FollowUpSummary[]> {
    const search = new URLSearchParams({
      _count: "100",
      _sort: "authored-on",
      _tag: `${SCOPE_TAG_SYSTEM}|${scopeCode(context)}`,
      code: `${FOLLOW_UP_REASON_SYSTEM}|`,
    });
    if (query.status) search.set("status", query.status);
    const tasks = await this.fromMedplum(() =>
      this.transport.searchTasks(search),
    );
    const range = clinicDateRange(query.date);
    const tasksInRange = tasks.filter((task) => {
      const dueAt = task.restriction?.period?.end;
      return (
        dueAt !== undefined &&
        Date.parse(dueAt) >= Date.parse(range.start) &&
        Date.parse(dueAt) < Date.parse(range.end)
      );
    });
    const summaries = await Promise.all(
      tasksInRange.map((task) => this.toFollowUpSummary(context, task)),
    );
    return summaries.sort((left, right) =>
      left.dueAt.localeCompare(right.dueAt),
    );
  }

  async createFollowUp(input: FollowUpCreateCommand): Promise<FollowUpSummary> {
    const encounter = await this.readEncounterWithScope(
      input.context,
      input.encounterId,
    );
    if (
      encounter.id !== input.encounterId ||
      encounterPatientId(encounter) !== input.patientId
    ) {
      throw new AppError(
        409,
        "FOLLOW_UP_PATIENT_MISMATCH",
        "随访患者与当前接诊不一致。",
        false,
      );
    }
    await this.readPatientWithScope(input.context, input.patientId);
    const idempotencyCode = requestCode(
      "follow-up-create",
      input.context,
      input.idempotencyKey,
    );
    const task: Task = {
      resourceType: "Task",
      status: "requested",
      intent: "plan",
      code: {
        coding: [{ system: FOLLOW_UP_REASON_SYSTEM, code: input.reasonCode }],
      },
      for: { reference: `Patient/${input.patientId}` },
      encounter: { reference: `Encounter/${input.encounterId}` },
      authoredOn: input.authoredAt,
      restriction: { period: { end: input.dueAt } },
      meta: {
        tag: [
          { system: SCOPE_TAG_SYSTEM, code: scopeCode(input.context) },
          { system: REQUEST_TAG_SYSTEM, code: idempotencyCode },
        ],
      },
    };
    const created = await this.fromMedplum(() =>
      this.transport.conditionalCreateTask(
        task,
        conditionalTagQuery(REQUEST_TAG_SYSTEM, idempotencyCode),
      ),
    );
    const summary = await this.toFollowUpSummary(input.context, created);
    if (
      summary.patient.id !== input.patientId ||
      summary.encounterId !== input.encounterId ||
      summary.status !== "requested" ||
      Date.parse(summary.dueAt) !== Date.parse(input.dueAt) ||
      summary.reasonCode !== input.reasonCode ||
      !created.meta?.tag?.some(
        (tag) =>
          tag.system === REQUEST_TAG_SYSTEM && tag.code === idempotencyCode,
      )
    ) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_RESPONSE_INVALID",
        "临床数据平台未返回与随访请求一致的记录。",
        false,
      );
    }
    return summary;
  }

  async getFollowUp(
    context: RequestContext,
    followUpId: string,
  ): Promise<FollowUpSummary> {
    return this.toFollowUpSummary(
      context,
      await this.readTaskWithScope(context, followUpId),
    );
  }

  async transitionFollowUp(
    input: FollowUpTransitionCommand,
  ): Promise<FollowUpSummary> {
    const current = await this.readTaskWithScope(
      input.context,
      input.followUpId,
    );
    const currentPatientId = referenceId(current.for?.reference, "Patient");
    const currentEncounterId = referenceId(
      current.encounter?.reference,
      "Encounter",
    );
    const idempotencyCode = requestCode(
      input.targetStatus === "completed"
        ? "follow-up-complete"
        : "follow-up-cancel",
      input.context,
      [
        input.idempotencyKey,
        input.followUpId,
        input.targetStatus,
        input.cancellationCode ?? "",
      ].join(":"),
    );
    const isExactReplay =
      current.status === input.targetStatus &&
      current.meta?.tag?.some(
        (tag) =>
          tag.system === REQUEST_TAG_SYSTEM && tag.code === idempotencyCode,
      );
    if (isExactReplay) return this.toFollowUpSummary(input.context, current);
    if (current.status === input.targetStatus) {
      throw new AppError(
        409,
        "FOLLOW_UP_IDEMPOTENCY_CONFLICT",
        "该随访已由另一项请求完成相同状态转换。",
        false,
      );
    }
    if (
      !currentPatientId ||
      !currentEncounterId ||
      current.meta?.versionId !== input.expectedVersion
    ) {
      throw new AppError(
        409,
        "FOLLOW_UP_VERSION_CONFLICT",
        "随访已被其他用户更新，请刷新后重试。",
        false,
      );
    }
    let updated: IdentifiedTask = {
      ...current,
      status: input.targetStatus,
      lastModified: input.occurredAt,
      meta: {
        ...current.meta,
        tag: [
          ...(current.meta?.tag ?? []),
          { system: REQUEST_TAG_SYSTEM, code: idempotencyCode },
        ],
      },
    };
    if (input.targetStatus === "completed") {
      updated = {
        ...updated,
        executionPeriod: {
          ...(current.executionPeriod ?? {}),
          end: input.occurredAt,
        },
      };
    } else {
      if (!input.cancellationCode) {
        throw new AppError(
          400,
          "FOLLOW_UP_CANCELLATION_REASON_REQUIRED",
          "取消随访必须提供原因代码。",
          false,
        );
      }
      updated = {
        ...updated,
        statusReason: {
          coding: [
            {
              system: FOLLOW_UP_CANCELLATION_SYSTEM,
              code: input.cancellationCode,
            },
          ],
        },
      };
    }
    let result: IdentifiedTask;
    try {
      result = await this.fromMedplum(() =>
        this.transport.updateTask(updated, input.expectedVersion),
      );
    } catch (error) {
      const cause = error instanceof AppError ? error.cause : error;
      const status =
        typeof cause === "object" && cause !== null && "status" in cause
          ? Number((cause as { status?: unknown }).status)
          : undefined;
      if (status === 409 || status === 412) {
        throw new AppError(
          409,
          "FOLLOW_UP_VERSION_CONFLICT",
          "随访已被其他用户更新，请刷新后重试。",
          false,
        );
      }
      throw error;
    }
    const summary = await this.toFollowUpSummary(input.context, result);
    if (
      summary.patient.id !== currentPatientId ||
      summary.encounterId !== currentEncounterId ||
      summary.status !== input.targetStatus ||
      !result.meta?.tag?.some(
        (tag) =>
          tag.system === REQUEST_TAG_SYSTEM && tag.code === idempotencyCode,
      ) ||
      (input.targetStatus === "cancelled" &&
        summary.cancellationCode !== input.cancellationCode)
    ) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_RESPONSE_INVALID",
        "临床数据平台未返回与状态更新一致的随访记录。",
        false,
      );
    }
    return summary;
  }

  async getEncounter(
    context: RequestContext,
    encounterId: string,
  ): Promise<EncounterSummary> {
    const encounter = await this.readEncounterWithScope(context, encounterId);
    return toEncounterSummary(encounter);
  }

  async getEncounterLifecycle(
    context: RequestContext,
    encounterId: string,
  ): Promise<EncounterLifecycle> {
    return toEncounterLifecycle(
      await this.readEncounterWithScope(context, encounterId),
    );
  }

  async completeEncounter(
    input: CompleteEncounterInput,
  ): Promise<CompletedEncounter> {
    const encounter = await this.readEncounterWithScope(
      input.context,
      input.encounterId,
    );
    const lifecycle = toEncounterLifecycle(encounter);
    if (
      lifecycle.patientId !== input.patientId ||
      lifecycle.status !== "in-progress"
    ) {
      throw new AppError(
        409,
        "ENCOUNTER_NOT_ACTIVE",
        "当前 Encounter 已不处于进行中状态，未重复完成。",
        false,
      );
    }
    if (!this.transport.updateEncounter) {
      throw new AppError(
        503,
        "CLINICAL_PLATFORM_WRITE_UNCONFIGURED",
        "临床数据平台未配置 Encounter 条件更新能力。",
        false,
      );
    }
    const tags = [
      ...(encounter.meta?.tag ?? []).filter(
        (tag) =>
          !(
            tag.system === REQUEST_TAG_SYSTEM &&
            tag.code === input.idempotencyReference
          ),
      ),
      { system: REQUEST_TAG_SYSTEM, code: input.idempotencyReference },
    ];
    let updated: IdentifiedEncounter;
    try {
      updated = await this.fromMedplum(() =>
        this.transport.updateEncounter!(
          {
            ...encounter,
            status: "finished",
            period: {
              ...(encounter.period ?? {}),
              start: encounter.period?.start ?? lifecycle.startedAt,
              end: input.completedAt,
            },
            meta: { ...(encounter.meta ?? {}), tag: tags },
          },
          lifecycle.version,
        ),
      );
    } catch (error) {
      if (
        isMedplumVersionConflict(error) ||
        (error instanceof AppError && isMedplumVersionConflict(error.cause))
      ) {
        throw new AppError(
          409,
          "ENCOUNTER_VERSION_CONFLICT",
          "接诊状态已被其他操作更新，请刷新后重新核验。",
          false,
          { cause: error },
        );
      }
      throw error;
    }
    if (
      updated.id !== input.encounterId ||
      !hasScope(updated, input.context) ||
      encounterPatientId(updated) !== input.patientId ||
      !updated.meta?.tag?.some(
        (tag) =>
          tag.system === REQUEST_TAG_SYSTEM &&
          tag.code === input.idempotencyReference,
      )
    ) {
      invalidClinicalResponse();
    }
    return toCompletedEncounter(updated);
  }

  async findCompletedEncounterByIdempotencyReference(
    context: RequestContext,
    patientId: string,
    idempotencyReference: string,
  ): Promise<CompletedEncounter | undefined> {
    const matches = await this.fromMedplum(() =>
      this.transport.searchEncounters({
        subject: `Patient/${patientId}`,
        _tag: `${REQUEST_TAG_SYSTEM}|${idempotencyReference}`,
        _count: 2,
      }),
    );
    const scoped = matches.filter(
      (item) =>
        hasScope(item, context) &&
        encounterPatientId(item) === patientId &&
        item.meta?.tag?.some(
          (tag) =>
            tag.system === REQUEST_TAG_SYSTEM &&
            tag.code === idempotencyReference,
        ),
    );
    if (scoped.length > 1) {
      throw new AppError(
        502,
        "CLINICAL_PLATFORM_INVALID_RESPONSE",
        "临床数据平台返回了重复的接诊完成结果。",
        false,
      );
    }
    return scoped[0] ? toCompletedEncounter(scoped[0]) : undefined;
  }

  async getDoctorWorkspace(
    context: RequestContext,
    encounterId: string,
  ): Promise<DoctorWorkspace> {
    const encounter = await this.readEncounterWithScope(context, encounterId);
    const patientId = encounterPatientId(encounter)!;
    const currentEncounter = toEncounterSummary(encounter);
    const patient = await this.readPatientWithScope(context, patientId);

    const encounters = await this.fromMedplum(() =>
      this.transport.searchEncounters({
        subject: `Patient/${patient.id}`,
        _tag: `${SCOPE_TAG_SYSTEM}|${scopeCode(context)}`,
        _sort: "-date",
        _count: 50,
      }),
    );
    const history = encounters
      .filter(
        (item) =>
          item.id !== currentEncounter.id &&
          hasScope(item, context) &&
          encounterPatientId(item) === patient.id,
      )
      .map(toEncounterHistoryItem)
      .sort((left, right) => historyTimestamp(right) - historyTimestamp(left));

    return {
      patient: toPatientSafetyProfile(patient, this.patientNumberSystem),
      currentEncounter,
      clinicId: context.clinicId,
      history,
    };
  }

  async syncFormalNote(
    input: FormalNoteSyncInput,
  ): Promise<FormalNoteSyncResult> {
    return this.fromMedplum(async () => {
      const scope = scopeCode(input.context);
      const textParts: string[] = [];
      if (input.note.subjective) {
        textParts.push(`[主诉与现病史]\n${input.note.subjective}`);
      }
      if (input.note.objective) {
        textParts.push(`[客观检查]\n${input.note.objective}`);
      }
      if (input.note.assessment) {
        textParts.push(`[临床评估]\n${input.note.assessment}`);
      }
      if (input.note.plan) {
        textParts.push(`[处置计划]\n${input.note.plan}`);
      }
      const plainText = textParts.join("\n\n");
      const base64Data = Buffer.from(plainText, "utf8").toString("base64");

      const existingDocs = await this.transport.searchDocumentReferences({
        encounter: `Encounter/${input.encounterId}`,
        subject: `Patient/${input.patientId}`,
        _tag: `${SCOPE_TAG_SYSTEM}|${scope}`,
        _count: 1,
      });

      const existing = existingDocs[0];
      if (
        existing?.meta?.tag?.some(
          (tag) =>
            tag.system === REQUEST_TAG_SYSTEM &&
            tag.code === input.idempotencyReference,
        )
      ) {
        return {
          documentReferenceId: existing.id,
          status: existing.status as "current" | "entered-in-error",
          docStatus: (existing.docStatus ?? "final") as
            "final" | "amended" | "entered-in-error",
        };
      }
      const isVoid = input.action === "ENTERED_IN_ERROR";
      const isAmend = input.action === "AMEND";

      if (!existing) {
        const created = await this.transport.createDocumentReference({
          resourceType: "DocumentReference",
          status: isVoid ? "entered-in-error" : "current",
          docStatus: isVoid ? "entered-in-error" : "final",
          type: {
            coding: [
              {
                system: LOINC_SYSTEM,
                code: "11488-4",
                display: "Consultation note",
              },
            ],
          },
          category: [
            {
              coding: [
                {
                  system:
                    "http://hl7.org/fhir/us/core/CodeSystem/us-core-documentreference-category",
                  code: "clinical-note",
                  display: "Clinical Note",
                },
              ],
            },
          ],
          subject: { reference: `Patient/${input.patientId}` },
          context: {
            encounter: [{ reference: `Encounter/${input.encounterId}` }],
          },
          date: new Date().toISOString(),
          description: `SOAP Consultation Note (Revision ${input.revisionNo})`,
          content: [
            {
              attachment: {
                contentType: "text/plain",
                data: base64Data,
                title: `SOAP Note rev ${input.revisionNo}`,
              },
            },
          ],
          meta: {
            tag: [
              { system: SCOPE_TAG_SYSTEM, code: scope },
              { system: REQUEST_TAG_SYSTEM, code: input.idempotencyReference },
            ],
          },
        });
        return {
          documentReferenceId: created.id,
          status: created.status as "current" | "entered-in-error",
          docStatus: (created.docStatus ?? "final") as
            "final" | "amended" | "entered-in-error",
        };
      }

      const updated = await this.transport.updateDocumentReference({
        ...existing,
        status: isVoid ? "entered-in-error" : "current",
        docStatus: isVoid ? "entered-in-error" : isAmend ? "amended" : "final",
        description: `SOAP Consultation Note (Revision ${input.revisionNo})`,
        content: [
          {
            attachment: {
              contentType: "text/plain",
              data: base64Data,
              title: `SOAP Note rev ${input.revisionNo}`,
            },
          },
        ],
        meta: {
          ...existing.meta,
          tag: [
            ...(existing.meta?.tag ?? []),
            { system: REQUEST_TAG_SYSTEM, code: input.idempotencyReference },
          ],
        },
      });

      return {
        documentReferenceId: updated.id,
        status: updated.status as "current" | "entered-in-error",
        docStatus: (updated.docStatus ?? "amended") as
          "final" | "amended" | "entered-in-error",
      };
    });
  }

  async syncFormalMedicationRequest(
    input: FormalMedicationRequestSyncInput,
  ): Promise<FormalMedicationRequestSyncResult> {
    return this.fromMedplum(async () => {
      const scope = scopeCode(input.context);
      const requested = input.lines.map((line, index): MedicationRequest => ({
        resourceType: "MedicationRequest",
        status: "active",
        intent: "order",
        subject: { reference: `Patient/${input.patientId}` },
        encounter: { reference: `Encounter/${input.encounterId}` },
        requester: { reference: `Practitioner/${input.authorId}` },
        authoredOn: new Date().toISOString(),
        medicationCodeableConcept: {
          coding: [{ code: line.drugCode, display: line.drugDisplayName }],
          text: line.drugDisplayName,
        },
        dosageInstruction: [
          {
            text: [
              `${line.doseAmount}${line.doseUnitLabel ?? line.doseUnit}`,
              line.routeLabel ?? line.route,
              line.frequencyLabel ?? line.frequency,
              `共 ${line.durationDays} 天`,
              line.totalQuantity
                ? `总量 ${line.totalQuantity}${line.dispensingUnitLabel ?? ""}`.trim()
                : undefined,
            ]
              .filter(Boolean)
              .join(" "),
            route: { text: line.routeLabel ?? line.route },
            timing: { code: { text: line.frequencyLabel ?? line.frequency } },
          },
        ],
        identifier: [
          {
            system: REQUEST_TAG_SYSTEM,
            value: `${input.idempotencyReference}:${index}`,
          },
        ],
        ...(line.totalQuantity
          ? {
              dispenseRequest: {
                quantity: {
                  value: Number.parseInt(line.totalQuantity, 10),
                  unit: line.dispensingUnitLabel ?? line.dispensingUnit,
                },
              },
            }
          : {}),
        meta: {
          tag: [
            { system: SCOPE_TAG_SYSTEM, code: scope },
            {
              system: REQUEST_TAG_SYSTEM,
              code: input.idempotencyReference,
            },
          ],
        },
      }));
      const query = {
        encounter: `Encounter/${input.encounterId}`,
        subject: `Patient/${input.patientId}`,
        _tag: `${SCOPE_TAG_SYSTEM}|${scope}`,
        _count: 50,
      };
      const operationItems = (items: IdentifiedMedicationRequest[]) => {
        if (items.length >= 50) {
          throw new AppError(
            502,
            "CLINICAL_RECORD_PAGE_OVERFLOW",
            "正式处方读回可能被截断，不能确认完整签署。",
            true,
          );
        }
        return items.filter((item) =>
          item.meta?.tag?.some(
            (tag) =>
              tag.system === REQUEST_TAG_SYSTEM &&
              tag.code === input.idempotencyReference,
          ),
        );
      };
      const matches = (
        item: IdentifiedMedicationRequest,
        expected: MedicationRequest,
        index: number,
      ) =>
        item.status === expected.status &&
        item.intent === expected.intent &&
        item.subject?.reference === expected.subject?.reference &&
        item.encounter?.reference === expected.encounter?.reference &&
        item.requester?.reference === expected.requester?.reference &&
        item.medicationCodeableConcept?.coding?.[0]?.code ===
          expected.medicationCodeableConcept?.coding?.[0]?.code &&
        item.medicationCodeableConcept?.coding?.[0]?.display ===
          expected.medicationCodeableConcept?.coding?.[0]?.display &&
        item.medicationCodeableConcept?.text ===
          expected.medicationCodeableConcept?.text &&
        item.dosageInstruction?.[0]?.text ===
          expected.dosageInstruction?.[0]?.text &&
        item.dosageInstruction?.[0]?.route?.text ===
          expected.dosageInstruction?.[0]?.route?.text &&
        item.dosageInstruction?.[0]?.timing?.code?.text ===
          expected.dosageInstruction?.[0]?.timing?.code?.text &&
        item.identifier?.some(
          (identifier) =>
            identifier.system === REQUEST_TAG_SYSTEM &&
            identifier.value === `${input.idempotencyReference}:${index}`,
        ) === true &&
        item.meta?.tag?.some(
          (tag) => tag.system === SCOPE_TAG_SYSTEM && tag.code === scope,
        ) === true;
      const check = (
        items: IdentifiedMedicationRequest[],
        complete: boolean,
      ) => {
        const byIndex = new Map<number, IdentifiedMedicationRequest>();
        for (const item of operationItems(items)) {
          const identifier = item.identifier?.find(
            (candidate) => candidate.system === REQUEST_TAG_SYSTEM,
          )?.value;
          const index = requested.findIndex(
            (_, candidate) =>
              identifier === `${input.idempotencyReference}:${candidate}`,
          );
          if (
            index < 0 ||
            byIndex.has(index) ||
            !matches(item, requested[index]!, index)
          ) {
            throw new AppError(
              409,
              "IDEMPOTENCY_KEY_REUSED",
              "原幂等键的正式药嘱与当前签署内容不一致。",
              false,
            );
          }
          byIndex.set(index, item);
        }
        if (complete && byIndex.size !== requested.length) {
          throw new AppError(
            502,
            "CLINICAL_FORMAL_PRESCRIPTION_INCOMPLETE",
            "正式药嘱读回不完整，处方未签署。",
            true,
          );
        }
        return byIndex;
      };

      const existing = check(
        await this.transport.searchMedicationRequests(query),
        false,
      );
      for (const [index, request] of requested.entries()) {
        if (existing.has(index)) continue;
        const identifier = `${input.idempotencyReference}:${index}`;
        const created = await this.transport.conditionalCreateMedicationRequest(
          request,
          new URLSearchParams({
            identifier: `${REQUEST_TAG_SYSTEM}|${identifier}`,
            _tag: `${SCOPE_TAG_SYSTEM}|${scope}`,
          }).toString(),
        );
        if (!matches(created, request, index)) {
          throw new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "条件创建返回的正式药嘱与当前签署内容不一致。",
            false,
          );
        }
      }
      const complete = check(
        await this.transport.searchMedicationRequests(query),
        true,
      );
      return {
        medicationRequestIds: requested.map(
          (_, index) => complete.get(index)!.id,
        ),
      };
    });
  }

  syncMedicationDispense = async (
    input: MedicationDispenseSyncInput,
  ): Promise<MedicationDispenseSyncResult> => {
    return this.fromMedplum(async () => {
      const scope = scopeCode(input.context);
      const searchFn = this.transport.searchMedicationDispenses?.bind(
        this.transport,
      );
      const createFn = this.transport.createMedicationDispense?.bind(
        this.transport,
      );
      if (!searchFn || !createFn) {
        throw new AppError(
          503,
          "CLINICAL_PLATFORM_UNAVAILABLE",
          "临床数据平台尚未就绪。",
          true,
        );
      }
      const existing = await searchFn({
        subject: `Patient/${input.patientId}`,
        _tag: `${SCOPE_TAG_SYSTEM}|${scope}`,
        _count: 50,
      });
      const tagged = existing.filter((item) =>
        item.meta?.tag?.some(
          (tag) =>
            tag.system === REQUEST_TAG_SYSTEM &&
            tag.code === input.idempotencyReference,
        ),
      );
      if (
        tagged.length > 1 ||
        tagged.some(
          (item) =>
            item.subject?.reference !== `Patient/${input.patientId}` ||
            item.context?.reference !== `Encounter/${input.encounterId}`,
        )
      ) {
        throw new AppError(
          409,
          "MEDICATION_DISPENSE_IDEMPOTENCY_CONFLICT",
          "临床发药原操作键对应不同就诊或多条记录，必须人工对账。",
          false,
        );
      }
      if (tagged[0]) {
        return { medicationDispenseId: tagged[0].id };
      }

      const firstLine = input.lines?.[0];
      const created = await createFn({
        resourceType: "MedicationDispense",
        status: input.operation === "DEDUCT" ? "completed" : "stopped",
        medicationCodeableConcept: firstLine
          ? {
              coding: [
                {
                  code: firstLine.drugCode,
                  display: firstLine.drugDisplayName,
                },
              ],
              text: firstLine.drugDisplayName,
            }
          : {
              coding: [{ code: "CLINIC-DRUG", display: "处方发药" }],
              text: "处方发药",
            },
        subject: { reference: `Patient/${input.patientId}` },
        context: { reference: `Encounter/${input.encounterId}` },
        performer: [{ actor: { reference: `Practitioner/${input.authorId}` } }],
        authorizingPrescription: input.medicationRequestIds.map((id) => ({
          reference: `MedicationRequest/${id}`,
        })),
        whenHandedOver: new Date().toISOString(),
        identifier: [
          {
            system: REQUEST_TAG_SYSTEM,
            value: input.idempotencyReference,
          },
          ...(input.erpDocumentId
            ? [
                {
                  system: "https://ai-clinic.local/erp/stock-entry",
                  value: input.erpDocumentId,
                },
              ]
            : []),
        ],
        meta: {
          tag: [
            { system: SCOPE_TAG_SYSTEM, code: scope },
            {
              system: REQUEST_TAG_SYSTEM,
              code: input.idempotencyReference,
            },
          ],
        },
      });
      return { medicationDispenseId: created.id };
    });
  };

  queryMedicationDispense = async (
    input: MedicationDispenseQueryInput,
  ): Promise<MedicationDispenseSyncResult | undefined> => {
    return this.fromMedplum(async () => {
      const scope = scopeCode(input.context);
      const searchFn = this.transport.searchMedicationDispenses?.bind(
        this.transport,
      );
      if (!searchFn) {
        throw new AppError(
          503,
          "CLINICAL_PLATFORM_UNAVAILABLE",
          "临床数据平台尚未就绪。",
          true,
        );
      }
      const existing = await searchFn({
        subject: `Patient/${input.patientId}`,
        _tag: `${SCOPE_TAG_SYSTEM}|${scope}`,
        _count: 50,
      });
      const found = existing.filter(
        (item) =>
          item.subject?.reference === `Patient/${input.patientId}` &&
          item.context?.reference === `Encounter/${input.encounterId}` &&
          item.meta?.tag?.some(
            (tag) =>
              tag.system === REQUEST_TAG_SYSTEM &&
              tag.code === input.idempotencyReference,
          ),
      );
      if (found.length > 1) {
        throw new AppError(
          409,
          "MEDICATION_DISPENSE_IDEMPOTENCY_CONFLICT",
          "临床发药原操作键对应多条记录，必须人工对账。",
          false,
        );
      }
      return found[0] ? { medicationDispenseId: found[0].id } : undefined;
    });
  };

  async assertPatientScope(
    context: RequestContext,
    patientId: string,
  ): Promise<void> {
    await this.readPatientWithScope(context, patientId);
  }

  async assertEncounterScope(
    context: RequestContext,
    encounterId: string,
  ): Promise<{ patientId: string }> {
    const encounter = await this.readEncounterWithScope(context, encounterId);
    const patientId = encounterPatientId(encounter);
    if (!patientId || encounter.status !== "in-progress") {
      throw new AppError(
        404,
        "CLINICAL_RESOURCE_NOT_FOUND",
        "未找到当前诊所范围内的活动接诊记录。",
        false,
      );
    }
    await this.readPatientWithScope(context, patientId);
    return { patientId };
  }

  async assertCareRelationship(
    context: RequestContext,
    careEncounterId: string,
    patientId: string,
  ): Promise<void> {
    const scope = await this.assertEncounterScope(context, careEncounterId);
    if (scope.patientId !== patientId) {
      throw new AppError(
        404,
        "CLINICAL_RESOURCE_NOT_FOUND",
        "未找到当前诊所范围内的活动接诊记录。",
        false,
      );
    }
  }

  async listVitalSigns(
    context: RequestContext,
    patientId: string,
  ): Promise<VitalSignDto[]> {
    const observations = await this.fromMedplum(() =>
      this.transport.searchObservations({
        patient: `Patient/${patientId}`,
        category: `${OBSERVATION_CATEGORY_SYSTEM}|vital-signs`,
        _tag: `${SCOPE_TAG_SYSTEM}|${scopeCode(context)}`,
        _sort: "-date",
        _count: 100,
      }),
    );
    return observations
      .filter(
        (item) =>
          hasScope(item, context) &&
          referenceId(item.subject?.reference, "Patient") === patientId,
      )
      .map(toVitalSignDto);
  }

  async readVitalSign(
    context: RequestContext,
    patientId: string,
    resourceId: string,
  ): Promise<VitalSignDto> {
    const observation = await this.readObservationWithScope(
      context,
      patientId,
      resourceId,
    );
    return toVitalSignDto(observation);
  }

  private async readObservationWithScope(
    context: RequestContext,
    patientId: string,
    resourceId: string,
  ): Promise<IdentifiedObservation> {
    let observation: IdentifiedObservation;
    try {
      observation = await this.fromMedplum(() =>
        this.transport.readObservation(resourceId),
      );
    } catch (error) {
      if (
        isMedplumNotFound(error) ||
        (error instanceof AppError && isMedplumNotFound(error.cause))
      ) {
        throw new AppError(
          404,
          "CLINICAL_RESOURCE_NOT_FOUND",
          "未找到当前诊所范围内的生命体征记录。",
          false,
        );
      }
      throw error;
    }
    if (
      !hasScope(observation, context) ||
      referenceId(observation.subject?.reference, "Patient") !== patientId
    ) {
      throw new AppError(
        404,
        "CLINICAL_RESOURCE_NOT_FOUND",
        "未找到当前诊所范围内的生命体征记录。",
        false,
      );
    }
    return observation;
  }

  async createVitalSign(input: {
    context: RequestContext;
    patientId: string;
    encounterId: string;
    actor: ClinicalActor;
    vitalSign: VitalSignInput;
    idempotencyReference: string;
  }): Promise<VitalSignDto> {
    assertEffectiveTimeAllowed(input.vitalSign.effectiveDateTime, new Date());
    const base: Observation = {
      resourceType: "Observation",
      status: "final",
      meta: { tag: requestTag(input.context, input.idempotencyReference) },
      category: [
        {
          coding: [
            {
              system: OBSERVATION_CATEGORY_SYSTEM,
              code: "vital-signs",
              display: "Vital Signs",
            },
          ],
        },
      ],
      code: { coding: [{ system: LOINC_SYSTEM, code: input.vitalSign.code }] },
      subject: { reference: `Patient/${input.patientId}` },
      encounter: { reference: `Encounter/${input.encounterId}` },
      effectiveDateTime: input.vitalSign.effectiveDateTime,
      performer: [{ reference: input.actor.practitionerRoleReference }],
    };
    const observation: Observation =
      input.vitalSign.code === "85354-9"
        ? {
            ...base,
            component: input.vitalSign.components.map((component) => ({
              code: {
                coding: [{ system: LOINC_SYSTEM, code: component.code }],
              },
              valueQuantity: {
                value: component.value,
                system: UCUM_SYSTEM,
                code: component.unit,
                unit: component.unit,
              },
            })),
          }
        : {
            ...base,
            valueQuantity: {
              value: input.vitalSign.value,
              system: UCUM_SYSTEM,
              code: input.vitalSign.unit,
              unit: input.vitalSign.unit,
            },
          };
    const created = await this.fromMedplum(() =>
      this.transport.conditionalCreateObservation(
        observation,
        conditionalTagQuery(REQUEST_TAG_SYSTEM, input.idempotencyReference),
      ),
    );
    if (
      !hasScope(created, input.context) ||
      referenceId(created.subject?.reference, "Patient") !== input.patientId ||
      referenceId(created.encounter?.reference, "Encounter") !==
        input.encounterId
    ) {
      return invalidClinicalResponse();
    }
    return toVitalSignDto(created);
  }

  async correctVitalSign(input: {
    context: RequestContext;
    patientId: string;
    observationId: string;
    careEncounterId: string;
    actor: ClinicalActor;
    correction: VitalSignCorrectionInput;
    idempotencyReference: string;
    expectedVersion: string;
  }): Promise<VitalSignDto> {
    await this.assertCareRelationship(
      input.context,
      input.careEncounterId,
      input.patientId,
    );
    const current = await this.readObservationWithScope(
      input.context,
      input.patientId,
      input.observationId,
    );
    if (current.status === "entered-in-error") {
      throw new AppError(
        409,
        "CLINICAL_STATE_CONFLICT",
        "该生命体征记录已作废，不能再次更正。",
        false,
      );
    }
    if (
      referenceId(current.encounter?.reference, "Encounter") !==
      input.careEncounterId
    ) {
      throw new AppError(
        404,
        "CLINICAL_RESOURCE_NOT_FOUND",
        "未找到当前诊所范围内的生命体征记录。",
        false,
      );
    }
    if (resourceVersion(current) !== input.expectedVersion) {
      throw new AppError(
        409,
        "CLINICAL_VERSION_CONFLICT",
        "生命体征记录已被更新，请刷新后再处理。",
        false,
      );
    }

    const reasonNoteText = input.correction.reasonText
      ? `${input.correction.reasonCode}: ${input.correction.reasonText}`
      : input.correction.reasonCode;

    const baseUpdated: IdentifiedObservation = {
      ...current,
      meta: {
        ...current.meta,
        tag: [
          ...(current.meta?.tag ?? []),
          {
            system: REQUEST_TAG_SYSTEM,
            code: input.idempotencyReference,
          },
        ],
      },
      note: [...(current.note ?? []), { text: reasonNoteText }],
    };

    let updated: IdentifiedObservation;
    if (input.correction.action === "ENTERED_IN_ERROR") {
      updated = {
        ...baseUpdated,
        status: "entered-in-error",
      };
    } else {
      const replacement = input.correction.replacement;
      assertEffectiveTimeAllowed(replacement.effectiveDateTime, new Date());
      if (replacement.code === "85354-9") {
        const { valueQuantity: _valueQuantity, ...withoutValueQuantity } =
          baseUpdated;
        void _valueQuantity;
        updated = {
          ...withoutValueQuantity,
          status: "amended",
          code: { coding: [{ system: LOINC_SYSTEM, code: "85354-9" }] },
          effectiveDateTime: replacement.effectiveDateTime,
          component: replacement.components.map((component) => ({
            code: {
              coding: [{ system: LOINC_SYSTEM, code: component.code }],
            },
            valueQuantity: {
              value: component.value,
              system: UCUM_SYSTEM,
              code: component.unit,
              unit: component.unit,
            },
          })),
        };
      } else {
        const { component: _component, ...withoutComponent } = baseUpdated;
        void _component;
        updated = {
          ...withoutComponent,
          status: "amended",
          code: { coding: [{ system: LOINC_SYSTEM, code: replacement.code }] },
          effectiveDateTime: replacement.effectiveDateTime,
          valueQuantity: {
            value: replacement.value,
            system: UCUM_SYSTEM,
            code: replacement.unit,
            unit: replacement.unit,
          },
        };
      }
    }

    try {
      const result = await this.fromMedplum(() =>
        this.transport.updateObservation(updated, input.expectedVersion),
      );
      if (
        !hasScope(result, input.context) ||
        referenceId(result.subject?.reference, "Patient") !== input.patientId ||
        referenceId(result.encounter?.reference, "Encounter") !==
          input.careEncounterId
      ) {
        return invalidClinicalResponse();
      }
      return toVitalSignDto(result);
    } catch (error) {
      if (
        isMedplumVersionConflict(error) ||
        (error instanceof AppError && isMedplumVersionConflict(error.cause))
      ) {
        throw new AppError(
          409,
          "CLINICAL_VERSION_CONFLICT",
          "生命体征记录已被更新，请刷新后再处理。",
          false,
        );
      }
      throw error;
    }
  }

  async listAllergies(
    context: RequestContext,
    patientId: string,
  ): Promise<AllergyDto[]> {
    const allergies = await this.fromMedplum(() =>
      this.transport.searchAllergies({
        patient: `Patient/${patientId}`,
        _tag: `${SCOPE_TAG_SYSTEM}|${scopeCode(context)}`,
        _sort: "-_lastUpdated",
        _count: 100,
      }),
    );
    return allergies
      .filter(
        (item) =>
          hasScope(item, context) &&
          referenceId(item.patient?.reference, "Patient") === patientId,
      )
      .map(toAllergyDto);
  }

  async listConditions(
    context: RequestContext,
    patientId: string,
  ): Promise<ConditionDto[]> {
    const conditions = await this.fromMedplum(() =>
      this.transport.searchConditions({
        patient: `Patient/${patientId}`,
        _tag: `${SCOPE_TAG_SYSTEM}|${scopeCode(context)}`,
        _sort: "-_lastUpdated",
        _count: 100,
      }),
    );
    return conditions
      .filter(
        (item) =>
          hasScope(item, context) &&
          referenceId(item.subject?.reference, "Patient") === patientId,
      )
      .map(toConditionDto);
  }

  async listMedicationRequests(
    context: RequestContext,
    patientId: string,
  ): Promise<MedicationRequestDto[]> {
    const requests = await this.fromMedplum(() =>
      this.transport.searchMedicationRequests({
        subject: `Patient/${patientId}`,
        status: "active",
        _tag: `${SCOPE_TAG_SYSTEM}|${scopeCode(context)}`,
        _sort: "-_lastUpdated",
        _count: 100,
      }),
    );
    if (requests.length >= 100) {
      throw new AppError(
        502,
        "CLINICAL_RECORD_PAGE_OVERFLOW",
        "活动在用药记录达到单页查询上限，无法确保完整性，已触发安全中断。",
        false,
      );
    }
    return requests
      .filter(
        (item) =>
          hasScope(item, context) &&
          referenceId(item.subject?.reference, "Patient") === patientId,
      )
      .map(toMedicationRequestDto);
  }

  async listSafetyObservations(
    context: RequestContext,
    patientId: string,
  ): Promise<SafetyObservationDto[]> {
    const observations = await this.fromMedplum(() =>
      this.transport.searchObservations({
        patient: `Patient/${patientId}`,
        _tag: `${SCOPE_TAG_SYSTEM}|${scopeCode(context)}`,
        _sort: "-date",
        _count: 100,
      }),
    );
    if (observations.length >= 100) {
      throw new AppError(
        502,
        "CLINICAL_RECORD_PAGE_OVERFLOW",
        "安全相关 Observation 达到单页查询上限，无法确保完整性，已触发安全中断。",
        false,
      );
    }
    return observations
      .filter(
        (item) =>
          hasScope(item, context) &&
          referenceId(item.subject?.reference, "Patient") === patientId &&
          !hasVitalSignsCategory(item),
      )
      .map(toSafetyObservationDto);
  }

  async createCondition(input: {
    context: RequestContext;
    patientId: string;
    actor: ClinicalActor;
    condition: ConditionRecordInput;
    idempotencyReference: string;
  }): Promise<ConditionDto> {
    const condition: Condition = {
      resourceType: "Condition",
      ...(input.condition.catalogSelection
        ? {
            extension: [
              {
                url: CONDITION_CATALOG_SELECTION_EXTENSION,
                valueString: canonicalJson(input.condition.catalogSelection),
              },
            ],
          }
        : {}),
      meta: { tag: requestTag(input.context, input.idempotencyReference) },
      clinicalStatus: {
        coding: [
          {
            system: CONDITION_CLINICAL_STATUS_SYSTEM,
            code: input.condition.clinicalStatus ?? "active",
          },
        ],
      },
      verificationStatus: {
        coding: [
          {
            system: CONDITION_VERIFICATION_STATUS_SYSTEM,
            code: input.condition.verificationStatus ?? "confirmed",
          },
        ],
      },
      category: [
        {
          coding: [
            {
              system:
                "http://terminology.hl7.org/CodeSystem/condition-category",
              code: "encounter-diagnosis",
              display: "Encounter Diagnosis",
            },
          ],
        },
      ],
      code: {
        coding: input.condition.code.map((item) => ({
          system: item.system,
          code: item.code,
          ...(input.condition.catalogSelection
            ? { version: input.condition.catalogSelection.datasetVersion }
            : {}),
          ...(item.display ? { display: item.display } : {}),
        })),
      },
      subject: { reference: `Patient/${input.patientId}` },
      encounter: { reference: `Encounter/${input.condition.encounterId}` },
      asserter: { reference: input.actor.practitionerRoleReference },
      recordedDate: new Date().toISOString(),
      ...(input.condition.note
        ? { note: [{ text: input.condition.note }] }
        : {}),
    };
    const created = await this.fromMedplum(() =>
      this.transport.conditionalCreateCondition(
        condition,
        `_tag=${encodeURIComponent(
          `${REQUEST_TAG_SYSTEM}|${input.idempotencyReference}`,
        )}`,
      ),
    );
    const returnedCoding = created.code?.coding;
    if (
      !hasScope(created, input.context) ||
      referenceId(created.subject?.reference, "Patient") !== input.patientId ||
      referenceId(created.encounter?.reference, "Encounter") !==
        input.condition.encounterId ||
      created.asserter?.reference !== input.actor.practitionerRoleReference ||
      !created.meta?.tag?.some(
        (tag) =>
          tag.system === REQUEST_TAG_SYSTEM &&
          tag.code === input.idempotencyReference,
      ) ||
      codingCode(
        created.clinicalStatus?.coding,
        CONDITION_CLINICAL_STATUS_SYSTEM,
      ) !== "active" ||
      codingCode(
        created.verificationStatus?.coding,
        CONDITION_VERIFICATION_STATUS_SYSTEM,
      ) !== "confirmed" ||
      (input.condition.catalogSelection &&
        (hashCanonicalJson(toConditionDto(created).catalogSelection ?? null) !==
          hashCanonicalJson(input.condition.catalogSelection) ||
          returnedCoding?.some(
            (c) =>
              c.version !== input.condition.catalogSelection?.datasetVersion ||
              c.display !== input.condition.code[0]?.display,
          ))) ||
      returnedCoding?.length !== input.condition.code.length ||
      !input.condition.code.every((requested) =>
        returnedCoding?.some(
          (returned) =>
            returned.system === requested.system &&
            returned.code === requested.code,
        ),
      )
    ) {
      return invalidClinicalResponse();
    }
    return toConditionDto(created);
  }

  async readAllergy(
    context: RequestContext,
    patientId: string,
    resourceId: string,
  ): Promise<AllergyDto> {
    const allergy = await this.readAllergyWithScope(
      context,
      patientId,
      resourceId,
    );
    return toAllergyDto(allergy);
  }

  async createAllergy(input: {
    context: RequestContext;
    patientId: string;
    actor: ClinicalActor;
    allergy: AllergyRecordInput;
    idempotencyReference: string;
  }): Promise<AllergyDto> {
    const allergy: AllergyIntolerance = {
      resourceType: "AllergyIntolerance",
      meta: { tag: requestTag(input.context, input.idempotencyReference) },
      clinicalStatus: {
        coding: [{ system: ALLERGY_CLINICAL_STATUS_SYSTEM, code: "active" }],
      },
      verificationStatus: {
        coding: [
          { system: ALLERGY_VERIFICATION_STATUS_SYSTEM, code: "unconfirmed" },
        ],
      },
      patient: { reference: `Patient/${input.patientId}` },
      recordedDate: new Date().toISOString(),
      recorder: { reference: input.actor.practitionerRoleReference },
      code: {
        coding: input.allergy.coding.map((item) => ({
          system: item.system,
          code: item.code,
          ...(item.display ? { display: item.display } : {}),
        })),
      },
      ...(input.allergy.type ? { type: input.allergy.type } : {}),
      ...(input.allergy.category ? { category: [input.allergy.category] } : {}),
      ...(input.allergy.criticality
        ? { criticality: input.allergy.criticality }
        : {}),
      ...(input.allergy.reactions
        ? {
            reaction: input.allergy.reactions.map((reaction) => ({
              manifestation: reaction.manifestation.map((item) => ({
                coding: [
                  {
                    system: item.system,
                    code: item.code,
                    ...(item.display ? { display: item.display } : {}),
                  },
                ],
              })),
              ...(reaction.description
                ? { description: reaction.description }
                : {}),
            })),
          }
        : {}),
    };
    const created = await this.fromMedplum(() =>
      this.transport.conditionalCreateAllergy(
        allergy,
        conditionalTagQuery(REQUEST_TAG_SYSTEM, input.idempotencyReference),
      ),
    );
    if (
      !hasScope(created, input.context) ||
      referenceId(created.patient?.reference, "Patient") !== input.patientId
    ) {
      return invalidClinicalResponse();
    }
    return toAllergyDto(created);
  }

  async verifyAllergy(input: {
    context: RequestContext;
    patientId: string;
    allergyId: string;
    actor: ClinicalActor;
    verification: AllergyVerificationInput;
    idempotencyReference: string;
  }): Promise<AllergyDto> {
    const current = await this.readAllergyWithScope(
      input.context,
      input.patientId,
      input.allergyId,
    );
    if (resourceVersion(current) !== input.verification.version) {
      throw new AppError(
        409,
        "CLINICAL_VERSION_CONFLICT",
        "过敏记录已被更新，请刷新后再处理。",
        false,
      );
    }
    const nka = isNoKnownAllergyCoding(current.code?.coding ?? []);
    if (
      (input.verification.action === "confirm-nka" && !nka) ||
      (input.verification.action === "confirm" && nka)
    ) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        "过敏验证动作与目标记录类型不匹配。",
        false,
      );
    }
    const code =
      input.verification.action === "refute" ? "refuted" : "confirmed";
    const updated: IdentifiedAllergy = {
      ...current,
      meta: {
        ...current.meta,
        tag: [
          ...(current.meta?.tag ?? []),
          {
            system: REQUEST_TAG_SYSTEM,
            code: input.idempotencyReference,
          },
        ],
      },
      verificationStatus: {
        coding: [{ system: ALLERGY_VERIFICATION_STATUS_SYSTEM, code }],
      },
      note: [...(current.note ?? []), { text: input.verification.reason }],
    };
    try {
      const result = await this.fromMedplum(() =>
        this.transport.updateAllergy(updated, input.verification.version),
      );
      if (
        !hasScope(result, input.context) ||
        referenceId(result.patient?.reference, "Patient") !== input.patientId
      ) {
        return invalidClinicalResponse();
      }
      return toAllergyDto(result);
    } catch (error) {
      if (
        isMedplumVersionConflict(error) ||
        (error instanceof AppError && isMedplumVersionConflict(error.cause))
      ) {
        throw new AppError(
          409,
          "CLINICAL_VERSION_CONFLICT",
          "过敏记录已被更新，请刷新后再处理。",
          false,
        );
      }
      throw error;
    }
  }

  async correctAllergy(input: {
    context: RequestContext;
    patientId: string;
    allergyId: string;
    careEncounterId: string;
    actor: ClinicalActor;
    correction: AllergyCorrectionInput;
    idempotencyReference: string;
    expectedVersion: string;
  }): Promise<AllergyDto> {
    await this.assertCareRelationship(
      input.context,
      input.careEncounterId,
      input.patientId,
    );
    const current = await this.readAllergyWithScope(
      input.context,
      input.patientId,
      input.allergyId,
    );
    const currentVerification = codingCode(
      current.verificationStatus?.coding,
      ALLERGY_VERIFICATION_STATUS_SYSTEM,
    );
    if (currentVerification === "entered-in-error") {
      throw new AppError(
        409,
        "CLINICAL_STATE_CONFLICT",
        "该过敏记录已作废，不能再次更正。",
        false,
      );
    }
    if (resourceVersion(current) !== input.expectedVersion) {
      throw new AppError(
        409,
        "CLINICAL_VERSION_CONFLICT",
        "过敏记录已被更新，请刷新后再处理。",
        false,
      );
    }

    const reasonNoteText = input.correction.reasonText
      ? `${input.correction.reasonCode}: ${input.correction.reasonText}`
      : input.correction.reasonCode;

    let updated: IdentifiedAllergy;
    if (input.correction.action === "ENTERED_IN_ERROR") {
      const { clinicalStatus: _clinicalStatus, ...withoutClinicalStatus } =
        current;
      void _clinicalStatus;
      updated = {
        ...withoutClinicalStatus,
        meta: {
          ...current.meta,
          tag: [
            ...(current.meta?.tag ?? []),
            {
              system: REQUEST_TAG_SYSTEM,
              code: input.idempotencyReference,
            },
          ],
        },
        verificationStatus: {
          coding: [
            {
              system: ALLERGY_VERIFICATION_STATUS_SYSTEM,
              code: "entered-in-error",
            },
          ],
        },
        note: [...(current.note ?? []), { text: reasonNoteText }],
      };
    } else {
      const replacement = input.correction.replacement;
      const {
        type: _currentType,
        category: _currentCategory,
        criticality: _currentCriticality,
        reaction: _currentReaction,
        ...restCurrent
      } = current;
      void _currentType;
      void _currentCategory;
      void _currentCriticality;
      void _currentReaction;
      updated = {
        ...restCurrent,
        meta: {
          ...current.meta,
          tag: [
            ...(current.meta?.tag ?? []),
            {
              system: REQUEST_TAG_SYSTEM,
              code: input.idempotencyReference,
            },
          ],
        },
        code: {
          coding: replacement.coding.map((item) => ({
            system: item.system,
            code: item.code,
            ...(item.display ? { display: item.display } : {}),
          })),
        },
        ...(replacement.type ? { type: replacement.type } : {}),
        ...(replacement.category ? { category: [replacement.category] } : {}),
        ...(replacement.criticality
          ? { criticality: replacement.criticality }
          : {}),
        ...(replacement.reactions
          ? {
              reaction: replacement.reactions.map((reaction) => ({
                manifestation: reaction.manifestation.map((m) => ({
                  coding: [
                    {
                      system: m.system,
                      code: m.code,
                      ...(m.display ? { display: m.display } : {}),
                    },
                  ],
                })),
                ...(reaction.description
                  ? { description: reaction.description }
                  : {}),
              })),
            }
          : {}),
        note: [...(current.note ?? []), { text: reasonNoteText }],
      };
    }

    try {
      const result = await this.fromMedplum(() =>
        this.transport.updateAllergy(updated, input.expectedVersion),
      );
      if (
        !hasScope(result, input.context) ||
        referenceId(result.patient?.reference, "Patient") !== input.patientId
      ) {
        return invalidClinicalResponse();
      }
      return toAllergyDto(result);
    } catch (error) {
      if (
        isMedplumVersionConflict(error) ||
        (error instanceof AppError && isMedplumVersionConflict(error.cause))
      ) {
        throw new AppError(
          409,
          "CLINICAL_VERSION_CONFLICT",
          "过敏记录已被更新，请刷新后再处理。",
          false,
        );
      }
      throw error;
    }
  }

  async findVitalSignByIdempotencyReference(
    context: RequestContext,
    patientId: string,
    idempotencyReference: string,
  ): Promise<VitalSignDto | undefined> {
    const matches = await this.fromMedplum(() =>
      this.transport.searchObservations({
        patient: `Patient/${patientId}`,
        _tag: `${REQUEST_TAG_SYSTEM}|${idempotencyReference}`,
        _count: 2,
      }),
    );
    const scoped = matches.filter(
      (item) =>
        hasScope(item, context) &&
        referenceId(item.subject?.reference, "Patient") === patientId,
    );
    if (scoped.length > 1) return invalidClinicalResponse();
    return scoped[0] ? toVitalSignDto(scoped[0]) : undefined;
  }

  async findConditionByIdempotencyReference(
    context: RequestContext,
    patientId: string,
    encounterId: string,
    idempotencyReference: string,
  ): Promise<ConditionDto | undefined> {
    const matches = await this.fromMedplum(() =>
      this.transport.searchConditions({
        patient: `Patient/${patientId}`,
        encounter: `Encounter/${encounterId}`,
        _tag: `${REQUEST_TAG_SYSTEM}|${idempotencyReference}`,
        _count: 2,
      }),
    );
    const scoped = matches.filter(
      (item) =>
        hasScope(item, context) &&
        referenceId(item.subject?.reference, "Patient") === patientId &&
        referenceId(item.encounter?.reference, "Encounter") === encounterId &&
        item.meta?.tag?.some(
          (tag) =>
            tag.system === REQUEST_TAG_SYSTEM &&
            tag.code === idempotencyReference,
        ),
    );
    if (scoped.length > 1) return invalidClinicalResponse();
    return scoped[0] ? toConditionDto(scoped[0]) : undefined;
  }

  async findAllergyByIdempotencyReference(
    context: RequestContext,
    patientId: string,
    idempotencyReference: string,
  ): Promise<AllergyDto | undefined> {
    const matches = await this.fromMedplum(() =>
      this.transport.searchAllergies({
        patient: `Patient/${patientId}`,
        _tag: `${REQUEST_TAG_SYSTEM}|${idempotencyReference}`,
        _count: 2,
      }),
    );
    const scoped = matches.filter(
      (item) =>
        hasScope(item, context) &&
        referenceId(item.patient?.reference, "Patient") === patientId,
    );
    if (scoped.length > 1) return invalidClinicalResponse();
    return scoped[0] ? toAllergyDto(scoped[0]) : undefined;
  }

  private async readAllergyWithScope(
    context: RequestContext,
    patientId: string,
    allergyId: string,
  ): Promise<IdentifiedAllergy> {
    let allergy: IdentifiedAllergy;
    try {
      allergy = await this.fromMedplum(() =>
        this.transport.readAllergy(allergyId),
      );
    } catch (error) {
      if (
        isMedplumNotFound(error) ||
        (error instanceof AppError && isMedplumNotFound(error.cause))
      ) {
        throw new AppError(
          404,
          "CLINICAL_RESOURCE_NOT_FOUND",
          "未找到当前诊所范围内的过敏记录。",
          false,
        );
      }
      throw error;
    }
    if (
      !hasScope(allergy, context) ||
      referenceId(allergy.patient?.reference, "Patient") !== patientId
    ) {
      throw new AppError(
        404,
        "CLINICAL_RESOURCE_NOT_FOUND",
        "未找到当前诊所范围内的过敏记录。",
        false,
      );
    }
    return allergy;
  }

  async createSafetyObservation(input: {
    context: RequestContext;
    patientId: string;
    encounterId: string;
    actor: ClinicalActor;
    fact: SafetyFactCode;
    idempotencyReference: string;
    effectiveDateTime?: string | undefined;
  }): Promise<SafetyObservationDto> {
    const effective = input.effectiveDateTime ?? new Date().toISOString();
    assertEffectiveTimeAllowed(effective, new Date());
    const observation: Observation = {
      resourceType: "Observation",
      status: "final",
      meta: { tag: requestTag(input.context, input.idempotencyReference) },
      code: {
        coding: [
          {
            system: SAFETY_FACT_REVIEW_SYSTEM,
            code: input.fact,
            display: safetyFactCodeDisplayMap[input.fact],
          },
        ],
      },
      subject: { reference: `Patient/${input.patientId}` },
      encounter: { reference: `Encounter/${input.encounterId}` },
      effectiveDateTime: effective,
      performer: [{ reference: input.actor.practitionerRoleReference }],
    };
    const created = await this.fromMedplum(() =>
      this.transport.conditionalCreateObservation(
        observation,
        conditionalTagQuery(REQUEST_TAG_SYSTEM, input.idempotencyReference),
      ),
    );
    if (
      !hasScope(created, input.context) ||
      referenceId(created.subject?.reference, "Patient") !== input.patientId
    ) {
      return invalidClinicalResponse();
    }
    return toSafetyObservationDto(created);
  }

  async confirmNoKnownAllergy(input: {
    context: RequestContext;
    patientId: string;
    actor: ClinicalActor;
    idempotencyReference: string;
  }): Promise<AllergyDto> {
    const existing = await this.listAllergies(input.context, input.patientId);
    const existingNka = existing.find(
      (item) => item.noKnownAllergy && item.clinicalStatus === "active",
    );
    if (existingNka) {
      return existingNka;
    }
    const conflicting = existing.some(
      (item) =>
        !item.noKnownAllergy &&
        item.clinicalStatus === "active" &&
        item.verificationStatus !== "refuted" &&
        item.verificationStatus !== "entered-in-error",
    );
    if (conflicting) {
      throw new AppError(
        409,
        "ALLERGY_NKA_CONFLICT",
        "仍存在 active 具体过敏记录，不能确认无已知过敏。",
        false,
      );
    }
    const allergy: AllergyIntolerance = {
      resourceType: "AllergyIntolerance",
      meta: { tag: requestTag(input.context, input.idempotencyReference) },
      clinicalStatus: {
        coding: [{ system: ALLERGY_CLINICAL_STATUS_SYSTEM, code: "active" }],
      },
      verificationStatus: {
        coding: [
          { system: ALLERGY_VERIFICATION_STATUS_SYSTEM, code: "confirmed" },
        ],
      },
      patient: { reference: `Patient/${input.patientId}` },
      recordedDate: new Date().toISOString(),
      recorder: { reference: input.actor.practitionerRoleReference },
      code: {
        coding: [
          {
            system: NO_KNOWN_ALLERGY.system,
            code: NO_KNOWN_ALLERGY.code,
            display: "No known allergy",
          },
        ],
      },
    };
    const created = await this.fromMedplum(() =>
      this.transport.conditionalCreateAllergy(
        allergy,
        conditionalTagQuery(REQUEST_TAG_SYSTEM, input.idempotencyReference),
      ),
    );
    if (
      !hasScope(created, input.context) ||
      referenceId(created.patient?.reference, "Patient") !== input.patientId
    ) {
      return invalidClinicalResponse();
    }
    return toAllergyDto(created);
  }

  private toCandidate(
    patient: IdentifiedPatient,
    matchedBy: PatientMatchField[],
  ): PatientCandidate {
    const phone = patient.telecom?.find(
      (entry) => entry.system === "phone",
    )?.value;
    const patientNumber = patient.identifier?.find(
      (identifier) => identifier.system === this.patientNumberSystem,
    )?.value;

    return {
      id: patient.id,
      displayName: patientDisplayName(patient),
      matchedBy,
      requiresHumanConfirmation: true,
      ...(phone ? { maskedPhone: maskPhone(phone) } : {}),
      ...(patient.gender ? { gender: patient.gender } : {}),
      ...(patient.birthDate ? { birthDate: patient.birthDate } : {}),
      ...(patientNumber ? { patientNumber } : {}),
    };
  }
}

export function createMedplumClinicalGateway(
  config: MedplumGatewayConfig,
): ClinicalGateway & ClinicalRecordGateway {
  return new MedplumClinicalGateway(
    new AuthenticatedMedplumTransport(
      config.baseUrl,
      config.clientId,
      config.clientSecret,
    ),
    config.patientNumberSystem,
  );
}
