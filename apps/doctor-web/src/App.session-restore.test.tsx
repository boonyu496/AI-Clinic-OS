import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { TodayTaskBoard, TodayTaskBoardItem } from "./api/clinic-api";

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    json: async () => body,
  } as Response;
}

function taskItem(encounterId: string): TodayTaskBoardItem {
  return {
    id: `task-${encounterId}`,
    kind: "NOTE_UNSIGNED",
    sourceKind: "encounter",
    sourceId: encounterId,
    encounterId,
    patientId: `patient-${encounterId}`,
    openedAt: "2026-09-13T01:00:00.000Z",
  };
}

function todayBoard(encounters: string[]): TodayTaskBoard {
  const items = encounters.map(taskItem);
  return {
    contractVersion: "aci0183-today-board-v2",
    clinicTimezone: "Asia/Shanghai",
    sourceOfTruth: "PROJECTION_NOT_SYSTEM_OF_RECORD",
    businessDate: "2026-09-13",
    counts: {
      waitingIntake: 0,
      noteUnsigned: items.length,
      rxUnsigned: 0,
      chargePending: 0,
      dispensePending: 0,
      followUp: 0,
      exceptions: 0,
    },
    buckets: {
      waitingIntake: [],
      noteUnsigned: items,
      rxUnsigned: [],
      chargePending: [],
      dispensePending: [],
      followUp: [],
      exceptions: [],
    },
  };
}

function restoreFetch(encounters: string[]) {
  return vi.fn((url: string, init?: RequestInit) => {
    const path = String(url);
    if (path.includes("/health/ready")) {
      return Promise.resolve(
        jsonResponse({
          status: "ok",
          checks: { clinicalPlatform: "ok" },
        }),
      );
    }
    if (path.includes("/v1/ops/today-board")) {
      return Promise.resolve(
        jsonResponse({ data: { board: todayBoard(encounters) } }),
      );
    }
    if (path.includes("/v1/doctor-workspace/visit-headers")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            headers: encounters.map((encId) => ({
              encounterId: encId,
              patient: {
                id: `patient-${encId}`,
                displayName: "李四",
                identityConfirmation: "recorded",
              },
              encounter: {
                id: encId,
                patientId: `patient-${encId}`,
                status: "in-progress",
                startedAt: "2026-09-13T01:00:00.000Z",
              },
            })),
          },
        }),
      );
    }
    if (path.includes("/v1/knowledge/search")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            state: "empty",
            profile: {
              profileId: "clinic.p0.combined-default.v1",
              name: "中西医结合诊所默认",
            },
            items: [],
            abstention: {
              code: "EMPTY_PUBLISHED_KNOWLEDGE",
              message:
                "本诊所还没有已审核发布的知识参考。请先完成知识审核，或继续手工病历和开方。",
            },
            retrievalMode: "KEYWORD_ONLY",
            embedding: {
              available: false,
              model: null,
              syntheticTestOnly: false,
            },
            isPatientRecord: false,
            isL4: false,
            assistanceOnly: true,
          },
        }),
      );
    }
    if (path.includes("/v1/knowledge/sources")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            state: "not-configured",
            sources: [],
            abstention: {
              code: "KNOWLEDGE_SOURCE_NOT_CONFIGURED",
              message:
                "本诊所尚未登记可展示的知识来源。系统不会编造药典、卫健委指南或说明书正文。请继续手工病历和开方。",
            },
            isPatientRecord: false,
          },
        }),
      );
    }
    if (path.includes("/v1/knowledge/releases")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            releases: [],
            isPatientRecord: false,
            isL4: false,
          },
        }),
      );
    }
    if (path.includes("/workspace")) {
      const encounterId = encounters[0] ?? "enc-1";
      return Promise.resolve(
        jsonResponse({
          data: {
            workspace: {
              patient: {
                id: `patient-${encounterId}`,
                displayName: "李四",
                identityConfirmation: "recorded",
              },
              currentEncounter: {
                id: encounterId,
                patientId: `patient-${encounterId}`,
                status: "in-progress",
                startedAt: "2026-09-13T01:00:00.000Z",
              },
              clinicId: "clinic-a",
              history: [],
            },
          },
        }),
      );
    }
    if (path.includes("/clinical-history")) {
      return Promise.resolve(
        jsonResponse({
          data: {
            history: {
              patientId: "patient-enc-1",
              encounterId: encounters[0] ?? "enc-1",
              overallAvailability: "NO_CONFIRMED_RECORD",
              allergies: { availability: "NO_CONFIRMED_RECORD", items: [] },
              conditions: { availability: "NO_CONFIRMED_RECORD", items: [] },
              vitalSigns: { availability: "NO_CONFIRMED_RECORD", items: [] },
            },
          },
        }),
      );
    }
    if (init?.method === "POST" && path.endsWith("/v1/encounters")) {
      return Promise.resolve(
        jsonResponse(
          {
            error: {
              code: "UNEXPECTED_CREATE",
              message: "不应新建 Encounter。",
            },
          },
          false,
        ),
      );
    }
    return Promise.resolve(
      jsonResponse(
        { error: { code: "UNCONFIGURED", message: "未配置" } },
        false,
      ),
    );
  });
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("App in-progress encounter restore", () => {
  it("restores a single today-board Encounter without creating another", async () => {
    const fetchMock = restoreFetch(["enc-1"]);
    vi.stubGlobal("fetch", fetchMock);

    render(
      <App
        identitySource="OIDC_SESSION"
        operatorLabel="张医生 · 医生"
        sessionClinicId="clinic-a"
        workspaceRole="DOCTOR"
      />,
    );

    expect(
      await screen.findByRole("button", { name: "＋ 直接接诊" }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/有进行中就诊：李四/)).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "医生工作台" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^病历确认/ }),
    ).not.toBeInTheDocument();
    expect((await screen.findAllByText("李四")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/张医生 · 医生/).length).toBeGreaterThan(0);
    expect(screen.queryByText("当前操作身份")).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        (call) =>
          String(call[0]).endsWith("/v1/encounters") &&
          call[1]?.method === "POST",
      ),
    ).toBe(false);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("leaves multiple today-board visits on the board instead of guessing", async () => {
    const fetchMock = restoreFetch(["enc-1", "enc-2"]);
    vi.stubGlobal("fetch", fetchMock);

    render(<App identitySource="OIDC_SESSION" workspaceRole="DOCTOR" />);

    expect(await screen.findByText("待确认病历")).toBeInTheDocument();
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some((call) =>
          String(call[0]).includes("/v1/ops/today-board"),
        ),
      ).toBe(true),
    );
    expect(screen.queryByText("当前操作身份")).not.toBeInTheDocument();
  });
});
