import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SyntheticAiDraftTool } from "./SyntheticAiDraftTool";

const api = vi.hoisted(() => ({
  generateAiDraft: vi.fn(),
  getPendingAiDraft: vi.fn(),
  reviewAiDraft: vi.fn(),
  ClinicApiError: class ClinicApiError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
}));

vi.mock("../api/clinic-api", () => api);

const encounter = {
  id: "encounter-current",
  patientId: "patient-7",
  status: "in-progress" as const,
  startedAt: "2026-08-21T00:00:00.000Z",
};

const aiDraft = {
  id: "draft-synthetic",
  aiRunId: "run-synthetic",
  encounterId: "encounter-current",
  patientId: "patient-7",
  version: 1,
  candidate: {
    schemaVersion: "ai-note-draft-v1",
    subjective: "Synthetic cough narrative.",
    objective: null,
    limitations: ["Synthetic-only validation."],
  },
  reviewState: "PENDING_REVIEW" as const,
  draftOnly: true as const,
  formalState: "blocked" as const,
  createdAt: "2026-08-21T00:00:00.000Z",
};

beforeEach(() => {
  api.getPendingAiDraft.mockResolvedValue(null);
  api.generateAiDraft.mockResolvedValue(aiDraft);
  api.reviewAiDraft.mockResolvedValue({
    ...aiDraft,
    reviewState: "MODIFIED",
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SyntheticAiDraftTool", () => {
  it("keeps the candidate separate until a doctor reviews and explicitly applies it", async () => {
    const onApply = vi.fn().mockResolvedValue(undefined);
    render(<SyntheticAiDraftTool encounter={encounter} onApply={onApply} />);

    expect(
      await screen.findByRole("heading", { name: "合成 AI 候选" }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("合成测试叙述"), {
      target: {
        value: "Synthetic test only: patient reports cough for two days.",
      },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "生成 AI 候选" }),
      ).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "生成 AI 候选" }));
    expect(
      await screen.findByDisplayValue("Synthetic cough narrative."),
    ).toBeInTheDocument();
    expect(screen.getByText("仅候选 · 不会自动写入病历")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "修改后接受" }));
    expect(await screen.findByText(/当前状态：MODIFIED/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "采纳到草稿" }));
    await waitFor(() =>
      expect(onApply).toHaveBeenCalledWith(
        "draft-synthetic",
        1,
        expect.objectContaining({
          subjective: "Synthetic cough narrative.",
        }),
      ),
    );
  });

  it("restores a pending candidate after remount and still requires review before apply", async () => {
    api.getPendingAiDraft.mockResolvedValue(aiDraft);
    api.reviewAiDraft.mockResolvedValue({
      ...aiDraft,
      reviewState: "ACCEPTED",
    });
    const onApply = vi.fn().mockResolvedValue(undefined);
    const firstMount = render(
      <SyntheticAiDraftTool encounter={encounter} onApply={onApply} />,
    );
    expect(
      await screen.findByDisplayValue("Synthetic cough narrative."),
    ).toBeInTheDocument();
    firstMount.unmount();

    render(<SyntheticAiDraftTool encounter={encounter} onApply={onApply} />);
    expect(
      await screen.findByDisplayValue("Synthetic cough narrative."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "接受候选" }));
    expect(await screen.findByText(/当前状态：ACCEPTED/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "采纳到草稿" }));
    await waitFor(() =>
      expect(onApply).toHaveBeenCalledWith(
        "draft-synthetic",
        1,
        expect.objectContaining({
          subjective: "Synthetic cough narrative.",
        }),
      ),
    );
  });
});
