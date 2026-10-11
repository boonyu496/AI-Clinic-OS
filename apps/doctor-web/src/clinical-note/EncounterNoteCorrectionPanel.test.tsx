import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EncounterNoteCorrectionPanel } from "./EncounterNoteCorrectionPanel";
import { ClinicApiError, type EncounterNoteDraft } from "../api/clinic-api";
const api = vi.hoisted(() => ({
  correctEncounterNote: vi.fn(),
  getEncounterNoteDraft: vi.fn(),
  getEncounterNoteRevisions: vi.fn(),
}));
vi.mock("../api/clinic-api", async (original) => ({
  ...(await original<object>()),
  ...api,
}));
const note: EncounterNoteDraft = {
  id: "note-synthetic",
  encounterId: "enc-synthetic",
  patientId: "patient-synthetic",
  status: "draft",
  formalState: "confirmed",
  version: 1,
  confirmation: { currentRevisionNo: 0 },
  updatedAt: "2026-10-11T00:00:00Z",
  subjective: "原正式主诉",
  objective: "原查体",
  assessment: "医生评估",
  plan: "医生计划",
};
const next = {
  ...note,
  version: 2,
  confirmation: { currentRevisionNo: 1 },
  subjective: "原正式主诉及补充",
};
const key = "12345678-1234-4123-8123-123456789012";
beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  api.correctEncounterNote.mockResolvedValue(next);
});
afterEach(cleanup);
function open(propsNote = note) {
  const onCorrected = vi.fn();
  const view = render(
    <EncounterNoteCorrectionPanel note={propsNote} onCorrected={onCorrected} />,
  );
  fireEvent.click(screen.getByText("补正本次正式病历"));
  return { onCorrected, ...view };
}
function fill() {
  fireEvent.change(screen.getByLabelText("补正主诉与现病史"), {
    target: { value: next.subjective },
  });
  fireEvent.change(screen.getByLabelText("补正原因"), {
    target: { value: "补充本次问诊信息" },
  });
}
it("requires an explicit reason and sends full preserved content, revision and operation key", async () => {
  const { onCorrected } = open();
  expect(
    screen.getByRole("button", { name: "医生确认并提交补正" }),
  ).toBeDisabled();
  fill();
  fireEvent.click(screen.getByRole("button", { name: "医生确认并提交补正" }));
  await waitFor(() => expect(onCorrected).toHaveBeenCalledWith(next));
  expect(api.correctEncounterNote).toHaveBeenCalledWith(
    note.encounterId,
    {
      subjective: next.subjective,
      objective: note.objective,
      assessment: note.assessment,
      plan: note.plan,
      reasonCode: "SUPPLEMENTARY_INFO",
      reasonDetail: "补充本次问诊信息",
      expectedRevisionNo: 0,
    },
    expect.any(String),
  );
  expect(sessionStorage.length).toBe(0);
});
it("retains the same key and exact payload after lost acknowledgement and blocks editing", async () => {
  api.correctEncounterNote.mockRejectedValueOnce(
    new Error("controlled lost acknowledgement"),
  );
  open();
  fill();
  fireEvent.click(screen.getByRole("button", { name: "医生确认并提交补正" }));
  await screen.findByText(/补正结果待核实/);
  const original = api.correctEncounterNote.mock.calls[0];
  expect(screen.getByLabelText("补正主诉与现病史")).toBeDisabled();
  expect(
    sessionStorage.getItem(
      `ai-clinic-note-correction-operation:${note.encounterId}`,
    ),
  ).not.toContain(next.subjective);
  fireEvent.click(screen.getByRole("button", { name: "按原补正操作重放核对" }));
  await waitFor(() =>
    expect(api.correctEncounterNote).toHaveBeenCalledTimes(2),
  );
  expect(api.correctEncounterNote.mock.calls[1]).toEqual(original);
});
it("does not forget a prior ambiguous operation when replay gets a conflict", async () => {
  api.correctEncounterNote
    .mockRejectedValueOnce(new Error("lost reply"))
    .mockRejectedValueOnce(
      new ClinicApiError("NOTE_VERSION_CONFLICT", "conflict", 409),
    );
  open();
  fill();
  fireEvent.click(screen.getByRole("button", { name: "医生确认并提交补正" }));
  await screen.findByText(/补正结果待核实/);
  fireEvent.click(screen.getByRole("button", { name: "按原补正操作重放核对" }));
  await waitFor(() =>
    expect(api.correctEncounterNote).toHaveBeenCalledTimes(2),
  );
  expect(screen.getByLabelText("补正主诉与现病史")).toBeDisabled();
  expect(sessionStorage.length).toBe(1);
});
it("preserves the physician's unsaved correction after a definite rejection", async () => {
  api.correctEncounterNote.mockRejectedValue(
    new ClinicApiError("NOTE_VERSION_CONFLICT", "controlled conflict", 409),
  );
  open();
  fill();
  fireEvent.click(screen.getByRole("button", { name: "医生确认并提交补正" }));
  await screen.findByText("controlled conflict");
  expect(screen.getByLabelText("补正主诉与现病史")).toHaveValue(
    next.subjective,
  );
  expect(screen.getByLabelText("补正主诉与现病史")).toBeEnabled();
});
it.each(["blocked", "entered_in_error"] as const)(
  "does not correct a %s record",
  (formalState) => {
    open({ ...note, formalState });
    fill();
    expect(
      screen.getByRole("button", { name: "医生确认并提交补正" }),
    ).toBeDisabled();
    expect(api.correctEncounterNote).not.toHaveBeenCalled();
  },
);
it("restores only non-clinical operation metadata on refresh and requires scoped revision read plus human acknowledgement", async () => {
  sessionStorage.setItem(
    `ai-clinic-note-correction-operation:${note.encounterId}`,
    JSON.stringify({ key, expectedRevisionNo: 0 }),
  );
  api.getEncounterNoteDraft.mockResolvedValue(next);
  api.getEncounterNoteRevisions.mockResolvedValue([
    {
      id: "revision-synthetic",
      noteId: note.id,
      encounterId: note.encounterId,
      patientId: note.patientId,
      revisionNo: 1,
      createdAt: note.updatedAt,
    },
  ]);
  const { onCorrected } = open();
  expect(
    screen.getByRole("button", { name: "按原补正操作重放核对" }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "读取当前正式修订核对" }));
  await screen.findByText(/当前正式修订：1/);
  expect(
    screen.getByRole("button", { name: "完成人工核对并回到正式病历" }),
  ).toBeDisabled();
  fireEvent.click(
    screen.getByLabelText("我已人工核对上次操作结果与当前正式修订"),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "完成人工核对并回到正式病历" }),
  );
  expect(onCorrected).toHaveBeenCalledWith(next);
  expect(api.correctEncounterNote).not.toHaveBeenCalled();
});
it("blocks malformed stored operation metadata", async () => {
  sessionStorage.setItem(
    `ai-clinic-note-correction-operation:${note.encounterId}`,
    "{}",
  );
  open();
  await screen.findByText(/补正操作状态无法核实/);
  expect(
    screen.getByRole("button", { name: "医生确认并提交补正" }),
  ).toBeDisabled();
});

