import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppointmentQueuePanel } from "./AppointmentQueuePanel";

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    json: async () => body,
  } as Response;
}

const bookedAppointment = {
  id: "appointment-1",
  patient: {
    id: "patient-1",
    displayName: "合成患者甲",
    maskedPhone: "138****8821",
  },
  status: "booked" as const,
  scheduledStart: "2026-09-13T01:00:00.000Z",
  scheduledEnd: "2026-09-13T01:30:00.000Z",
  reasonCode: "FOLLOW_UP" as const,
  version: "1",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Appointment queue", () => {
  it("shows scoped appointments and requires an explicit arrival action", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ data: { appointments: [bookedAppointment] } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            appointment: {
              ...bookedAppointment,
              status: "arrived",
              version: "2",
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            appointments: [
              { ...bookedAppointment, status: "arrived", version: "2" },
            ],
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    render(<AppointmentQueuePanel onBook={vi.fn()} onDirectVisit={vi.fn()} />);

    expect(await screen.findByText("合成患者甲")).toBeInTheDocument();
    expect(screen.getByText("已预约")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "标记到诊" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/appointments/appointment-1/arrive",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ expectedVersion: "1" }),
        }),
      ),
    );
    expect(await screen.findByText("已到诊，等待接诊")).toBeInTheDocument();
    expect(screen.getByText(/不会自动创建 Encounter/)).toBeInTheDocument();
  });

  it("keeps Direct Visit available when the optional module is disabled", async () => {
    const onBook = vi.fn();
    const onDirectVisit = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: "APPOINTMENT_MODULE_DISABLED",
              message: "预约模块未启用。",
            },
          },
          false,
        ),
      ),
    );

    render(
      <AppointmentQueuePanel onBook={onBook} onDirectVisit={onDirectVisit} />,
    );

    expect(
      await screen.findByText("当前诊所未启用预约模块；直接接诊仍可使用。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "＋ 预约患者" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "＋ 直接接诊" }));
    expect(onDirectVisit).toHaveBeenCalledOnce();
    expect(onBook).not.toHaveBeenCalled();
  });

  it("hides duplicate primary actions bar when hideActionsBar prop is passed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          data: {
            appointments: [],
          },
        }),
      ),
    );

    render(
      <AppointmentQueuePanel
        hideActionsBar
        onBook={vi.fn()}
        onDirectVisit={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("region", { name: "候诊快捷操作" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "＋ 直接接诊" }),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("当天没有待处理预约")).toBeInTheDocument();
  });
});
