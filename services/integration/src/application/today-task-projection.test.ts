import { describe, expect, it, vi } from "vitest";
import {
  chargePendingFromBilling,
  closeWaitingIntakeFromEncounter,
  dispensePendingFromDispense,
  noteUnsignedFromNote,
  reconciliationExceptionFromDailySummary,
  rxUnsignedFromPrescription,
  tryCloseWaitingIntake,
  tryProjectChargePending,
  tryProjectDispensePending,
  tryProjectNoteUnsigned,
  tryProjectReconciliationCheck,
  tryProjectRxUnsigned,
  tryProjectWaitingIntake,
  waitingIntakeFromEncounter,
} from "./today-task-projection.js";

const context = { tenantId: "tenant-a", clinicId: "clinic-a" };
const encounter = { id: "encounter-1", patientId: "patient-1" };
const now = new Date("2026-09-11T03:00:00.000Z");

describe("today-task-projection", () => {
  it("projects WAITING_INTAKE from an Encounter without clinical payload", () => {
    const task = waitingIntakeFromEncounter({ context, encounter, now });
    expect(task).toMatchObject({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      businessDate: "2026-09-11",
      kind: "WAITING_INTAKE",
      sourceKind: "ENCOUNTER",
      sourceId: "encounter-1",
      encounterId: "encounter-1",
      patientId: "patient-1",
      status: "OPEN",
    });
    expect(JSON.stringify(task)).not.toMatch(/SOAP|amountMinor|quantity/);
  });

  it("closes WAITING_INTAKE on encounter complete", async () => {
    const closed = closeWaitingIntakeFromEncounter({ context, encounter, now });
    expect(closed.kind).toBe("WAITING_INTAKE");
    expect(closed.status).toBe("CLOSED");
    expect(closed.closedAt).toBeDefined();

    const repo = {
      listOpen: vi.fn(),
      upsert: vi.fn().mockResolvedValue(closed),
    };
    const outcome = await tryCloseWaitingIntake({
      repository: repo,
      context,
      encounter,
      now,
    });
    expect(outcome).toBe("projected");
    expect(repo.upsert).toHaveBeenCalledWith(closed);
  });

  it("projects and closes NOTE_UNSIGNED based on clinical note status", async () => {
    const draftTask = noteUnsignedFromNote({
      context,
      note: {
        id: "note-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "DRAFT_AI_GENERATED",
      },
      now,
    });
    expect(draftTask.kind).toBe("NOTE_UNSIGNED");
    expect(draftTask.status).toBe("OPEN");
    expect(draftTask.closedAt).toBeUndefined();

    const confirmedTask = noteUnsignedFromNote({
      context,
      note: {
        id: "note-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "CLINICIAN_CONFIRMED",
      },
      now,
    });
    expect(confirmedTask.status).toBe("CLOSED");
    expect(confirmedTask.closedAt).toBeDefined();

    const repo = {
      listOpen: vi.fn(),
      upsert: vi.fn().mockResolvedValue(confirmedTask),
    };
    const outcome = await tryProjectNoteUnsigned({
      repository: repo,
      context,
      note: {
        id: "note-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "CLINICIAN_CONFIRMED",
      },
      now,
    });
    expect(outcome).toBe("projected");
    expect(repo.upsert).toHaveBeenCalled();
  });

  it("projects and closes RX_UNSIGNED based on prescription status", async () => {
    const draftTask = rxUnsignedFromPrescription({
      context,
      prescription: {
        id: "rx-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "DRAFT",
      },
      now,
    });
    expect(draftTask.kind).toBe("RX_UNSIGNED");
    expect(draftTask.status).toBe("OPEN");

    const signedTask = rxUnsignedFromPrescription({
      context,
      prescription: {
        id: "rx-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "CLINICIAN_CONFIRMED",
      },
      now,
    });
    expect(signedTask.status).toBe("CLOSED");
    expect(signedTask.closedAt).toBeDefined();

    const repo = {
      listOpen: vi.fn(),
      upsert: vi.fn().mockResolvedValue(signedTask),
    };
    const outcome = await tryProjectRxUnsigned({
      repository: repo,
      context,
      prescription: {
        id: "rx-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "CLINICIAN_CONFIRMED",
      },
      now,
    });
    expect(outcome).toBe("projected");
  });

  it("projects and closes CHARGE_PENDING based on billing charge status and balance", async () => {
    const unpaidTask = chargePendingFromBilling({
      context,
      charge: {
        id: "chg-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "DRAFT",
      },
      now,
    });
    expect(unpaidTask.kind).toBe("CHARGE_PENDING");
    expect(unpaidTask.status).toBe("OPEN");

    const partialTask = chargePendingFromBilling({
      context,
      charge: {
        id: "chg-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "POSTED",
        outstandingMinor: 2000,
      },
      now,
    });
    expect(partialTask.status).toBe("OPEN");

    const settledTask = chargePendingFromBilling({
      context,
      charge: {
        id: "chg-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "POSTED",
        outstandingMinor: 0,
      },
      now,
    });
    expect(settledTask.status).toBe("CLOSED");

    const voidedTask = chargePendingFromBilling({
      context,
      charge: {
        id: "chg-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "VOIDED",
      },
      now,
    });
    expect(voidedTask.status).toBe("CLOSED");

    const repo = {
      listOpen: vi.fn(),
      upsert: vi.fn().mockResolvedValue(settledTask),
    };
    const outcome = await tryProjectChargePending({
      repository: repo,
      context,
      charge: {
        id: "chg-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "POSTED",
        outstandingMinor: 0,
      },
      now,
    });
    expect(outcome).toBe("projected");
  });

  it("projects and closes DISPENSE_PENDING based on dispense verification status", async () => {
    const pendingTask = dispensePendingFromDispense({
      context,
      dispense: {
        id: "disp-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "PENDING",
      },
      now,
    });
    expect(pendingTask.kind).toBe("DISPENSE_PENDING");
    expect(pendingTask.status).toBe("OPEN");

    const verifiedTask = dispensePendingFromDispense({
      context,
      dispense: {
        id: "disp-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "VERIFIED",
      },
      now,
    });
    expect(verifiedTask.status).toBe("CLOSED");

    const repo = {
      listOpen: vi.fn(),
      upsert: vi.fn().mockResolvedValue(verifiedTask),
    };
    const outcome = await tryProjectDispensePending({
      repository: repo,
      context,
      dispense: {
        id: "disp-1",
        encounterId: "encounter-1",
        patientId: "patient-1",
        status: "VERIFIED",
      },
      now,
    });
    expect(outcome).toBe("projected");
  });

  it("projects and closes EXCEPTION with RECONCILIATION_FAILED based on summary variance", async () => {
    const imbalanced = reconciliationExceptionFromDailySummary({
      context,
      summary: {
        businessDate: "2026-09-11",
        varianceMinor: 3000,
      },
      now,
    });
    expect(imbalanced.kind).toBe("EXCEPTION");
    expect(imbalanced.exceptionCode).toBe("RECONCILIATION_FAILED");
    expect(imbalanced.status).toBe("OPEN");
    expect(imbalanced.sourceKind).toBe("CHARGE");

    const balanced = reconciliationExceptionFromDailySummary({
      context,
      summary: {
        businessDate: "2026-09-11",
        varianceMinor: 0,
      },
      now,
    });
    expect(balanced.status).toBe("CLOSED");
    expect(balanced.closedAt).toBeDefined();

    const repo = {
      listOpen: vi.fn(),
      upsert: vi.fn().mockResolvedValue(imbalanced),
    };
    const outcome = await tryProjectReconciliationCheck({
      repository: repo,
      context,
      summary: {
        businessDate: "2026-09-11",
        varianceMinor: 3000,
      },
      now,
    });
    expect(outcome).toBe("projected");
  });

  it("returns skipped when the projection store fails", async () => {
    const outcome = await tryProjectWaitingIntake({
      repository: {
        listOpen: vi.fn(),
        upsert: vi.fn().mockRejectedValue(new Error("projection unavailable")),
      },
      context,
      encounter,
      now,
    });
    expect(outcome).toBe("skipped");
  });
});
