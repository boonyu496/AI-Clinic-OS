import { describe, expect, it } from "vitest";
import {
  assembleTodayBoard,
  businessDateInClinicTimezone,
  projectTodayTask,
  todayTaskBoardContractVersion,
  todayTaskProjectionInputSchema,
  type TodayTaskRef,
} from "./today-task-board.js";

function task(overrides: Partial<TodayTaskRef> = {}): TodayTaskRef {
  return projectTodayTask({
    id: "task-1",
    tenantId: "tenant-a",
    clinicId: "clinic-a",
    businessDate: "2026-09-08",
    kind: "NOTE_UNSIGNED",
    sourceKind: "NOTE",
    sourceId: "note-1",
    encounterId: "enc-1",
    patientId: "pat-1",
    status: "OPEN",
    openedAt: "2026-09-08T01:00:00.000Z",
    ...overrides,
  });
}

describe("today task board projection", () => {
  it("keeps only minimal references and rejects clinical or financial payloads", () => {
    expect(
      todayTaskProjectionInputSchema.safeParse({
        ...task(),
        noteText: "主诉发热",
      }).success,
    ).toBe(false);
    expect(
      todayTaskProjectionInputSchema.safeParse({
        ...task(),
        amountMinor: 3000,
      }).success,
    ).toBe(false);
    expect(
      todayTaskProjectionInputSchema.safeParse({
        ...task(),
        drugName: "阿莫西林",
      }).success,
    ).toBe(false);
  });

  it("requires an exception code only for exception tasks", () => {
    expect(() =>
      projectTodayTask({
        ...task(),
        kind: "EXCEPTION",
        sourceKind: "PRINT",
        sourceId: "print-1",
      }),
    ).toThrow(/异常任务必须带异常码/);
    expect(() =>
      projectTodayTask({
        ...task(),
        exceptionCode: "PRINT_FAILED",
      }),
    ).toThrow(/非异常任务不得带异常码/);
    expect(
      projectTodayTask({
        ...task(),
        kind: "EXCEPTION",
        sourceKind: "STOCK_POSTING",
        sourceId: "post-1",
        exceptionCode: "RECONCILIATION_FAILED",
      }).exceptionCode,
    ).toBe("RECONCILIATION_FAILED");
  });

  it("accepts follow-up overlay refs and still rejects mismatched source kinds", () => {
    expect(
      projectTodayTask({
        ...task(),
        kind: "FOLLOW_UP",
        sourceKind: "FOLLOW_UP_TASK",
        sourceId: "follow-up-1",
      }).kind,
    ).toBe("FOLLOW_UP");
    expect(() =>
      projectTodayTask({
        ...task(),
        kind: "FOLLOW_UP",
        sourceKind: "NOTE",
      }),
    ).toThrow(/任务种类与来源种类不匹配/);
    expect(() =>
      projectTodayTask({
        ...task(),
        kind: "CHARGE_PENDING",
        sourceKind: "NOTE",
      }),
    ).toThrow(/任务种类与来源种类不匹配/);
  });

  it("assembles today's open work by kind and ignores closed or out-of-scope rows", () => {
    const board = assembleTodayBoard({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      businessDate: "2026-09-08",
      tasks: [
        task({
          id: "intake",
          kind: "WAITING_INTAKE",
          sourceKind: "ENCOUNTER",
          sourceId: "enc-open",
          encounterId: "enc-open",
        }),
        task({ id: "note" }),
        task({
          id: "rx",
          kind: "RX_UNSIGNED",
          sourceKind: "PRESCRIPTION",
          sourceId: "rx-1",
        }),
        task({
          id: "charge",
          kind: "CHARGE_PENDING",
          sourceKind: "CHARGE",
          sourceId: "chg-1",
        }),
        task({
          id: "dispense",
          kind: "DISPENSE_PENDING",
          sourceKind: "DISPENSE",
          sourceId: "disp-1",
        }),
        task({
          id: "follow",
          kind: "FOLLOW_UP",
          sourceKind: "FOLLOW_UP_TASK",
          sourceId: "follow-up-1",
        }),
        task({
          id: "ex",
          kind: "EXCEPTION",
          sourceKind: "INVENTORY",
          sourceId: "inv-1",
          exceptionCode: "INVENTORY_EXCEPTION",
        }),
        task({
          id: "closed",
          status: "CLOSED",
          closedAt: "2026-09-08T02:00:00.000Z",
        }),
        task({
          id: "other-day-follow-up",
          businessDate: "2026-09-07",
          kind: "FOLLOW_UP",
          sourceKind: "FOLLOW_UP_TASK",
          sourceId: "follow-old",
        }),
        task({
          id: "other-clinic",
          clinicId: "clinic-b",
          sourceId: "note-b",
        }),
      ],
    });

    expect(board.contractVersion).toBe(todayTaskBoardContractVersion);
    expect(board.sourceOfTruth).toBe("PROJECTION_NOT_SYSTEM_OF_RECORD");
    expect(board.counts).toEqual({
      waitingIntake: 1,
      noteUnsigned: 1,
      rxUnsigned: 1,
      chargePending: 1,
      dispensePending: 1,
      followUp: 1,
      exceptions: 1,
    });
    expect(board.buckets.noteUnsigned).toHaveLength(1);
    expect(board.buckets.followUp).toHaveLength(1);
    expect(JSON.stringify(board)).not.toMatch(/主诉|amountMinor|阿莫西林/);
  });

  it("carries prior-day open visit work onto today's board", () => {
    const board = assembleTodayBoard({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      businessDate: "2026-09-22",
      tasks: [
        task({
          id: "yesterday-intake",
          businessDate: "2026-09-21",
          kind: "WAITING_INTAKE",
          sourceKind: "ENCOUNTER",
          sourceId: "enc-prior",
          encounterId: "enc-prior",
          openedAt: "2026-09-21T08:00:00.000Z",
        }),
        task({
          id: "yesterday-note",
          businessDate: "2026-09-21",
          kind: "NOTE_UNSIGNED",
          sourceKind: "NOTE",
          sourceId: "note-prior",
          encounterId: "enc-prior",
          openedAt: "2026-09-21T08:10:00.000Z",
        }),
        task({
          id: "yesterday-follow",
          businessDate: "2026-09-21",
          kind: "FOLLOW_UP",
          sourceKind: "FOLLOW_UP_TASK",
          sourceId: "follow-old",
          openedAt: "2026-09-21T09:00:00.000Z",
        }),
        task({
          id: "yesterday-exception",
          businessDate: "2026-09-21",
          kind: "EXCEPTION",
          sourceKind: "PRINT",
          sourceId: "print-old",
          exceptionCode: "PRINT_FAILED",
          openedAt: "2026-09-21T09:30:00.000Z",
        }),
        task({
          id: "tomorrow-intake",
          businessDate: "2026-09-23",
          kind: "WAITING_INTAKE",
          sourceKind: "ENCOUNTER",
          sourceId: "enc-future",
          encounterId: "enc-future",
          openedAt: "2026-09-23T00:00:00.000Z",
        }),
        task({
          id: "closed-yesterday",
          businessDate: "2026-09-21",
          kind: "WAITING_INTAKE",
          sourceKind: "ENCOUNTER",
          sourceId: "enc-done",
          encounterId: "enc-done",
          status: "CLOSED",
          openedAt: "2026-09-21T01:00:00.000Z",
          closedAt: "2026-09-21T02:00:00.000Z",
        }),
        task({
          id: "today-charge",
          businessDate: "2026-09-22",
          kind: "CHARGE_PENDING",
          sourceKind: "CHARGE",
          sourceId: "chg-today",
          openedAt: "2026-09-22T01:00:00.000Z",
        }),
      ],
    });

    expect(board.counts).toEqual({
      waitingIntake: 1,
      noteUnsigned: 1,
      rxUnsigned: 0,
      chargePending: 1,
      dispensePending: 0,
      followUp: 0,
      exceptions: 0,
    });
    expect(board.buckets.waitingIntake[0]?.encounterId).toBe("enc-prior");
    expect(board.buckets.noteUnsigned[0]?.sourceId).toBe("note-prior");
    expect(JSON.stringify(board)).not.toMatch(/主诉|amountMinor|阿莫西林/);
  });

  it("uses the clinic timezone for the default business date", () => {
    expect(
      businessDateInClinicTimezone(new Date("2026-09-07T16:30:00.000Z")),
    ).toBe("2026-09-08");
  });
});
