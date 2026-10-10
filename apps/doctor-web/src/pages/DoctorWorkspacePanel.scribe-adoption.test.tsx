import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoctorWorkspacePanel } from "./DoctorWorkspacePanel";
import type * as ClinicApi from "../api/clinic-api";

const api = vi.hoisted(() => ({
  getDoctorWorkspace: vi.fn(),
  getClinicalHistory: vi.fn(),
  getEncounterBillingStatus: vi.fn(),
  getEncounterNoteDraft: vi.fn(),
  saveEncounterNoteDraft: vi.fn(),
  confirmEncounterNote: vi.fn(),
  getClinicalScribeCapability: vi.fn(),
  getCurrentClinicalScribeCaptureDevice: vi.fn(),
  getClinicalScribeSessionState: vi.fn(),
  getClinicalScribeSessionHistory: vi.fn(),
  getClinicalScribeCaptureRun: vi.fn(),
  getClinicalScribeNoteDraft: vi.fn(),
}));
vi.mock("../api/clinic-api", async (original) => ({
  ...(await original<typeof ClinicApi>()),
  ...api,
}));
// Keep the real workspace, note editor, scribe card and merge. Unrelated panels are outside this frontend regression.
vi.mock("../AppBillingPanel", () => ({ BillingPanel: () => null }));
vi.mock("../AppPrescriptionPanel", () => ({
  DispensePanel: () => null,
  PrescriptionPanel: () => null,
}));
vi.mock("../workspace/MedicationCandidatesPanel", () => ({
  AcupunctureRecordUnavailableCard: () => null,
  MedicationCandidatesPanel: () => null,
}));
vi.mock("../workspace/VisitSafetyCheckPanel", () => ({
  VisitSafetyCheckPanel: () => null,
}));
vi.mock("../workspace/VisitHistoryCompanionCard", () => ({
  VisitHistoryCompanionCard: () => null,
}));
vi.mock("../workspace/EncounterDiagnosisPanel", () => ({
  EncounterDiagnosisPanel: () => null,
}));
vi.mock("../workspace/use-clinic-medical-profile", () => ({
  useClinicMedicalProfile: () => ({ profile: undefined }),
}));
vi.mock("../workspace/use-encounter-draft-write-gate", () => ({
  useEncounterDraftWriteGate: () => null,
}));

