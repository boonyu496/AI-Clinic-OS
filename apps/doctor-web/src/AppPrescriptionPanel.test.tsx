import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DispensePanel, PrescriptionPanel } from "./AppPrescriptionPanel";
import { MIXED_COPY_SOURCE_MESSAGE } from "./workspace/prescription-reuse";
import { resetEncounterDraftWriteGateForTests } from "./api/encounter-draft-write-gate";

afterEach(() => {
  cleanup();
  resetEncounterDraftWriteGateForTests();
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
    expect(screen.getByRole("button", { name: "保存处方草稿" })).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "签署正式处方" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "审阅并签署" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "打印正式处方" })).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "确认发药核验" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "确认库存扣减" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "打印发药标签" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/护士或 AI 不能签署/)).toBeInTheDocument();
    expect(screen.queryByText(/签署不会发药/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("药品编码")).not.toBeInTheDocument();
    expect(screen.getByLabelText("给药途径")).toHaveDisplayValue("请选择");
    expect(screen.getByLabelText("频次")).toHaveDisplayValue("请选择");
    expect(screen.getByLabelText("疗程（日）")).toHaveValue("");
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
    const catalogDrug = {
      id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
      name: "阿莫西林胶囊",
      genericName: "阿莫西林",
      specification: "0.25 g × 24 粒",
      baseStockUnit: "盒",
      status: "ACTIVE" as const,
      sourceSystem: "LOCAL_MVP" as const,
      createdAt: "2026-08-21T00:00:00.000Z",
      updatedAt: "2026-08-21T01:00:00.000Z",
      clinicalCode: "AMOX",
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
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          lines?: unknown[];
        };
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: {
                ...draft,
                lines: body.lines ?? draft.lines,
              },
            },
          }),
        };
      }
      if (url.includes("/v1/drugs")) {
        return {
          ok: true,
          json: async () => ({ data: { drugs: [catalogDrug] } }),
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
    expect(saveButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText("检索本诊所药品目录"), {
      target: { value: "阿莫西林" },
    });
    fireEvent.click(
      await screen.findByRole("option", { name: /阿莫西林胶囊/ }),
    );
    fireEvent.change(screen.getByLabelText("单次剂量"), {
      target: { value: "500" },
    });
    fireEvent.change(screen.getByLabelText("剂量单位"), {
      target: { value: "mg" },
    });
    fireEvent.change(screen.getByLabelText("给药途径"), {
      target: { value: "oral" },
    });
    fireEvent.change(screen.getByLabelText("频次"), {
      target: { value: "tid" },
    });
    fireEvent.change(screen.getByLabelText("疗程（日）"), {
      target: { value: "5" },
    });
    fireEvent.change(screen.getByLabelText("总量"), {
      target: { value: "21" },
    });
    fireEvent.change(screen.getByLabelText("发药单位"), {
      target: { value: "capsule" },
    });
    expect(saveButton).toBeEnabled();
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
    const saveCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).includes("/prescription-draft") &&
        (init as RequestInit | undefined)?.method === "PUT",
    );
    expect(JSON.parse(String((saveCall?.[1] as RequestInit).body))).toEqual(
      expect.objectContaining({
        lines: [
          expect.objectContaining({
            catalogItemId: catalogDrug.id,
            drugCode: "AMOX",
            drugDisplayName: "阿莫西林胶囊 0.25 g × 24 粒",
            route: "oral",
            frequency: "tid",
            totalQuantity: "21",
            dispensingUnit: "capsule",
          }),
        ],
      }),
    );
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/prescription-sign") &&
          (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "审阅并签署" })).toBeEnabled();
    });
    expect(
      screen.queryByRole("button", { name: "签署正式处方" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "审阅并签署" }));
    expect(
      await screen.findByRole("heading", { name: "审阅正式处方" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "签署正式处方" }));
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
    expect(JSON.parse(String((signCall?.[1] as RequestInit).body))).toEqual({
      expectedVersion: 1,
    });
  });

  it("does not offer prescription-page safety dropdowns", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            prescription: null,
            uiCopy: {
              draftStatus: "处方草稿（非正式处方）",
              saveAction: "保存处方草稿",
              evaluateAction: "运行安全检查",
              signAction: "签署正式处方",
              declineAction: "拒绝签署",
              signConfirmPrompt: "签署后将成为正式处方医嘱。",
              printAction: "打印正式处方",
            },
          },
        }),
      }),
    );
    render(<PrescriptionPanel encounterId="encounter-7" />);
    expect(await screen.findByText("安全检查事实快照")).toBeInTheDocument();
    expect(screen.queryByLabelText("过敏状态")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("年龄（岁）")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("妊娠/哺乳")).not.toBeInTheDocument();
  });

  it("does not show covered-pass copy when the snapshot is incomplete", async () => {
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
                  draftStatus: "处方草稿（非正式处方）",
                  saveAction: "保存处方草稿",
                  evaluateAction: "运行安全检查",
                  signAction: "签署正式处方",
                  declineAction: "拒绝签署",
                  signConfirmPrompt: "签署后将成为正式处方医嘱。",
                  evaluationPass:
                    "核心安全规则已覆盖且未发现禁忌或超量。仍须医生本人显式签署，检查结果不能替代医师判断。",
                  evaluationAbstained: "安全检查未完成或规则不足。",
                  printAction: "打印正式处方",
                },
                updatedAt: "2026-09-14T00:00:00.000Z",
              },
              evaluation: {
                overallOutcome: "PASS",
                findings: [],
              },
              snapshot: {
                capturedAt: "2026-09-14T00:00:00.000Z",
                timeZone: "Asia/Shanghai",
                ageYears: 36,
                families: [
                  {
                    id: "ALLERGY",
                    label: "过敏",
                    status: "NOT_ESTABLISHED",
                    statusLabel: "未建立",
                    detail: "过敏史未建立。",
                  },
                ],
                incompleteFamilies: ["ALLERGY"],
                coverageComplete: false,
                inputHash: "a".repeat(64),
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
                saveAction: "保存处方草稿",
                evaluateAction: "运行安全检查",
                signAction: "签署正式处方",
                declineAction: "拒绝签署",
                signConfirmPrompt: "签署后将成为正式处方医嘱。",
                printAction: "打印正式处方",
              },
              updatedAt: "2026-09-14T00:00:00.000Z",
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
    expect(
      (await screen.findAllByText("过敏：未建立。过敏史未建立。")).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/核心安全规则已覆盖/)).not.toBeInTheDocument();
    const evaluateCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes("/prescription-draft/evaluate"),
    );
    expect(JSON.parse(String((evaluateCall?.[1] as RequestInit).body))).toEqual(
      {
        expectedVersion: 1,
      },
    );
  });

  it("searches the clinic catalog in Chinese and never types an English drug code", async () => {
    const catalogDrug = {
      id: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
      name: "阿莫西林胶囊",
      genericName: "阿莫西林",
      brandName: "阿莫仙",
      specification: "0.25 g × 24 粒",
      baseStockUnit: "盒",
      status: "ACTIVE" as const,
      sourceSystem: "LOCAL_MVP" as const,
      createdAt: "2026-08-21T00:00:00.000Z",
      updatedAt: "2026-08-21T01:00:00.000Z",
      clinicalCode: "AMOX",
    };
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/erp-item-mapping")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              outcome: "NOT_MAPPED",
              mapping: null,
              message:
                "当前临床药品尚未建立本诊所 ERP 商品映射，不能做库存发药。仍可保存病历和签署处方。",
            },
          }),
        };
      }
      if (url.includes("/v1/drugs")) {
        return {
          ok: true,
          json: async () => ({ data: { drugs: [catalogDrug] } }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            prescription: null,
            uiCopy: {
              draftStatus: "处方草稿（非正式处方）",
              saveAction: "保存处方草稿",
              evaluateAction: "运行安全检查",
              signAction: "签署正式处方",
              declineAction: "拒绝签署",
              signConfirmPrompt: "签署后将成为正式处方医嘱。",
              printAction: "打印正式处方",
            },
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PrescriptionPanel encounterId="encounter-7" />);
    expect(
      await screen.findByText("处方草稿（非正式处方）"),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("检索本诊所药品目录"), {
      target: { value: "amxl" },
    });
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([url]) =>
          String(url).includes("/v1/drugs?q=amxl"),
        ),
      ).toBe(true);
    });
    fireEvent.click(await screen.findByRole("option", { name: /阿莫仙/ }));
    expect(screen.getByText(/已选药品：阿莫西林胶囊/)).toBeInTheDocument();
    expect(
      screen.queryByText(/尚未建立本诊所 ERP 商品映射/),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("药品编码")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("ERP 药品编码")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "保存处方草稿" })).toBeDisabled();
  });

  it("shows a unique ERP mapping as read-only and keeps verify disabled until mapping is unique", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/erp-item-mapping")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              outcome: "UNIQUE",
              mapping: {
                id: "map-1",
                catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
                erpItemCode: "ACI0146-SYNTH-DRUG",
                specification: "0.25 g × 24 粒",
                baseStockUnit: "片",
                dispensingUnit: "tablet",
                unitConversionVersion: "synthetic-uom-v1",
                status: "ACTIVE",
                mappingVersion: 2,
                confirmedAt: "2026-09-14T00:00:00.000Z",
              },
              message: "已映射本诊所 ERP 商品。",
            },
          }),
        };
      }
      if (url.includes("/dispense-verification")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              verification: null,
              gate: {
                allowed: true,
                code: "READY_TO_VERIFY",
                message: "可核验",
              },
              uiCopy: { verifyAction: "确认发药核验" },
              fefoPreview: {
                outcome: "READY",
                lines: [
                  {
                    lineId: "line-1",
                    mappingOutcome: "UNIQUE",
                    requestedQuantity: "10",
                    requestedUnit: "片",
                    preview: {
                      allocationStatus: "PREVIEW_COMPLETE",
                      allocations: [
                        {
                          batchId: "batch-safe",
                          batchNumber: "LOT-SAFE",
                          warehouseCode: "WH-A",
                          locationCode: null,
                          expiryDate: "2026-12-01",
                          allocatedBaseQuantity: "10",
                          availableBaseQuantity: "30",
                          baseStockUnit: "片",
                        },
                      ],
                      excludedBatches: [
                        { batchId: "batch-expired", reason: "EXPIRED" },
                      ],
                      remainingBaseQuantity: "0",
                    },
                    recommendedIdentity: {
                      sourceVersion: "erp-synthetic-v1",
                      validUntil: "2026-09-06T16:35:00.000Z",
                      asOfDate: "2026-09-07",
                      batchId: "batch-safe",
                      batchNumber: "LOT-SAFE",
                      warehouseCode: "WH-A",
                      expiryDate: "2026-12-01",
                      allocatedBaseQuantity: "10",
                      baseStockUnit: "片",
                      conversionTableVersion: "synthetic-uom-v1",
                    },
                    block: null,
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
              status: "SIGNED",
              version: 3,
              lines: [
                {
                  lineId: "line-1",
                  catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
                  drugCode: "AMOX",
                  drugDisplayName: "阿莫西林胶囊",
                  allergenCodes: [],
                  doseAmount: "500",
                  doseUnit: "mg",
                  route: "oral",
                  frequency: "tid",
                  durationDays: "5",
                  totalQuantity: "10",
                  dispensingUnit: "tablet",
                },
              ],
            },
            uiCopy: {
              signedStatus: "已签署正式处方",
              verifyAction: "确认发药核验",
              saveAction: "保存处方草稿",
              signAction: "签署正式处方",
              printAction: "打印正式处方",
            },
            verification: null,
            gate: { allowed: true, code: "READY_TO_VERIFY", message: "可核验" },
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<DispensePanel encounterId="encounter-7" />);
    expect(
      await screen.findByText(/已映射 ERP 商品 ACI0146-SYNTH-DRUG ·/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("ERP 药品编码")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("请发数量")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("核验批次")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("核验效期")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("实发基础数量")).not.toBeInTheDocument();
    expect(
      await screen.findByText(/推荐批次 LOT-SAFE · 效期 2026-12-01/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/已排除：batch-expired（过期）/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeDisabled();
    fireEvent.click(
      screen.getByLabelText("我已二次核对患者、药品、批次、效期和实发数量"),
    );
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeDisabled();
  });

  it("keeps verify disabled when FEFO is blocked and does not offer batch free text", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/erp-item-mapping")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              outcome: "UNIQUE",
              mapping: {
                id: "map-1",
                catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
                erpItemCode: "ACI0146-SYNTH-DRUG",
                specification: "0.25 g × 24 粒",
                baseStockUnit: "片",
                dispensingUnit: "tablet",
                unitConversionVersion: "synthetic-uom-v1",
                status: "ACTIVE",
                mappingVersion: 2,
                confirmedAt: "2026-09-14T00:00:00.000Z",
              },
              message: "已映射本诊所 ERP 商品。",
            },
          }),
        };
      }
      if (url.includes("/dispense-verification")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              verification: null,
              gate: {
                allowed: true,
                code: "READY_TO_VERIFY",
                message: "可核验",
              },
              uiCopy: { verifyAction: "确认发药核验" },
              fefoPreview: {
                outcome: "READY",
                lines: [
                  {
                    lineId: "line-1",
                    mappingOutcome: "UNIQUE",
                    requestedQuantity: "10",
                    requestedUnit: "片",
                    preview: null,
                    recommendedIdentity: null,
                    block: {
                      code: "INSUFFICIENT_ELIGIBLE_STOCK",
                      message: "合格库存不足，不能发药。",
                    },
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
              status: "SIGNED",
              version: 3,
              lines: [
                {
                  lineId: "line-1",
                  catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
                  drugCode: "AMOX",
                  drugDisplayName: "阿莫西林胶囊",
                  allergenCodes: [],
                  doseAmount: "500",
                  doseUnit: "mg",
                  route: "oral",
                  frequency: "tid",
                  durationDays: "5",
                  totalQuantity: "10",
                  dispensingUnit: "tablet",
                },
              ],
            },
            uiCopy: {
              signedStatus: "已签署正式处方",
              verifyAction: "确认发药核验",
            },
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<DispensePanel encounterId="encounter-7" />);
    expect(
      await screen.findByText("合格库存不足，不能发药。"),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("核验批次")).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByLabelText("我已二次核对患者、药品、批次、效期和实发数量"),
    );
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeDisabled();
  });

  it("supports barcode verification and blocks submission on barcode mismatch", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/erp-item-mapping")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              outcome: "UNIQUE",
              mapping: {
                id: "map-1",
                catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
                erpItemCode: "ACI0146-SYNTH-DRUG",
                specification: "0.25 g × 24 粒",
                baseStockUnit: "片",
                dispensingUnit: "tablet",
                unitConversionVersion: "synthetic-uom-v1",
                status: "ACTIVE",
                mappingVersion: 2,
                confirmedAt: "2026-09-14T00:00:00.000Z",
              },
              message: "已映射本诊所 ERP 商品。",
            },
          }),
        };
      }
      if (
        url.includes("/dispense-verification") &&
        (!init?.method || init.method === "GET")
      ) {
        return {
          ok: true,
          json: async () => ({
            data: {
              fefoPreview: {
                outcome: "READY",
                lines: [
                  {
                    lineId: "line-1",
                    mappingOutcome: "UNIQUE",
                    requestedQuantity: "10",
                    requestedUnit: "片",
                    preview: {
                      allocationStatus: "PREVIEW_COMPLETE",
                      allocations: [
                        {
                          batchId: "batch-lot-safe",
                          batchNumber: "LOT-SAFE",
                          warehouseCode: "PHARMACY",
                          locationCode: null,
                          expiryDate: "2026-12-01",
                          allocatedBaseQuantity: "10",
                          availableBaseQuantity: "50",
                          baseStockUnit: "片",
                        },
                      ],
                      excludedBatches: [],
                      remainingBaseQuantity: "0",
                    },
                    recommendedIdentity: {
                      sourceVersion: "erp-synthetic-v1",
                      validUntil: "2026-09-06T16:35:00.000Z",
                      asOfDate: "2026-09-07",
                      batchId: "batch-lot-safe",
                      batchNumber: "LOT-SAFE",
                      warehouseCode: "PHARMACY",
                      expiryDate: "2026-12-01",
                      allocatedBaseQuantity: "10",
                      baseStockUnit: "片",
                      conversionTableVersion: "synthetic-uom-v1",
                    },
                    block: null,
                  },
                ],
              },
              verification: null,
              gate: {
                allowed: true,
                code: "READY_TO_VERIFY",
                message: "可核验",
              },
              uiCopy: { verifyAction: "确认发药核验" },
            },
          }),
        };
      }
      if (url.includes("/dispense-barcode-scan") && init?.method === "POST") {
        const body = JSON.parse(String(init.body || "{}"));
        if (body.rawBarcode === "WRONG-BARCODE") {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              error: {
                code: "BARCODE_MISMATCH",
                message: "扫码条形码与处方明细药品不一致，禁止发药。",
              },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            data: {
              scannedBarcode: body.rawBarcode,
              scanProof: "server-issued-scan-proof",
              lineId: "line-1",
              outcome: "MATCHED",
              drugCode: "AMOX",
              drugDisplayName: "阿莫西林胶囊",
              message: "条形码匹配成功。",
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
              status: "SIGNED",
              version: 3,
              lines: [
                {
                  lineId: "line-1",
                  catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
                  drugCode: "AMOX",
                  drugDisplayName: "阿莫西林胶囊",
                  allergenCodes: [],
                  doseAmount: "500",
                  doseUnit: "mg",
                  route: "oral",
                  frequency: "tid",
                  durationDays: "5",
                  totalQuantity: "10",
                  dispensingUnit: "tablet",
                },
              ],
            },
            uiCopy: {
              signedStatus: "已签署正式处方",
              verifyAction: "确认发药核验",
            },
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<DispensePanel encounterId="encounter-7" />);

    expect(
      await screen.findByText(/推荐批次 LOT-SAFE · 效期 2026-12-01/),
    ).toBeInTheDocument();

    const barcodeInput =
      screen.getByPlaceholderText("扫描或输入药品条形码进行复核");
    expect(barcodeInput).toBeInTheDocument();

    // 1. Scan wrong barcode
    fireEvent.change(barcodeInput, { target: { value: "WRONG-BARCODE" } });
    fireEvent.click(screen.getByRole("button", { name: "核对条形码" }));

    expect(
      await screen.findByText("扫码条形码与处方明细药品不一致，禁止发药。"),
    ).toBeInTheDocument();

    // Verify button remains disabled even if checkbox is checked because barcode status is MISMATCH
    fireEvent.click(
      screen.getByLabelText("我已二次核对患者、药品、批次、效期和实发数量"),
    );
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeDisabled();

    // 2. Scan matched barcode
    fireEvent.change(barcodeInput, { target: { value: "AMOX" } });
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "核对条形码" }));

    expect(await screen.findByText("条形码匹配成功。")).toBeInTheDocument();

    // With matched barcode and checked checkbox, verify button is now enabled
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeEnabled();
  });

  it("expands licensed leaflet provenance without treating it as a patient record", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/dispense-leaflets")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              leaflets: [
                {
                  available: true,
                  title: "合成阿莫西林说明书摘要",
                  usageSummary: "按医嘱口服。",
                  contraindicationSummary: "青霉素过敏禁用。",
                  publisher: "AI Clinic OS first-party synthetic leaflet pack",
                  sourceVersion: "aci0128-leaflet-v1",
                  applicability: "合成测试发药核对，不替代法定说明书",
                  publicationDate: "2026-09-08",
                  archiveReference: "synth-leaflet-amox-v1",
                  chapter: "用法",
                  pageOrParagraph: "p.1",
                  reviewer: "synthetic-reviewer",
                  isPatientRecord: false,
                },
              ],
              isPatientRecord: false,
            },
          }),
        };
      }
      if (url.includes("/dispense-verification")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              verification: null,
              gate: {
                allowed: false,
                code: "NOT_READY",
                message: "尚未准备核验。",
              },
              uiCopy: { verifyAction: "确认发药核验" },
              fefoPreview: { outcome: "NOT_READY", lines: [] },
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
              status: "SIGNED",
              version: 2,
              lines: [],
              signGate: {
                allowed: false,
                code: "ALREADY_SIGNED",
                message: "已签署正式处方。",
              },
              uiCopy: {
                signedStatus: "已签署正式处方",
                leafletAction: "查看合规说明书",
              },
              updatedAt: "2026-09-14T00:00:00.000Z",
            },
            uiCopy: {
              signedStatus: "已签署正式处方",
              leafletAction: "查看合规说明书",
            },
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<DispensePanel encounterId="encounter-7" />);
    const leafletButton = await screen.findByRole("button", {
      name: "查看合规说明书",
    });
    expect(leafletButton).toBeEnabled();
    fireEvent.click(leafletButton);
    expect(
      await screen.findByText(/说明书摘要属于知识层，不是患者病历/),
    ).toBeInTheDocument();
    expect(screen.getByText("来源与适用范围")).toBeInTheDocument();
    expect(
      screen.getByText("AI Clinic OS first-party synthetic leaflet pack"),
    ).toBeInTheDocument();
    expect(screen.getByText("synth-leaflet-amox-v1")).toBeInTheDocument();
    expect(screen.getByText("synthetic-reviewer")).toBeInTheDocument();
  });

  it("saves every prescription line when the middle row is edited", async () => {
    const uiCopy = {
      draftStatus: "处方草稿（非正式处方）",
      saveAction: "保存处方草稿",
      evaluateAction: "运行安全检查",
      signAction: "签署正式处方",
      declineAction: "拒绝签署",
      signConfirmPrompt: "签署后将成为正式处方医嘱。",
      printAction: "打印正式处方",
      previewAction: "预览正式处方",
    };
    const lines = [
      {
        lineId: "line-1",
        catalogItemId: "cat-1",
        drugCode: "AMOX",
        drugDisplayName: "阿莫西林胶囊",
        allergenCodes: [],
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        durationDays: "5",
        totalQuantity: "21",
        dispensingUnit: "capsule" as const,
      },
      {
        lineId: "line-2",
        catalogItemId: "cat-2",
        drugCode: "PARA",
        drugDisplayName: "对乙酰氨基酚片",
        allergenCodes: [],
        doseAmount: "500",
        doseUnit: "mg" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        durationDays: "3",
        totalQuantity: "12",
        dispensingUnit: "tablet" as const,
      },
      {
        lineId: "line-3",
        catalogItemId: "cat-3",
        drugCode: "DEXT",
        drugDisplayName: "右美沙芬口服液",
        allergenCodes: [],
        doseAmount: "10",
        doseUnit: "mL" as const,
        route: "oral" as const,
        frequency: "tid" as const,
        durationDays: "5",
        totalQuantity: "100",
        dispensingUnit: "mL" as const,
      },
    ];
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/prescription-draft") && init?.method === "PUT") {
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
                lines: JSON.parse(String(init.body)).lines,
                signGate: {
                  allowed: false,
                  code: "SAFETY_EVALUATION_MISSING_OR_STALE",
                  message: "必须先对当前草稿版本完成安全检查。",
                },
                uiCopy,
                updatedAt: "2026-09-15T00:00:00.000Z",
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
              lines,
              signGate: {
                allowed: true,
                code: "READY",
                message: "可以签署。",
              },
              uiCopy,
              updatedAt: "2026-09-15T00:00:00.000Z",
            },
            uiCopy,
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PrescriptionPanel encounterId="encounter-7" />);
    expect(await screen.findByText("对乙酰氨基酚片")).toBeInTheDocument();
    const firstEditButton = screen.getAllByRole("button", {
      name: "编辑此行",
    })[0];
    if (!firstEditButton) {
      throw new Error("missing edit-line control");
    }
    fireEvent.click(firstEditButton);
    fireEvent.change(screen.getByLabelText("单次剂量"), {
      target: { value: "250" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存处方草稿" }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([requestUrl, requestInit]) =>
            String(requestUrl).includes("/prescription-draft") &&
            (requestInit as RequestInit | undefined)?.method === "PUT",
        ),
      ).toBe(true);
    });
    const saveCall = fetchMock.mock.calls.find(
      ([requestUrl, requestInit]) =>
        String(requestUrl).includes("/prescription-draft") &&
        (requestInit as RequestInit | undefined)?.method === "PUT",
    );
    expect(JSON.parse(String((saveCall?.[1] as RequestInit).body))).toEqual(
      expect.objectContaining({
        expectedVersion: 1,
        lines: [
          expect.objectContaining({
            lineId: "line-1",
            drugCode: "AMOX",
            doseAmount: "500",
          }),
          expect.objectContaining({
            lineId: "line-2",
            drugCode: "PARA",
            doseAmount: "250",
          }),
          expect.objectContaining({
            lineId: "line-3",
            drugCode: "DEXT",
            doseAmount: "10",
          }),
        ],
      }),
    );
  });

  it("blocks sign and evaluate while local dose edits are unsaved", async () => {
    const uiCopy = {
      draftStatus: "处方草稿（非正式处方）",
      saveAction: "保存处方草稿",
      evaluateAction: "运行安全检查",
      signAction: "签署正式处方",
      declineAction: "拒绝签署",
      signConfirmPrompt: "签署后将成为正式处方医嘱。",
      printAction: "打印正式处方",
      previewAction: "预览正式处方",
    };
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      void input;
      void init;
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
              lines: [
                {
                  lineId: "line-1",
                  catalogItemId: "cat-1",
                  drugCode: "AMOX",
                  drugDisplayName: "阿莫西林胶囊",
                  allergenCodes: [],
                  doseAmount: "500",
                  doseUnit: "mg",
                  route: "oral",
                  frequency: "tid",
                  durationDays: "5",
                  totalQuantity: "21",
                  dispensingUnit: "capsule",
                },
              ],
              signGate: {
                allowed: true,
                code: "READY",
                message: "可以签署。",
              },
              uiCopy,
              updatedAt: "2026-09-15T00:00:00.000Z",
            },
            uiCopy,
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PrescriptionPanel encounterId="encounter-7" />);
    expect(await screen.findByText("阿莫西林胶囊")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "审阅并签署" })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "签署正式处方" }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("单次剂量"), {
      target: { value: "250" },
    });
    expect(
      screen.getByText("有未保存修改。须先保存当前药品行后才能检查或签署。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "审阅并签署" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "运行安全检查" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "审阅并签署" }));
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/prescription-sign") &&
          (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);
  });

  it("clears treatment fields when the selected catalog item changes", async () => {
    const uiCopy = {
      draftStatus: "处方草稿（非正式处方）",
      saveAction: "保存处方草稿",
      evaluateAction: "运行安全检查",
      signAction: "签署正式处方",
      declineAction: "拒绝签署",
      signConfirmPrompt: "签署后将成为正式处方医嘱。",
      printAction: "打印正式处方",
      previewAction: "预览正式处方",
    };
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/v1/drugs")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              drugs: [
                {
                  id: "cat-2",
                  name: "对乙酰氨基酚片",
                  specification: "0.5 g × 12 片",
                  dosageForm: "片剂",
                  baseStockUnit: "盒",
                  status: "ACTIVE",
                  sourceSystem: "LOCAL_MVP",
                  createdAt: "2026-08-21T00:00:00.000Z",
                  updatedAt: "2026-08-21T01:00:00.000Z",
                  clinicalCode: "PARA",
                },
              ],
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
              lines: [
                {
                  lineId: "line-1",
                  catalogItemId: "cat-1",
                  drugCode: "AMOX",
                  drugDisplayName: "阿莫西林胶囊",
                  allergenCodes: [],
                  doseAmount: "500",
                  doseUnit: "mg",
                  route: "oral",
                  frequency: "tid",
                  durationDays: "5",
                  totalQuantity: "21",
                  dispensingUnit: "capsule",
                },
              ],
              signGate: {
                allowed: true,
                code: "READY",
                message: "可以签署。",
              },
              uiCopy,
              updatedAt: "2026-09-15T00:00:00.000Z",
            },
            uiCopy,
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PrescriptionPanel encounterId="encounter-7" />);
    expect(await screen.findByDisplayValue("500")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("检索本诊所药品目录"), {
      target: { value: "对乙酰氨基酚" },
    });
    fireEvent.click(
      await screen.findByRole("option", { name: /对乙酰氨基酚片/ }),
    );
    expect(screen.getByLabelText("单次剂量")).toHaveValue("");
    expect(screen.getByLabelText("给药途径")).toHaveDisplayValue("请选择");
    expect(screen.getByLabelText("频次")).toHaveDisplayValue("请选择");
    expect(screen.getByLabelText("疗程（日）")).toHaveValue("");
    expect(
      screen.getByText("已选药品：对乙酰氨基酚片 0.5 g × 12 片"),
    ).toBeInTheDocument();
  });

  it("fills catalog units without copying strength into the patient dose", async () => {
    const uiCopy = {
      draftStatus: "处方草稿（非正式处方）",
      saveAction: "保存处方草稿",
      evaluateAction: "运行安全检查",
      signAction: "签署正式处方",
      declineAction: "拒绝签署",
      signConfirmPrompt: "签署后将成为正式处方医嘱。",
      printAction: "打印正式处方",
      previewAction: "预览正式处方",
    };
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/v1/drugs")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              drugs: [
                {
                  id: "cat-1",
                  name: "阿莫西林胶囊",
                  specification: "0.25 g × 24 粒",
                  dosageForm: "胶囊剂",
                  baseStockUnit: "盒",
                  status: "ACTIVE",
                  sourceSystem: "LOCAL_MVP",
                  createdAt: "2026-08-21T00:00:00.000Z",
                  updatedAt: "2026-08-21T01:00:00.000Z",
                  clinicalCode: "AMOX",
                  doseProfile: {
                    strengthAmount: "250",
                    strengthUnit: "mg",
                    dispensingUnit: "capsule",
                  },
                },
              ],
            },
          }),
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
    fireEvent.change(await screen.findByLabelText("检索本诊所药品目录"), {
      target: { value: "阿莫西林" },
    });
    fireEvent.click(
      await screen.findByRole("option", { name: /阿莫西林胶囊/ }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "按目录规格填入剂量单位" }),
    );
    expect(screen.getByLabelText("单次剂量")).toHaveValue("");
    expect(screen.getByLabelText("剂量单位")).toHaveValue("mg");
    expect(screen.getByLabelText("发药单位")).toHaveValue("capsule");
  });

  it("does not expose dispense posting controls on the prescribe surface", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            prescription: {
              id: "rx-1",
              encounterId: "encounter-7",
              patientId: "pat-1",
              status: "SIGNED",
              version: 2,
              lines: [],
              uiCopy: {
                signedStatus: "已签署正式处方",
                signAction: "签署正式处方",
                printAction: "打印正式处方",
              },
            },
            uiCopy: {
              signedStatus: "已签署正式处方",
              signAction: "签署正式处方",
              printAction: "打印正式处方",
            },
          },
        }),
      }),
    );
    render(<PrescriptionPanel encounterId="encounter-7" />);
    expect(await screen.findByText("已签署正式处方")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "确认发药核验" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "确认库存扣减" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("核验患者标识")).not.toBeInTheDocument();
    expect(screen.getByText(/请到发药步骤核验/)).toBeInTheDocument();
  });

  it("does not expose prescribing or signing controls on the dispense surface", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            prescription: null,
            uiCopy: {
              draftStatus: "处方草稿（非正式处方）",
              signAction: "签署正式处方",
              saveAction: "保存处方草稿",
            },
          },
        }),
      }),
    );
    render(<DispensePanel encounterId="encounter-7" />);
    expect(
      await screen.findByText(/尚未签署正式处方，不能发药/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "签署正式处方" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "保存处方草稿" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("检索本诊所药品目录"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "确认发药核验" }),
    ).not.toBeInTheDocument();
  });

  it("hides abstention acknowledgment until safety is incomplete", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            prescription: null,
            uiCopy: {
              draftStatus: "处方草稿（非正式处方）",
              saveAction: "保存处方草稿",
              evaluateAction: "运行安全检查",
              signAction: "签署正式处方",
              printAction: "打印正式处方",
            },
          },
        }),
      }),
    );
    render(<PrescriptionPanel encounterId="encounter-7" />);
    expect(await screen.findByText("尚未检查当前处方")).toBeInTheDocument();
    expect(
      screen.queryByLabelText("已知晓检查未完成（仅弃答时签方需要）"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "覆盖安全检查" }),
    ).not.toBeInTheDocument();
  });

  it("saves then evaluates from one primary action without signing", async () => {
    const uiCopy = {
      draftStatus: "处方草稿（非正式处方）",
      saveAction: "保存处方草稿",
      evaluateAction: "运行安全检查",
      signAction: "签署正式处方",
      declineAction: "拒绝签署",
      printAction: "打印正式处方",
    };
    const draft = {
      id: "rx-1",
      encounterId: "encounter-7",
      patientId: "pat-1",
      status: "DRAFT" as const,
      version: 1,
      lines: [
        {
          lineId: "line-1",
          catalogItemId: "cat-1",
          drugCode: "AMOX",
          drugDisplayName: "阿莫西林胶囊",
          allergenCodes: [],
          doseAmount: "500",
          doseUnit: "mg",
          route: "oral",
          frequency: "tid",
          durationDays: "5",
          totalQuantity: "21",
          dispensingUnit: "capsule",
        },
      ],
      signGate: {
        allowed: true,
        code: "READY",
        message: "可以签署。",
      },
      uiCopy,
      updatedAt: "2026-09-15T00:00:00.000Z",
    };
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.includes("/prescription-draft/evaluate")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: { ...draft, version: 2 },
              evaluation: {
                overallOutcome: "PASS",
                findings: [],
              },
              snapshot: {
                capturedAt: "2026-09-15T00:00:00.000Z",
                timeZone: "Asia/Shanghai",
                ageYears: 40,
                families: [],
                incompleteFamilies: [],
                coverageComplete: true,
                inputHash: "b".repeat(64),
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
        json: async () => ({ data: { prescription: draft, uiCopy } }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PrescriptionPanel encounterId="encounter-7" />);
    fireEvent.click(await screen.findByRole("button", { name: "保存并检查" }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url).includes("/prescription-draft") &&
            (init as RequestInit | undefined)?.method === "PUT",
        ),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) =>
          String(call[0]).includes("/prescription-draft/evaluate"),
        ),
      ).toBe(true);
    });
    expect(
      await screen.findByText("已覆盖的规则未发现阻断项"),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/prescription-sign") &&
          (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);
  });

  it("disables sign when safety is blocked and does not offer an override", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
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
                  code: "SAFETY_BLOCKED",
                  message: "安全检查已阻断，不能签署。",
                },
                uiCopy: {
                  blockedCannotSign:
                    "安全检查已阻断，不能签署。当前不允许覆盖阻断结果。",
                  evaluationBlocked: "安全检查已阻断，不能签署。",
                  signAction: "签署正式处方",
                  evaluateAction: "运行安全检查",
                },
              },
              evaluation: {
                overallOutcome: "BLOCKED",
                findings: [
                  {
                    checkKind: "ALLERGY",
                    outcome: "BLOCK",
                    code: "ALLERGY_CONTRAINDICATION",
                    message: "与已记录过敏冲突。",
                    drugCodes: ["AMOX"],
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
                signAction: "签署正式处方",
                evaluateAction: "运行安全检查",
                blockedCannotSign:
                  "安全检查已阻断，不能签署。当前不允许覆盖阻断结果。",
              },
            },
            uiCopy: {},
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PrescriptionPanel encounterId="encounter-7" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "运行安全检查" }),
    );
    expect(await screen.findByText("与已记录过敏冲突。")).toBeInTheDocument();
    expect(
      screen.getByText("安全检查已阻断，不能签署。当前不允许覆盖阻断结果。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "审阅并签署" })).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "签署正式处方" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "覆盖安全检查" }),
    ).not.toBeInTheDocument();
  });

  it("shows a visible unavailable state when safety evaluation returns 503", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/prescription-draft/evaluate")) {
        return {
          ok: false,
          json: async () => ({
            error: {
              code: "PRESCRIPTION_SAFETY_AUDIT_FAILED",
              message: "安全检查审计写入失败。",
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
                evaluateAction: "运行安全检查",
                signAction: "签署正式处方",
              },
            },
            uiCopy: {},
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PrescriptionPanel encounterId="encounter-7" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "运行安全检查" }),
    );
    expect(await screen.findByText("暂时无法完成处方检查")).toBeInTheDocument();
    expect(screen.getByText("安全检查审计写入失败。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "审阅并签署" })).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "签署正式处方" }),
    ).not.toBeInTheDocument();
  });

  it("moves catalog highlight with arrow keys and selects only the active option on Enter", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/v1/drugs")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              drugs: [
                {
                  id: "cat-025",
                  name: "阿莫西林胶囊",
                  specification: "0.25 g × 24 粒",
                  dosageForm: "胶囊剂",
                  brandName: "阿莫仙",
                  baseStockUnit: "盒",
                  status: "ACTIVE",
                  sourceSystem: "LOCAL_MVP",
                  createdAt: "2026-08-21T00:00:00.000Z",
                  updatedAt: "2026-08-21T01:00:00.000Z",
                  clinicalCode: "AMOX25",
                },
                {
                  id: "cat-050",
                  name: "阿莫西林胶囊",
                  specification: "0.5 g × 12 粒",
                  dosageForm: "胶囊剂",
                  brandName: "阿莫仙",
                  baseStockUnit: "盒",
                  status: "ACTIVE",
                  sourceSystem: "LOCAL_MVP",
                  createdAt: "2026-08-21T00:00:00.000Z",
                  updatedAt: "2026-08-21T01:00:00.000Z",
                  clinicalCode: "AMOX50",
                },
              ],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            prescription: null,
            uiCopy: {
              draftStatus: "处方草稿（非正式处方）",
              saveAction: "保存处方草稿",
              signAction: "签署正式处方",
            },
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PrescriptionPanel encounterId="encounter-7" />);
    const search = await screen.findByLabelText("检索本诊所药品目录");
    fireEvent.change(search, { target: { value: "阿莫西林" } });
    const first = await screen.findByRole("option", { name: /0.25 g/ });
    expect(first).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(screen.getByRole("option", { name: /0.5 g/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.keyDown(search, { key: "Enter" });
    expect(
      screen.getByText("已选药品：阿莫西林胶囊 0.5 g × 12 粒"),
    ).toBeInTheDocument();
  });

  it("does not select a catalog item while IME is composing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/v1/drugs")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                drugs: [
                  {
                    id: "cat-1",
                    name: "阿莫西林胶囊",
                    specification: "0.25 g × 24 粒",
                    baseStockUnit: "盒",
                    status: "ACTIVE",
                    sourceSystem: "LOCAL_MVP",
                    createdAt: "2026-08-21T00:00:00.000Z",
                    updatedAt: "2026-08-21T01:00:00.000Z",
                    clinicalCode: "AMOX",
                  },
                ],
              },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: null,
              uiCopy: {
                draftStatus: "处方草稿（非正式处方）",
                signAction: "签署正式处方",
              },
            },
          }),
        };
      }),
    );
    render(<PrescriptionPanel encounterId="encounter-7" />);
    const search = await screen.findByLabelText("检索本诊所药品目录");
    fireEvent.change(search, { target: { value: "阿莫" } });
    await screen.findByRole("option", { name: /阿莫西林胶囊/ });
    fireEvent.keyDown(search, { key: "Enter", isComposing: true });
    expect(screen.queryByText(/已选药品：/)).not.toBeInTheDocument();
  });

  it("does not sign or invent a drug when Enter is pressed with no catalog matches", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/v1/drugs")) {
        return { ok: true, json: async () => ({ data: { drugs: [] } }) };
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            prescription: null,
            uiCopy: {
              draftStatus: "处方草稿（非正式处方）",
              signAction: "签署正式处方",
            },
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PrescriptionPanel encounterId="encounter-7" />);
    const search = await screen.findByLabelText("检索本诊所药品目录");
    fireEvent.change(search, { target: { value: "不存在的药" } });
    expect(await screen.findByText(/未找到本诊所目录药品/)).toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    fireEvent.keyDown(search, { key: "Enter" });
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes("/prescription-sign"),
      ),
    ).toBe(false);
  });

  it("ignores a stale catalog response after the query has changed", async () => {
    let resolveStale: ((value: unknown) => void) | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const query = new URL(
        String(input),
        "https://clinic.local",
      ).searchParams.get("q");
      if (query === "a") {
        return new Promise((resolve) => {
          resolveStale = resolve;
        });
      }
      if (query === "amxl") {
        return {
          ok: true,
          json: async () => ({
            data: {
              drugs: [
                {
                  id: "cat-1",
                  name: "阿莫西林胶囊",
                  specification: "0.25 g × 24 粒",
                  baseStockUnit: "盒",
                  status: "ACTIVE",
                  sourceSystem: "LOCAL_MVP",
                  createdAt: "2026-08-21T00:00:00.000Z",
                  updatedAt: "2026-08-21T01:00:00.000Z",
                  clinicalCode: "AMOX",
                },
              ],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            prescription: null,
            uiCopy: { draftStatus: "处方草稿（非正式处方）" },
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PrescriptionPanel encounterId="encounter-7" />);
    const search = await screen.findByLabelText("检索本诊所药品目录");
    fireEvent.change(search, { target: { value: "a" } });
    await waitFor(() => expect(resolveStale).toBeTypeOf("function"));
    fireEvent.change(search, { target: { value: "amxl" } });
    expect(
      await screen.findByRole("option", { name: /阿莫西林胶囊/ }),
    ).toBeInTheDocument();
    resolveStale?.({
      ok: true,
      json: async () => ({
        data: {
          drugs: [
            {
              id: "stale",
              name: "过期候选",
              specification: "不应展示",
              baseStockUnit: "盒",
              status: "ACTIVE",
              sourceSystem: "LOCAL_MVP",
              createdAt: "2026-08-21T00:00:00.000Z",
              updatedAt: "2026-08-21T01:00:00.000Z",
              clinicalCode: "STALE",
            },
          ],
        },
      }),
    });
    await waitFor(() => {
      expect(
        screen.queryByRole("option", { name: /过期候选/ }),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.getByRole("option", { name: /阿莫西林胶囊/ }),
    ).toBeInTheDocument();
  });

  it("ignores a stale catalog response after the query is cleared", async () => {
    let resolveStale: ((value: unknown) => void) | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const query = new URL(
        String(input),
        "https://clinic.local",
      ).searchParams.get("q");
      if (query === "amxl") {
        return new Promise((resolve) => {
          resolveStale = resolve;
        });
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            prescription: null,
            uiCopy: { draftStatus: "处方草稿（非正式处方）" },
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PrescriptionPanel encounterId="encounter-7" />);
    const search = await screen.findByLabelText("检索本诊所药品目录");
    fireEvent.change(search, { target: { value: "amxl" } });
    await waitFor(() => expect(resolveStale).toBeTypeOf("function"));
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    resolveStale?.({
      ok: true,
      json: async () => ({
        data: {
          drugs: [
            {
              id: "stale",
              name: "过期候选",
              specification: "不应展示",
              baseStockUnit: "盒",
              status: "ACTIVE",
              sourceSystem: "LOCAL_MVP",
              createdAt: "2026-08-21T00:00:00.000Z",
              updatedAt: "2026-08-21T01:00:00.000Z",
              clinicalCode: "STALE",
            },
          ],
        },
      }),
    });
    await waitFor(() => {
      expect(
        screen.queryByRole("option", { name: /过期候选/ }),
      ).not.toBeInTheDocument();
    });
  });

  it("offers a confirmable total only when dose and dispensing units match a fixed frequency", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            prescription: null,
            uiCopy: {
              draftStatus: "处方草稿（非正式处方）",
              saveAction: "保存处方草稿",
              signAction: "签署正式处方",
            },
          },
        }),
      }),
    );
    render(<PrescriptionPanel encounterId="encounter-7" />);
    await screen.findByText("处方草稿（非正式处方）");
    fireEvent.change(screen.getByLabelText("单次剂量"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("剂量单位"), {
      target: { value: "mL" },
    });
    fireEvent.change(screen.getByLabelText("频次"), {
      target: { value: "bid" },
    });
    fireEvent.change(screen.getByLabelText("疗程（日）"), {
      target: { value: "5" },
    });
    fireEvent.change(screen.getByLabelText("发药单位"), {
      target: { value: "mL" },
    });
    expect(screen.getByText(/总量可为 10 毫升/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "采用建议总量" }));
    expect(screen.getByLabelText("总量")).toHaveValue("10");
    fireEvent.change(screen.getByLabelText("剂量单位"), {
      target: { value: "mg" },
    });
    fireEvent.change(screen.getByLabelText("发药单位"), {
      target: { value: "capsule" },
    });
    expect(
      screen.queryByRole("button", { name: "采用建议总量" }),
    ).not.toBeInTheDocument();
  });

  it("copies a signed historical prescription into a new unsigned draft and does not sign", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (
        url.includes("/encounters/encounter-7/prescription-draft") &&
        method === "PUT"
      ) {
        const body = JSON.parse(String(init?.body));
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: {
                id: "rx-new",
                encounterId: "encounter-7",
                patientId: "patient-7",
                status: "DRAFT",
                version: 1,
                lines: body.lines,
                provenance: body.copiedFrom
                  ? { copiedFrom: body.copiedFrom }
                  : undefined,
                signGate: {
                  allowed: false,
                  code: "SAFETY_EVALUATION_MISSING_OR_STALE",
                  message: "必须先对当前草稿版本完成安全检查。",
                },
                uiCopy: {
                  draftStatus: "处方草稿（非正式处方）",
                  saveAction: "保存处方草稿",
                },
                updatedAt: "2026-09-15T00:00:00.000Z",
              },
            },
          }),
        };
      }
      if (url.includes("/encounters/encounter-old-b/prescription-draft")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: {
                id: "rx-old-b",
                encounterId: "encounter-old-b",
                patientId: "patient-7",
                status: "SIGNED",
                version: 1,
                lines: [
                  {
                    lineId: "old-b-line",
                    catalogItemId: "drug-para",
                    drugCode: "PARA",
                    drugDisplayName: "对乙酰氨基酚片",
                    allergenCodes: [],
                    doseAmount: "1",
                    doseUnit: "tablet",
                    route: "oral",
                    frequency: "tid",
                    durationDays: "3",
                    totalQuantity: "9",
                    dispensingUnit: "tablet",
                  },
                ],
                signGate: {
                  allowed: false,
                  code: "ALREADY_SIGNED",
                  message: "已签署",
                },
              },
              uiCopy: {},
            },
          }),
        };
      }
      if (url.includes("/encounters/encounter-old/prescription-draft")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: {
                id: "rx-old",
                encounterId: "encounter-old",
                patientId: "patient-7",
                status: "SIGNED",
                version: 4,
                lines: [
                  {
                    lineId: "old-line-1",
                    catalogItemId: "drug-amox",
                    drugCode: "AMXL",
                    drugDisplayName: "阿莫西林胶囊 0.25 g",
                    allergenCodes: ["PENICILLIN"],
                    doseAmount: "1",
                    doseUnit: "unit",
                    route: "oral",
                    frequency: "tid",
                    durationDays: "5",
                    totalQuantity: "15",
                    dispensingUnit: "capsule",
                  },
                ],
                signGate: {
                  allowed: false,
                  code: "ALREADY_SIGNED",
                  message: "已签署",
                },
              },
              uiCopy: { draftStatus: "处方草稿（非正式处方）" },
            },
          }),
        };
      }
      if (url.includes("/encounters/encounter-unsigned/prescription-draft")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: {
                id: "rx-draft",
                status: "DRAFT",
                version: 1,
                lines: [
                  {
                    lineId: "draft-line",
                    catalogItemId: "drug-hidden",
                    drugCode: "HID",
                    drugDisplayName: "不应出现的草稿药",
                    allergenCodes: [],
                    doseAmount: "1",
                    doseUnit: "unit",
                    route: "oral",
                    frequency: "once",
                    durationDays: "1",
                    totalQuantity: "1",
                    dispensingUnit: "tablet",
                  },
                ],
              },
              uiCopy: {},
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            prescription: null,
            uiCopy: {
              draftStatus: "处方草稿（非正式处方）",
              saveAction: "保存处方草稿",
              signAction: "签署正式处方",
            },
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <PrescriptionPanel
        encounterId="encounter-7"
        patientHistory={[
          {
            id: "encounter-old",
            status: "finished",
            startedAt: "2026-08-18T01:00:00.000Z",
            draftStatus: "no-working-draft",
          },
          {
            id: "encounter-old-b",
            status: "finished",
            startedAt: "2026-08-16T01:00:00.000Z",
            draftStatus: "no-working-draft",
          },
          {
            id: "encounter-unsigned",
            status: "finished",
            startedAt: "2026-08-17T01:00:00.000Z",
            draftStatus: "draft-present",
          },
        ]}
      />,
    );

    expect(
      await screen.findByRole("button", { name: "阿莫西林胶囊 0.25 g" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "对乙酰氨基酚片" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("不应出现的草稿药")).not.toBeInTheDocument();
    expect(screen.getByText(/受控诊所处方模板尚未发布/)).toBeInTheDocument();
    const copyButtons = screen.getAllByRole("button", {
      name: "复制为待审核草稿",
    });
    expect(copyButtons).toHaveLength(2);
    fireEvent.click(copyButtons[0]!);
    expect(screen.getByLabelText("单次剂量")).toHaveValue("1");
    expect(screen.getByLabelText("疗程（日）")).toHaveValue("5");
    expect(
      screen.getByText(/来源就诊 encounter-old，处方 rx-old，版本 4/),
    ).toBeInTheDocument();
    fireEvent.click(copyButtons[1]!);
    expect(screen.getByText(MIXED_COPY_SOURCE_MESSAGE)).toBeInTheDocument();
    expect(
      screen.queryByDisplayValue("对乙酰氨基酚片"),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存处方草稿" }));
    await waitFor(() => {
      const saveCall = fetchMock.mock.calls.find(
        ([requestUrl, requestInit]) =>
          String(requestUrl).includes(
            "/encounters/encounter-7/prescription-draft",
          ) && (requestInit as RequestInit | undefined)?.method === "PUT",
      );
      expect(JSON.parse(String((saveCall?.[1] as RequestInit).body))).toEqual(
        expect.objectContaining({
          copiedFrom: {
            encounterId: "encounter-old",
            prescriptionId: "rx-old",
            version: 4,
          },
        }),
      );
    });
    fireEvent.click(
      screen.getByRole("button", { name: "阿莫西林胶囊 0.25 g" }),
    );
    expect(screen.getByLabelText("单次剂量")).toHaveValue("");
    expect(screen.getByLabelText("疗程（日）")).toHaveValue("");
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("/prescription-sign"),
      ),
    ).toBe(false);
  });

  it("restores copied-from provenance from the saved working-layer draft", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            prescription: {
              id: "rx-new",
              encounterId: "encounter-7",
              patientId: "patient-7",
              status: "DRAFT",
              version: 1,
              lines: [
                {
                  lineId: "line-1",
                  catalogItemId: "drug-amox",
                  drugCode: "AMXL",
                  drugDisplayName: "阿莫西林胶囊 0.25 g",
                  allergenCodes: [],
                  doseAmount: "1",
                  doseUnit: "unit",
                  route: "oral",
                  frequency: "tid",
                  durationDays: "5",
                  totalQuantity: "15",
                  dispensingUnit: "capsule",
                },
              ],
              provenance: {
                copiedFrom: {
                  encounterId: "encounter-old",
                  prescriptionId: "rx-old",
                  version: 4,
                },
              },
              signGate: {
                allowed: false,
                code: "SAFETY_EVALUATION_MISSING_OR_STALE",
                message: "必须先对当前草稿版本完成安全检查。",
              },
              uiCopy: {
                draftStatus: "处方草稿（非正式处方）",
                saveAction: "保存处方草稿",
              },
              updatedAt: "2026-09-15T00:00:00.000Z",
            },
            uiCopy: { draftStatus: "处方草稿（非正式处方）" },
          },
        }),
      }),
    );
    render(<PrescriptionPanel encounterId="encounter-7" />);
    expect(
      await screen.findByText(
        /本草稿复制自已签署处方（来源就诊 encounter-old，处方 rx-old，版本 4）/,
      ),
    ).toBeInTheDocument();
  });

  it("renders both standard and large font print buttons when signed and triggers respective print calls", async () => {
    const writeMock = vi.fn();
    const closeMock = vi.fn();
    const focusMock = vi.fn();
    const printMock = vi.fn();
    const popupMock = {
      document: { write: writeMock, close: closeMock },
      focus: focusMock,
      print: printMock,
    };
    vi.stubGlobal("open", vi.fn().mockReturnValue(popupMock));

    const fetchMock = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(url);
        if (urlStr.includes("/prescription") && !urlStr.includes("print")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                prescription: {
                  id: "rx-signed",
                  encounterId: "encounter-7",
                  patientId: "patient-7",
                  status: "SIGNED",
                  version: 2,
                  lines: [
                    {
                      lineId: "line-1",
                      catalogItemId: "drug-amox",
                      drugCode: "AMXL",
                      drugDisplayName: "阿莫西林胶囊 0.25 g",
                      allergenCodes: [],
                      doseAmount: "1",
                      doseUnit: "unit",
                      route: "oral",
                      frequency: "tid",
                      durationDays: "5",
                      totalQuantity: "15",
                      dispensingUnit: "capsule",
                    },
                  ],
                  signedAt: "2026-09-28T12:00:00.000Z",
                  signedBy: "doctor-1",
                  medicationRequestIds: ["mr-1"],
                  signGate: {
                    allowed: false,
                    code: "ALREADY_SIGNED",
                    message: "已签署",
                  },
                  uiCopy: {
                    signedStatus: "已签署正式处方",
                    printAction: "打印正式处方",
                    printLargeFontAction: "大字版打印",
                  },
                  updatedAt: "2026-09-28T12:00:00.000Z",
                },
              },
            }),
          };
        }
        if (urlStr.includes("/prescription-print") && init?.method === "POST") {
          const body = JSON.parse(String(init.body || "{}"));
          const isLarge = body.mode === "large_font";
          return {
            ok: true,
            json: async () => ({
              data: {
                html: isLarge
                  ? "<html><body><h1>门诊正式处方</h1><div>【大字无障碍版】</div></body></html>"
                  : "<html><body><h1>门诊正式处方</h1></body></html>",
                mode: body.mode ?? "standard",
                document: { documentTitle: "门诊正式处方" },
              },
            }),
          };
        }
        throw new Error(`Unhandled request: ${urlStr}`);
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<PrescriptionPanel encounterId="encounter-7" />);

    // Both buttons should be available when signed
    const standardPrintBtn = await screen.findByRole("button", {
      name: "打印正式处方",
    });
    const largeFontPrintBtn = screen.getByRole("button", {
      name: "大字版打印",
    });

    expect(standardPrintBtn).toBeInTheDocument();
    expect(largeFontPrintBtn).toBeInTheDocument();
    expect(standardPrintBtn).not.toBeDisabled();
    expect(largeFontPrintBtn).not.toBeDisabled();

    // Click standard print
    fireEvent.click(standardPrintBtn);
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([u, i]) =>
          String(u).includes("/prescription-print") &&
          (i as RequestInit | undefined)?.method === "POST",
      );
      expect(call).toBeDefined();
      expect(JSON.parse(String((call![1] as RequestInit).body))).toEqual({
        mode: "standard",
      });
      expect(writeMock).toHaveBeenCalledWith(
        expect.stringContaining("门诊正式处方"),
      );
      expect(printMock).toHaveBeenCalled();
    });

    writeMock.mockClear();
    printMock.mockClear();

    // Click large font print
    fireEvent.click(largeFontPrintBtn);
    await waitFor(() => {
      const largeCall = fetchMock.mock.calls.filter(
        ([u, i]) =>
          String(u).includes("/prescription-print") &&
          (i as RequestInit | undefined)?.method === "POST",
      )[1];
      expect(largeCall).toBeDefined();
      expect(JSON.parse(String((largeCall![1] as RequestInit).body))).toEqual({
        mode: "large_font",
      });
      expect(writeMock).toHaveBeenCalledWith(
        expect.stringContaining("【大字无障碍版】"),
      );
      expect(printMock).toHaveBeenCalled();
    });
  });
});

