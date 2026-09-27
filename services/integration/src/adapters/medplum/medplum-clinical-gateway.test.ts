import { OperationOutcomeError, notFound } from "@medplum/core";
import { createHash } from "node:crypto";
import type {
  AllergyIntolerance,
  Appointment,
  Condition,
  DocumentReference,
  Encounter,
  MedicationDispense,
  MedicationRequest,
  Observation,
  Patient,
  Task,
} from "@medplum/fhirtypes";
import { describe, expect, it } from "vitest";
import type { AppError } from "../../errors.js";
import {
  maskPhone,
  MedplumClinicalGateway,
  type MedplumTransport,
} from "./medplum-clinical-gateway.js";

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

class FakeTransport implements MedplumTransport {
  patients: IdentifiedPatient[] = [];
  encounters: IdentifiedEncounter[] = [];
  documentReferences: IdentifiedDocumentReference[] = [];
  medicationRequests: IdentifiedMedicationRequest[] = [];
  appointments: IdentifiedAppointment[] = [];
  lastAppointmentSearch: URLSearchParams | undefined;
  createdAppointment: Appointment | undefined;
  appointmentCreateQuery: string | undefined;
  tasks: IdentifiedTask[] = [];
  lastTaskSearch: URLSearchParams | undefined;
  createdTask: Task | undefined;
  taskCreateQuery: string | undefined;
  updateTaskVersion: string | undefined;
  updateTaskError: unknown = undefined;
  taskToRead: IdentifiedTask = {
    resourceType: "Task",
    id: "follow-up-1",
    status: "requested",
    intent: "plan",
    for: { reference: "Patient/patient-1" },
    encounter: { reference: "Encounter/encounter-1" },
    restriction: { period: { end: "2026-09-13T01:00:00.000Z" } },
    meta: { versionId: "1" },
  };
  appointmentToRead: IdentifiedAppointment = {
    resourceType: "Appointment",
    id: "appointment-1",
    status: "booked",
    start: "2026-09-12T09:00:00.000Z",
    end: "2026-09-12T09:30:00.000Z",
    participant: [
      { actor: { reference: "Patient/patient-1" }, status: "accepted" },
    ],
    meta: { versionId: "1" },
  };
  documentReferenceUpdateCount = 0;
  lastSearch: Record<string, string | number> | undefined;
  lastEncounterSearch: Record<string, string | number> | undefined;
  lastConditionSearch: Record<string, string | number> | undefined;
  createdPatient: Patient | undefined;
  patientCreateQuery: string | undefined;
  createdEncounter: Encounter | undefined;
  encounterCreateQuery: string | undefined;
  updatedEncounter: IdentifiedEncounter | undefined;
  updateEncounterVersion: string | undefined;
  updateEncounterError: unknown = undefined;
  readPatientError: unknown = undefined;
  readPatientIds: string[] = [];
  readEncounterError: unknown = undefined;
  patientToRead: IdentifiedPatient = {
    resourceType: "Patient",
    id: "patient-1",
  };
  encounterToRead: IdentifiedEncounter = {
    resourceType: "Encounter",
    id: "encounter-1",
    status: "in-progress",
    subject: { reference: "Patient/patient-1" },
  };
  observations: IdentifiedObservation[] = [];
  allergies: IdentifiedAllergy[] = [];
  conditions: IdentifiedCondition[] = [];
  observationToRead: IdentifiedObservation = {
    resourceType: "Observation",
    id: "observation-1",
    status: "final",
    code: {},
  };
  allergyToRead: IdentifiedAllergy = {
    resourceType: "AllergyIntolerance",
    id: "allergy-1",
    patient: { reference: "Patient/patient-1" },
  };
  createdObservation: Observation | undefined;
  createdAllergy: AllergyIntolerance | undefined;
  updatedObservation: IdentifiedObservation | undefined;
  updateObservationVersion: string | undefined;
  updatedAllergy: IdentifiedAllergy | undefined;
  updateVersion: string | undefined;
  updateObservationError: unknown = undefined;
  updateAllergyError: unknown = undefined;

  async checkReady(): Promise<void> {}

  async searchPatients(
    query: Record<string, string | number>,
  ): Promise<IdentifiedPatient[]> {
    this.lastSearch = query;
    return this.patients;
  }

  async searchEncounters(
    query: Record<string, string | number>,
  ): Promise<IdentifiedEncounter[]> {
    this.lastEncounterSearch = query;
    return this.encounters;
  }

  async readPatient(patientId: string): Promise<IdentifiedPatient> {
    this.readPatientIds.push(patientId);
    if (this.readPatientError) {
      throw this.readPatientError;
    }
    return this.patientToRead;
  }

  async readEncounter(): Promise<IdentifiedEncounter> {
    if (this.readEncounterError) {
      throw this.readEncounterError;
    }
    return this.encounterToRead;
  }

  async conditionalCreatePatient(
    patient: Patient,
    query: string,
  ): Promise<IdentifiedPatient> {
    this.createdPatient = patient;
    this.patientCreateQuery = query;
    return { ...patient, id: "patient-created" };
  }

  async conditionalCreateEncounter(
    encounter: Encounter,
    query: string,
  ): Promise<IdentifiedEncounter> {
    this.createdEncounter = encounter;
    this.encounterCreateQuery = query;
    return { ...encounter, id: "encounter-created" };
  }

  async updateEncounter(
    encounter: IdentifiedEncounter,
    version: string,
  ): Promise<IdentifiedEncounter> {
    if (this.updateEncounterError) throw this.updateEncounterError;
    this.updatedEncounter = encounter;
    this.updateEncounterVersion = version;
    return {
      ...encounter,
      meta: { ...encounter.meta, versionId: String(Number(version) + 1) },
    };
  }

  async searchObservations(): Promise<IdentifiedObservation[]> {
    return this.observations;
  }

  async readObservation(): Promise<IdentifiedObservation> {
    return this.observationToRead;
  }

  async conditionalCreateObservation(
    observation: Observation,
  ): Promise<IdentifiedObservation> {
    this.createdObservation = observation;
    return {
      ...observation,
      id: "observation-created",
      meta: { ...observation.meta, versionId: "1" },
    };
  }

  async updateObservation(
    observation: IdentifiedObservation,
    version: string,
  ): Promise<IdentifiedObservation> {
    if (this.updateObservationError) {
      throw this.updateObservationError;
    }
    this.updatedObservation = observation;
    this.updateObservationVersion = version;
    return {
      ...observation,
      meta: { ...observation.meta, versionId: String(Number(version) + 1) },
    };
  }

  async searchAllergies(): Promise<IdentifiedAllergy[]> {
    return this.allergies;
  }

  async searchConditions(
    query: Record<string, string | number>,
  ): Promise<IdentifiedCondition[]> {
    this.lastConditionSearch = query;
    return this.conditions;
  }

  createdCondition: Condition | undefined;
  async conditionalCreateCondition(
    condition: Condition,
  ): Promise<IdentifiedCondition> {
    this.createdCondition = condition;
    return {
      ...condition,
      id: "condition-created",
      meta: { ...condition.meta, versionId: "1" },
    };
  }

  async readAllergy(): Promise<IdentifiedAllergy> {
    return this.allergyToRead;
  }

  async conditionalCreateAllergy(
    allergy: AllergyIntolerance,
  ): Promise<IdentifiedAllergy> {
    this.createdAllergy = allergy;
    return {
      ...allergy,
      id: "allergy-created",
      meta: { ...allergy.meta, versionId: "1" },
    };
  }

  async updateAllergy(
    allergy: IdentifiedAllergy,
    version: string,
  ): Promise<IdentifiedAllergy> {
    if (this.updateAllergyError) {
      throw this.updateAllergyError;
    }
    this.updatedAllergy = allergy;
    this.updateVersion = version;
    return {
      ...allergy,
      meta: { ...allergy.meta, versionId: String(Number(version) + 1) },
    };
  }

  async searchDocumentReferences(): Promise<IdentifiedDocumentReference[]> {
    return this.documentReferences;
  }

  async createDocumentReference(
    docRef: DocumentReference,
  ): Promise<IdentifiedDocumentReference> {
    const created: IdentifiedDocumentReference = {
      ...docRef,
      id: docRef.id ?? "docref-created-1",
    };
    this.documentReferences.push(created);
    return created;
  }

  async updateDocumentReference(
    docRef: IdentifiedDocumentReference,
  ): Promise<IdentifiedDocumentReference> {
    this.documentReferenceUpdateCount += 1;
    const index = this.documentReferences.findIndex((d) => d.id === docRef.id);
    if (index >= 0) {
      this.documentReferences[index] = docRef;
    } else {
      this.documentReferences.push(docRef);
    }
    return docRef;
  }

  lastMedicationRequestSearchQuery?: Record<string, string | number>;
  async searchMedicationRequests(
    query?: Record<string, string | number>,
  ): Promise<IdentifiedMedicationRequest[]> {
    this.lastMedicationRequestSearchQuery = query;
    return this.medicationRequests;
  }

  medicationDispenses: IdentifiedMedicationDispense[] = [];

  async createMedicationRequest(
    request: MedicationRequest,
  ): Promise<IdentifiedMedicationRequest> {
    const created: IdentifiedMedicationRequest = {
      ...request,
      id: request.id ?? `mr-created-${this.medicationRequests.length + 1}`,
    };
    this.medicationRequests.push(created);
    return created;
  }

  async conditionalCreateMedicationRequest(
    request: MedicationRequest,
    query: string,
  ): Promise<IdentifiedMedicationRequest> {
    const identifier = new URLSearchParams(query).get("identifier");
    const [system, value] = identifier?.split("|") ?? [];
    const existing = this.medicationRequests.find((item) =>
      item.identifier?.some(
        (candidate) => candidate.system === system && candidate.value === value,
      ),
    );
    return existing ?? this.createMedicationRequest(request);
  }

