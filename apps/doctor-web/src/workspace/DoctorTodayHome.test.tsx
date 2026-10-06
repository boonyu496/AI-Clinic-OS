import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  EncounterSummary,
  PatientCandidate,
  TodayTaskBoard,
} from "../api/clinic-api";
import { DoctorTodayHome } from "./DoctorTodayHome";

vi.mock("../AppInventoryRemindersPanel", () => ({
  useInventoryReminders: () => ({ status: "unconfigured" }),
  formatInventoryReminderItem: () => "",
}));
vi.mock("./KnowledgeSourcesPanel", () => ({
  KnowledgeSourcesPanel: () => null,
}));
vi.mock("./today-board-visit-headers", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTodayBoardVisitHeaders: () => ({}),
}));

describe("doctor today home", () => {
  it("resumes the current encounter rather than another old task", () => {
    const encounter: EncounterSummary = {
      id: "enc-current",
      patientId: "pat-current",
      status: "in-progress",
      startedAt: "2026-10-06T00:00:00Z",
    };
    const patient: PatientCandidate = {
      id: "pat-current",
      displayName: "当前患者",
      matchedBy: [],
      requiresHumanConfirmation: true,
    };
    const first = {
      id: "old-task",
      kind: "WAITING_INTAKE" as const,
      sourceKind: "ENCOUNTER",
      sourceId: "enc-old",
      encounterId: "enc-old",
      patientId: "pat-old",
      openedAt: "2026-10-05T00:00:00Z",
    };
    const board: TodayTaskBoard = {
      contractVersion: "aci0183-today-board-v2",
      clinicTimezone: "Asia/Shanghai",
      sourceOfTruth: "PROJECTION_NOT_SYSTEM_OF_RECORD",
      businessDate: "2026-10-06",
      counts: {
        waitingIntake: 2,
        noteUnsigned: 0,
        rxUnsigned: 0,
        chargePending: 0,
        dispensePending: 0,
        followUp: 0,
        exceptions: 0,
      },
      buckets: {
        waitingIntake: [
          first,
          {
            ...first,
            id: "current-task",
            sourceId: encounter.id,
            encounterId: encounter.id,
            patientId: patient.id,
          },
        ],
        noteUnsigned: [],
        rxUnsigned: [],
        chargePending: [],
        dispensePending: [],
        followUp: [],
        exceptions: [],
      },
    };
    const onResumeVisit = vi.fn();
    render(
      <DoctorTodayHome
        inProgressVisit={{ patient, encounter }}
        onOpenQuickVisit={vi.fn()}
        onResumeVisit={onResumeVisit}
        todayBoard={{ status: "ready", board }}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /继续接诊 当前患者 · 候诊/ }),
    );
    expect(onResumeVisit).toHaveBeenCalledWith(patient, encounter);
  });
});