const pendingOperationKey = "rx-dispense:11111111-1111-4111-8111-111111111111";

function rememberDispenseGate(
  phase: "in-flight" | "unverifiable" = "unverifiable",
) {
  sessionStorage.setItem(
    "clinic.dispense-verification-write-gate.v1:encounter-7",
    JSON.stringify({
      encounterId: "encounter-7",
      operationKey: pendingOperationKey,
      phase,
    }),
  );
}

function signedDispenseResponse() {
  return {
    ok: true,
    json: async () => ({
      data: {
        prescription: {
          id: "rx-1",
          encounterId: "encounter-7",
          patientId: "pat-1",
          status: "SIGNED",
          version: 3,
          lines: [
            {
              lineId: "line-1",
              catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
              drugCode: "AMOX",
              drugDisplayName: "阿莫西林胶囊",
              allergenCodes: [],
              doseAmount: "500",
              doseUnit: "mg",
              route: "oral",
              frequency: "tid",
              durationDays: "5",
              totalQuantity: "10",
              dispensingUnit: "tablet",
            },
          ],
        },
        uiCopy: {
          signedStatus: "已签署正式处方",
          verifyAction: "确认发药核验",
        },
      },
    }),
  };
}

function readyDispensePreview() {
  return {
    ok: true,
    json: async () => ({
      data: {
        verification: null,
        gate: { allowed: true, code: "READY_TO_VERIFY", message: "可核验" },
        uiCopy: { verifyAction: "确认发药核验" },
        fefoPreview: {
          outcome: "READY",
          lines: [
            {
              lineId: "line-1",
              mappingOutcome: "UNIQUE",
              requestedQuantity: "10",
              requestedUnit: "片",
              preview: {
                allocationStatus: "PREVIEW_COMPLETE",
                allocations: [
                  {
                    batchId: "batch-lot-safe",
                    batchNumber: "LOT-SAFE",
                    warehouseCode: "PHARMACY",
                    locationCode: null,
                    expiryDate: "2026-12-01",
                    allocatedBaseQuantity: "10",
                    availableBaseQuantity: "50",
                    baseStockUnit: "片",
                  },
                ],
                excludedBatches: [],
                remainingBaseQuantity: "0",
              },
              recommendedIdentity: {
                sourceVersion: "erp-synthetic-v1",
                validUntil: "2026-09-06T16:35:00.000Z",
                asOfDate: "2026-09-07",
                batchId: "batch-lot-safe",
                batchNumber: "LOT-SAFE",
                warehouseCode: "PHARMACY",
                expiryDate: "2026-12-01",
                allocatedBaseQuantity: "10",
                baseStockUnit: "片",
                conversionTableVersion: "synthetic-uom-v1",
              },
              block: null,
            },
          ],
        },
      },
    }),
  };
}

