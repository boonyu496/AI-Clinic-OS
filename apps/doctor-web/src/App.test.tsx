import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    json: async () => body,
  } as Response;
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
      );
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
    expect(fetchMock).toHaveBeenCalledTimes(4);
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
      );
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
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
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
    const noteRequest = fetchMock.mock.calls[4];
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
    const updateRequest = fetchMock.mock.calls[5];
    expect(updateRequest?.[1]).toMatchObject({
      body: JSON.stringify({ subjective: "咳嗽明显好转", expectedVersion: 1 }),
    });
  });
});
