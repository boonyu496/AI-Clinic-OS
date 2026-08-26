import { createHash } from "node:crypto";
import { MedplumClient, OperationOutcomeError } from "@medplum/core";
import type {
  AllergyIntolerance,
  Encounter,
  Observation,
  Patient,
} from "@medplum/fhirtypes";
import type {
  AllergyIntoleranceInput,
  AllergyIntoleranceRecord,
  VitalSignInput,
  VitalSignRecord,
} from "../../domain/clinical-record.js";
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

const SCOPE_TAG_SYSTEM = "https://ai-clinic.local/fhir/tag/clinic-scope";
const REQUEST_TAG_SYSTEM = "https://ai-clinic.local/fhir/tag/idempotency";
const AMBULATORY_CLASS_SYSTEM =
  "http://terminology.hl7.org/CodeSystem/v3-ActCode";
const LOINC_SYSTEM = "http://loinc.org";

const vitalSignLoinc: Record<
  VitalSignInput["code"],
  { code: string; display: string }
> = {
  "heart-rate": { code: "8867-4", display: "Heart rate" },
  "systolic-bp": { code: "8480-6", display: "Systolic blood pressure" },
  "diastolic-bp": { code: "8462-4", display: "Diastolic blood pressure" },
  temperature: { code: "8310-5", display: "Body temperature" },
  "respiratory-rate": { code: "9279-1", display: "Respiratory rate" },
  "oxygen-saturation": { code: "2708-6", display: "Oxygen saturation" },
};

type IdentifiedPatient = Patient & { id: string };
type IdentifiedEncounter = Encounter & { id: string };
type IdentifiedObservation = Observation & { id: string };
type IdentifiedAllergyIntolerance = AllergyIntolerance & { id: string };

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
  conditionalCreateObservation(
    observation: Observation,
    query: string,
  ): Promise<IdentifiedObservation>;
  searchObservations(
    query: Record<string, string | number>,
  ): Promise<IdentifiedObservation[]>;
  conditionalCreateAllergyIntolerance(
    allergy: AllergyIntolerance,
    query: string,
  ): Promise<IdentifiedAllergyIntolerance>;
  searchAllergyIntolerances(
    query: Record<string, string | number>,
  ): Promise<IdentifiedAllergyIntolerance[]>;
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

  async conditionalCreateObservation(
    observation: Observation,
    query: string,
  ): Promise<IdentifiedObservation> {
    await this.authenticate();
    return this.client.createResourceIfNoneExist(observation, query);
  }

  async searchObservations(
    query: Record<string, string | number>,
  ): Promise<IdentifiedObservation[]> {
    await this.authenticate();
    return [...(await this.client.searchResources("Observation", query))];
  }

  async conditionalCreateAllergyIntolerance(
    allergy: AllergyIntolerance,
    query: string,
  ): Promise<IdentifiedAllergyIntolerance> {
    await this.authenticate();
    return this.client.createResourceIfNoneExist(allergy, query);
  }

  async searchAllergyIntolerances(
    query: Record<string, string | number>,
  ): Promise<IdentifiedAllergyIntolerance[]> {
    await this.authenticate();
    return [
      ...(await this.client.searchResources("AllergyIntolerance", query)),
    ];
  }
}

function scopeCode(context: RequestContext): string {
  return `${context.tenantId}:${context.clinicId}`;
}