  async searchMedicationDispenses(): Promise<IdentifiedMedicationDispense[]> {
    return this.medicationDispenses;
  }

  async createMedicationDispense(
    dispense: MedicationDispense,
  ): Promise<IdentifiedMedicationDispense> {
    const created: IdentifiedMedicationDispense = {
      ...dispense,
      id: dispense.id ?? `md-created-${this.medicationDispenses.length + 1}`,
    };
    this.medicationDispenses.push(created);
    return created;
  }

  async searchAppointments(
    query: URLSearchParams,
  ): Promise<IdentifiedAppointment[]> {
    this.lastAppointmentSearch = query;
    return this.appointments;
  }

  async readAppointment(): Promise<IdentifiedAppointment> {
    return this.appointmentToRead;
  }

  async conditionalCreateAppointment(
    appointment: Appointment,
    query: string,
  ): Promise<IdentifiedAppointment> {
    this.createdAppointment = appointment;
    this.appointmentCreateQuery = query;
    return {
      ...appointment,
      id: "appointment-created",
      meta: { ...appointment.meta, versionId: "1" },
    };
  }

  async updateAppointment(
    appointment: IdentifiedAppointment,
    version: string,
  ): Promise<IdentifiedAppointment> {
    const result = {
      ...appointment,
      meta: { ...appointment.meta, versionId: String(Number(version) + 1) },
    };
    this.appointmentToRead = result;
    return result;
  }

  async searchTasks(query: URLSearchParams): Promise<IdentifiedTask[]> {
    this.lastTaskSearch = query;
    return this.tasks;
  }

  async readTask(): Promise<IdentifiedTask> {
    return this.taskToRead;
  }

  async conditionalCreateTask(
    task: Task,
    query: string,
  ): Promise<IdentifiedTask> {
    this.createdTask = task;
    this.taskCreateQuery = query;
    return {
      ...task,
      id: "follow-up-created",
      meta: { ...task.meta, versionId: "1" },
    };
  }

  async updateTask(
    task: IdentifiedTask,
    version: string,
  ): Promise<IdentifiedTask> {
    if (this.updateTaskError) throw this.updateTaskError;
    this.updateTaskVersion = version;
    const result = {
      ...task,
      meta: { ...task.meta, versionId: String(Number(version) + 1) },
    };
    this.taskToRead = result;
    return result;
  }
}

const context = { tenantId: "tenant-a", clinicId: "clinic-a" };
const patientNumberSystem =
  "https://ai-clinic.local/fhir/identifier/patient-number";

