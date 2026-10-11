import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDoctorWorkspace } from "../api/clinic-api";
import type { VisitHeaderState } from "./today-board-visit-headers";
import type {
  EncounterSummary,
  PatientCandidate,
  TodayTaskBoard,
} from "../api/clinic-api";
import { DoctorTodayHome } from "./DoctorTodayHome";

const headerHook = vi.hoisted(() =>
  vi.fn<
    () => {
      headers: Record<string, VisitHeaderState>;
      retryUnavailable: () => void;
    }
  >(() => ({ headers: {}, retryUnavailable: vi.fn() })),
);

vi.mock("../api/clinic-api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDoctorWorkspace: vi.fn(),
}));

vi.mock("../AppInventoryRemindersPanel", () => ({
  useInventoryReminders: () => ({ status: "unconfigured" }),
  formatInventoryReminderItem: () => "",
}));
vi.mock("./KnowledgeSourcesPanel", () => ({
  KnowledgeSourcesPanel: () => null,
}));
vi.mock("./today-board-visit-headers", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTodayBoardVisitHeaders: headerHook,
}));

afterEach(() => {
  cleanup();
  headerHook.mockReturnValue({ headers: {}, retryUnavailable: vi.fn() });
  vi.mocked(getDoctorWorkspace).mockReset();
});

function singleTaskBoard(): TodayTaskBoard {
  return {
    contractVersion: "aci0183-today-board-v2",
    clinicTimezone: "Asia/Shanghai",
    sourceOfTruth: "PROJECTION_NOT_SYSTEM_OF_RECORD",
    businessDate: "2026-10-08",
    counts: {
      waitingIntake: 1,
      noteUnsigned: 0,
      rxUnsigned: 0,
      chargePending: 0,
      dispensePending: 0,
      followUp: 0,
      exceptions: 0,
    },
    buckets: {
      waitingIntake: [
        {
          id: "task-a",
          kind: "WAITING_INTAKE",
          sourceKind: "ENCOUNTER",
          sourceId: "enc-a",
          encounterId: "enc-a",
          patientId: "pat-a",
          openedAt: "2026-10-08T00:00:00Z",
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
}

it("marks a carried encounter as historical unfinished work instead of today's waiting patient", () => {
  const board = singleTaskBoard();
  board.buckets.waitingIntake[0]!.openedAt = "2026-09-21T08:00:00Z";
  render(
    <DoctorTodayHome
      todayBoard={{ status: "ready", board }}
      onOpenQuickVisit={vi.fn()}
      onResumeVisit={vi.fn()}
    />,
  );
  expect(screen.getByText("历史未完接诊")).toBeInTheDocument();
  expect(screen.queryByText("待身份确认")).toBeNull();
  expect(
    screen.getByRole("button", { name: /继续接诊.*历史未完接诊/ }),
  ).toBeEnabled();
});

describe("doctor today home", () => {
  it("never displays or opens a cached patient that differs from the task", async () => {
    const patient = {
      id: "pat-other",
      displayName: "另一位患者",
      identityConfirmation: "not-recorded" as const,
    };
    const encounter = {
      id: "enc-a",
      patientId: patient.id,
      status: "in-progress" as const,
      startedAt: "2026-10-08T00:00:00Z",
    };
    headerHook.mockReturnValue({
      headers: {
        "enc-a": {
          status: "ready",
          displayName: patient.displayName,
          patient,
          encounter,
        },
      },
      retryUnavailable: vi.fn(),
    });
    vi.mocked(getDoctorWorkspace).mockResolvedValue({
      patient,
      currentEncounter: encounter,
    } as Awaited<ReturnType<typeof getDoctorWorkspace>>);
    const onResumeVisit = vi.fn();
    render(
      <DoctorTodayHome
        todayBoard={{ status: "ready", board: singleTaskBoard() }}
        onOpenQuickVisit={vi.fn()}
        onResumeVisit={onResumeVisit}
      />,
    );
    expect(screen.queryByText("另一位患者")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /继续接诊/ })[0]!);
    await waitFor(() =>
      expect(getDoctorWorkspace).toHaveBeenCalledWith("enc-a"),
    );
    expect(
      await screen.findByText("无法打开这条就诊。接诊工作台暂不可用。"),
    ).toBeInTheDocument();
    expect(onResumeVisit).not.toHaveBeenCalled();
  });

  it("provides a retry control for unavailable names", () => {
    const retryUnavailable = vi.fn();
    headerHook.mockReturnValue({
      headers: { "enc-a": { status: "unavailable" } },
      retryUnavailable,
    });
    render(
      <DoctorTodayHome
        todayBoard={{ status: "ready", board: singleTaskBoard() }}
        onOpenQuickVisit={vi.fn()}
        onResumeVisit={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "重新读取姓名" }));
    expect(retryUnavailable).toHaveBeenCalledOnce();
  });

  it("ignores an in-flight resume after the board switches patient binding", async () => {
    let finish!: (
      value: Awaited<ReturnType<typeof getDoctorWorkspace>>,
    ) => void;
    vi.mocked(getDoctorWorkspace).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const onResumeVisit = vi.fn(),
      props = { onOpenQuickVisit: vi.fn(), onResumeVisit };
    const { rerender } = render(
      <DoctorTodayHome
        {...props}
        todayBoard={{ status: "ready", board: singleTaskBoard() }}
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /继续接诊/ })[0]!);
    const changed = singleTaskBoard();
    changed.buckets.waitingIntake[0]!.patientId = "pat-new";
    rerender(
      <DoctorTodayHome
        {...props}
        todayBoard={{ status: "ready", board: changed }}
      />,
    );
    await act(async () =>
      finish({
        patient: { id: "pat-a" },
        currentEncounter: { id: "enc-a", patientId: "pat-a" },
      } as Awaited<ReturnType<typeof getDoctorWorkspace>>),
    );
    await waitFor(() => expect(getDoctorWorkspace).toHaveBeenCalledOnce());
    expect(onResumeVisit).not.toHaveBeenCalled();
  });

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
      screen.getByRole("button", {
        name: /继续接诊 当前患者 · 待接诊\/未完接诊/,
      }),
    );
    expect(onResumeVisit).toHaveBeenCalledWith(patient, encounter);
  });
});
