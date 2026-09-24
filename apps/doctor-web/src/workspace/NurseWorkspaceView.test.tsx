import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NurseWorkspaceView } from "./NurseWorkspaceView";

afterEach(() => {
  cleanup();
});

vi.mock("../AppointmentQueuePanel", () => ({
  AppointmentQueuePanel: ({
    hideActionsBar,
    onBook,
    onDirectVisit,
  }: {
    hideActionsBar?: boolean;
    onBook: () => void;
    onDirectVisit: () => void;
  }) => (
    <div data-testid="appointment-queue-panel">
      {!hideActionsBar && (
        <div data-testid="redundant-actions-bar">
          <button onClick={onDirectVisit} type="button">
            ＋ 重复接诊按钮
          </button>
          <button onClick={onBook} type="button">
            ＋ 重复预约按钮
          </button>
        </div>
      )}
      <p>预约与候诊列表</p>
    </div>
  ),
}));

vi.mock("../AppTodayBoardPanel", () => ({
  useTodayTaskBoard: () => ({
    status: "ready",
    counts: {
      waiting: 0,
      inConsultation: 0,
      pendingNote: 0,
      pendingPrescription: 0,
      pendingPayment: 0,
      pendingDispense: 0,
    },
    buckets: {
      waiting: [],
      inConsultation: [],
      pendingNote: [],
      pendingPrescription: [],
      pendingPayment: [],
      pendingDispense: [],
    },
  }),
  TodayBoardMetrics: () => <div data-testid="today-board-metrics">指标</div>,
  TodayBoardQueue: () => <div data-testid="today-board-queue">队列</div>,
}));

vi.mock("../AppInventoryRemindersPanel", () => ({
  InventoryRemindersPanel: () => (
    <div data-testid="inventory-reminders">库存预警</div>
  ),
}));

describe("NurseWorkspaceView deduplication and primary CTAs", () => {
  it("renders dedicated primary CTA cards and passes hideActionsBar to eliminate duplicate buttons", () => {
    const onOpenQuickVisit = vi.fn();
    const onOpenAppointmentBooking = vi.fn();

    render(
      <NurseWorkspaceView
        activeNav="候诊排队"
        appointmentRefreshToken={0}
        onOpenAppointmentBooking={onOpenAppointmentBooking}
        onOpenQuickVisit={onOpenQuickVisit}
      />,
    );

    // Dedicated CTA cards must exist
    const directVisitButton = screen.getByRole("button", {
      name: "＋ 直接接诊",
    });
    const bookButton = screen.getByRole("button", { name: "＋ 预约患者" });
    expect(directVisitButton).toBeInTheDocument();
    expect(bookButton).toBeInTheDocument();

    // Clicking dedicated CTA buttons calls the handlers
    fireEvent.click(directVisitButton);
    expect(onOpenQuickVisit).toHaveBeenCalledOnce();

    fireEvent.click(bookButton);
    expect(onOpenAppointmentBooking).toHaveBeenCalledOnce();

    // Redundant actions bar inside AppointmentQueuePanel must NOT be rendered
    expect(
      screen.queryByTestId("redundant-actions-bar"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("appointment-queue-panel")).toBeInTheDocument();
  });
});
