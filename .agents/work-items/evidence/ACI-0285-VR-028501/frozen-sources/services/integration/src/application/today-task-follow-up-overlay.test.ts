import { describe, expect, it, vi } from "vitest";
import type { FollowUpSummary } from "../domain/follow-up.js";
import {
  followUpTasksFromSummaries,
  tryListFollowUpOverlay,
} from "./today-task-follow-up-overlay.js";

const context = { tenantId: "tenant-a", clinicId: "clinic-a" };

function summary(overrides: Partial<FollowUpSummary> = {}): FollowUpSummary {
  return {
    id: "follow-up-1",
    patient: {
      id: "pat-1",
      displayName: "合成患者一",
      matchedBy: [],
      requiresHumanConfirmation: true,
    },
    encounterId: "enc-1",
    status: "requested",
    dueAt: "2026-09-07T16:30:00.000Z",
    reasonCode: "ROUTINE",
    version: "1",
    ...overrides,
  };
}

describe("today-task follow-up overlay", () => {
  it("maps requested due-today tasks to identifier-only FOLLOW_UP refs", () => {
    const tasks = followUpTasksFromSummaries({
      context,
      businessDate: "2026-09-08",
      summaries: [
        summary(),
        summary({
          id: "follow-up-done",
          status: "completed",
        }),
        summary({
          id: "follow-up-other-day",
          dueAt: "2026-09-09T01:00:00.000Z",
        }),
      ],
    });

    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      kind: "FOLLOW_UP",
      sourceKind: "FOLLOW_UP_TASK",
      sourceId: "follow-up-1",
      encounterId: "enc-1",
      patientId: "pat-1",
      businessDate: "2026-09-08",
    });
    expect(JSON.stringify(tasks)).not.toMatch(/合成患者|ROUTINE|主诉/);
  });

  it("skips overlay when the gateway is missing, throws, or returns invalid rows", async () => {
    expect(
      await tryListFollowUpOverlay({
        context,
        businessDate: "2026-09-08",
      }),
    ).toEqual([]);

    expect(
      await tryListFollowUpOverlay({
        gateway: {
          listFollowUps: vi.fn().mockRejectedValue(new Error("medplum down")),
        },
        context,
        businessDate: "2026-09-08",
      }),
    ).toEqual([]);

    expect(
      await tryListFollowUpOverlay({
        gateway: {
          listFollowUps: vi
            .fn()
            .mockResolvedValue([summary({ id: "bad id with space" })]),
        },
        context,
        businessDate: "2026-09-08",
      }),
    ).toEqual([]);
  });
});