describe("Medplum clinical gateway", () => {
  it("creates a scoped idempotent follow-up Task bound to Encounter and Patient", async () => {
    const transport = new FakeTransport();
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      name: [{ text: "合成患者一" }],
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.encounterToRead = {
      resourceType: "Encounter",
      id: "encounter-1",
      status: "in-progress",
      subject: { reference: "Patient/patient-1" },
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    const result = await gateway.createFollowUp({
      context,
      patientId: "patient-1",
      encounterId: "encounter-1",
      dueAt: "2026-09-13T01:00:00.000Z",
      reasonCode: "RESULT_REVIEW",
      authoredAt: "2026-09-12T00:00:00.000Z",
      idempotencyKey: "follow-up-create-1",
    });

    expect(result).toMatchObject({
      id: "follow-up-created",
      encounterId: "encounter-1",
      status: "requested",
      reasonCode: "RESULT_REVIEW",
    });
    expect(transport.createdTask).toMatchObject({
      resourceType: "Task",
      status: "requested",
      intent: "plan",
      for: { reference: "Patient/patient-1" },
      encounter: { reference: "Encounter/encounter-1" },
      restriction: { period: { end: "2026-09-13T01:00:00.000Z" } },
    });
    expect(transport.taskCreateQuery).toContain("_tag=");
  });

  it("rejects a follow-up Task response whose scoped Patient is inconsistent", async () => {
    const transport = new FakeTransport();
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-other",
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.tasks = [
      {
        resourceType: "Task",
        id: "follow-up-1",
        status: "requested",
        intent: "plan",
        code: {
          coding: [
            {
              system:
                "https://ai-clinic.local/fhir/CodeSystem/follow-up-reason",
              code: "ROUTINE",
            },
          ],
        },
        for: { reference: "Patient/patient-1" },
        encounter: { reference: "Encounter/encounter-1" },
        restriction: { period: { end: "2026-09-13T01:00:00.000Z" } },
        meta: {
          versionId: "1",
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
        },
      },
    ];
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.listFollowUps(context, { date: "2026-09-13" }),
    ).rejects.toMatchObject({ code: "CLINICAL_PLATFORM_RESPONSE_INVALID" });
  });

  it("does not resolve Patient details for Tasks outside the requested clinic date", async () => {
    const transport = new FakeTransport();
    transport.tasks = [
      {
        ...transport.taskToRead,
        restriction: { period: { end: "2026-09-14T01:00:00.000Z" } },
        meta: {
          versionId: "1",
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
        },
      },
    ];
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.listFollowUps(context, { date: "2026-09-13" }),
    ).resolves.toEqual([]);
    expect(transport.readPatientIds).toEqual([]);
  });

  it("completes a follow-up with the opaque FHIR version and hashed replay tag", async () => {
    const transport = new FakeTransport();
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      name: [{ text: "合成患者一" }],
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.taskToRead = {
      resourceType: "Task",
      id: "follow-up-1",
      status: "requested",
      intent: "plan",
      code: {
        coding: [
          {
            system: "https://ai-clinic.local/fhir/CodeSystem/follow-up-reason",
            code: "ROUTINE",
          },
        ],
      },
      for: { reference: "Patient/patient-1" },
      encounter: { reference: "Encounter/encounter-1" },
      restriction: { period: { end: "2026-09-13T01:00:00.000Z" } },
      meta: {
        versionId: "v1.alpha-7",
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    const result = await gateway.transitionFollowUp({
      context,
      followUpId: "follow-up-1",
      expectedVersion: "v1.alpha-7",
      targetStatus: "completed",
      occurredAt: "2026-09-12T03:00:00.000Z",
      idempotencyKey: "complete-follow-up-1",
    });

    expect(result.status).toBe("completed");
    expect(transport.updateTaskVersion).toBe("v1.alpha-7");
    expect(transport.taskToRead.meta?.tag).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          system: "https://ai-clinic.local/fhir/tag/idempotency",
          code: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
      ]),
    );
  });

  it("returns the existing Task for an exact completion replay without writing", async () => {
    const transport = new FakeTransport();
    const replayKey = "complete-follow-up-replay";
    const idempotencyCode = createHash("sha256")
      .update(
        `follow-up-complete:tenant-a:clinic-a:${replayKey}:follow-up-1:completed:`,
      )
      .digest("hex");
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.taskToRead = {
      ...transport.taskToRead,
      status: "completed",
      code: {
        coding: [
          {
            system: "https://ai-clinic.local/fhir/CodeSystem/follow-up-reason",
            code: "ROUTINE",
          },
        ],
      },
      meta: {
        versionId: "2",
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
          {
            system: "https://ai-clinic.local/fhir/tag/idempotency",
            code: idempotencyCode,
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.transitionFollowUp({
        context,
        followUpId: "follow-up-1",
        expectedVersion: "1",
        targetStatus: "completed",
        occurredAt: "2026-09-12T03:00:00.000Z",
        idempotencyKey: replayKey,
      }),
    ).resolves.toMatchObject({ status: "completed", version: "2" });
    expect(transport.updateTaskVersion).toBeUndefined();
  });

  it("rejects a stale follow-up version before updating the Task", async () => {
    const transport = new FakeTransport();
    transport.taskToRead = {
      ...transport.taskToRead,
      meta: {
        versionId: "current-version",
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.transitionFollowUp({
        context,
        followUpId: "follow-up-1",
        expectedVersion: "stale-version",
        targetStatus: "cancelled",
        cancellationCode: "DUPLICATE",
        occurredAt: "2026-09-12T03:00:00.000Z",
        idempotencyKey: "cancel-stale-follow-up",
      }),
    ).rejects.toMatchObject({ code: "FOLLOW_UP_VERSION_CONFLICT" });
    expect(transport.updateTaskVersion).toBeUndefined();
  });

  it("rejects a Task read whose returned id differs from the requested follow-up", async () => {
    const transport = new FakeTransport();
    transport.taskToRead = {
      ...transport.taskToRead,
      id: "follow-up-other",
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.getFollowUp(context, "follow-up-1"),
    ).rejects.toMatchObject({
      code: "CLINICAL_PLATFORM_RESPONSE_INVALID",
    });
  });

  it("creates a scoped idempotent Appointment and defensively revalidates it", async () => {
    const transport = new FakeTransport();
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      name: [{ text: "合成患者一" }],
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    const result = await gateway.createAppointment({
      context,
      patientId: "patient-1",
      scheduledStart: "2026-09-12T09:00:00.000Z",
      scheduledEnd: "2026-09-12T09:30:00.000Z",
      reasonCode: "FOLLOW_UP",
      idempotencyKey: "appointment-request-1",
    });

    expect(result).toMatchObject({
      id: "appointment-created",
      status: "booked",
      patient: { id: "patient-1" },
      reasonCode: "FOLLOW_UP",
      version: "1",
    });
    expect(transport.createdAppointment?.participant).toEqual([
      { actor: { reference: "Patient/patient-1" }, status: "accepted" },
    ]);
    expect(transport.createdAppointment?.meta?.tag).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          system: "https://ai-clinic.local/fhir/tag/clinic-scope",
          code: "tenant-a:clinic-a",
        }),
      ]),
    );
    expect(transport.appointmentCreateQuery).toContain("_tag=");
  });

  it("rejects an Appointment whose FHIR scope does not match", async () => {
    const transport = new FakeTransport();
    transport.appointmentToRead = {
      ...transport.appointmentToRead,
      meta: {
        versionId: "1",
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-other",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await expect(
      gateway.getAppointment(context, "appointment-1"),
    ).rejects.toMatchObject<AppError>({
      statusCode: 404,
      code: "APPOINTMENT_NOT_FOUND",
    });
  });

  it("updates Appointment status only at the expected FHIR version", async () => {
    const transport = new FakeTransport();
    const scopeTag = {
      system: "https://ai-clinic.local/fhir/tag/clinic-scope",
      code: "tenant-a:clinic-a",
    };
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      name: [{ text: "合成患者一" }],
      meta: { tag: [scopeTag] },
    };
    transport.appointmentToRead = {
      ...transport.appointmentToRead,
      appointmentType: {
        coding: [
          {
            system:
              "https://ai-clinic.local/fhir/CodeSystem/appointment-reason",
            code: "FOLLOW_UP",
          },
        ],
      },
      meta: { versionId: "1", tag: [scopeTag] },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await expect(
      gateway.transitionAppointment({
        context,
        appointmentId: "appointment-1",
        expectedVersion: "2",
        idempotencyKey: "arrive-request-1",
        targetStatus: "arrived",
      }),
    ).rejects.toMatchObject<AppError>({
      statusCode: 409,
      code: "APPOINTMENT_VERSION_CONFLICT",
    });
    await expect(
      gateway.transitionAppointment({
        context,
        appointmentId: "appointment-1",
        expectedVersion: "1",
        idempotencyKey: "arrive-request-1",
        targetStatus: "arrived",
      }),
    ).resolves.toMatchObject({ status: "arrived", version: "2" });
    await expect(
      gateway.transitionAppointment({
        context,
        appointmentId: "appointment-1",
        expectedVersion: "1",
        idempotencyKey: "arrive-request-1",
        targetStatus: "arrived",
      }),
    ).resolves.toMatchObject({ status: "arrived", version: "2" });
    await expect(
      gateway.transitionAppointment({
        context,
        appointmentId: "appointment-1",
        expectedVersion: "2",
        idempotencyKey: "different-arrive-request",
        targetStatus: "arrived",
      }),
    ).rejects.toMatchObject<AppError>({
      statusCode: 409,
      code: "APPOINTMENT_IDEMPOTENCY_CONFLICT",
    });
  });

  it("scopes searches and returns masked, human-confirmed candidates", async () => {
    const transport = new FakeTransport();
    transport.patients = [
      {
        resourceType: "Patient",
        id: "patient-1",
        meta: {
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
        },
        name: [{ text: "张三" }],
        telecom: [{ system: "phone", value: "13800008821" }],
      },
    ];
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    const result = await gateway.searchPatientCandidates(context, {
      name: "张三",
      phone: "13800008821",
    });

    expect(transport.lastSearch).toMatchObject({
      _tag: "https://ai-clinic.local/fhir/tag/clinic-scope|tenant-a:clinic-a",
      name: "张三",
      telecom: "13800008821",
      _count: 10,
    });
    expect(result).toEqual([
      {
        id: "patient-1",
        displayName: "张三",
        maskedPhone: "138****8821",
        matchedBy: ["phone", "name"],
        requiresHumanConfirmation: true,
      },
    ]);
  });

  it("uses a hashed idempotency tag for conditional patient creation", async () => {
    const transport = new FakeTransport();
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    const result = await gateway.registerPatient(
      context,
      { name: "李四", phone: "13900001234", gender: "female" },
      "patient-request-1",
    );

    expect(result).toMatchObject({
      id: "patient-created",
      displayName: "李四",
      maskedPhone: "139****1234",
      requiresHumanConfirmation: true,
    });
    expect(transport.createdPatient?.meta?.tag).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          system: "https://ai-clinic.local/fhir/tag/clinic-scope",
          code: "tenant-a:clinic-a",
        }),
      ]),
    );
    expect(transport.patientCreateQuery).toMatch(/^_tag=/);
    expect(transport.patientCreateQuery).not.toContain("patient-request-1");
  });

  it("returns an existing candidate only when the Patient belongs to the exact scope", async () => {
    const transport = new FakeTransport();
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      name: [{ text: "张三" }],
      telecom: [{ system: "phone", value: "13800008821" }],
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.getPatientCandidate(context, "patient-1"),
    ).resolves.toMatchObject({
      id: "patient-1",
      displayName: "张三",
      maskedPhone: "138****8821",
      matchedBy: [],
      requiresHumanConfirmation: true,
    });

    await expect(
      gateway.getPatientCandidate(
        { tenantId: "tenant-a", clinicId: "clinic-b" },
        "patient-1",
      ),
    ).rejects.toMatchObject<AppError>({
      code: "PATIENT_NOT_FOUND",
      statusCode: 404,
    });
  });

  it("refuses to start an encounter for a patient outside the clinic scope", async () => {
    const transport = new FakeTransport();
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.startEncounter(context, "patient-1", "encounter-request-1"),
    ).rejects.toMatchObject<AppError>({
      code: "PATIENT_NOT_FOUND",
      statusCode: 404,
    });
    expect(transport.createdEncounter).toBeUndefined();
  });

  it("creates an in-progress ambulatory encounter after scope verification", async () => {
    const transport = new FakeTransport();
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    const result = await gateway.startEncounter(
      context,
      "patient-1",
      "encounter-request-1",
    );

    expect(result).toMatchObject({
      id: "encounter-created",
      patientId: "patient-1",
      status: "in-progress",
    });
    expect(transport.createdEncounter).toMatchObject({
      resourceType: "Encounter",
      status: "in-progress",
      class: { code: "AMB" },
      subject: { reference: "Patient/patient-1" },
    });
    expect(transport.encounterCreateQuery).not.toContain("encounter-request-1");
  });

  it("reads only an active encounter within the clinic scope", async () => {
    const transport = new FakeTransport();
    transport.encounterToRead = {
      resourceType: "Encounter",
      id: "encounter-7",
      status: "in-progress",
      subject: { reference: "Patient/patient-7" },
      period: { start: "2026-08-13T00:00:00.000Z" },
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.getEncounter(context, "encounter-7"),
    ).resolves.toMatchObject({
      id: "encounter-7",
      patientId: "patient-7",
      status: "in-progress",
    });
  });

  it("conditionally completes the scoped Encounter with an idempotency tag", async () => {
    const transport = new FakeTransport();
    transport.encounterToRead = {
      resourceType: "Encounter",
      id: "encounter-7",
      status: "in-progress",
      subject: { reference: "Patient/patient-7" },
      period: { start: "2026-09-11T01:00:00.000Z" },
      meta: {
        versionId: "7",
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await expect(
      gateway.completeEncounter({
        context,
        encounterId: "encounter-7",
        patientId: "patient-7",
        completedAt: "2026-09-11T02:00:00.000Z",
        idempotencyReference: "b".repeat(64),
      }),
    ).resolves.toEqual({
      id: "encounter-7",
      patientId: "patient-7",
      status: "finished",
      startedAt: "2026-09-11T01:00:00.000Z",
      endedAt: "2026-09-11T02:00:00.000Z",
      version: "8",
    });
    expect(transport.updateEncounterVersion).toBe("7");
    expect(transport.updatedEncounter).toMatchObject({
      status: "finished",
      period: { end: "2026-09-11T02:00:00.000Z" },
      meta: {
        tag: expect.arrayContaining([
          {
            system: "https://ai-clinic.local/fhir/tag/idempotency",
            code: "b".repeat(64),
          },
        ]),
      },
    });
  });

  it("finds a completed Encounter by the hashed recovery reference", async () => {
    const transport = new FakeTransport();
    transport.encounters = [
      {
        resourceType: "Encounter",
        id: "encounter-7",
        status: "finished",
        subject: { reference: "Patient/patient-7" },
        period: {
          start: "2026-09-11T01:00:00.000Z",
          end: "2026-09-11T02:00:00.000Z",
        },
        meta: {
          versionId: "8",
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
            {
              system: "https://ai-clinic.local/fhir/tag/idempotency",
              code: "b".repeat(64),
            },
          ],
        },
      },
    ];
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await expect(
      gateway.findCompletedEncounterByIdempotencyReference(
        context,
        "patient-7",
        "b".repeat(64),
      ),
    ).resolves.toMatchObject({ id: "encounter-7", status: "finished" });
    expect(transport.lastEncounterSearch).toMatchObject({
      subject: "Patient/patient-7",
      _tag: `https://ai-clinic.local/fhir/tag/idempotency|${"b".repeat(64)}`,
      _count: 2,
    });
  });

  it("maps Encounter If-Match conflicts without claiming an unknown success", async () => {
    const transport = new FakeTransport();
    transport.encounterToRead = {
      resourceType: "Encounter",
      id: "encounter-7",
      status: "in-progress",
      subject: { reference: "Patient/patient-7" },
      meta: {
        versionId: "7",
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.updateEncounterError = { status: 412 };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await expect(
      gateway.completeEncounter({
        context,
        encounterId: "encounter-7",
        patientId: "patient-7",
        completedAt: "2026-09-11T02:00:00.000Z",
        idempotencyReference: "c".repeat(64),
      }),
    ).rejects.toMatchObject<AppError>({
      statusCode: 409,
      code: "ENCOUNTER_VERSION_CONFLICT",
    });
  });

  it("builds a minimum-necessary workspace from the scoped patient and newest-first encounter history", async () => {
    const transport = new FakeTransport();
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-7",
      name: [{ text: "张三" }],
      gender: "male",
      birthDate: "1980-02-03",
      identifier: [{ system: patientNumberSystem, value: "MRN-7" }],
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.encounterToRead = {
      resourceType: "Encounter",
      id: "encounter-current",
      status: "in-progress",
      subject: { reference: "Patient/patient-7" },
      period: { start: "2026-08-19T01:00:00.000Z" },
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.encounters = [
      {
        resourceType: "Encounter",
        id: "encounter-older",
        status: "finished",
        class: { code: "AMB", display: "ambulatory" },
        subject: { reference: "Patient/patient-7" },
        period: { start: "2026-08-10T01:00:00.000Z" },
        meta: {
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
        },
      },
      {
        resourceType: "Encounter",
        id: "encounter-newer",
        status: "finished",
        class: { code: "AMB", display: "ambulatory" },
        subject: { reference: "Patient/patient-7" },
        period: { start: "2026-08-18T01:00:00.000Z" },
        meta: {
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
        },
      },
      {
        resourceType: "Encounter",
        id: "encounter-other-patient",
        status: "finished",
        subject: { reference: "Patient/patient-other" },
        period: { start: "2026-08-20T01:00:00.000Z" },
        meta: {
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
        },
      },
    ];
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    const workspace = await gateway.getDoctorWorkspace(
      context,
      "encounter-current",
    );

    expect(workspace).toMatchObject({
      patient: {
        id: "patient-7",
        displayName: "张三",
        patientNumber: "MRN-7",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: { id: "encounter-current", patientId: "patient-7" },
      clinicId: "clinic-a",
    });
    expect(workspace.history.map((item) => item.id)).toEqual([
      "encounter-newer",
      "encounter-older",
    ]);
    expect(transport.lastEncounterSearch).toEqual(
      expect.objectContaining({
        subject: "Patient/patient-7",
        _tag: "https://ai-clinic.local/fhir/tag/clinic-scope|tenant-a:clinic-a",
        _sort: "-date",
      }),
    );
  });

  it("rejects workspace access when the active encounter belongs to another clinic", async () => {
    const transport = new FakeTransport();
    transport.encounterToRead = {
      resourceType: "Encounter",
      id: "encounter-foreign",
      status: "in-progress",
      subject: { reference: "Patient/patient-7" },
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-b",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.getDoctorWorkspace(context, "encounter-foreign"),
    ).rejects.toMatchObject<AppError>({
      code: "ENCOUNTER_NOT_FOUND",
      statusCode: 404,
    });
    expect(transport.lastEncounterSearch).toBeUndefined();
  });

  it("rejects workspace access when the current encounter patient is outside the scope", async () => {
    const transport = new FakeTransport();
    transport.encounterToRead = {
      resourceType: "Encounter",
      id: "encounter-7",
      status: "in-progress",
      subject: { reference: "Patient/patient-7" },
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.getDoctorWorkspace(context, "encounter-7"),
    ).rejects.toMatchObject<AppError>({
      code: "PATIENT_NOT_FOUND",
      statusCode: 404,
    });
    expect(transport.lastEncounterSearch).toBeUndefined();
  });

  it("masks short or formatted phone values without returning raw input", () => {
    expect(maskPhone("+86 138-0000-8821")).toBe("861******8821");
    expect(maskPhone("12345")).toBe("****");
  });

  it("maps transport OperationOutcome not-found to 404 ENCOUNTER_NOT_FOUND", async () => {
    const transport = new FakeTransport();
    transport.readEncounterError = new OperationOutcomeError(notFound);
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.getEncounter(context, "missing-encounter"),
    ).rejects.toMatchObject<AppError>({
      code: "ENCOUNTER_NOT_FOUND",
      statusCode: 404,
    });
  });

  it("maps transport status 404 to 404 ENCOUNTER_NOT_FOUND", async () => {
    const transport = new FakeTransport();
    transport.readEncounterError = { status: 404 };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.getEncounter(context, "missing-encounter-2"),
    ).rejects.toMatchObject<AppError>({
      code: "ENCOUNTER_NOT_FOUND",
      statusCode: 404,
    });
  });

  it("maps transport non-404 failure to 502 CLINICAL_PLATFORM_ERROR", async () => {
    const transport = new FakeTransport();
    transport.readEncounterError = new Error("Connection reset by peer");
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.getEncounter(context, "encounter-err"),
    ).rejects.toMatchObject<AppError>({
      code: "CLINICAL_PLATFORM_ERROR",
      statusCode: 502,
    });
  });

  it("maps transport OperationOutcome not-found when reading patient to 404 PATIENT_NOT_FOUND", async () => {
    const transport = new FakeTransport();
    transport.readPatientError = new OperationOutcomeError(notFound);
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.getPatientCandidate(context, "missing-patient"),
    ).rejects.toMatchObject<AppError>({
      code: "PATIENT_NOT_FOUND",
      statusCode: 404,
    });
  });

  it("maps transport non-404 failure when reading patient to 502 CLINICAL_PLATFORM_ERROR", async () => {
    const transport = new FakeTransport();
    transport.readPatientError = new Error("Platform internal failure");
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.getPatientCandidate(context, "patient-err"),
    ).rejects.toMatchObject<AppError>({
      code: "CLINICAL_PLATFORM_ERROR",
      statusCode: 502,
    });
  });

  it("maps a canonical vital sign with server-derived performer", async () => {
    const transport = new FakeTransport();
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    const item = await gateway.createVitalSign({
      context,
      patientId: "patient-1",
      encounterId: "encounter-1",
      actor: {
        id: "doctor-1",
        role: "DOCTOR",
        practitionerRoleReference: "PractitionerRole/role-1",
      },
      vitalSign: {
        code: "8310-5",
        unit: "Cel",
        value: 37.2,
        effectiveDateTime: new Date().toISOString(),
      },
      idempotencyReference: "a".repeat(64),
    });
    expect(item).toMatchObject({
      id: "observation-created",
      code: "8310-5",
      unit: "Cel",
      value: 37.2,
      performerReference: "PractitionerRole/role-1",
    });
    expect(transport.createdObservation).toMatchObject({
      status: "final",
      subject: { reference: "Patient/patient-1" },
      encounter: { reference: "Encounter/encounter-1" },
      performer: [{ reference: "PractitionerRole/role-1" }],
      valueQuantity: {
        system: "http://unitsofmeasure.org",
        code: "Cel",
        unit: "Cel",
        value: 37.2,
      },
    });
  });

  it("rejects a provider response that changes the patient binding", async () => {
    const transport = new FakeTransport();
    transport.conditionalCreateObservation = async (observation) => ({
      ...observation,
      id: "observation-wrong-patient",
      meta: { ...observation.meta, versionId: "1" },
      subject: { reference: "Patient/patient-other" },
    });
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await expect(
      gateway.createVitalSign({
        context,
        patientId: "patient-1",
        encounterId: "encounter-1",
        actor: {
          id: "doctor-1",
          role: "DOCTOR",
          practitionerRoleReference: "PractitionerRole/role-1",
        },
        vitalSign: {
          code: "8867-4",
          unit: "/min",
          value: 72,
          effectiveDateTime: new Date().toISOString(),
        },
        idempotencyReference: "f".repeat(64),
      }),
    ).rejects.toMatchObject({
      statusCode: 502,
      code: "CLINICAL_PLATFORM_INVALID_RESPONSE",
    });
  });

  it("always creates allergy facts as unconfirmed with a server recorder", async () => {
    const transport = new FakeTransport();
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    const item = await gateway.createAllergy({
      context,
      patientId: "patient-1",
      actor: {
        id: "nurse-1",
        role: "NURSE",
        practitionerRoleReference: "PractitionerRole/nurse-role-1",
      },
      allergy: {
        coding: [{ system: "http://snomed.info/sct", code: "227493005" }],
      },
      idempotencyReference: "b".repeat(64),
    });
    expect(item).toMatchObject({
      verificationStatus: "unconfirmed",
      recorderReference: "PractitionerRole/nurse-role-1",
      noKnownAllergy: false,
    });
    expect(transport.createdAllergy).toMatchObject({
      verificationStatus: {
        coding: [expect.objectContaining({ code: "unconfirmed" })],
      },
      recorder: { reference: "PractitionerRole/nurse-role-1" },
    });
  });

  it("performs allergy verification as a version-aware update", async () => {
    const transport = new FakeTransport();
    transport.allergyToRead = {
      resourceType: "AllergyIntolerance",
      id: "allergy-1",
      meta: {
        versionId: "4",
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
      patient: { reference: "Patient/patient-1" },
      clinicalStatus: {
        coding: [
          {
            system:
              "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical",
            code: "active",
          },
        ],
      },
      verificationStatus: {
        coding: [
          {
            system:
              "http://terminology.hl7.org/CodeSystem/allergyintolerance-verification",
            code: "unconfirmed",
          },
        ],
      },
      code: {
        coding: [{ system: "http://snomed.info/sct", code: "227493005" }],
      },
      recordedDate: "2026-09-05T10:00:00.000Z",
      recorder: { reference: "PractitionerRole/nurse-role-1" },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    const item = await gateway.verifyAllergy({
      context,
      patientId: "patient-1",
      allergyId: "allergy-1",
      actor: {
        id: "doctor-1",
        role: "DOCTOR",
        practitionerRoleReference: "PractitionerRole/role-1",
      },
      verification: {
        action: "confirm",
        version: "4",
        reason: "医生核实",
      },
      idempotencyReference: "c".repeat(64),
    });
    expect(transport.updateVersion).toBe("4");
    expect(item).toMatchObject({
      version: "5",
      verificationStatus: "confirmed",
      recorderReference: "PractitionerRole/nurse-role-1",
    });
    expect(transport.updatedAllergy?.recorder?.reference).toBe(
      "PractitionerRole/nurse-role-1",
    );
  });

  it("rejects a provider vital-sign response without category or Encounter", async () => {
    const transport = new FakeTransport();
    transport.observations = [
      {
        resourceType: "Observation",
        id: "observation-invalid",
        meta: {
          versionId: "1",
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
        },
        status: "final",
        code: {
          coding: [{ system: "http://loinc.org", code: "8867-4" }],
        },
        subject: { reference: "Patient/patient-1" },
        effectiveDateTime: "2026-09-05T10:00:00.000Z",
        performer: [{ reference: "PractitionerRole/role-1" }],
        valueQuantity: {
          system: "http://unitsofmeasure.org",
          code: "/min",
          unit: "/min",
          value: 72,
        },
      },
    ];
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await expect(
      gateway.listVitalSigns(context, "patient-1"),
    ).rejects.toMatchObject({
      statusCode: 502,
      code: "CLINICAL_PLATFORM_INVALID_RESPONSE",
    });
  });

  it("asserts care relationship only for matching in-progress encounters", async () => {
    const transport = new FakeTransport();
    transport.encounterToRead = {
      resourceType: "Encounter",
      id: "encounter-1",
      status: "in-progress",
      subject: { reference: "Patient/patient-1" },
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await expect(
      gateway.assertCareRelationship(context, "encounter-1", "patient-1"),
    ).resolves.toBeUndefined();

    // Mismatched patient returns 404
    await expect(
      gateway.assertCareRelationship(context, "encounter-1", "patient-2"),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: "CLINICAL_RESOURCE_NOT_FOUND",
    });

    // Finished encounter returns 404
    transport.encounterToRead.status = "finished";
    await expect(
      gateway.assertCareRelationship(context, "encounter-1", "patient-1"),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: "CLINICAL_RESOURCE_NOT_FOUND",
    });
  });

  it("corrects vital sign preserving original performer, appending note, and rejecting entered-in-error re-correction", async () => {
    const transport = new FakeTransport();
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.encounterToRead = {
      resourceType: "Encounter",
      id: "encounter-1",
      status: "in-progress",
      subject: { reference: "Patient/patient-1" },
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.observationToRead = {
      resourceType: "Observation",
      id: "obs-1",
      meta: {
        versionId: "1",
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
      category: [
        {
          coding: [
            {
              system:
                "http://terminology.hl7.org/CodeSystem/observation-category",
              code: "vital-signs",
            },
          ],
        },
      ],
      status: "final",
      code: {
        coding: [{ system: "http://loinc.org", code: "8310-5" }],
      },
      subject: { reference: "Patient/patient-1" },
      encounter: { reference: "Encounter/encounter-1" },
      effectiveDateTime: "2026-09-05T10:00:00.000Z",
      performer: [{ reference: "PractitionerRole/original-nurse" }],
      valueQuantity: {
        system: "http://unitsofmeasure.org",
        code: "Cel",
        unit: "Cel",
        value: 36.5,
      },
      note: [{ text: "首次测量" }],
    };

    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    const result = await gateway.correctVitalSign({
      context,
      patientId: "patient-1",
      observationId: "obs-1",
      careEncounterId: "encounter-1",
      actor: {
        id: "doctor-1",
        role: "DOCTOR",
        practitionerRoleReference: "PractitionerRole/correcting-doctor",
      },
      expectedVersion: "1",
      idempotencyReference: "a".repeat(64),
      correction: {
        action: "AMEND",
        reasonCode: "DEVICE_ERROR",
        reasonText: "体温计校准后重新测量",
        replacement: {
          code: "8310-5",
          unit: "Cel",
          value: 37.2,
          effectiveDateTime: "2026-09-05T10:02:00.000Z",
        },
      },
    });

    expect(result.status).toBe("amended");
    expect(result.value).toBe(37.2);
    expect(result.performerReference).toBe("PractitionerRole/original-nurse");
    expect(transport.updatedObservation?.note).toEqual([
      { text: "首次测量" },
      { text: "DEVICE_ERROR: 体温计校准后重新测量" },
    ]);

    // Re-correcting an entered-in-error record rejected with 409 CLINICAL_STATE_CONFLICT
    transport.observationToRead.status = "entered-in-error";
    await expect(
      gateway.correctVitalSign({
        context,
        patientId: "patient-1",
        observationId: "obs-1",
        careEncounterId: "encounter-1",
        actor: {
          id: "doctor-1",
          role: "DOCTOR",
          practitionerRoleReference: "PractitionerRole/correcting-doctor",
        },
        expectedVersion: "1",
        idempotencyReference: "b".repeat(64),
        correction: {
          action: "ENTERED_IN_ERROR",
          reasonCode: "DUPLICATE_RECORD",
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "CLINICAL_STATE_CONFLICT",
    });
  });

  it("corrects allergy removing clinicalStatus on entered-in-error and mapping conflict to 409", async () => {
    const transport = new FakeTransport();
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.encounterToRead = {
      resourceType: "Encounter",
      id: "encounter-1",
      status: "in-progress",
      subject: { reference: "Patient/patient-1" },
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.allergyToRead = {
      resourceType: "AllergyIntolerance",
      id: "allergy-1",
      meta: {
        versionId: "1",
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
      patient: { reference: "Patient/patient-1" },
      clinicalStatus: {
        coding: [
          {
            system:
              "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical",
            code: "active",
          },
        ],
      },
      verificationStatus: {
        coding: [
          {
            system:
              "http://terminology.hl7.org/CodeSystem/allergyintolerance-verification",
            code: "unconfirmed",
          },
        ],
      },
      code: {
        coding: [{ system: "http://snomed.info/sct", code: "227493005" }],
      },
      recorder: { reference: "PractitionerRole/original-nurse" },
      recordedDate: "2026-09-05T09:00:00.000Z",
    };

    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    const result = await gateway.correctAllergy({
      context,
      patientId: "patient-1",
      allergyId: "allergy-1",
      careEncounterId: "encounter-1",
      actor: {
        id: "doctor-1",
        role: "DOCTOR",
        practitionerRoleReference: "PractitionerRole/correcting-doctor",
      },
      expectedVersion: "1",
      idempotencyReference: "c".repeat(64),
      correction: {
        action: "ENTERED_IN_ERROR",
        reasonCode: "DATA_ENTRY_ERROR",
        reasonText: "误录入同名患者",
      },
    });

    expect(result.verificationStatus).toBe("entered-in-error");
    expect(result.recorderReference).toBe("PractitionerRole/original-nurse");
    expect(transport.updatedAllergy?.clinicalStatus).toBeUndefined();
    expect(transport.updatedAllergy?.note).toEqual([
      { text: "DATA_ENTRY_ERROR: 误录入同名患者" },
    ]);

    // Version conflict mapped to 409 CLINICAL_VERSION_CONFLICT
    transport.allergyToRead.verificationStatus = {
      coding: [
        {
          system:
            "http://terminology.hl7.org/CodeSystem/allergyintolerance-verification",
          code: "unconfirmed",
        },
      ],
    };
    transport.updateAllergyError = { status: 412 };
    await expect(
      gateway.correctAllergy({
        context,
        patientId: "patient-1",
        allergyId: "allergy-1",
        careEncounterId: "encounter-1",
        actor: {
          id: "doctor-1",
          role: "DOCTOR",
          practitionerRoleReference: "PractitionerRole/correcting-doctor",
        },
        expectedVersion: "1",
        idempotencyReference: "d".repeat(64),
        correction: {
          action: "ENTERED_IN_ERROR",
          reasonCode: "DUPLICATE_RECORD",
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "CLINICAL_VERSION_CONFLICT",
    });
  });

  it("corrects allergy preserving existing clinicalStatus and verificationStatus on AMEND (ADR-008 addendum 01 section 3.3)", async () => {
    const transport = new FakeTransport();
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.encounterToRead = {
      resourceType: "Encounter",
      id: "encounter-1",
      status: "in-progress",
      subject: { reference: "Patient/patient-1" },
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
    };
    transport.allergyToRead = {
      resourceType: "AllergyIntolerance",
      id: "allergy-1",
      meta: {
        versionId: "1",
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
      patient: { reference: "Patient/patient-1" },
      clinicalStatus: {
        coding: [
          {
            system:
              "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical",
            code: "active",
          },
        ],
      },
      verificationStatus: {
        coding: [
          {
            system:
              "http://terminology.hl7.org/CodeSystem/allergyintolerance-verification",
            code: "confirmed",
          },
        ],
      },
      code: {
        coding: [{ system: "http://snomed.info/sct", code: "227493005" }],
      },
      recorder: { reference: "PractitionerRole/original-doctor" },
      recordedDate: "2026-09-05T09:00:00.000Z",
      note: [{ text: "原始记录备注" }],
    };

    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    const result = await gateway.correctAllergy({
      context,
      patientId: "patient-1",
      allergyId: "allergy-1",
      careEncounterId: "encounter-1",
      actor: {
        id: "doctor-1",
        role: "DOCTOR",
        practitionerRoleReference: "PractitionerRole/correcting-doctor",
      },
      expectedVersion: "1",
      idempotencyReference: "e".repeat(64),
      correction: {
        action: "AMEND",
        reasonCode: "PATIENT_CLARIFICATION",
        reasonText: "患者澄清具体物质为花生",
        replacement: {
          coding: [
            {
              system: "http://snomed.info/sct",
              code: "91935009",
              display: "Peanut",
            },
          ],
          category: "food",
          criticality: "high",
        },
      },
    });

    expect(result.verificationStatus).toBe("confirmed");
    expect(result.clinicalStatus).toBe("active");
    expect(result.recorderReference).toBe("PractitionerRole/original-doctor");
    expect(
      transport.updatedAllergy?.verificationStatus?.coding?.[0]?.code,
    ).toBe("confirmed");
    expect(transport.updatedAllergy?.clinicalStatus?.coding?.[0]?.code).toBe(
      "active",
    );
    expect(transport.updatedAllergy?.recorder?.reference).toBe(
      "PractitionerRole/original-doctor",
    );
    expect(transport.updatedAllergy?.recordedDate).toBe(
      "2026-09-05T09:00:00.000Z",
    );
    expect(transport.updatedAllergy?.code?.coding?.[0]?.code).toBe("91935009");
    expect(transport.updatedAllergy?.note).toEqual([
      { text: "原始记录备注" },
      { text: "PATIENT_CLARIFICATION: 患者澄清具体物质为花生" },
    ]);
  });

  it("lists in-scope Condition resources without copying clinical text into identifiers", async () => {
    const transport = new FakeTransport();
    transport.conditions = [
      {
        resourceType: "Condition",
        id: "condition-1",
        meta: {
          versionId: "3",
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
        },
        subject: { reference: "Patient/patient-1" },
        encounter: { reference: "Encounter/encounter-1" },
        clinicalStatus: {
          coding: [
            {
              system:
                "http://terminology.hl7.org/CodeSystem/condition-clinical",
              code: "active",
            },
          ],
        },
        verificationStatus: {
          coding: [
            {
              system:
                "http://terminology.hl7.org/CodeSystem/condition-ver-status",
              code: "confirmed",
            },
          ],
        },
        code: {
          coding: [
            {
              system: "http://snomed.info/sct",
              code: "38341003",
              display: "Hypertensive disorder",
            },
          ],
        },
        recordedDate: "2026-01-02T00:00:00.000Z",
      },
    ];
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await expect(gateway.listConditions(context, "patient-1")).resolves.toEqual(
      [
        {
          id: "condition-1",
          version: "3",
          encounterId: "encounter-1",
          clinicalStatus: "active",
          verificationStatus: "confirmed",
          code: [
            {
              system: "http://snomed.info/sct",
              code: "38341003",
              display: "Hypertensive disorder",
            },
          ],
          recordedDate: "2026-01-02T00:00:00.000Z",
        },
      ],
    );
  });

  it("lists scoped medication requests for a patient and maps to MedicationRequestDto", async () => {
    const transport = new FakeTransport();
    transport.medicationRequests = [
      {
        resourceType: "MedicationRequest",
        id: "mr-1",
        status: "active",
        intent: "order",
        subject: { reference: "Patient/patient-1" },
        encounter: { reference: "Encounter/encounter-1" },
        meta: {
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
          versionId: "1",
        },
        medicationCodeableConcept: {
          coding: [{ code: "SYN.AMOX", display: "阿莫西林胶囊" }],
          text: "阿莫西林胶囊",
        },
        authoredOn: "2026-09-18T10:00:00.000Z",
      },
      {
        resourceType: "MedicationRequest",
        id: "mr-foreign",
        status: "active",
        intent: "order",
        subject: { reference: "Patient/patient-1" },
        meta: {
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "ten-other:cli-other",
            },
          ],
          versionId: "1",
        },
        medicationCodeableConcept: {
          coding: [{ code: "SYN.OTHER", display: "其他药" }],
        },
      },
      {
        resourceType: "MedicationRequest",
        id: "mr-other-patient",
        status: "active",
        intent: "order",
        subject: { reference: "Patient/patient-2" },
        meta: {
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
          versionId: "1",
        },
        medicationCodeableConcept: {
          coding: [{ code: "SYN.AMOX", display: "阿莫西林胶囊" }],
        },
      },
    ];
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    const result = await gateway.listMedicationRequests(context, "patient-1");
    expect(transport.lastMedicationRequestSearchQuery).toEqual({
      subject: "Patient/patient-1",
      status: "active",
      _tag: "https://ai-clinic.local/fhir/tag/clinic-scope|tenant-a:clinic-a",
      _sort: "-_lastUpdated",
      _count: 100,
    });
    expect(result).toEqual([
      {
        id: "mr-1",
        version: "1",
        encounterId: "encounter-1",
        status: "active",
        intent: "order",
        drugCode: "SYN.AMOX",
        drugDisplayName: "阿莫西林胶囊",
        authoredOn: "2026-09-18T10:00:00.000Z",
      },
    ]);
  });

  it("decodes drugCode from medicationReference identifier and display when codeable concept is absent", async () => {
    const transport = new FakeTransport();
    transport.medicationRequests = [
      {
        resourceType: "MedicationRequest",
        id: "mr-ref",
        status: "active",
        intent: "order",
        subject: { reference: "Patient/patient-1" },
        meta: {
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
          ],
          versionId: "1",
        },
        medicationReference: {
          reference: "Medication/med-1",
          display: "华法林钠片",
          identifier: {
            system: "https://ai-clinic.local/drug-code",
            value: "WARFARIN",
          },
        },
      },
    ];
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    const result = await gateway.listMedicationRequests(context, "patient-1");
    expect(result).toEqual([
      expect.objectContaining({
        id: "mr-ref",
        drugCode: "WARFARIN",
        drugDisplayName: "华法林钠片",
      }),
    ]);
  });

  it("fails closed with CLINICAL_RECORD_PAGE_OVERFLOW when medication requests hit the 100-page limit", async () => {
    const transport = new FakeTransport();
    transport.medicationRequests = Array.from({ length: 100 }, (_, i) => ({
      resourceType: "MedicationRequest" as const,
      id: `mr-${i}`,
      status: "active" as const,
      subject: { reference: "Patient/patient-1" },
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
      medicationCodeableConcept: {
        coding: [{ code: `DRUG-${i}`, display: `Drug ${i}` }],
      },
    }));
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await expect(
      gateway.listMedicationRequests(context, "patient-1"),
    ).rejects.toMatchObject({
      code: "CLINICAL_RECORD_PAGE_OVERFLOW",
      statusCode: 502,
    });
  });

  it("fails closed with CLINICAL_RECORD_PAGE_OVERFLOW when safety observations hit the 100-page limit", async () => {
    const transport = new FakeTransport();
    transport.observations = Array.from({ length: 100 }, (_, i) => ({
      resourceType: "Observation" as const,
      id: `obs-${i}`,
      status: "final" as const,
      subject: { reference: "Patient/patient-1" },
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-a:clinic-a",
          },
        ],
      },
      code: {
        coding: [
          {
            system: "http://snomed.info/sct",
            code: "235856003",
          },
        ],
      },
    }));
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await expect(
      gateway.listSafetyObservations(context, "patient-1"),
    ).rejects.toMatchObject({
      code: "CLINICAL_RECORD_PAGE_OVERFLOW",
      statusCode: 502,
    });
  });

  it("creates a FHIR Condition bound to the encounter", async () => {
    const transport = new FakeTransport();
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    const result = await gateway.createCondition({
      context,
      patientId: "patient-1",
      actor: {
        id: "doc-1",
        role: "DOCTOR",
        practitionerRoleReference: "PractitionerRole/role-1",
      },
      condition: {
        encounterId: "encounter-1",
        code: [
          {
            system: "http://hl7.org/fhir/sid/icd-10",
            code: "I10",
            display: "原发性高血压",
          },
        ],
        clinicalStatus: "active",
        verificationStatus: "confirmed",
      },
      idempotencyReference: "idem-cond-1",
    });
    expect(result.id).toBe("condition-created");
    expect(result.encounterId).toBe("encounter-1");
    expect(result.clinicalStatus).toBe("active");
    expect(result.verificationStatus).toBe("confirmed");
    expect(transport.createdCondition?.subject?.reference).toBe(
      "Patient/patient-1",
    );
    expect(transport.createdCondition?.encounter?.reference).toBe(
      "Encounter/encounter-1",
    );
  });

  it.each([
    [
      "patient",
      (condition: IdentifiedCondition) => ({
        ...condition,
        subject: { reference: "Patient/patient-other" },
      }),
    ],
    [
      "encounter",
      (condition: IdentifiedCondition) => ({
        ...condition,
        encounter: { reference: "Encounter/encounter-other" },
      }),
    ],
    [
      "asserter",
      (condition: IdentifiedCondition) => ({
        ...condition,
        asserter: { reference: "PractitionerRole/role-other" },
      }),
    ],
    [
      "idempotency tag",
      (condition: IdentifiedCondition) => ({
        ...condition,
        meta: { ...condition.meta, tag: condition.meta?.tag?.slice(0, 1) },
      }),
    ],
    [
      "clinical status",
      (condition: IdentifiedCondition) => ({
        ...condition,
        clinicalStatus: {
          coding: [
            {
              system:
                "http://terminology.hl7.org/CodeSystem/condition-clinical",
              code: "inactive",
            },
          ],
        },
      }),
    ],
    [
      "verification status",
      (condition: IdentifiedCondition) => ({
        ...condition,
        verificationStatus: {
          coding: [
            {
              system:
                "http://terminology.hl7.org/CodeSystem/condition-ver-status",
              code: "provisional",
            },
          ],
        },
      }),
    ],
    [
      "coding",
      (condition: IdentifiedCondition) => ({
        ...condition,
        code: {
          coding: [
            ...(condition.code?.coding ?? []),
            { system: "http://hl7.org/fhir/sid/icd-10", code: "J06.9" },
          ],
        },
      }),
    ],
  ])(
    "rejects a created Condition with mismatched %s",
    async (_field, mutate) => {
      const transport = new FakeTransport();
      transport.conditionalCreateCondition = async (condition) =>
        mutate({
          ...condition,
          id: "condition-invalid",
          meta: { ...condition.meta, versionId: "1" },
        });
      const gateway = new MedplumClinicalGateway(
        transport,
        patientNumberSystem,
      );

      await expect(
        gateway.createCondition({
          context,
          patientId: "patient-1",
          actor: {
            id: "doc-1",
            role: "DOCTOR",
            practitionerRoleReference: "PractitionerRole/role-1",
          },
          condition: {
            encounterId: "encounter-1",
            code: [{ system: "http://hl7.org/fhir/sid/icd-10", code: "I10" }],
            clinicalStatus: "active",
            verificationStatus: "confirmed",
          },
          idempotencyReference: "idem-cond-1",
        }),
      ).rejects.toMatchObject({
        statusCode: 502,
        code: "CLINICAL_PLATFORM_INVALID_RESPONSE",
      });
    },
  );

  it("recovers a Condition by patient, exact encounter and idempotency tag", async () => {
    const transport = new FakeTransport();
    transport.conditions = [
      {
        resourceType: "Condition",
        id: "condition-recovered",
        subject: { reference: "Patient/patient-1" },
        encounter: { reference: "Encounter/encounter-1" },
        clinicalStatus: {
          coding: [
            {
              system:
                "http://terminology.hl7.org/CodeSystem/condition-clinical",
              code: "active",
            },
          ],
        },
        verificationStatus: {
          coding: [
            {
              system:
                "http://terminology.hl7.org/CodeSystem/condition-ver-status",
              code: "confirmed",
            },
          ],
        },
        code: {
          coding: [{ system: "http://hl7.org/fhir/sid/icd-10", code: "I10" }],
        },
        meta: {
          versionId: "4",
          tag: [
            {
              system: "https://ai-clinic.local/fhir/tag/clinic-scope",
              code: "tenant-a:clinic-a",
            },
            {
              system: "https://ai-clinic.local/fhir/tag/idempotency",
              code: "idem-cond-recovery",
            },
          ],
        },
      },
    ];
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);

    await expect(
      gateway.findConditionByIdempotencyReference(
        context,
        "patient-1",
        "encounter-1",
        "idem-cond-recovery",
      ),
    ).resolves.toMatchObject({
      id: "condition-recovered",
      encounterId: "encounter-1",
      verificationStatus: "confirmed",
      clinicalStatus: "active",
    });
    expect(transport.lastConditionSearch).toEqual({
      patient: "Patient/patient-1",
      encounter: "Encounter/encounter-1",
      _tag: "https://ai-clinic.local/fhir/tag/idempotency|idem-cond-recovery",
      _count: 2,
    });
  });

  describe("syncFormalNote", () => {
    it("creates a FHIR DocumentReference on note confirmation", async () => {
      const transport = new FakeTransport();
      const gateway = new MedplumClinicalGateway(
        transport,
        patientNumberSystem,
      );

      const result = await gateway.syncFormalNote({
        context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        authorId: "doctor-1",
        revisionNo: 0,
        action: "CONFIRM",
        note: {
          subjective: "发热两天",
          objective: "T 38.5C",
          assessment: "上呼吸道感染",
          plan: "口服退热药",
        },
        idempotencyReference: "confirm-key-1",
      });

      expect(result.status).toBe("current");
      expect(result.docStatus).toBe("final");
      expect(result.documentReferenceId).toBe("docref-created-1");
      expect(transport.documentReferences).toHaveLength(1);
      const doc = transport.documentReferences[0];
      expect(doc.status).toBe("current");
      expect(doc.docStatus).toBe("final");
      expect(doc.subject).toEqual({ reference: "Patient/patient-1" });
      expect(doc.context?.encounter?.[0]).toEqual({
        reference: "Encounter/encounter-1",
      });
      expect(doc.type?.coding?.[0]?.code).toBe("11488-4");
      expect(doc.category?.[0]?.coding?.[0]?.code).toBe("clinical-note");
      expect(doc.content?.[0]?.attachment?.data).toBeDefined();
      const decoded = Buffer.from(
        doc.content![0].attachment!.data!,
        "base64",
      ).toString("utf8");
      expect(decoded).toContain("[主诉与现病史]\n发热两天");
      expect(decoded).toContain("[处置计划]\n口服退热药");
    });

    it("does not create a new FHIR version when the same formal-note sync is replayed", async () => {
      const transport = new FakeTransport();
      const gateway = new MedplumClinicalGateway(
        transport,
        patientNumberSystem,
      );
      const input = {
        context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        authorId: "doctor-1",
        revisionNo: 0,
        action: "CONFIRM" as const,
        note: { subjective: "发热两天" },
        idempotencyReference: "confirm-key-1",
      };

      const first = await gateway.syncFormalNote(input);
      const replay = await gateway.syncFormalNote(input);

      expect(replay).toEqual(first);
      expect(transport.documentReferences).toHaveLength(1);
      expect(transport.documentReferenceUpdateCount).toBe(0);
    });

    it("updates existing DocumentReference to amended status on note correction", async () => {
      const transport = new FakeTransport();
      const gateway = new MedplumClinicalGateway(
        transport,
        patientNumberSystem,
      );

      // Pre-populate existing DocumentReference from confirmation
      await gateway.syncFormalNote({
        context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        authorId: "doctor-1",
        revisionNo: 0,
        action: "CONFIRM",
        note: { subjective: "发热两天" },
        idempotencyReference: "confirm-key-1",
      });

      // Now amend with revision 1
      const result = await gateway.syncFormalNote({
        context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        authorId: "doctor-1",
        revisionNo: 1,
        action: "AMEND",
        note: { subjective: "发热三天伴咽痛" },
        reasonCode: "CLINICAL_CORRECTION",
        reasonDetail: "补充病程与症状",
        idempotencyReference: "correct-key-1",
      });

      expect(result.status).toBe("current");
      expect(result.docStatus).toBe("amended");
      const doc = transport.documentReferences[0];
      expect(doc.docStatus).toBe("amended");
      const decoded = Buffer.from(
        doc.content![0].attachment!.data!,
        "base64",
      ).toString("utf8");
      expect(decoded).toContain("发热三天伴咽痛");
    });

    it("updates existing DocumentReference to entered-in-error on voiding correction", async () => {
      const transport = new FakeTransport();
      const gateway = new MedplumClinicalGateway(
        transport,
        patientNumberSystem,
      );

      // Pre-populate existing DocumentReference
      await gateway.syncFormalNote({
        context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        authorId: "doctor-1",
        revisionNo: 0,
        action: "CONFIRM",
        note: { subjective: "误录病历内容" },
        idempotencyReference: "confirm-key-1",
      });

      // Now void with ENTERED_IN_ERROR
      const result = await gateway.syncFormalNote({
        context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        authorId: "doctor-1",
        revisionNo: 1,
        action: "ENTERED_IN_ERROR",
        note: {},
        reasonCode: "ENTERED_IN_ERROR",
        reasonDetail: "患者挂错号，该病历整单作废",
        idempotencyReference: "void-key-1",
      });

      expect(result.status).toBe("entered-in-error");
      expect(result.docStatus).toBe("entered-in-error");
      const doc = transport.documentReferences[0];
      expect(doc.status).toBe("entered-in-error");
      expect(doc.docStatus).toBe("entered-in-error");
    });
  });

  describe("syncMedicationDispense & queryMedicationDispense", () => {
    it("creates MedicationDispense with scope, idempotency tag and erp document id", async () => {
      const transport = new FakeTransport();
      const gateway = new MedplumClinicalGateway(
        transport,
        patientNumberSystem,
      );

      const result = await gateway.syncMedicationDispense({
        context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        authorId: "doctor-1",
        operation: "DEDUCT",
        medicationRequestIds: ["mr-1"],
        sourceEventId: "dispense-evt-1",
        erpDocumentId: "MAT-STE-2026-00001",
        idempotencyReference: "idem-dispense-1",
      });

      expect(result.medicationDispenseId).toBe("md-created-1");
      expect(transport.medicationDispenses).toHaveLength(1);
      const created = transport.medicationDispenses[0];
      expect(created.status).toBe("completed");
      expect(created.subject?.reference).toBe("Patient/patient-1");
      expect(created.context?.reference).toBe("Encounter/encounter-1");
      expect(created.authorizingPrescription).toEqual([
        { reference: "MedicationRequest/mr-1" },
      ]);
      expect(created.identifier).toContainEqual({
        system: "https://ai-clinic.local/erp/stock-entry",
        value: "MAT-STE-2026-00001",
      });
      expect(created.meta?.tag).toContainEqual({
        system: "https://ai-clinic.local/fhir/tag/clinic-scope",
        code: "tenant-a:clinic-a",
      });
      expect(created.meta?.tag).toContainEqual({
        system: "https://ai-clinic.local/fhir/tag/idempotency",
        code: "idem-dispense-1",
      });
    });

    it("replays existing MedicationDispense when idempotencyReference matches", async () => {
      const transport = new FakeTransport();
      const gateway = new MedplumClinicalGateway(
        transport,
        patientNumberSystem,
      );

      transport.medicationDispenses = [
        {
          resourceType: "MedicationDispense",
          id: "md-existing-99",
          status: "completed",
          meta: {
            tag: [
              {
                system: "https://ai-clinic.local/fhir/tag/clinic-scope",
                code: "tenant-a:clinic-a",
              },
              {
                system: "https://ai-clinic.local/fhir/tag/idempotency",
                code: "idem-dispense-replayed",
              },
            ],
          },
        },
      ];

      const result = await gateway.syncMedicationDispense({
        context,
        encounterId: "encounter-1",
        patientId: "patient-1",
        authorId: "doctor-1",
        operation: "DEDUCT",
        medicationRequestIds: ["mr-1"],
        sourceEventId: "dispense-evt-2",
        erpDocumentId: "MAT-STE-2026-00002",
        idempotencyReference: "idem-dispense-replayed",
      });

      expect(result.medicationDispenseId).toBe("md-existing-99");
      expect(transport.medicationDispenses).toHaveLength(1);
    });

    it("queries MedicationDispense by idempotencyReference", async () => {
      const transport = new FakeTransport();
      const gateway = new MedplumClinicalGateway(
        transport,
        patientNumberSystem,
      );

      transport.medicationDispenses = [
        {
          resourceType: "MedicationDispense",
          id: "md-query-1",
          status: "completed",
          meta: {
            tag: [
              {
                system: "https://ai-clinic.local/fhir/tag/clinic-scope",
                code: "tenant-a:clinic-a",
              },
              {
                system: "https://ai-clinic.local/fhir/tag/idempotency",
                code: "query-key-1",
              },
            ],
          },
        },
      ];

      const found = await gateway.queryMedicationDispense({
        context,
        sourceEventId: "dispense-evt-3",
        idempotencyReference: "query-key-1",
      });
      expect(found?.medicationDispenseId).toBe("md-query-1");

      const notFound = await gateway.queryMedicationDispense({
        context,
        sourceEventId: "dispense-evt-4",
        idempotencyReference: "query-key-none",
      });
      expect(notFound).toBeUndefined();
    });
  });
});

describe("formal MedicationRequest recovery", () => {
  const line = (drugCode: string, lineId: string) => ({
    lineId,
    catalogItemId: "00000000-0000-4000-8000-000000000001",
    drugCode,
    drugDisplayName: drugCode,
    allergenCodes: [],
    doseAmount: "1",
    doseUnit: "mg" as const,
    doseUnitLabel: "mg",
    route: "oral" as const,
    routeLabel: "口服",
    frequency: "once" as const,
    frequencyLabel: "每日一次",
    durationDays: "1",
    totalQuantity: "1",
    dispensingUnit: "tablet" as const,
    dispensingUnitLabel: "片",
  });
  const input = (lines: ReturnType<typeof line>[]) => ({
    context,
    encounterId: "encounter-1",
    patientId: "patient-1",
    authorId: "doctor-1",
    lines,
    idempotencyReference: "rx-recovery-key",
  });

  it("resumes a partially created two-line prescription before reporting success", async () => {
    const transport = new FakeTransport();
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    const originalCreate = transport.createMedicationRequest.bind(transport);
    let calls = 0;
    transport.createMedicationRequest = async (request) => {
      calls += 1;
      if (calls === 2) throw new Error("second line temporarily unavailable");
      return originalCreate(request);
    };
    const command = input([line("DRUG-A", "a"), line("DRUG-B", "b")]);
    await expect(
      gateway.syncFormalMedicationRequest(command),
    ).rejects.toBeDefined();
    transport.createMedicationRequest = originalCreate;

    const result = await gateway.syncFormalMedicationRequest(command);
    expect(result.medicationRequestIds).toHaveLength(2);
    expect(transport.medicationRequests).toHaveLength(2);
  });

  it("rejects a changed drug under the same formal prescription key", async () => {
    const transport = new FakeTransport();
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    await gateway.syncFormalMedicationRequest(input([line("DRUG-A", "a")]));
    await expect(
      gateway.syncFormalMedicationRequest(input([line("DRUG-B", "a")])),
    ).rejects.toMatchObject<AppError>({ code: "IDEMPOTENCY_KEY_REUSED" });
    expect(transport.medicationRequests).toHaveLength(1);
  });

  it("creates one formal request when identical operations race", async () => {
    const transport = new FakeTransport();
    const originalSearch = transport.searchMedicationRequests.bind(transport);
    let searches = 0;
    transport.searchMedicationRequests = async (query) => {
      searches += 1;
      return searches <= 2 ? [] : originalSearch(query);
    };
    const gateway = new MedplumClinicalGateway(transport, patientNumberSystem);
    const command = input([line("DRUG-A", "a")]);
    const [first, second] = await Promise.all([
      gateway.syncFormalMedicationRequest(command),
      gateway.syncFormalMedicationRequest(command),
    ]);
    expect(first.medicationRequestIds).toEqual(second.medicationRequestIds);
    expect(transport.medicationRequests).toHaveLength(1);
  });
});
describe("ACI-0285 scoped response and idempotent payload regression", () => {
  const context = { tenantId: "tenant-a", clinicId: "clinic-a" };
  const meta = {
    tag: [
      {
        system: "https://ai-clinic.local/fhir/tag/clinic-scope",
        code: "tenant-a:clinic-a",
      },
    ],
  };
  function setup() {
    const transport = new FakeTransport();
    transport.patientToRead = {
      resourceType: "Patient",
      id: "patient-1",
      meta,
    };
    return {
      transport,
      gateway: new MedplumClinicalGateway(
        transport,
        "synthetic-patient-number",
      ),
    };
  }
  for (const phone of ["synthetic-duplicate-phone", undefined])
    it(`keeps same-name patients separate with ${phone ?? "no phone"}`, async () => {
      const { transport, gateway } = setup();
      transport.patients = ["p1", "p2"].map((id) => ({
        resourceType: "Patient",
        id,
        meta,
        name: [{ text: "Synthetic Same Name" }],
        ...(phone ? { telecom: [{ system: "phone", value: phone }] } : {}),
      }));
      const candidates = await gateway.searchPatientCandidates(context, {
        name: "Synthetic Same Name",
      });
      expect(candidates.map((p) => p.id)).toEqual(["p1", "p2"]);
      expect(candidates.every((p) => p.requiresHumanConfirmation)).toBe(true);
      expect(transport.createdEncounter).toBeUndefined();
    });
  for (const invalid of [
    { resourceType: "Encounter" },
    { id: "bad/id" },
    { id: "" },
    { meta: undefined },
    {
      meta: {
        tag: [
          {
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code: "tenant-b:clinic-a",
          },
        ],
      },
    },
  ])
    it(`rejects malformed/mixed Patient search ${JSON.stringify(invalid)}`, async () => {
      const { transport, gateway } = setup();
      transport.patients = [
        transport.patientToRead,
        { ...transport.patientToRead, ...invalid } as IdentifiedPatient,
      ];
      await expect(
        gateway.searchPatientCandidates(context, { name: "Synthetic" }),
      ).rejects.toMatchObject({ code: "CLINICAL_PLATFORM_RESPONSE_INVALID" });
    });
  it("rejects a read returning the wrong scoped Patient ID", async () => {
    const { transport, gateway } = setup();
    transport.patientToRead.id = "different-id";
    await expect(
      gateway.startEncounter(context, "patient-1", "original-key"),
    ).rejects.toMatchObject({ code: "CLINICAL_PLATFORM_RESPONSE_INVALID" });
    expect(transport.createdEncounter).toBeUndefined();
  });
  it("keeps identical Patient replay and rejects changed payload under the same key", async () => {
    const { transport, gateway } = setup();
    let stored: IdentifiedPatient | undefined;
    transport.conditionalCreatePatient = async (patient) =>
      stored ?? (stored = { ...patient, id: "original-patient" });
    const input = { name: "Synthetic Patient", gender: "female" as const };
    const first = await gateway.registerPatient(
      context,
      input,
      "patient-original-key",
    );
    expect(
      (await gateway.registerPatient(context, input, "patient-original-key"))
        .id,
    ).toBe(first.id);
    for (const changed of [
      { ...input, name: "Synthetic Changed" },
      { ...input, birthDate: "2000-01-01" },
      { ...input, gender: "male" as const },
    ]) {
      await expect(
        gateway.registerPatient(context, changed, "patient-original-key"),
      ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    }
  });
  for (const invalid of [
    { status: "finished" },
    { subject: { reference: "Patient/different-patient" } },
    { period: { start: "not-a-date" } },
    { id: "bad/id" },
    { resourceType: "Patient" },
    { meta: undefined },
  ])
    it(`rejects incompatible conditional Encounter response ${JSON.stringify(invalid)}`, async () => {
      const { transport, gateway } = setup();
      transport.conditionalCreateEncounter = async (encounter) =>
        ({
          ...encounter,
          id: "synthetic-e",
          ...invalid,
        }) as IdentifiedEncounter;
      await expect(
        gateway.startEncounter(context, "patient-1", "original-key"),
      ).rejects.toMatchObject({
        code: invalid.subject
          ? "IDEMPOTENCY_CONFLICT"
          : "CLINICAL_PLATFORM_RESPONSE_INVALID",
      });
    });
  it("reads the original scoped operation without creating a new Encounter", async () => {
    const { transport, gateway } = setup();
    const created = await gateway.startEncounter(
      context,
      "patient-1",
      "original-key",
    );
    transport.encounters = [{ ...transport.createdEncounter!, id: created.id }];
    const originalRequest = transport.createdEncounter;
    expect(
      await gateway.findStartedEncounter(context, "patient-1", "original-key"),
    ).toEqual(created);
    expect(transport.createdEncounter).toBe(originalRequest);
    expect(transport.lastEncounterSearch?._count).toBe(2);
    transport.encounters = [];
    expect(
      await gateway.findStartedEncounter(context, "patient-1", "original-key"),
    ).toBeUndefined();
    transport.encounters = [originalRequest!, originalRequest!].map((e, i) => ({
      ...e,
      id: `duplicate-${i}`,
    }));
    await expect(
      gateway.findStartedEncounter(context, "patient-1", "original-key"),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });
});
describe("ACI-0285 external operation and unambiguous scope tags", () => {
  const context = { tenantId: "tenant-a", clinicId: "clinic-a" };
  it("rejects an identical registration payload with a missing original operation tag", async () => {
    const transport = new FakeTransport();
    transport.conditionalCreatePatient = async (patient) => ({
      ...patient,
      id: "synthetic-p",
      meta: {
        tag: patient.meta?.tag?.filter(
          (tag) =>
            tag.system === "https://ai-clinic.local/fhir/tag/clinic-scope",
        ),
      },
    });
    await expect(
      new MedplumClinicalGateway(transport, "synthetic").registerPatient(
        context,
        { name: "Synthetic" },
        "original-register-key",
      ),
    ).rejects.toMatchObject({ code: "CLINICAL_PLATFORM_RESPONSE_INVALID" });
  });
  it("rejects a Patient claiming two clinic scopes", async () => {
    const transport = new FakeTransport();
    transport.patients = [
      {
        resourceType: "Patient",
        id: "synthetic-p",
        meta: {
          tag: ["tenant-a:clinic-a", "tenant-b:clinic-a"].map((code) => ({
            system: "https://ai-clinic.local/fhir/tag/clinic-scope",
            code,
          })),
        },
      },
    ];
    await expect(
      new MedplumClinicalGateway(
        transport,
        "synthetic",
      ).searchPatientCandidates(context, { name: "Synthetic" }),
    ).rejects.toMatchObject({ code: "CLINICAL_PLATFORM_RESPONSE_INVALID" });
  });
});
