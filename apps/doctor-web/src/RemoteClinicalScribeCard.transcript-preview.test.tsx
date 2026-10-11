import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RemoteClinicalScribeTranscriptPreview } from "./RemoteClinicalScribeCard.transcript-preview";

const api = vi.hoisted(() => ({ getClinicalScribeTranscript: vi.fn() }));
vi.mock("./api/clinic-api", () => api);
const transcript = {
  id: "tr-1",
  sessionId: "session-1",
  encounterId: "enc-1",
  version: 1,
  language: "zh-CN",
  spans: [
    {
      id: "span-1",
      startMs: 0,
      endMs: 1000,
      originalText: "合成原始不确定内容",
      revisedText: "合成医生修订仍待核实",
      speaker: "UNKNOWN",
      speakerLabeledByClinician: false,
      asrConfidence: 0.5,
      uncertainty: "AMBIGUOUS",
      reviewStatus: "REVISED",
    },
  ],
};
beforeEach(() => {
  vi.resetAllMocks();
  api.getClinicalScribeTranscript.mockResolvedValue(transcript);
});
afterEach(cleanup);
describe("explicit transcript evidence reading", () => {
  it("reads only on explicit action, retains original/revision and uncertainty, clears on close", async () => {
    render(
      <RemoteClinicalScribeTranscriptPreview
        encounterId="enc-1"
        sessionId="session-1"
      />,
    );
    expect(api.getClinicalScribeTranscript).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "查看本段转写原文" }));
    await screen.findByText(transcript.spans[0]!.originalText);
    expect(api.getClinicalScribeTranscript).toHaveBeenCalledWith(
      "enc-1",
      "session-1",
    );
    expect(screen.getByText(/来源片段 span-1/)).toHaveTextContent("听辨不确定");
    expect(screen.getByText(/医生修订：/)).toHaveTextContent(
      transcript.spans[0]!.revisedText,
    );
    fireEvent.click(screen.getByRole("button", { name: "关闭转写原文" }));
    expect(screen.queryByText(transcript.spans[0]!.originalText)).toBeNull();
  });
  it.each(["encounter", "session"])(
    "drops a late response after changing %s",
    async (kind) => {
      let resolve!: (value: unknown) => void;
      api.getClinicalScribeTranscript.mockReturnValue(
        new Promise((done) => {
          resolve = done;
        }),
      );
      const view = render(
        <RemoteClinicalScribeTranscriptPreview
          encounterId="enc-1"
          sessionId="session-1"
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "查看本段转写原文" }));
      view.rerender(
        <RemoteClinicalScribeTranscriptPreview
          encounterId={kind === "encounter" ? "enc-2" : "enc-1"}
          sessionId="session-2"
        />,
      );
      resolve(transcript);
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "查看本段转写原文" }),
        ).toBeEnabled(),
      );
      expect(screen.queryByText(transcript.spans[0]!.originalText)).toBeNull();
    },
  );
  it("rejects an incorrectly bound server response", async () => {
    api.getClinicalScribeTranscript.mockResolvedValue({
      ...transcript,
      sessionId: "wrong-session",
    });
    render(
      <RemoteClinicalScribeTranscriptPreview
        encounterId="enc-1"
        sessionId="session-1"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "查看本段转写原文" }));
    await screen.findByRole("alert");
    expect(screen.queryByText(transcript.spans[0]!.originalText)).toBeNull();
  });
  it("handles absent and failed reads without losing manual care", async () => {
    api.getClinicalScribeTranscript
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("synthetic"));
    render(
      <RemoteClinicalScribeTranscriptPreview
        encounterId="enc-1"
        sessionId="session-1"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "查看本段转写原文" }));
    await screen.findByText(/本段暂无可读取的转写/);
    fireEvent.click(screen.getByRole("button", { name: "查看本段转写原文" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "手工病历仍可使用",
    );
  });
});
