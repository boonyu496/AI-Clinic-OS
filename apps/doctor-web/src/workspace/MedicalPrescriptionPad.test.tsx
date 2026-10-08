import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MedicalPrescriptionPad } from "./MedicalPrescriptionPad";
import { resetEncounterDraftWriteGateForTests } from "../api/encounter-draft-write-gate";

afterEach(() => {
  cleanup();
  resetEncounterDraftWriteGateForTests();
  vi.unstubAllGlobals();
});

describe("MedicalPrescriptionPad (高仿真门诊处方笺)", () => {
  it("renders realistic outpatient prescription slip header, diagnosis, and Rp: mark", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/prescription-draft")) {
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
      }
      return { ok: true, json: async () => ({ data: {} }) };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MedicalPrescriptionPad
        encounterId="encounter-pad-1"
        confirmedConditionCodes={["急性上呼吸道感染", "急性咽炎"]}
      />,
    );

    expect(await screen.findByText("医疗机构门诊处方笺")).toBeInTheDocument();
    expect(
      screen.getByText(/OUTPATIENT PRESCRIPTION SLIP · 普通处方/),
    ).toBeInTheDocument();
    expect(screen.getByText("Rp:")).toBeInTheDocument();
    expect(screen.getByText("急性上呼吸道感染、急性咽炎")).toBeInTheDocument();
    expect(screen.getByText(/安全核验未完成/)).toBeInTheDocument();
    expect(screen.getAllByText("未登记")).toHaveLength(3);
    expect(screen.getByText("处方医师：")).toBeInTheDocument();
    expect(screen.getByText("调配药师：")).toBeInTheDocument();
  });

  it("uses the authorized catalog search terms and requires clinician-entered usage before Enter adds a line", async () => {
    const amoxicillinDrug = {
      id: "drug-amox-uuid",
      name: "阿莫西林胶囊",
      genericName: "阿莫西林",
      brandName: "阿莫仙",
      specification: "0.25g*24粒",
      baseStockUnit: "盒",
      status: "ACTIVE" as const,
      sourceSystem: "LOCAL_MVP" as const,
      createdAt: "2026-08-21T00:00:00.000Z",
      updatedAt: "2026-08-21T01:00:00.000Z",
      clinicalCode: "AMOX",
      dosageForm: "胶囊剂",
      doseProfile: {
        strengthAmount: "0.25",
        strengthUnit: "g",
        dispensingUnit: "capsule",
      },
    };

    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/v1/drugs?q=")) {
        return {
          ok: true,
          json: async () => ({ data: { drugs: [amoxicillinDrug] } }),
        };
      }
      if (url.includes("/prescription-draft")) {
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
      }
      return { ok: true, json: async () => ({ data: {} }) };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MedicalPrescriptionPad encounterId="encounter-pad-2" />);
    expect(await screen.findByText("医疗机构门诊处方笺")).toBeInTheDocument();

    const searchInput = screen.getByLabelText("检索本诊所药品目录");
    fireEvent.change(searchInput, { target: { value: "amxl" } });

    const option = await screen.findByRole("option", { name: /阿莫仙/ });
    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).endsWith("/v1/drugs"),
      ),
    ).toBe(false);
    fireEvent.click(option);

    const doseInput = screen.getByLabelText("单次剂量");
    expect(doseInput).toHaveValue("");
    expect(screen.queryByText(/常用推荐用法/)).not.toBeInTheDocument();
    fireEvent.keyDown(doseInput, { key: "Enter" });
    expect(screen.getByRole("button", { name: "添加药品" })).toBeDisabled();

    fireEvent.click(
      screen.getByRole("button", { name: "按目录规格填入剂量单位" }),
    );
    expect(screen.getByLabelText("剂量单位")).toHaveValue("g");
    expect(screen.getByLabelText("发药单位")).toHaveValue("capsule");
    fireEvent.change(doseInput, { target: { value: "0.5" } });
    fireEvent.change(screen.getByLabelText("给药途径"), {
      target: { value: "oral" },
    });
    fireEvent.change(screen.getByLabelText("频次"), {
      target: { value: "tid" },
    });
    fireEvent.change(screen.getByLabelText("疗程（日）"), {
      target: { value: "3" },
    });
    fireEvent.change(screen.getByLabelText("总量"), {
      target: { value: "18" },
    });

    fireEvent.keyDown(doseInput, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByText(/阿莫西林胶囊/)).toBeInTheDocument();
      expect(screen.getByText(/0.5 克 · 口服 · 每日三次/)).toBeInTheDocument();
      expect(screen.getByLabelText("单次剂量")).toHaveValue("");
    });
  });
});
