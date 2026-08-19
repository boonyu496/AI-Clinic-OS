import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App, DoctorWorkspacePanel } from "./App";

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    json: async () => body,
  } as Response;
}

function workspaceAndNoteFetch(workspace: unknown) {
  return vi.fn((url: string) =>
    Promise.resolve(
      url.includes("/workspace")
        ? jsonResponse({ data: { workspace } })
        : jsonResponse({ data: { note: null } }),
    ),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Doctor Web patient slice", () => {
  it("shows readiness only after the clinical platform probe succeeds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          status: "ok",
          checks: { clinicalPlatform: "ok" },
        }),
      ),
    );

    render(<App />);

    expect(await screen.findByText("● 临床平台就绪")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "早上好，陈医生" }),
    ).toBeInTheDocument();
  });

  it("keeps Quick Visit closed to data entry when Medplum is unconfigured", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            status: "not_ready",
            checks: { clinicalPlatform: "unconfigured" },
          },
          false,
        ),
      ),
    );

    render(<App />);
    expect(await screen.findByText("○ 临床平台未配置")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));

    expect(
      screen.getByRole("dialog", { name: "直接接诊" }),
    ).toBeInTheDocument();
    expect(screen.getByText("临床平台尚未就绪")).toBeInTheDocument();
    expect(screen.queryByLabelText("姓名")).not.toBeInTheDocument();
  });

  it("requires a human click before starting an existing patient encounter", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          status: "ok",
          checks: { clinicalPlatform: "ok" },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            candidates: [
              {
                id: "patient-1",
                displayName: "张三",
                maskedPhone: "138****8821",
                gender: "male",
                matchedBy: ["name", "phone"],
                requiresHumanConfirmation: true,
              },
            ],
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            encounter: {
              id: "encounter-1",
              patientId: "patient-1",
              status: "in-progress",
              startedAt: "2026-08-13T00:00:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            workspace: {
              patient: {
                id: "patient-1",
                displayName: "张三",
                identityConfirmation: "not-recorded",
              },
              currentEncounter: {
                id: "encounter-1",
                patientId: "patient-1",
                status: "in-progress",
                startedAt: "2026-08-13T00:00:00.000Z",
              },
              clinicId: "clinic-local",
              history: [],
            },
          },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ data: { note: null } }));
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    await screen.findByText("● 临床平台就绪");
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));
    fireEvent.change(screen.getByLabelText("姓名"), {
      target: { value: "张三" },
    });
    fireEvent.change(screen.getByLabelText("手机号"), {
      target: { value: "13800008821" },
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索历史患者" }));

    expect(await screen.findByText("手机号：138****8821")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "确认并接诊" }));

    expect(await screen.findByText("已进入接诊")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(5);
    const encounterRequest = fetchMock.mock.calls[2];
    expect(encounterRequest?.[0]).toBe("/api/v1/encounters");
    expect(encounterRequest?.[1]).toMatchObject({
      method: "POST",
      headers: expect.objectContaining({
        "Idempotency-Key": expect.stringMatching(/^encounter-/),
      }),
    });
  });

  it("creates a minimal patient and direct encounter when no match exists", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          status: "ok",
          checks: { clinicalPlatform: "ok" },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ data: { candidates: [] } }))
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            patient: {
              id: "patient-new",
              displayName: "李四",
              maskedPhone: "139****1234",
              matchedBy: [],
              requiresHumanConfirmation: true,
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            encounter: {
              id: "encounter-new",
              patientId: "patient-new",
              status: "in-progress",
              startedAt: "2026-08-13T00:00:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            workspace: {
              patient: {
                id: "patient-new",
                displayName: "李四",
                identityConfirmation: "not-recorded",
              },
              currentEncounter: {
                id: "encounter-new",
                patientId: "patient-new",
                status: "in-progress",
                startedAt: "2026-08-13T00:00:00.000Z",
              },
              clinicId: "clinic-local",
              history: [],
            },
          },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ data: { note: null } }));
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    await screen.findByText("● 临床平台就绪");
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));
    fireEvent.change(screen.getByLabelText("姓名"), {
      target: { value: "李四" },
    });
    fireEvent.change(screen.getByLabelText("手机号"), {
      target: { value: "13900001234" },
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索历史患者" }));

    expect(await screen.findByText("未找到历史患者")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "创建新患者并接诊" }));

    expect(await screen.findByText("已进入接诊")).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(6));
    const patientRequest = fetchMock.mock.calls[2];
    expect(patientRequest?.[0]).toBe("/api/v1/patients");
    expect(patientRequest?.[1]).toMatchObject({
      method: "POST",
      headers: expect.objectContaining({
        "Idempotency-Key": expect.stringMatching(/^patient-/),
      }),
      body: JSON.stringify({ name: "李四", phone: "13900001234" }),
    });
  });

  it("renders the confirmed workspace safety information, scoped history, and only supported task states", async () => {
    const fetchMock = workspaceAndNoteFetch({
      patient: {
        id: "patient-7",
        displayName: "张三",
        gender: "male",
        birthDate: "1980-02-03",
        patientNumber: "MRN-7",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [
        {
          id: "encounter-history",
          status: "finished",
          startedAt: "2026-08-18T01:00:00.000Z",
          encounterType: "ambulatory",
          draftStatus: "draft-present",
        },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <DoctorWorkspacePanel
        encounter={{
          id: "encounter-current",
          patientId: "patient-7",
          status: "in-progress",
          startedAt: "2026-08-19T01:00:00.000Z",
        }}
      />,
    );

    expect(
      screen.getByText("正在加载当前患者、接诊信息与历史记录…"),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "张三" }),
    ).toBeInTheDocument();
    expect(screen.getByText("MRN-7")).toBeInTheDocument();
    expect(screen.getByText("身份确认记录：未记录")).toBeInTheDocument();
    expect(screen.getByText("Encounter/encounter-history")).toBeInTheDocument();
    expect(
      screen.getByText("工作层草稿：存在（非正式病历）"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Blocked：尚未满足 FHIR、身份与不可变审计门槛"),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText("Not available / Pending implementation").length,
    ).toBeGreaterThan(0);
  });

  it("shows no-history and workspace error states without retaining patient details", async () => {
    const noHistoryFetch = workspaceAndNoteFetch({
      patient: {
        id: "patient-7",
        displayName: "张三",
        identityConfirmation: "not-recorded",
      },
      currentEncounter: {
        id: "encounter-current",
        patientId: "patient-7",
        status: "in-progress",
        startedAt: "2026-08-19T01:00:00.000Z",
      },
      clinicId: "clinic-a",
      history: [],
    });
    vi.stubGlobal("fetch", noHistoryFetch);
    const { rerender } = render(
      <DoctorWorkspacePanel
        encounter={{
          id: "encounter-current",
          patientId: "patient-7",
          status: "in-progress",
          startedAt: "2026-08-19T01:00:00.000Z",
        }}
      />,
    );

    expect(await screen.findByText("暂无既往就诊记录")).toBeInTheDocument();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          url.includes("/workspace")
            ? jsonResponse(
                { error: { code: "FORBIDDEN", message: "无权读取该患者。" } },
                false,
              )
            : jsonResponse({ data: { note: null } }),
        ),
      ),
    );
    rerender(
      <DoctorWorkspacePanel
        encounter={{
          id: "encounter-error",
          patientId: "patient-8",
          status: "in-progress",
          startedAt: "2026-08-19T02:00:00.000Z",
        }}
      />,
    );

    expect(
      await screen.findByText("无法读取当前患者工作台"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "张三" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("无权读取该患者。")).toBeInTheDocument();
  });

  it("clears stale workspace data when the active encounter changes before an earlier read resolves", async () => {
    let resolveFirstWorkspace: ((response: Response) => void) | undefined;
    const firstWorkspace = new Promise<Response>((resolve) => {
      resolveFirstWorkspace = resolve;
    });
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("encounter-first/workspace")) return firstWorkspace;
      if (url.includes("encounter-second/workspace")) {
        return Promise.resolve(
          jsonResponse({
            data: {
              workspace: {
                patient: {
                  id: "patient-2",
                  displayName: "李四",
                  identityConfirmation: "not-recorded",
                },
                currentEncounter: {
                  id: "encounter-second",
                  patientId: "patient-2",
                  status: "in-progress",
                  startedAt: "2026-08-19T02:00:00.000Z",
                },
                clinicId: "clinic-a",
                history: [],
              },
            },
          }),
        );
      }
      return Promise.resolve(jsonResponse({ data: { note: null } }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const { rerender } = render(
      <DoctorWorkspacePanel
        key="encounter-first"
        encounter={{
          id: "encounter-first",
          patientId: "patient-1",
          status: "in-progress",
          startedAt: "2026-08-19T01:00:00.000Z",
        }}
      />,
    );

    rerender(
      <DoctorWorkspacePanel
        key="encounter-second"
        encounter={{
          id: "encounter-second",
          patientId: "patient-2",
          status: "in-progress",
          startedAt: "2026-08-19T02:00:00.000Z",
        }}
      />,
    );
    expect(
      await screen.findByRole("heading", { name: "李四" }),
    ).toBeInTheDocument();
    resolveFirstWorkspace?.(
      jsonResponse({
        data: {
          workspace: {
            patient: {
              id: "patient-1",
              displayName: "张三",
              identityConfirmation: "not-recorded",
            },
            currentEncounter: {
              id: "encounter-first",
              patientId: "patient-1",
              status: "in-progress",
              startedAt: "2026-08-19T01:00:00.000Z",
            },
            clinicId: "clinic-a",
            history: [],
          },
        },
      }),
    );

    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "张三" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("heading", { name: "李四" })).toBeInTheDocument();
  });

  it("lets a clinician save a manual note draft only after a human-confirmed encounter", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ status: "ok", checks: { clinicalPlatform: "ok" } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            candidates: [
              {
                id: "patient-1",
                displayName: "张三",
                matchedBy: ["name"],
                requiresHumanConfirmation: true,
              },
            ],
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            encounter: {
              id: "encounter-1",
              patientId: "patient-1",
              status: "in-progress",
              startedAt: "2026-08-13T00:00:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            workspace: {
              patient: {
                id: "patient-1",
                displayName: "张三",
                identityConfirmation: "not-recorded",
              },
              currentEncounter: {
                id: "encounter-1",
                patientId: "patient-1",
                status: "in-progress",
                startedAt: "2026-08-13T00:00:00.000Z",
              },
              clinicId: "clinic-local",
              history: [],
            },
          },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ data: { note: null } }))
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            note: {
              id: "note-1",
              encounterId: "encounter-1",
              patientId: "patient-1",
              status: "draft",
              version: 1,
              updatedAt: "2026-08-13T00:01:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            note: {
              id: "note-1",
              encounterId: "encounter-1",
              patientId: "patient-1",
              status: "draft",
              version: 2,
              updatedAt: "2026-08-13T00:02:00.000Z",
            },
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    await screen.findByText("● 临床平台就绪");
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));
    fireEvent.change(screen.getByLabelText("姓名"), {
      target: { value: "张三" },
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索历史患者" }));
    fireEvent.click(await screen.findByRole("button", { name: "确认并接诊" }));
    fireEvent.click(await screen.findByRole("button", { name: "返回工作台" }));

    expect(
      await screen.findByRole("heading", { name: "手工病历（草稿）" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).not.toBeDisabled(),
    );
    fireEvent.change(screen.getByLabelText("主诉与现病史"), {
      target: { value: "咳嗽两天" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存病历草稿" }));

    expect(await screen.findByText(/当前草稿版本：1/)).toBeInTheDocument();
    const noteRequest = fetchMock.mock.calls[5];
    expect(noteRequest?.[0]).toBe("/api/v1/encounters/encounter-1/note-draft");
    expect(noteRequest?.[1]).toMatchObject({
      method: "PUT",
      headers: expect.objectContaining({
        "Idempotency-Key": expect.stringMatching(/^note-draft-/),
      }),
      body: JSON.stringify({ subjective: "咳嗽两天" }),
    });

    fireEvent.change(screen.getByLabelText("主诉与现病史"), {
      target: { value: "咳嗽明显好转" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存病历草稿" }));
    expect(await screen.findByText(/当前草稿版本：2/)).toBeInTheDocument();
    const updateRequest = fetchMock.mock.calls[6];
    expect(updateRequest?.[1]).toMatchObject({
      body: JSON.stringify({ subjective: "咳嗽明显好转", expectedVersion: 1 }),
    });
  });
});
