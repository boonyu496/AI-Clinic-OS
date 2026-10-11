import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { ClinicalScribeCapturePage } from "./ClinicalScribeCapturePage";
const api = vi.hoisted(() => ({
  armClinicalScribeCaptureDevice: vi.fn(),
  heartbeatClinicalScribeCaptureDevice: vi.fn(),
  uploadClinicalScribeAudioChunk: vi.fn(),
  finalizeClinicalScribeCapture: vi.fn(),
  maskPatientLabel: vi.fn((v: string) => v),
}));
vi.mock("./api/clinic-api", () => api);
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});
it("RED: a stalled heartbeat must age standby into a disconnected state without further responses", async () => {
  vi.useFakeTimers();
  const device = {
    id: "device-synthetic",
    state: "READY",
    lastHeartbeatAt: new Date().toISOString(),
  };
  api.armClinicalScribeCaptureDevice.mockResolvedValue(device);
  api.heartbeatClinicalScribeCaptureDevice.mockResolvedValue({ device });
  await act(async () => {
    render(<ClinicalScribeCapturePage />);
  });
  expect(screen.getByText("待命")).toBeInTheDocument();
  api.heartbeatClinicalScribeCaptureDevice.mockImplementation(
    () => new Promise(() => {}),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(20000);
  });
  console.log(
    "SYNTHETIC_STALLED_HEARTBEAT calls=" +
      api.heartbeatClinicalScribeCaptureDevice.mock.calls.length +
      " standby_visible=" +
      Boolean(screen.queryByText("待命")),
  );
  expect(screen.queryByText("待命")).toBeNull();
});
