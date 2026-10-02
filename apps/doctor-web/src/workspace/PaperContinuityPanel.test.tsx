import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PaperContinuityPanel } from "./PaperContinuityPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as Response;
}

describe("PaperContinuityPanel", () => {
  const activeState = {
    tenantId: "ten_default",
    clinicId: "cli_default",
    mode: "ACTIVE",
    updatedAt: "2026-09-29T20:00:00Z",
  };

  const stopWriteState = {
    tenantId: "ten_default",
    clinicId: "cli_default",
    mode: "STOP_WRITE",
    latchedAt: "2026-09-29T20:05:00Z",
    latchedBy: { id: "doc-1", role: "DOCTOR", name: "张医生" },
    reason: "主干光纤中断，启动纸质连续性演练",
    updatedAt: "2026-09-29T20:05:00Z",
  };

  const readOnlySummary = {
    tenantId: "ten_default",
    clinicId: "cli_default",
    mode: "READ_ONLY",
    totalRecords: 1,
    byDocType: {
      "PAPER-VISIT": 1,
      "PAPER-RX": 0,
      "PAPER-CHARGE": 0,
      "PAPER-DISPENSE": 0,
      "PAPER-RECONCILE": 0,
    },
    matchedCount: 1,
    discrepancyCount: 0,
    resolvedCount: 0,
    signOff: null,
    canReleaseLatch: false,
  };

  const mockRecords = [
    {
      id: "rec-1",
      tenantId: "ten_default",
      clinicId: "cli_default",
      paperDocType: "PAPER-VISIT",
      paperSerialNo: "PV-001",
      electronicReferenceId: "enc-001",
      patientIdentifier: "SYN-PT-01",
      status: "MATCHED",
      reconciledBy: { id: "doc-1", role: "DOCTOR", name: "张医生" },
      reconciledAt: "2026-09-29T20:10:00Z",
      createdAt: "2026-09-29T20:10:00Z",
    },
  ];

  it("renders ACTIVE status and allows triggering stop-write latch", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/v1/ops/stop-write/status")) {
        return jsonResponse({ state: activeState });
      }
      if (url.includes("/v1/ops/paper-reconciliation/summary")) {
        return jsonResponse({ summary: null });
      }
      if (url.includes("/v1/ops/paper-reconciliation/records")) {
        return jsonResponse({ records: [] });
      }
      if (url.includes("/v1/ops/stop-write/latch")) {
        return jsonResponse({
          success: true,
          message: "已锁定",
          state: stopWriteState,
        });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PaperContinuityPanel userRole="DOCTOR" />);

    await waitFor(() => {
      expect(screen.getByTestId("paper-mode-banner")).toHaveTextContent(
        "ACTIVE 正常运转",
      );
    });

    expect(screen.getByTestId("btn-latch-stop-write")).toBeInTheDocument();

    // Trigger latch
    const reasonInput = screen.getByTestId("input-latch-reason");
    fireEvent.change(reasonInput, { target: { value: "断网演练测试" } });
    fireEvent.click(screen.getByTestId("btn-latch-stop-write"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/v1/ops/stop-write/latch"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ reason: "断网演练测试" }),
        }),
      );
    });
  });

  it("switches through all 5 printable paper templates and supports window.print", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/v1/ops/stop-write/status")) {
        return jsonResponse({ state: activeState });
      }
      return jsonResponse({ records: [], summary: null });
    });
    vi.stubGlobal("fetch", fetchMock);

    const printSpy = vi.fn();
    vi.stubGlobal("print", printSpy);

    render(<PaperContinuityPanel userRole="DOCTOR" />);

    await waitFor(() => {
      expect(screen.getByTestId("sheet-paper-visit")).toBeInTheDocument();
    });

    // Switch to PAPER-RX
    fireEvent.click(screen.getByTestId("tab-PAPER-RX"));
    expect(screen.getByTestId("sheet-paper-rx")).toBeInTheDocument();

    // Switch to PAPER-CHARGE
    fireEvent.click(screen.getByTestId("tab-PAPER-CHARGE"));
    expect(screen.getByTestId("sheet-paper-charge")).toBeInTheDocument();

    // Switch to PAPER-DISPENSE
    fireEvent.click(screen.getByTestId("tab-PAPER-DISPENSE"));
    expect(screen.getByTestId("sheet-paper-dispense")).toBeInTheDocument();

    // Switch to PAPER-RECONCILE
    fireEvent.click(screen.getByTestId("tab-PAPER-RECONCILE"));
    expect(screen.getByTestId("sheet-paper-reconcile")).toBeInTheDocument();

    // Test print button
    fireEvent.click(screen.getByTestId("btn-print-active-template"));
    expect(printSpy).toHaveBeenCalled();
  });

  it("keeps the sheet on screen when this computer has no print interface", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/v1/ops/stop-write/status")) {
        return jsonResponse({ state: activeState });
      }
      return jsonResponse({ records: [], summary: null });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("print", undefined);

    render(<PaperContinuityPanel userRole="DOCTOR" />);

    await waitFor(() => {
      expect(screen.getByTestId("sheet-paper-visit")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("btn-print-active-template"));

    expect(screen.getByRole("alert")).toHaveTextContent("这台电脑没有打印接口");
    expect(screen.getByTestId("sheet-paper-visit")).toBeInTheDocument();
  });

  it("renders STOP_WRITE banner and allows transition to READ_ONLY mode", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/v1/ops/stop-write/status")) {
        return jsonResponse({ state: stopWriteState });
      }
      if (url.includes("/v1/ops/stop-write/transition-to-read-only")) {
        return jsonResponse({
          success: true,
          message: "转只读",
          state: { ...stopWriteState, mode: "READ_ONLY" },
        });
      }
      return jsonResponse({ records: [], summary: null });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PaperContinuityPanel userRole="DOCTOR" />);

    await waitFor(() => {
      expect(screen.getByTestId("paper-mode-banner")).toHaveTextContent(
        "RB-STOP-WRITE 熔断生效中",
      );
    });

    expect(screen.getByTestId("btn-transition-read-only")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("btn-transition-read-only"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/v1/ops/stop-write/transition-to-read-only"),
        expect.anything(),
      );
    });
  });

  it("submits actual paper visit details and never fills clinical example values", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.includes("/v1/ops/stop-write/status")) {
          return jsonResponse({
            state: { ...stopWriteState, mode: "READ_ONLY" },
          });
        }
        if (url.includes("/v1/ops/paper-reconciliation/summary")) {
          return jsonResponse({ summary: readOnlySummary });
        }
        if (url.includes("/v1/ops/paper-reconciliation/records")) {
          return init?.method === "POST"
            ? jsonResponse({ success: true, record: mockRecords[0] })
            : jsonResponse({ records: [] });
        }
        return jsonResponse({});
      });
    vi.stubGlobal("fetch", fetchMock);
    render(<PaperContinuityPanel userRole="DOCTOR" />);
    await screen.findByTestId("paper-reconciliation-section");
    fireEvent.change(screen.getByTestId("select-doc-type"), {
      target: { value: "PAPER-VISIT" },
    });
    fireEvent.change(screen.getByTestId("input-serial-no"), {
      target: { value: "PV-REAL-1" },
    });
    fireEvent.change(screen.getByTestId("input-electronic-ref"), {
      target: { value: "enc-real" },
    });
    fireEvent.change(screen.getByTestId("input-patient-id"), {
      target: { value: "pat-real" },
    });
    const form = screen
      .getByTestId("btn-submit-reconciliation")
      .closest("form")!;
    fireEvent.submit(form);
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) =>
          String(url).includes("/records") && init?.method === "POST",
      ),
    ).toHaveLength(0);
    fireEvent.change(screen.getByTestId("paper-visit-complaint"), {
      target: { value: "实际纸单记载的咳嗽三天" },
    });
    fireEvent.change(screen.getByTestId("paper-visit-vitals"), {
      target: { value: "BP 150/90 mmHg" },
    });
    fireEvent.change(screen.getByTestId("paper-visit-signature"), {
      target: { value: "纸单签名甲" },
    });
    fireEvent.submit(form);
    await waitFor(() => {
      const post = fetchMock.mock.calls.find(
        ([url, init]) =>
          String(url).includes("/records") && init?.method === "POST",
      );
      expect(post).toBeDefined();
      expect(JSON.parse(post![1]!.body as string).businessDetails).toEqual({
        chiefComplaint: "实际纸单记载的咳嗽三天",
        vitalSignsSummary: "BP 150/90 mmHg",
        physicianSignature: "纸单签名甲",
      });
    });
  });

  it("does not turn an empty charge amount into zero", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/v1/ops/stop-write/status"))
        return jsonResponse({
          state: { ...stopWriteState, mode: "READ_ONLY" },
        });
      if (url.includes("/v1/ops/paper-reconciliation/summary"))
        return jsonResponse({ summary: readOnlySummary });
      return jsonResponse({ records: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PaperContinuityPanel userRole="DOCTOR" />);
    await screen.findByTestId("paper-reconciliation-section");
    fireEvent.change(screen.getByTestId("select-doc-type"), {
      target: { value: "PAPER-CHARGE" },
    });
    fireEvent.change(screen.getByTestId("input-serial-no"), {
      target: { value: "PC-1" },
    });
    fireEvent.change(screen.getByTestId("input-electronic-ref"), {
      target: { value: "charge-1" },
    });
    fireEvent.change(screen.getByTestId("input-patient-id"), {
      target: { value: "pat-1" },
    });
    fireEvent.change(screen.getByTestId("paper-charge-code-0"), {
      target: { value: "CONSULT" },
    });
    fireEvent.change(screen.getByTestId("paper-charge-quantity-0"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByTestId("paper-charge-amount-0"), {
      target: { value: "" },
    });
    fireEvent.submit(
      screen.getByTestId("btn-submit-reconciliation").closest("form")!,
    );
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/records") && init?.method === "POST",
      ),
    ).toBe(false);
    expect(
      screen.getByText("收费项目金额必须为非负整数分"),
    ).toBeInTheDocument();
  });

  it("in READ_ONLY mode, displays backlog catch-up form, allows doctor sign-off and latch release", async () => {
    let currentMode = "READ_ONLY";
    let isSignedOff = false;

    const fetchMock = vi
      .fn()
      .mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.includes("/v1/ops/stop-write/status")) {
          return jsonResponse({
            state: {
              ...stopWriteState,
              mode: currentMode,
            },
          });
        }
        if (url.includes("/v1/ops/paper-reconciliation/summary")) {
          return jsonResponse({
            summary: {
              ...readOnlySummary,
              signOff: isSignedOff
                ? {
                    signedDoctorId: "doc-1",
                    signedDoctorName: "张医生",
                    signedAt: "2026-09-29T20:30:00Z",
                    signOffNote: "核验无误签字确认",
                    summaryHash: "hash-12345",
                  }
                : null,
              canReleaseLatch: isSignedOff,
            },
          });
        }
        if (url.includes("/v1/ops/paper-reconciliation/records")) {
          if (init?.method === "POST") {
            return jsonResponse({
              success: true,
              record: mockRecords[0],
            });
          }
          return jsonResponse({ records: mockRecords });
        }
        if (url.includes("/v1/ops/paper-reconciliation/sign-off")) {
          isSignedOff = true;
          return jsonResponse({
            success: true,
            message: "会签成功",
            summary: {
              ...readOnlySummary,
              signOff: {
                signedDoctorId: "doc-1",
                signedDoctorName: "张医生",
                signedAt: "2026-09-29T20:30:00Z",
                signOffNote: "核验无误签字确认",
                summaryHash: "hash-12345",
              },
              canReleaseLatch: true,
            },
          });
        }
        if (url.includes("/v1/ops/stop-write/release")) {
          currentMode = "ACTIVE";
          return jsonResponse({
            success: true,
            message: "已解除",
            state: activeState,
          });
        }
        return jsonResponse({});
      });
    vi.stubGlobal("fetch", fetchMock);

    render(<PaperContinuityPanel userRole="DOCTOR" />);

    await waitFor(() => {
      expect(screen.getByTestId("paper-mode-banner")).toHaveTextContent(
        "READ_ONLY 恢复对账中",
      );
    });

    // Check backlog form is rendered
    expect(
      screen.getByTestId("paper-reconciliation-section"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("reconciliation-records-table"),
    ).toBeInTheDocument();
    expect(screen.getByText("PV-001")).toBeInTheDocument();

    // Switch to Paper Reconcile Tab to sign off
    fireEvent.click(screen.getByTestId("tab-PAPER-RECONCILE"));

    const signoffInput = screen.getByTestId("input-doctor-signoff-note");
    fireEvent.change(signoffInput, { target: { value: "核验无误签字确认" } });
    fireEvent.click(screen.getByTestId("btn-doctor-signoff"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/v1/ops/paper-reconciliation/sign-off"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ signOffNote: "核验无误签字确认" }),
        }),
      );
    });

    // Now latch release button becomes available
    await waitFor(() => {
      expect(screen.getByTestId("btn-release-stop-write")).toBeInTheDocument();
    });

    const releaseInput = screen.getByTestId("input-release-note");
    fireEvent.change(releaseInput, {
      target: { value: "全单对账完毕恢复正常写入" },
    });
    fireEvent.click(screen.getByTestId("btn-release-stop-write"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/v1/ops/stop-write/release"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ releaseNote: "全单对账完毕恢复正常写入" }),
        }),
      );
    });
  });
});