const encounter = {
  id: "encounter-1",
  patientId: "patient-synthetic",
  status: "in-progress" as const,
  startedAt: "2026-10-10T00:00:00Z",
};
const session = {
  id: "scribe-1",
  encounterId: encounter.id,
  status: "STOPPED",
  storageState: "DELETED",
  version: 1,
};
const capture = {
  sessionId: session.id,
  encounterId: encounter.id,
  state: "DRAFT_READY",
  activeRecordingMs: 30_000,
};
const draft = {
  id: "draft-1",
  sessionId: session.id,
  encounterId: encounter.id,
  formalState: "DRAFT_AI_GENERATED",
  draftOnly: true,
  version: 1,
  fields: [
    {
      field: "CHIEF_COMPLAINT",
      text: "合成主诉",
      sourceSpanIds: [],
      uncertaintyPreserved: true,
    },
  ],
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
async function showCard() {
  render(<DoctorWorkspacePanel encounter={encounter} />);
  await screen.findByText("· 主诉：合成主诉", {}, { timeout: 2500 });
}
beforeEach(() => {
  vi.resetAllMocks();
  api.getClinicalScribeSessionHistory.mockResolvedValue([]);
  api.getDoctorWorkspace.mockResolvedValue({
    patient: {
      id: encounter.patientId,
      displayName: "合成患者",
      identityConfirmation: "recorded",
    },
    currentEncounter: encounter,
    clinicId: "clinic-synthetic",
    history: [],
  });
  api.getClinicalHistory.mockRejectedValue(
    new Error("history unavailable in test"),
  );
  api.getEncounterBillingStatus.mockRejectedValue(
    new Error("billing unavailable in test"),
  );
  api.getEncounterNoteDraft.mockResolvedValue(null);
  api.saveEncounterNoteDraft.mockImplementation(async (_id, payload) => ({
    ...payload,
    version: 1,
    formalState: "blocked",
  }));
  api.getClinicalScribeCapability.mockResolvedValue({
    state: "READY",
    material: {
      version: "synthetic-consent",
      displayText: "合成测试告知",
      contentSha256: "a".repeat(64),
      syntheticTestOnly: true,
    },
  });
  api.getCurrentClinicalScribeCaptureDevice.mockResolvedValue(null);
  api.getClinicalScribeSessionState.mockResolvedValue({ session, capture });
  api.getClinicalScribeCaptureRun.mockResolvedValue(capture);
  api.getClinicalScribeNoteDraft.mockResolvedValue(draft);
});
afterEach(cleanup);

describe("real workspace scribe adoption", () => {
  it("fills the actual whitespace-only Subjective editor and saves only an unconfirmed draft", async () => {
    api.getEncounterNoteDraft.mockResolvedValue({
      subjective: " \n ",
      objective: "",
      version: 3,
      formalState: "blocked",
    });
    await showCard();
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).toHaveValue("合成主诉"),
    );
    expect(api.saveEncounterNoteDraft).toHaveBeenCalledWith(
      encounter.id,
      expect.objectContaining({ subjective: "合成主诉", expectedVersion: 3 }),
      expect.any(String),
    );
    expect(api.confirmEncounterNote).not.toHaveBeenCalled();
  });

  it("does not report adoption while the note is still restoring and allows retry once ready", async () => {
    const load = deferred<null>();
    api.getEncounterNoteDraft.mockReturnValue(load.promise);
    await showCard();
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    expect(
      screen.queryByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
    ).not.toBeInTheDocument();
    expect(api.saveEncounterNoteDraft).not.toHaveBeenCalled();
    await act(async () => {
      load.resolve(null);
    });
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).toHaveValue("合成主诉"),
    );
  });

  it("preserves confirmed records and never displays a false successful adoption", async () => {
    api.getEncounterNoteDraft.mockResolvedValue({
      subjective: "",
      objective: "医师已确认的查体",
      version: 2,
      formalState: "confirmed",
    });
    await showCard();
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).toBeDisabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    expect(screen.getByLabelText("主诉与现病史")).toHaveValue("");
    expect(
      screen.queryByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
    ).not.toBeInTheDocument();
    expect(api.saveEncounterNoteDraft).not.toHaveBeenCalled();
  });

  it("appends to doctor text and prevents repeat adoption after a doctor edit", async () => {
    api.getEncounterNoteDraft.mockResolvedValue({
      subjective: "医生已写内容",
      version: 2,
      formalState: "blocked",
    });
    await showCard();
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    expect(screen.getByLabelText("主诉与现病史")).toHaveValue(
      "医生已写内容\n\n合成主诉",
    );
    expect(api.saveEncounterNoteDraft).toHaveBeenCalledWith(
      encounter.id,
      expect.objectContaining({ subjective: "医生已写内容\n\n合成主诉" }),
      expect.any(String),
    );
    fireEvent.change(screen.getByLabelText("主诉与现病史"), {
      target: { value: "医生修改原文" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).toHaveValue("医生修改原文"),
    );
    expect(api.saveEncounterNoteDraft).toHaveBeenCalledTimes(1);
  });

  it("keeps adopted text and unsaved state visible when automatic draft saving fails", async () => {
    api.saveEncounterNoteDraft.mockRejectedValue(
      new Error("synthetic save failure"),
    );
    await showCard();
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    await screen.findByText(/采纳内容已填入，但草稿保存失败/);
    expect(screen.getByLabelText("主诉与现病史")).toHaveValue("合成主诉");
    expect(screen.getAllByText("草稿有未保存修改").length).toBeGreaterThan(0);
    expect(api.confirmEncounterNote).not.toHaveBeenCalled();
  });

  it("does not mark newer doctor edits saved when the previous adoption save returns", async () => {
    const save = deferred<{ version: number; formalState: string }>();
    api.saveEncounterNoteDraft.mockReturnValue(save.promise);
    await showCard();
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    expect(screen.getByRole("button", { name: "保存医生草稿" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("主诉与现病史"), {
      target: { value: "医生追加的新内容" },
    });
    await act(async () => {
      save.resolve({ version: 4, formalState: "blocked" });
    });
    expect(screen.getByLabelText("主诉与现病史")).toHaveValue(
      "医生追加的新内容",
    );
    expect(screen.getAllByText("草稿有未保存修改").length).toBeGreaterThan(0);
    expect(api.confirmEncounterNote).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "保存医生草稿" })).toBeEnabled();
  });

  it("ignores an old adoption save after switching encounters and resets the card acknowledgement", async () => {
    const save = deferred<{ version: number; formalState: string }>();
    api.saveEncounterNoteDraft.mockReturnValue(save.promise);
    const view = render(<DoctorWorkspacePanel encounter={encounter} />);
    await screen.findByText("· 主诉：合成主诉", {}, { timeout: 2500 });
    fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
    expect(
      screen.getByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
    ).toBeDisabled();
    const next = {
      ...encounter,
      id: "encounter-2",
      patientId: "patient-synthetic-2",
    };
    api.getDoctorWorkspace.mockResolvedValue({
      patient: {
        id: next.patientId,
        displayName: "合成患者乙",
        identityConfirmation: "recorded",
      },
      currentEncounter: next,
      clinicId: "clinic-synthetic",
      history: [],
    });
    api.getClinicalScribeSessionState.mockResolvedValue({
      session: null,
      capture: null,
    });
    api.getClinicalScribeCaptureRun.mockResolvedValue(null);
    view.rerender(<DoctorWorkspacePanel encounter={next} />);
    await waitFor(() =>
      expect(screen.getByLabelText("主诉与现病史")).toBeEnabled(),
    );
    await act(async () => {
      save.resolve({ version: 9, formalState: "blocked" });
    });
    expect(screen.getByLabelText("主诉与现病史")).toHaveValue("");
    expect(screen.queryByText(/当前草稿版本：9/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("主诉与现病史"), {
      target: { value: "新接诊合成草稿" },
    });
    expect(screen.getByRole("button", { name: "保存医生草稿" })).toBeEnabled();
  });
});

