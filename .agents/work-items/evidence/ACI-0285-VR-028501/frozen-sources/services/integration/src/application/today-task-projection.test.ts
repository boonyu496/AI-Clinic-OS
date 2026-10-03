import { describe, expect, it, vi } from "vitest";
import {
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
