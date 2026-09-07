import { OperationOutcomeError, notFound } from "@medplum/core";
import type { Encounter, Patient } from "@medplum/fhirtypes";
import { describe, expect, it } from "vitest";
import type { AppError } from "../../errors.js";
import {
  maskPhone,
  MedplumClinicalGateway,
  type MedplumTransport,
} from "./medplum-clinical-gateway.js";

type IdentifiedPatient = Patient & { id: string };
type IdentifiedEncounter = Encounter & { id: string };

class FakeTransport implements MedplumTransport {
  patients: IdentifiedPatient[] = [];
  encounters: IdentifiedEncounter[] = [];
  lastSearch: Record<string, string | number> | undefined;
  lastEncounterSearch: Record<string, string | number> | undefined;
  createdPatient: Patient | undefined;
  patientCreateQuery: string | undefined;
  createdEncounter: Encounter | undefined;
  encounterCreateQuery: string | undefined;
  readPatientError: unknown = undefined;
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

  async readPatient(): Promise<IdentifiedPatient> {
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
}

const context = { tenantId: "tenant-a", clinicId: "clinic-a" };
const patientNumberSystem =
  "https://ai-clinic.local/fhir/identifier/patient-number";

describe("Medplum clinical gateway", () => {
  it("scopes searches and returns masked, human-confirmed candidates", async () => {
    const transport = new FakeTransport();
    transport.patients = [
      {
        resourceType: "Patient",
        id: "patient-1",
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
});
