import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    expect(screen.getByRole("button", { name: "保存处方草稿" })).toBeDisabled();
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
        return {
          ok: true,
          json: async () => ({ data: { prescription: draft } }),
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
    fireEvent.click(await screen.findByRole("option", { name: /阿莫西林胶囊/ }));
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
    expect(await screen.findByText("过敏：未建立。过敏史未建立。")).toBeInTheDocument();
    expect(
      screen.queryByText(/核心安全规则已覆盖/),
    ).not.toBeInTheDocument();
    const evaluateCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes("/prescription-draft/evaluate"),
    );
    expect(JSON.parse(String((evaluateCall?.[1] as RequestInit).body))).toEqual({
      expectedVersion: 1,
    });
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
    expect(await screen.findByText("处方草稿（非正式处方）")).toBeInTheDocument();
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
      await screen.findByText(/尚未建立本诊所 ERP 商品映射/),
    ).toBeInTheDocument();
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
    render(<PrescriptionPanel encounterId="encounter-7" />);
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
    expect(screen.getByText(/已排除：batch-expired（过期）/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeDisabled();
    fireEvent.click(
      screen.getByLabelText("我已二次核对患者、药品、批次、效期和实发数量"),
    );
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeEnabled();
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
    render(<PrescriptionPanel encounterId="encounter-7" />);
    expect(await screen.findByText("合格库存不足，不能发药。")).toBeInTheDocument();
    expect(screen.queryByLabelText("核验批次")).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByLabelText("我已二次核对患者、药品、批次、效期和实发数量"),
    );
    expect(screen.getByRole("button", { name: "确认发药核验" })).toBeDisabled();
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
    render(<PrescriptionPanel encounterId="encounter-7" />);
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
});
