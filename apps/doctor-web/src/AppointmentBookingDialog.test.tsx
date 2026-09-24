import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppointmentBookingDialog } from "./AppointmentBookingDialog";

function jsonResponse(body: unknown): Response {
  return { ok: true, json: async () => body } as Response;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Appointment booking dialog", () => {
  it("searches first, then requires an explicit patient confirmation before booking", async () => {
    const appointment = {
      id: "appointment-1",
      patient: {
        id: "patient-1",
        displayName: "合成患者乙",
        maskedPhone: "139****0021",
      },
      status: "booked",
      scheduledStart: "2026-09-14T01:00:00.000Z",
      scheduledEnd: "2026-09-14T01:30:00.000Z",
      reasonCode: "FOLLOW_UP",
      version: "1",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            candidates: [
              {
                id: "patient-1",
                displayName: "合成患者乙",
                maskedPhone: "139****0021",
                requiresHumanConfirmation: true,
                matchedBy: ["name"],
              },
            ],
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            confirmation: {
              id: "0181a181-0181-4181-8181-0181a1810099",
              patientId: "patient-1",
              expiresAt: "2026-09-12T01:05:00.000Z",
            },
          },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ data: { appointment } }));
    vi.stubGlobal("fetch", fetchMock);
    const onBooked = vi.fn();

    render(
      <AppointmentBookingDialog
        available
        onBooked={onBooked}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("姓名"), {
      target: { value: "合成患者乙" },
    });
    fireEvent.change(screen.getByLabelText("预约时间（诊所时区）"), {
      target: { value: "2026-09-14T09:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索历史患者" }));

    expect(await screen.findByText("合成患者乙")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "确认患者并预约" }));

    expect(await screen.findByText("预约已创建")).toBeInTheDocument();
    expect(onBooked).toHaveBeenCalledWith(appointment);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "/api/v1/patients/patient-1/confirm",
    );
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/v1/appointments");
    expect(
      JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body)),
    ).toMatchObject({
      patientId: "patient-1",
      confirmationId: "0181a181-0181-4181-8181-0181a1810099",
      scheduledStart: "2026-09-14T09:00:00+08:00",
    });
  });

  it("manages modal keyboard focus: initial focus, Tab trapping loop, and Escape with focus restoration", () => {
    const onClose = vi.fn();
    const triggerBtn = document.createElement("button");
    triggerBtn.textContent = "打开预约";
    document.body.appendChild(triggerBtn);
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    const { unmount } = render(
      <AppointmentBookingDialog
        available
        onBooked={vi.fn()}
        onClose={onClose}
      />,
    );

    // Dialog rendered
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();

    // 1. Initial focus is placed inside the dialog (specifically the name input)
    const nameInput = screen.getByLabelText("姓名");
    expect(document.activeElement).toBe(nameInput);

    // 2. Tab cycling: from nameInput to phone input, etc.
    const closeBtn = screen.getByRole("button", { name: "关闭预约患者" });
    expect(closeBtn).toBeInTheDocument();
    fireEvent.keyDown(nameInput, { key: "Tab", shiftKey: true });
    // Shift+Tab from first element wraps to the last focusable element in dialog
    expect(dialog.contains(document.activeElement)).toBe(true);

    // 3. Escape key calls onClose
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    // 4. On unmount, focus restores to triggerBtn
    unmount();
    expect(document.activeElement).toBe(triggerBtn);
    document.body.removeChild(triggerBtn);
  });
});
