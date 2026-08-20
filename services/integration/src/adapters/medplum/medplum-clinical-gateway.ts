import { createHash } from "node:crypto";
import { MedplumClient } from "@medplum/core";
import type { Encounter, Patient } from "@medplum/fhirtypes";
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
import {
  currentRequestTrace,
  emitOperationalLog,
  type OperationalLogger,
} from "../../observability/operational-logger.js";

import type { ClinicalGateway } from "../../ports/clinical-gateway.js";

const SCOPE_TAG_SYSTEM = "https://ai-clinic.local/fhir/tag/clinic-scope";
const REQUEST_TAG_SYSTEM = "https://ai-clinic.local/fhir/tag/idempotency";
const AMBULATORY_CLASS_SYSTEM =
  "http://terminology.hl7.org/CodeSystem/v3-ActCode";

type IdentifiedPatient = Patient & { id: string };
type IdentifiedEncounter = Encounter & { id: string };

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
}

function scopeCode(context: RequestContext): string {
  return `${context.tenantId}:${context.clinicId}`;
}

function requestCode(
  operation: "patient-create" | "encounter-start",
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

export class MedplumClinicalGateway implements ClinicalGateway {
  private logger: OperationalLogger | undefined;

  constructor(
    private readonly transport: MedplumTransport,
    private readonly patientNumberSystem: string,
  ) {}

  setOperationalLogger(logger: OperationalLogger): void {
    this.logger = logger;
  }

  private async fromMedplum<T>(
    metadata: {
      resourceType: "Patient" | "Encounter";
      operation: "readiness" | "search" | "read" | "conditional_create";
      context?: RequestContext;
    },
    operation: () => Promise<T>,
  ): Promise<T> {
    const startedAt = performance.now();
    const trace = currentRequestTrace();
    const fields = {
      service: "clinic-integration",
      environment: process.env.NODE_ENV ?? "development",
      resource_type: metadata.resourceType,
      operation: metadata.operation,
      ...(trace
        ? {
            correlation_id: trace.correlationId,
            request_id: trace.correlationId,
            method: trace.method,
            route: trace.route,
          }
        : {}),
      ...(metadata.context
        ? {
            tenant_id: metadata.context.tenantId,
            clinic_id: metadata.context.clinicId,
          }
        : {}),
    };
    try {
      const result = await operation();
      if (this.logger) {
        emitOperationalLog(this.logger, "info", "fhir.request.completed", {
          ...fields,
          http_status: 200,
          duration_ms: Math.round((performance.now() - startedAt) * 100) / 100,
        });
      }
      return result;
    } catch (error) {
      if (this.logger) {
        emitOperationalLog(this.logger, "warn", "fhir.request.failed", {
          ...fields,
          error_code:
            error instanceof AppError ? error.code : "FHIR_REQUEST_FAILED",
          duration_ms: Math.round((performance.now() - startedAt) * 100) / 100,
        });
      }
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
      await this.fromMedplum(
        { resourceType: "Patient", operation: "readiness" },
        () => this.transport.checkReady(),
      );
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

    const patients = await this.fromMedplum(
      { resourceType: "Patient", operation: "search", context },
      () => this.transport.searchPatients(query),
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

    const created = await this.fromMedplum(
      { resourceType: "Patient", operation: "conditional_create", context },
      () =>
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
    const patient = await this.fromMedplum(
      { resourceType: "Patient", operation: "read", context },
      () => this.transport.readPatient(patientId),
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

    const created = await this.fromMedplum(
      { resourceType: "Encounter", operation: "conditional_create", context },
      () =>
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
    const encounter = await this.fromMedplum(
      { resourceType: "Encounter", operation: "read", context },
      () => this.transport.readEncounter(encounterId),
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
    const encounter = await this.fromMedplum(
      { resourceType: "Encounter", operation: "read", context },
      () => this.transport.readEncounter(encounterId),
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
    const patient = await this.fromMedplum(
      { resourceType: "Patient", operation: "read", context },
      () => this.transport.readPatient(patientId),
    );
    if (!hasScope(patient, context)) {
      throw new AppError(
        404,
        "PATIENT_NOT_FOUND",
        "未找到当前诊所范围内的患者。",
      );
    }

    const encounters = await this.fromMedplum(
      { resourceType: "Encounter", operation: "search", context },
      () =>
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