type FetchStub = {
  ok: boolean;
  status?: number;
  json: () => Promise<unknown>;
};

describe("dispense verification outcome recovery", () => {
  afterEach(() => sessionStorage.clear());

  it("keeps the original key across remount until the same operation is confirmed", async () => {
    rememberDispenseGate();
    const fetchMock = vi.fn(
      async (input: RequestInfo, init?: RequestInit): Promise<FetchStub> => {
        const url = String(input);
        if (url.includes("/dispense-verification") && init?.method !== "POST") {
          const key = new Headers(init?.headers).get("Idempotency-Key");
          if (key === pendingOperationKey) {
            return {
              ok: true,
              json: async () => ({
                data: {
                  verification: {
                    id: "other-verification",
                    stockPostingStatus: "NOT_POSTED",
                  },
                  operationReconciliationStatus: "UNRESOLVED",
                  gate: {
                    allowed: true,
                    code: "READY_TO_VERIFY",
                    message: "可核验",
                  },
                  uiCopy: { verifyAction: "确认发药核验" },
                },
              }),
            };
          }
        }
        return signedDispenseResponse();
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    const view = render(<DispensePanel encounterId="encounter-7" />);
    expect(
      await screen.findByText(new RegExp(pendingOperationKey)),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeDisabled();
    expect(
      screen.queryByText("医生自助发药核验已完成。"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "核对发药状态" }));
    expect(
      await screen.findByText(
        "原操作键仍未核实，禁止发起新核验，请继续人工对账。",
      ),
    ).toBeInTheDocument();
    expect(
      sessionStorage.getItem(
        "clinic.dispense-verification-write-gate.v1:encounter-7",
      ),
    ).toContain(pendingOperationKey);
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/dispense-verification") &&
          (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);

    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit): Promise<FetchStub> => {
        const url = String(input);
        if (url.includes("/dispense-verification") && init?.method !== "POST") {
          return {
            ok: true,
            json: async () => ({
              data: {
                operationReconciliationStatus: "CONFIRMED",
                verification: {
                  id: "verified-1",
                  encounterId: "encounter-7",
                  patientId: "pat-1",
                  verificationKind: "SELF_DISPENSE_VERIFIED",
                  actorRole: "DOCTOR",
                  stockPostingStatus: "NOT_POSTED",
                  stockMutated: false,
                },
                gate: { allowed: false, code: "VERIFIED", message: "已核验" },
                uiCopy: { verifyAction: "确认发药核验" },
              },
            }),
          };
        }
        if (url.includes("/stock-postings")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                stockPostingStatus: "NOT_POSTED",
                postings: [],
                uiCopy: {},
              },
            }),
          };
        }
        return signedDispenseResponse();
      },
    );
    view.unmount();
    render(<DispensePanel encounterId="encounter-7" />);
    expect(
      await screen.findByText(/医生自助发药核验已完成/),
    ).toBeInTheDocument();
    expect(
      sessionStorage.getItem(
        "clinic.dispense-verification-write-gate.v1:encounter-7",
      ),
    ).toBeNull();
  });

  it("does not send a new verification when storage or the response is inconclusive", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo, init?: RequestInit): Promise<FetchStub> => {
        const url = String(input);
        if (url.includes("/erp-item-mapping")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                outcome: "UNIQUE",
                mapping: {
                  id: "map-1",
                  catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
                  erpItemCode: "ACI0146-SYNTH-DRUG",
                  specification: "0.25 g × 24 粒",
                  baseStockUnit: "片",
                  dispensingUnit: "tablet",
                  unitConversionVersion: "synthetic-uom-v1",
                  status: "ACTIVE",
                  mappingVersion: 2,
                  confirmedAt: "2026-09-14T00:00:00.000Z",
                },
                message: "已映射本诊所 ERP 商品。",
              },
            }),
          };
        }
        if (url.includes("/dispense-barcode-scan")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                scannedBarcode: "AMOX",
                scanProof: "server-issued-scan-proof",
                lineId: "line-1",
                outcome: "MATCHED",
                drugCode: "AMOX",
                drugDisplayName: "阿莫西林胶囊",
                message: "条形码匹配成功。",
              },
            }),
          };
        }
        if (
          url.includes("/dispense-verification") &&
          (init as RequestInit | undefined)?.method === "POST"
        ) {
          return { ok: false, status: 409, json: async () => ({}) };
        }
        if (url.includes("/dispense-verification"))
          return readyDispensePreview();
        return signedDispenseResponse();
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<DispensePanel encounterId="encounter-7" />);
    expect(
      await screen.findByText(/推荐批次 LOT-SAFE · 效期 2026-12-01/),
    ).toBeInTheDocument();
    fireEvent.change(
      screen.getByPlaceholderText("扫描或输入药品条形码进行复核"),
      { target: { value: "AMOX" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "核对条形码" }));
    expect(await screen.findByText("条形码匹配成功。")).toBeInTheDocument();
    fireEvent.click(
      screen.getByLabelText("我已二次核对患者、药品、批次、效期和实发数量"),
    );
    const verify = screen.getByRole("button", { name: "确认发药核验" });
    expect(verify).toBeEnabled();

    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("storage denied");
      });
    fireEvent.click(verify);
    expect(
      await screen.findByText(
        "无法保留发药核验原操作键，已停止提交。请先核对未决操作。",
      ),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/dispense-verification") &&
          (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);
    setItem.mockRestore();

    fetchMock.mockImplementation(
      async (input: RequestInfo, init?: RequestInit): Promise<FetchStub> => {
        const url = String(input);
        if (
          url.includes("/dispense-verification") &&
          (init as RequestInit | undefined)?.method === "POST"
        ) {
          return {
            ok: false,
            status: 409,
            json: async () => ({
              error: {
                code: "IDEMPOTENCY_KEY_REUSE",
                message: "原操作键不属于当前操作者与接诊。",
              },
            }),
          };
        }
        if (url.includes("/dispense-verification"))
          return readyDispensePreview();
        if (url.includes("/dispense-barcode-scan")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                scannedBarcode: "AMOX",
                scanProof: "server-issued-scan-proof",
                outcome: "MATCHED",
                message: "条形码匹配成功。",
              },
            }),
          };
        }
        if (url.includes("/erp-item-mapping")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                outcome: "UNIQUE",
                mapping: { erpItemCode: "X" },
                message: "已映射",
              },
            }),
          };
        }
        return signedDispenseResponse();
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "确认发药核验" }));
    expect(
      await screen.findByText("原操作键不属于当前操作者与接诊。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeDisabled();
    const retained = sessionStorage.getItem(
      "clinic.dispense-verification-write-gate.v1:encounter-7",
    );
    expect(retained).toContain("rx-dispense:");
    const posts = fetchMock.mock.calls.filter(
      ([url, init]) =>
        String(url).includes("/dispense-verification") &&
        (init as RequestInit | undefined)?.method === "POST",
    );
    expect(posts).toHaveLength(1);
  });

  it("blocks signing and displays warning when quantity conflicts with dosage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            prescription: {
              id: "rx-mismatch",
              encounterId: "encounter-7",
              patientId: "pat-1",
              status: "DRAFT",
              version: 1,
              lines: [
                {
                  lineId: "line-mismatch",
                  catalogItemId: "cat-1",
                  drugCode: "AMOXICILLIN_CAP",
                  drugDisplayName: "阿莫西林胶囊 0.25g",
                  doseAmount: "1",
                  doseUnit: "capsule",
                  route: "oral",
                  frequency: "tid",
                  durationDays: "3",
                  totalQuantity: "1",
                  dispensingUnit: "capsule",
                },
              ],
            },
          },
        }),
      }),
    );

    render(<PrescriptionPanel encounterId="encounter-7" />);
    expect(await screen.findByText(/用法频次理论用量为 9/)).toBeInTheDocument();
    expect(
      screen.getByText(/处方存在发药总量与用法频次计算冲突/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "审阅并签署" })).toBeDisabled();
  });
});
