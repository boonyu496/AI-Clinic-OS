import { cleanup, render, screen, waitFor } from "@testing-library/react";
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

  it("shows the not-covered rule-pack notice after safety evaluation", async () => {
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/prescription-draft/evaluate")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: {
                id: "rx-1",
                encounterId: "encounter-7",
                patientId: "pat-1",
                status: "DRAFT",
                version: 2,
                lines: [],
                signGate: {
                  allowed: false,
                  code: "SAFETY_INCOMPLETE_ACK_REQUIRED",
                  message: "安全检查未完成。",
                },
                uiCopy: {
                  ...{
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
                    drugNotCoveredAckRequired:
                      "该药品暂未纳入基层核心安全规则库，请核对纸质说明书。",
                    nurseCannotSign: "护士不能签署处方。",
                    adminCannotSign: "诊所管理员不能签署处方。",
                    aiCannotSign: "AI 不能签署处方。",
                    qualificationRequired: "签署处方需要有效医师资格。",
                    printAction: "打印正式处方",
                    previewAction: "预览正式处方",
                  },
                },
                updatedAt: "2026-09-10T00:00:00.000Z",
              },
              evaluation: {
                overallOutcome: "ABSTAINED",
                findings: [
                  {
                    checkKind: "CATALOG",
                    outcome: "ABSTAIN",
                    code: "DRUG_NOT_COVERED",
                    message:
                      "该药品暂未纳入基层核心安全规则库，请核对纸质说明书。签署不代表安全通过。",
                    drugCodes: ["UNKNOWN_HERB"],
                    lineIds: ["line-1"],
                  },
                ],
              },
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            prescription: {
              id: "rx-1",
              encounterId: "encounter-7",
              patientId: "pat-1",
              status: "DRAFT",
              version: 1,
              lines: [],
              signGate: {
                allowed: false,
                code: "SAFETY_EVALUATION_MISSING_OR_STALE",
                message: "必须先对当前草稿版本完成安全检查。",
              },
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
              updatedAt: "2026-09-10T00:00:00.000Z",
            },
            uiCopy: {},
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PrescriptionPanel encounterId="encounter-7" />);
    const evaluateButton = await screen.findByRole("button", {
      name: "运行安全检查",
    });
    evaluateButton.click();
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "该药品暂未纳入基层核心安全规则库",
    );
  });

  it("keeps save as a draft write and only signs after the explicit button", async () => {
    const uiCopy = {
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
    };
    const draft = {
      id: "rx-1",
      encounterId: "encounter-7",
      patientId: "pat-1",
      status: "DRAFT" as const,
      version: 1,
      lines: [],
      signGate: {
        allowed: true,
        code: "READY",
        message: "可以签署。",
      },
      uiCopy,
      updatedAt: "2026-09-11T00:00:00.000Z",
    };
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.includes("/prescription-sign") && method === "POST") {
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: {
                ...draft,
                status: "SIGNED",
                version: 2,
              },
            },
          }),
        };
      }
      if (url.includes("/prescription-draft") && method === "PUT") {
        return {
          ok: true,
          json: async () => ({ data: { prescription: draft } }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          data: { prescription: null, uiCopy },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<PrescriptionPanel encounterId="encounter-7" />);
    const saveButton = await screen.findByRole("button", {
      name: "保存处方草稿",
    });
    saveButton.click();
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url).includes("/prescription-draft") &&
            (init as RequestInit | undefined)?.method === "PUT",
        ),
      ).toBe(true);
    });
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/prescription-sign") &&
          (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "签署正式处方" }),
      ).toBeEnabled();
    });
    screen.getByRole("button", { name: "签署正式处方" }).click();
    expect(await screen.findByText("已签署正式处方")).toBeInTheDocument();
    const signCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).includes("/prescription-sign") &&
        (init as RequestInit | undefined)?.method === "POST",
    );
    expect(signCall?.[0]).toBe(
      "/api/v1/encounters/encounter-7/prescription-sign",
    );
    expect(signCall?.[1]).toMatchObject({
      method: "POST",
      headers: expect.objectContaining({
        "Idempotency-Key": expect.stringMatching(/^rx-sign:/),
      }),
    });
  });
});
