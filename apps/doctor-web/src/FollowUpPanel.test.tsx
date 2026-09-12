import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FollowUpPanel } from "./FollowUpPanel";

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

const encounter = {
  id: "encounter-1",
  patientId: "patient-1",
  status: "in-progress" as const,
  startedAt: "2026-09-12T00:00:00.000Z",
};

const requested = {
  id: "follow-up-1",
  patient: {
    id: "patient-1",
    displayName: "合成患者甲",
    maskedPhone: "138****8821",
  },
  encounterId: "encounter-1",
  status: "requested" as const,
  dueAt: "2026-09-13T01:00:00.000Z",
  reasonCode: "RESULT_REVIEW" as const,
  version: "1",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("FollowUpPanel", () => {
  it("creates a coded follow-up bound to the active Encounter", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { followUps: [] } }))
      .mockResolvedValueOnce(jsonResponse({ data: { followUp: requested } }))
      .mockResolvedValueOnce(
        jsonResponse({ data: { followUps: [requested] } }),
      );
    vi.stubGlobal("fetch", fetchMock);

    render(<FollowUpPanel encounter={encounter} />);
    expect(await screen.findByText("该日期没有随访任务。")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("随访时间（诊所时区）"), {
      target: { value: "2026-09-13T09:00" },
    });
    fireEvent.change(screen.getByLabelText("类型"), {
      target: { value: "RESULT_REVIEW" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建随访" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/follow-ups",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            patientId: "patient-1",
            encounterId: "encounter-1",
            dueAt: "2026-09-13T09:00:00+08:00",
            reasonCode: "RESULT_REVIEW",
          }),
        }),
      ),
    );
    expect(await screen.findByText("合成患者甲")).toBeInTheDocument();
    expect(screen.getAllByText("结果复核")).toHaveLength(2);
  });

  it("completes a requested follow-up only after an explicit action", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { followUps: [requested] } }))
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            followUp: { ...requested, status: "completed", version: "2" },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            followUps: [{ ...requested, status: "completed", version: "2" }],
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    render(<FollowUpPanel encounter={encounter} />);
    expect(await screen.findByText("待随访")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "标记完成" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/follow-ups/follow-up-1/complete",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ expectedVersion: "1" }),
        }),
      ),
    );
    expect(await screen.findByText("已完成")).toBeInTheDocument();
  });

  it("requires a controlled reason before an explicit cancellation", async () => {
    const cancelled = {
      ...requested,
      status: "cancelled" as const,
      cancellationCode: "DUPLICATE" as const,
      version: "2",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: { followUps: [requested] } }))
      .mockResolvedValueOnce(jsonResponse({ data: { followUp: cancelled } }))
      .mockResolvedValueOnce(
        jsonResponse({ data: { followUps: [cancelled] } }),
      );
    vi.stubGlobal("fetch", fetchMock);

    render(<FollowUpPanel encounter={encounter} />);
    expect(await screen.findByText("待随访")).toBeInTheDocument();
    const cancelButton = screen.getByRole("button", { name: "取消随访" });
    expect(cancelButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText("取消随访原因 合成患者甲"), {
      target: { value: "DUPLICATE" },
    });
    expect(cancelButton).toBeEnabled();
    fireEvent.click(cancelButton);

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/follow-ups/follow-up-1/cancel",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            expectedVersion: "1",
            cancellationCode: "DUPLICATE",
          }),
        }),
      ),
    );
    expect(await screen.findByText("已取消")).toBeInTheDocument();
  });

  it("shows a fail-closed disabled state without hiding manual workflows", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: "FOLLOW_UP_MODULE_DISABLED",
              message: "当前诊所未启用随访模块。",
            },
          },
          false,
        ),
      ),
    );
    render(<FollowUpPanel encounter={encounter} />);
    expect(
      await screen.findByText("当前诊所未启用随访模块；既有手工流程不受影响。"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "创建随访" }),
    ).not.toBeInTheDocument();
  });
});