it.each([[key], "------------------------------------", { value: key }])(
  "rejects a non-string or malformed operation identifier in session metadata",
  async (invalidKey) => {
    sessionStorage.setItem(
      `ai-clinic-note-correction-operation:${note.encounterId}`,
      JSON.stringify({ key: invalidKey, expectedRevisionNo: 0 }),
    );
    open();
    await screen.findByText(/补正操作状态无法核实/);
    expect(
      screen.getByRole("button", { name: "医生确认并提交补正" }),
    ).toBeDisabled();
  },
);
it("rejects a revision read for another patient and keeps the outstanding operation", async () => {
  sessionStorage.setItem(
    `ai-clinic-note-correction-operation:${note.encounterId}`,
    JSON.stringify({ key, expectedRevisionNo: 0 }),
  );
  api.getEncounterNoteDraft.mockResolvedValue({
    ...next,
    patientId: "other-patient",
  });
  api.getEncounterNoteRevisions.mockResolvedValue([]);
  open();
  fireEvent.click(screen.getByRole("button", { name: "读取当前正式修订核对" }));
  await screen.findByText(/当前正式修订不能核实/);
  expect(sessionStorage.length).toBe(1);
  expect(
    screen.queryByRole("button", { name: "完成人工核对并回到正式病历" }),
  ).toBeNull();
});
it("ignores a late correction response after the old view unmounts", async () => {
  let resolve!: (note: EncounterNoteDraft) => void;
  api.correctEncounterNote.mockReturnValue(
    new Promise((r) => {
      resolve = r;
    }),
  );
  const view = open();
  fill();
  fireEvent.click(screen.getByRole("button", { name: "医生确认并提交补正" }));
  view.unmount();
  await act(async () => resolve(next));
  expect(view.onCorrected).not.toHaveBeenCalled();
});
