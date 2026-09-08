import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrescriptionPanel } from "./AppPrescriptionPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PrescriptionPanel", () => {
  it("shows draft copy and keeps save distinct from sign", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            prescription: null,
            uiCopy: {
              draftStatus: "处方草稿（非正式处方）",
              aiDraftStatus: "AI 处方候选（非正式，须医生签署）",
              signedStatus: "已签署正式处方",
              declinedStatus: "医生已拒绝签署",
              saveAction: "保存处方草稿",
              evaluateAction: "运行安全检查",
              signAction: "签署正式处方",
              declineAction: "拒绝签署",
              signConfirmPrompt: "签署后将成为正式处方医嘱。",
              blockedCannotSign: "安全检查已阻断，不能签署。",
              abstainAckRequired: "安全检查未完成。",
              nurseCannotSign: "护士不能签署处方。",
              adminCannotSign: "诊所管理员不能签署处方。",
              aiCannotSign: "AI 不能签署处方。",
              qualificationRequired: "签署处方需要有效医师资格。",
              printAction: "打印正式处方",
              previewAction: "预览正式处方",
            },
          },
        }),
      }),
    );

    render(<PrescriptionPanel encounterId="encounter-7" />);
    expect(
      await screen.findByText("处方草稿（非正式处方）"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "保存处方草稿" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "签署正式处方" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "打印正式处方" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "确认库存扣减" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "打印发药标签" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "查看合规说明书" }),
    ).toBeDisabled();
    expect(screen.getByText(/护士或 AI 不能签署/)).toBeInTheDocument();
    expect(screen.getByText(/签署不会发药/)).toBeInTheDocument();
    expect(screen.getByText(/核验不会扣库存/)).toBeInTheDocument();
  });
});
