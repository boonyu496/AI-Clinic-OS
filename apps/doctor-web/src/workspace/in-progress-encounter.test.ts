import { describe, expect, it } from "vitest";
import type { TodayTaskBoard, TodayTaskBoardItem } from "../api/clinic-api";
import { uniqueInProgressEncounterIds } from "./in-progress-encounter";

function item(encounterId: string): TodayTaskBoardItem {
  return {
    id: `task-${encounterId}`,
    kind: "NOTE_UNSIGNED",
    sourceKind: "encounter",
    sourceId: encounterId,
    encounterId,
    patientId: "patient-1",
    openedAt: "2026-09-13T01:00:00.000Z",
  };
}

function board(buckets: Partial<TodayTaskBoard["buckets"]>): TodayTaskBoard {
  return {
    contractVersion: "aci0183-today-board-v2",
    clinicTimezone: "Asia/Shanghai",
    sourceOfTruth: "PROJECTION_NOT_SYSTEM_OF_RECORD",
    businessDate: "2026-09-13",
    counts: {
      waitingIntake: 0,
      noteUnsigned: 0,
      rxUnsigned: 0,
      chargePending: 0,
      dispensePending: 0,
      followUp: 0,
      exceptions: 0,
    },
    buckets: {
      waitingIntake: [],
      noteUnsigned: [],
      rxUnsigned: [],
      chargePending: [],
      dispensePending: [],
      followUp: [],
      exceptions: [],
      ...buckets,
    },
  };
}

describe("uniqueInProgressEncounterIds", () => {
  it("returns a single encounter when the board has one visit across buckets", () => {
    expect(
      uniqueInProgressEncounterIds(
        board({
          noteUnsigned: [item("enc-1")],
          rxUnsigned: [item("enc-1")],
        }),
      ),
    ).toEqual(["enc-1"]);
  });

  it("keeps multiple visits distinct so the doctor must choose", () => {
    expect(
      uniqueInProgressEncounterIds(
        board({
          noteUnsigned: [item("enc-1")],
          chargePending: [item("enc-2")],
        }),
      ),
    ).toEqual(["enc-1", "enc-2"]);
  });
});
