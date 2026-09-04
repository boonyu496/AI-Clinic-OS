import { describe, expect, it } from "vitest";
import type { AppError } from "../../errors.js";
import { SyntheticClinicalGateway } from "./synthetic-clinical-gateway.js";

const scopeA = { tenantId: "tenant-a", clinicId: "clinic-a" };
const scopeB = { tenantId: "tenant-b", clinicId: "clinic-b" };

describe("SyntheticClinicalGateway", () => {
  it("is ready only as an explicit in-process development/test source", async () => {
    const gateway = new SyntheticClinicalGateway();

    await expect(gateway.checkReady()).resolves.toBeUndefined();
  });

  it("returns masked patient candidates that always require human confirmation", async () => {
    const gateway = new SyntheticClinicalGateway();
    const created = await gateway.registerPatient(
      scopeA,
      {
        name: "合成张三",
        phone: "13800008821",
        gender: "male",
        patientNumber: "SYN-001",
      },
      "patient-create-001",
    );

    const result = await gateway.searchPatientCandidates(scopeA, {
      name: "张三",
      phone: "13800008821",
    });

    expect(result).toEqual([
      expect.objectContaining({
        id: created.id,
        displayName: "合成张三",
        maskedPhone: "138****8821",
        matchedBy: ["name", "phone"],
        requiresHumanConfirmation: true,
      }),
    ]);
  });

  it("keeps patients and idempotent patient creation isolated by tenant and clinic", async () => {
    const gateway = new SyntheticClinicalGateway();
    const input = { name: "合成李四", patientNumber: "SYN-002" };

    const created = await gateway.registerPatient(
      scopeA,
      input,
      "patient-create-002",
    );
    const replayed = await gateway.registerPatient(
      scopeA,
      input,
      "patient-create-002",
    );
    const sameKeyOtherScope = await gateway.registerPatient(
      scopeB,
      input,
      "patient-create-002",
    );

    expect(replayed.id).toBe(created.id);
    expect(sameKeyOtherScope.id).not.toBe(created.id);
    await expect(
      gateway.getEncounter(scopeB, "synthetic-encounter-unknown"),
    ).rejects.toMatchObject<AppError>({ code: "ENCOUNTER_NOT_FOUND" });
    await expect(
      gateway.startEncounter(scopeB, created.id, "encounter-start-002"),
    ).rejects.toMatchObject<AppError>({ code: "PATIENT_NOT_FOUND" });
  });

  it("creates only scoped in-progress encounters and replays the same idempotency key", async () => {
    const gateway = new SyntheticClinicalGateway();
    const patient = await gateway.registerPatient(
      scopeA,
      { name: "合成王五" },
      "patient-create-003",
    );

    const first = await gateway.startEncounter(
      scopeA,
      patient.id,
      "encounter-start-003",
    );
    const replayed = await gateway.startEncounter(
      scopeA,
      patient.id,
      "encounter-start-003",
    );

    expect(first).toMatchObject({
      patientId: patient.id,
      status: "in-progress",
    });
    expect(replayed).toEqual(first);
    await expect(
      gateway.getEncounter(scopeB, first.id),
    ).rejects.toMatchObject<AppError>({
      code: "ENCOUNTER_NOT_FOUND",
    });
  });

  it("returns a current-patient-only workspace with scoped encounter history", async () => {
    const gateway = new SyntheticClinicalGateway();
    const patient = await gateway.registerPatient(
      scopeA,
      { name: "合成赵六", birthDate: "1990-01-02" },
      "patient-create-004",
    );
    const historical = await gateway.startEncounter(
      scopeA,
      patient.id,
      "encounter-start-004a",
    );
    const current = await gateway.startEncounter(
      scopeA,
      patient.id,
      "encounter-start-004b",
    );
    const otherScopePatient = await gateway.registerPatient(
      scopeB,
      { name: "合成其他诊所患者" },
      "patient-create-004c",
    );
    await gateway.startEncounter(
      scopeB,
      otherScopePatient.id,
      "encounter-start-004c",
    );

    const workspace = await gateway.getDoctorWorkspace(scopeA, current.id);

    expect(workspace).toMatchObject({
      clinicId: "clinic-a",
      patient: {
        id: patient.id,
        displayName: "合成赵六",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: { id: current.id, patientId: patient.id },
    });
    expect(workspace.history).toEqual([
      expect.objectContaining({ id: historical.id, status: "in-progress" }),
    ]);
  });
});