function requestCode(
  operation:
    | "patient-create"
    | "encounter-start"
    | "vital-sign-create"
    | "allergy-create",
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

// 确定性 OperationOutcome：Medplum 在提交前明确拒绝，可证明未写入。
const DETERMINISTIC_OPERATION_OUTCOME_CODES = new Set([
  "invalid",
  "structure",
  "security",
  "forbidden",
  "not-found",
  "conflict",
  "business-rule",
  "duplicate",
  "code-invalid",
  "extension",
  "too-costly",
  "not-supported",
]);

function isDeterministicMedplumOperationOutcome(error: unknown): boolean {
  if (!(error instanceof OperationOutcomeError)) {
    return false;
  }
  const code = error.outcome.issue?.[0]?.code;
  return (
    typeof code === "string" && DETERMINISTIC_OPERATION_OUTCOME_CODES.has(code)
  );
}

/**
 * transport/HTTP 错误分类：保留 AppError 作为跨层错误信封，
 * 不把 provider SDK 类型泄漏到领域/路由层。
 * - 确定性 OperationOutcome → CLINICAL_PLATFORM_REJECTED（不可重试，可记 FAILED）；
 * - 其余（断开/响应未完成/5xx/429/客户端超时）→ CLINICAL_PLATFORM_OUTCOME_UNKNOWN
 *   （可重试，必须记 OUTCOME_UNKNOWN，不得断言未写入）。
 */
function toClinicalPlatformError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (isDeterministicMedplumOperationOutcome(error)) {
    return new AppError(
      502,
      "CLINICAL_PLATFORM_REJECTED",
      "临床数据平台拒绝了本次操作。",
      false,
      { cause: error },
    );
  }

  return new AppError(
    502,
    "CLINICAL_PLATFORM_OUTCOME_UNKNOWN",
    "临床数据平台响应不完整，操作结果未确认，请勿假设已写入或未写入。",
    true,
    { cause: error },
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

function allergyRecordPatientId(allergy: AllergyIntolerance): string {
  const reference = allergy.patient?.reference;
  return reference?.startsWith("Patient/")
    ? reference.slice("Patient/".length)
    : "";
}

function toAllergyRecord(
  allergy: IdentifiedAllergyIntolerance,
): AllergyIntoleranceRecord {
  const reaction = allergy.reaction?.[0]?.manifestation?.[0]?.text;
  return {
    id: allergy.id,
    patientId: allergyRecordPatientId(allergy),
    substance: allergy.code?.text ?? "未命名致敏原",
    ...(allergy.criticality ? { criticality: allergy.criticality } : {}),
    ...(reaction ? { reaction } : {}),
  };
}

export class MedplumClinicalGateway implements ClinicalGateway {
  constructor(
    private readonly transport: MedplumTransport,
    private readonly patientNumberSystem: string,
  ) {}

  private async fromMedplum<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw toClinicalPlatformError(error);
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
    const patient = await this.fromMedplum(() =>
      this.transport.readPatient(patientId),
    );
    if (!hasScope(patient, context)) {
      throw new AppError(
        404,
        "PATIENT_NOT_FOUND",
        "未找到当前诊所范围内的患者。",
      );
    }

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

  async getEncounter(
    context: RequestContext,
    encounterId: string,
  ): Promise<EncounterSummary> {
    const encounter = await this.fromMedplum(() =>
      this.transport.readEncounter(encounterId),
    );
    if (!hasScope(encounter, context) || !encounterPatientId(encounter)) {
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
    const encounter = await this.fromMedplum(() =>
      this.transport.readEncounter(encounterId),
    );
    const patientId = encounterPatientId(encounter);
    if (!hasScope(encounter, context) || !patientId) {
      throw new AppError(
        404,
        "ENCOUNTER_NOT_FOUND",
        "未找到当前诊所范围内的接诊记录。",
      );
    }

    const currentEncounter = toEncounterSummary(encounter);
    const patient = await this.fromMedplum(() =>
      this.transport.readPatient(patientId),
    );
    if (!hasScope(patient, context)) {
      throw new AppError(
        404,
        "PATIENT_NOT_FOUND",
        "未找到当前诊所范围内的患者。",
      );
    }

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

  async recordVitalSign(
    context: RequestContext,
    input: VitalSignInput,
    idempotencyKey: string,
  ): Promise<VitalSignRecord> {
    const patient = await this.fromMedplum(() =>
      this.transport.readPatient(input.patientId),
    );
    if (!hasScope(patient, context)) {
      throw new AppError(
        404,
        "PATIENT_NOT_FOUND",
        "未找到当前诊所范围内的患者。",
      );
    }

    // B-01 修复：可选 encounter 引用必须在服务端验证诊所范围与患者归属，
    // 防止跨诊所/跨患者的临床资源链接。
    if (input.encounterId) {
      let encounter: IdentifiedEncounter;
      try {
        encounter = await this.transport.readEncounter(input.encounterId);
      } catch (error) {
        if (
          error instanceof OperationOutcomeError &&
          error.outcome.issue?.[0]?.code === "not-found"
        ) {
          throw new AppError(
            404,
            "ENCOUNTER_NOT_FOUND",
            "未找到当前诊所范围内的接诊记录。",
          );
        }
        throw new AppError(
          502,
          "CLINICAL_PLATFORM_ERROR",
          "临床数据平台暂时无法完成请求。",
          false,
          { cause: error },
        );
      }
      if (
        !hasScope(encounter, context) ||
        encounterPatientId(encounter) !== patient.id
      ) {
        throw new AppError(
          404,
          "ENCOUNTER_NOT_FOUND",
          "未找到当前诊所范围内的接诊记录。",
        );
      }
    }

    const idempotencyCode = requestCode(
      "vital-sign-create",
      context,
      idempotencyKey,
    );
    const coding = vitalSignLoinc[input.code];
    const observation: Observation = {
      resourceType: "Observation",
      status: "final",
      category: [
        {
          coding: [
            {
              system:
                "http://terminology.hl7.org/CodeSystem/observation-category",
              code: "vital-signs",
              display: "Vital signs",
            },
          ],
        },
      ],
      code: {
        coding: [
          { system: LOINC_SYSTEM, code: coding.code, display: coding.display },
        ],
      },
      subject: { reference: `Patient/${patient.id}` },
      ...(input.encounterId
        ? { encounter: { reference: `Encounter/${input.encounterId}` } }
        : {}),
      effectiveDateTime: input.observedAt,
      valueQuantity: { value: input.value, unit: input.unit },
      meta: {
        tag: [
          { system: SCOPE_TAG_SYSTEM, code: scopeCode(context) },
          { system: REQUEST_TAG_SYSTEM, code: idempotencyCode },
        ],
      },
    };

    const created = await this.fromMedplum(() =>
      this.transport.conditionalCreateObservation(
        observation,
        conditionalTagQuery(REQUEST_TAG_SYSTEM, idempotencyCode),
      ),
    );
    return {
      id: created.id,
      patientId: patient.id,
      code: input.code,
      value: input.value,
      unit: input.unit,
      observedAt: created.effectiveDateTime ?? input.observedAt,
    };
  }

  async listPatientAllergies(
    context: RequestContext,
    patientId: string,
  ): Promise<AllergyIntoleranceRecord[]> {
    const patient = await this.fromMedplum(() =>
      this.transport.readPatient(patientId),
    );
    if (!hasScope(patient, context)) {
      throw new AppError(
        404,
        "PATIENT_NOT_FOUND",
        "未找到当前诊所范围内的患者。",
      );
    }

    const allergies = await this.fromMedplum(() =>
      this.transport.searchAllergyIntolerances({
        patient: `Patient/${patient.id}`,
        _tag: `${SCOPE_TAG_SYSTEM}|${scopeCode(context)}`,
        _sort: "-_lastUpdated",
        _count: 100,
      }),
    );
    return allergies
      .filter((allergy) => hasScope(allergy, context))
      .map(toAllergyRecord);
  }

  async recordAllergy(
    context: RequestContext,
    input: AllergyIntoleranceInput,
    idempotencyKey: string,
  ): Promise<AllergyIntoleranceRecord> {
    const patient = await this.fromMedplum(() =>
      this.transport.readPatient(input.patientId),
    );
    if (!hasScope(patient, context)) {
      throw new AppError(
        404,
        "PATIENT_NOT_FOUND",
        "未找到当前诊所范围内的患者。",
      );
    }

    const idempotencyCode = requestCode(
      "allergy-create",
      context,
      idempotencyKey,
    );
    const allergy: AllergyIntolerance = {
      resourceType: "AllergyIntolerance",
      clinicalStatus: {
        coding: [
          {
            system:
              "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical",
            code: "active",
            display: "Active",
          },
        ],
      },
      ...(input.criticality ? { criticality: input.criticality } : {}),
      code: { text: input.substance },
      patient: { reference: `Patient/${patient.id}` },
      ...(input.reaction
        ? { reaction: [{ manifestation: [{ text: input.reaction }] }] }
        : {}),
      ...(input.recordedAt
        ? { recordedDate: input.recordedAt.slice(0, 10) }
        : {}),
      meta: {
        tag: [
          { system: SCOPE_TAG_SYSTEM, code: scopeCode(context) },
          { system: REQUEST_TAG_SYSTEM, code: idempotencyCode },
        ],
      },
    };

    const created = await this.fromMedplum(() =>
      this.transport.conditionalCreateAllergyIntolerance(
        allergy,
        conditionalTagQuery(REQUEST_TAG_SYSTEM, idempotencyCode),
      ),
    );
    return toAllergyRecord(created);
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
): ClinicalGateway {
  return new MedplumClinicalGateway(
    new AuthenticatedMedplumTransport(
      config.baseUrl,
      config.clientId,
      config.clientSecret,
    ),
    config.patientNumberSystem,
  );
}
