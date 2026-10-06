import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DoctorWorkspaceView } from "./DoctorWorkspaceView";

const getDoctorWorkspace = vi.hoisted(() => vi.fn());

vi.mock("../api/clinic-api", async (importOriginal) => ({
  ...(await importOriginal()),
  getDoctorWorkspace,
}));
vi.mock("../AppTodayBoardPanel", () => ({
  useTodayTaskBoard: () => ({}),
}));
vi.mock("../AppPrescriptionPanel", () => ({
  PrescriptionPanel: ({
    encounterId,
    patientDisplayName,
  }: {
    encounterId: string;
    patientDisplayName?: string;
  }) => (
    <div data-testid="verified-prescription">
      {encounterId}:{patientDisplayName}
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPrescription() {
  return render(
    <DoctorWorkspaceView
      activeNav="L4 安全处方"
      activeVisit={{
        patient: {
          id: "patient-1",
          displayName: "候选姓名",
          matchedBy: ["name"],
          requiresHumanConfirmation: true,
        },
        encounter: {
          id: "encounter-1",
          patientId: "patient-1",
          status: "in-progress",
          startedAt: "2026-10-06T00:00:00.000Z",
        },
      }}
      appointmentRefreshToken={0}
      onOpenAppointmentBooking={vi.fn()}
      onLeaveVisit={vi.fn()}
      onOpenQuickVisit={vi.fn()}
      onResumeVisit={vi.fn()}
      onOpenManualPrescription={vi.fn()}
      visitWorkspaceOpen={false}
    />,
  );
}

describe("independent prescription visit identity", () => {
  it("uses the protected encounter patient name", async () => {
    getDoctorWorkspace.mockResolvedValue({
      currentEncounter: { id: "encounter-1", patientId: "patient-1" },
      patient: { id: "patient-1", displayName: "正式患者姓名" },
    });
    renderPrescription();
    expect(
      await screen.findByTestId("verified-prescription"),
    ).toHaveTextContent("encounter-1:正式患者姓名");
  });

  it("blocks the prescription page when the patient does not match", async () => {
    getDoctorWorkspace.mockResolvedValue({
      currentEncounter: { id: "encounter-1", patientId: "patient-2" },
      patient: { id: "patient-2", displayName: "另一患者" },
    });
    renderPrescription();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "患者身份无法核对",
    );
    expect(
      screen.queryByTestId("verified-prescription"),
    ).not.toBeInTheDocument();
  });

  it("keeps signing unavailable when the protected read fails", async () => {
    getDoctorWorkspace.mockRejectedValue(new Error("不可读取"));
    renderPrescription();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "正式处方签署已停用",
    );
    expect(
      screen.queryByTestId("verified-prescription"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "重试身份核对" }),
    ).toBeInTheDocument();
  });
});