it("ACI0359 explicitly appends into a nonempty unconfirmed doctor draft and preserves assessment/plan", async () => {
  api.getEncounterNoteDraft.mockResolvedValue({
    subjective: "第一段与医生修改",
    objective: "原查体",
    assessment: "医生判断",
    plan: "医生计划",
    version: 2,
    formalState: "blocked",
  });
  await showCard();
  fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
  await waitFor(() =>
    expect(api.saveEncounterNoteDraft).toHaveBeenCalledWith(
      encounter.id,
      expect.objectContaining({
        subjective: "第一段与医生修改\n\n合成主诉",
        objective: "原查体",
        assessment: "医生判断",
        plan: "医生计划",
        expectedVersion: 2,
      }),
      expect.any(String),
    ),
  );
  expect(api.confirmEncounterNote).not.toHaveBeenCalled();
  expect(
    screen.getByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
  ).toBeDisabled();
  fireEvent.click(
    screen.getByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
  );
  expect(api.saveEncounterNoteDraft).toHaveBeenCalledTimes(1);
});
it("ACI0359 append cannot change a confirmed note", async () => {
  api.getEncounterNoteDraft.mockResolvedValue({
    subjective: "已确认正文",
    version: 2,
    formalState: "confirmed",
  });
  await showCard();
  fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
  expect(screen.getByLabelText("主诉与现病史")).toHaveValue("已确认正文");
  expect(api.saveEncounterNoteDraft).not.toHaveBeenCalled();
  expect(screen.getByText(/已确认病历不能回填/)).toBeInTheDocument();
});
it("ACI0359 failed append save retains the combined text for manual retry without confirming", async () => {
  api.getEncounterNoteDraft.mockResolvedValue({
    subjective: "原病历",
    version: 2,
    formalState: "blocked",
  });
  api.saveEncounterNoteDraft.mockRejectedValueOnce(
    new Error("controlled append save failure"),
  );
  await showCard();
  fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
  await screen.findByText(/采纳内容已填入，但草稿保存失败/);
  expect(screen.getByLabelText("主诉与现病史")).toHaveValue(
    "原病历\n\n合成主诉",
  );
  expect(screen.getByRole("button", { name: "保存医生草稿" })).toBeEnabled();
  expect(api.confirmEncounterNote).not.toHaveBeenCalled();
});

it("ACI0360 reloading a source marker protects the clinician's later edits from duplicate append", async () => {
  api.getEncounterNoteDraft.mockResolvedValue({
    subjective: "医生修改后的第一段",
    version: 4,
    formalState: "blocked",
    scribeSources: [{ sessionId: session.id, draftId: draft.id, version: 1 }],
  });
  await showCard();
  fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
  expect(screen.getByLabelText("主诉与现病史")).toHaveValue(
    "医生修改后的第一段",
  );
  expect(api.saveEncounterNoteDraft).not.toHaveBeenCalled();
  expect(
    screen.getByRole("button", { name: "✓ 已采纳至未确认病历草稿" }),
  ).toBeDisabled();
});
it("ACI0360 manual retry after failed adoption saves the same source with preserved text", async () => {
  api.getEncounterNoteDraft.mockResolvedValue({
    subjective: "医生原文",
    version: 2,
    formalState: "blocked",
  });
  api.saveEncounterNoteDraft.mockRejectedValueOnce(
    new Error("controlled save failure"),
  );
  await showCard();
  fireEvent.click(screen.getByRole("button", { name: "✓ 采纳至病历草稿" }));
  await screen.findByText(/采纳内容已填入，但草稿保存失败/);
  fireEvent.click(screen.getByRole("button", { name: "保存医生草稿" }));
  await waitFor(() =>
    expect(api.saveEncounterNoteDraft).toHaveBeenCalledTimes(2),
  );
  expect(api.saveEncounterNoteDraft.mock.calls[1]?.[1]).toMatchObject({
    subjective: "医生原文\n\n合成主诉",
    scribeSources: [{ sessionId: session.id, draftId: draft.id, version: 1 }],
    expectedVersion: 2,
  });
  expect(api.confirmEncounterNote).not.toHaveBeenCalled();
});
