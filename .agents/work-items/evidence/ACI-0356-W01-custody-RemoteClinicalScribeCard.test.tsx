import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RemoteClinicalScribeCard } from "./RemoteClinicalScribeCard";

const api = vi.hoisted(() => ({
  getClinicalScribeCapability: vi.fn(),
  getClinicalScribeCaptureRun: vi.fn(),
  getClinicalScribeNoteDraft: vi.fn(),
  getClinicalScribeSessionState: vi.fn(),
  getCurrentClinicalScribeCaptureDevice: vi.fn(),
  startClinicalScribeSession: vi.fn(),
  transitionClinicalScribeSession: vi.fn(),
  finalizeClinicalScribeCapture: vi.fn(),
  setActiveClinicalScribeEncounter: vi.fn(),
  maskPatientLabel: vi.fn((label: string) => {
    const parts = label.split(/(\s*·\s*|\s+)/);
    const name = parts[0] ?? "";
    const masked =
      name.length <= 2
        ? name.charAt(0) + "*"
        : name.charAt(0) +
          "*".repeat(name.length - 2) +
          name.charAt(name.length - 1);
    parts[0] = masked;
    return parts.join("");
  }),
}));

vi.mock("./api/clinic-api", () => api);

const material = {
  version: "consent-v1",
  displayText: "已告知录音用途、暂停停止方式和拒绝不影响就诊。",
  contentSha256: "a".repeat(64),
  syntheticTestOnly: true,
};
const device = {
  id: "00000000-0000-4000-8000-000000000001",
  state: "READY" as const,
  lastHeartbeatAt: new Date().toISOString(),
};
const session = {
  id: "00000000-0000-4000-8000-000000000002",
  encounterId: "encounter-1",
  status: "STOPPED" as const,
  storageState: "DELETED" as const,
  version: 2,
  startedAt: "2026-09-16T00:00:00.000Z",
  updatedAt: "2026-09-16T00:01:00.000Z",
  stoppedAt: "2026-09-16T00:01:00.000Z",
  expiresAt: "2026-09-17T00:00:00.000Z",
  consent: {
    materialVersion: material.version,
    subject: "PATIENT" as const,
    method: "VERBAL" as const,
    confirmedAt: "2026-09-16T00:00:00.000Z",
  },
};

beforeEach(() => {
  api.getClinicalScribeCapability.mockResolvedValue({
    state: "READY",
    material,
  });
  api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue(device);
  api.getClinicalScribeSessionState.mockResolvedValue({
    session: null,
    capture: null,
  });
  api.getClinicalScribeCaptureRun.mockResolvedValue(null);
  api.getClinicalScribeNoteDraft.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RemoteClinicalScribeCard", () => {
  it("requires patient verification and versioned consent before starting the ready phone", async () => {
    api.startClinicalScribeSession.mockResolvedValue({
      ...session,
      status: "RECORDING",
      version: 1,
    });
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="患者甲 · M001"
      />,
    );

    const start = await screen.findByRole("button", { name: "开始问诊录音" });
    expect(start).toBeDisabled();
    fireEvent.click(screen.getByLabelText("已核对当前患者（患者甲 · M001）"));
    fireEvent.click(screen.getByLabelText("已完成告知并取得本次明确同意"));
    expect(start).toBeEnabled();
    fireEvent.click(start);

    await waitFor(() =>
      expect(api.startClinicalScribeSession).toHaveBeenCalledTimes(1),
    );
    expect(api.startClinicalScribeSession.mock.calls[0]?.[0]).toMatchObject({
      encounterId: "encounter-1",
      captureDeviceId: device.id,
      consent: {
        materialVersion: material.version,
        materialContentSha256: material.contentSha256,
        explicitlyConfirmed: true,
      },
    });
  });

  it("shows only allowed draft fields with provenance and adopts into the manual draft callback", async () => {
    const capture = {
      sessionId: session.id,
      encounterId: "encounter-1",
      deviceId: device.id,
      state: "DRAFT_READY" as const,
      activeRecordingMs: 60_000,
      lastHeartbeatAt: new Date().toISOString(),
      commandVersion: 2,
      acknowledgedCommandVersion: 2,
      commandIssuedAt: new Date().toISOString(),
    };
    api.getClinicalScribeSessionState.mockResolvedValue({ session, capture });
    api.getClinicalScribeCaptureRun.mockResolvedValue(capture);
    api.getClinicalScribeNoteDraft.mockResolvedValue({
      id: "draft-1",
      sessionId: session.id,
      encounterId: "encounter-1",
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      version: 1,
      createdAt: "2026-09-16T00:02:00.000Z",
      fields: [
        {
          field: "CHIEF_COMPLAINT",
          text: "合成主诉",
          sourceSpanIds: ["span-1"],
          uncertaintyPreserved: true,
        },
      ],
    });
    const onAdopt = vi.fn();
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={onAdopt}
        patientCheckLabel="患者甲"
      />,
    );

    expect(
      await screen.findByText("· 主诉：合成主诉", {}, { timeout: 2_500 }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/来源片段 span-1 · 已保留不确定性/u),
    ).toBeInTheDocument();
    expect(screen.queryByText(/· 拟诊：/u)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    expect(onAdopt).toHaveBeenCalledWith({ subjective: "合成主诉" });
  });

  it("synchronizes the open encounter and desensitized patient label to live phone", async () => {
    api.setActiveClinicalScribeEncounter.mockResolvedValue({
      ...device,
      activeEncounterId: "encounter-1",
      activePatientLabel: "张*",
    });
    render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="张三"
      />,
    );
    expect(await screen.findByText("手机待命")).toBeInTheDocument();
    await waitFor(() =>
      expect(api.setActiveClinicalScribeEncounter).toHaveBeenCalledWith({
        deviceId: device.id,
        expectedBindingVersion: 0,
        encounterId: "encounter-1",
        patientLabel: "张*",
      }),
    );
  });

  it("synchronizes updated desensitized label when doctor switches patient", async () => {
    api.setActiveClinicalScribeEncounter.mockResolvedValue({
      ...device,
      activeEncounterId: "encounter-1",
      activePatientLabel: "张*",
    });
    const { rerender } = render(
      <RemoteClinicalScribeCard
        encounterId="encounter-1"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="张三"
      />,
    );
    expect(await screen.findByText("手机待命")).toBeInTheDocument();

    api.setActiveClinicalScribeEncounter.mockResolvedValue({
      ...device,
      activeEncounterId: "encounter-2",
      activePatientLabel: "李*明 · 男 38岁",
    });
    rerender(
      <RemoteClinicalScribeCard
        encounterId="encounter-2"
        onConfirmAdopt={vi.fn()}
        patientCheckLabel="李小明 · 男 38岁"
      />,
    );
    await waitFor(() =>
      expect(api.setActiveClinicalScribeEncounter).toHaveBeenCalledWith({
        deviceId: device.id,
        expectedBindingVersion: 0,
        encounterId: "encounter-2",
        patientLabel: "李*明 · 男 38岁",
      }),
    );
  });
});
