import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EncounterDiagnosisPanel } from "./EncounterDiagnosisPanel";

const confirmEncounterCondition = vi.fn();

vi.mock("../api/clinic-api", () => ({
  confirmEncounterCondition: (...args: unknown[]) =>
    confirmEncounterCondition(...args),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("EncounterDiagnosisPanel", () => {
  it("shows the unconfigured banner and still confirms with ICD-10", async () => {
    window.confirm = vi.fn(() => true);
    confirmEncounterCondition.mockResolvedValue({});
    render(
      <EncounterDiagnosisPanel
        encounterId="enc-1"
        currentConfirmedConditions={[]}
        onConditionConfirmed={vi.fn()}
        profileStatus="ready"
        medicalProfile={{
          configured: false,
          medicineType: null,
          rxModes: [],
          knowledgeDomains: [],
          safetyRulePacks: [],
          knowledgeProfileId: null,
          diagnosisSystems: ["http://hl7.org/fhir/sid/icd-10"],
          unconfiguredBanner:
            "医学类型未配置。当前接诊仍按既有 ICD-10 诊断路径。",
          version: 0,
          updatedAt: null,
          updatedBy: null,
        }}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("医学类型未配置");
    expect(screen.getByRole("button", { name: "请先选择诊断" })).toBeDisabled();
    expect(confirmEncounterCondition).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("选择常用诊断"), {
      target: { value: "J06.9" },
    });
    fireEvent.click(screen.getByRole("button", { name: /急性上呼吸道感染/ }));
    await waitFor(() =>
      expect(confirmEncounterCondition).toHaveBeenCalledWith(
        "enc-1",
        expect.objectContaining({
          code: [
            expect.objectContaining({
              system: "http://hl7.org/fhir/sid/icd-10",
              code: "J06.9",
            }),
          ],
        }),
      ),
    );
  });

  it("disables TCM formal signing and never posts synthetic GB/T codes", async () => {
    window.confirm = vi.fn(() => true);
    confirmEncounterCondition.mockResolvedValue({});
    render(
      <EncounterDiagnosisPanel
        encounterId="enc-1"
        currentConfirmedConditions={[]}
        onConditionConfirmed={vi.fn()}
        profileStatus="ready"
        medicalProfile={{
          configured: true,
          medicineType: "TCM",
          rxModes: [
            "TCM_HERBAL_RX",
            "TCM_PATENT_RX",
            "ACUPUNCTURE",
            "MOXIBUSTION",
          ],
          knowledgeDomains: ["KB-TCM-OFFICIAL"],
          safetyRulePacks: [
            {
              packId: "clinic.p0.tcm-core",
              signed: false,
              productionPinned: false,
            },
          ],
          knowledgeProfileId: "clinic.p0.tcm-default.v1",
          diagnosisSystems: ["urn:cn:gb-t-15657:2021"],
          unconfiguredBanner: null,
          version: 1,
          updatedAt: "2026-09-18T00:00:00.000Z",
          updatedBy: "platform-admin-1",
        }}
      />,
    );
    expect(
      screen.getByRole("heading", { name: /GB\/T 正式目录未导入/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "正式诊断签署入口已停用",
    );
    expect(
      screen.getByRole("button", { name: /正式签署不可用/ }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /正式签署不可用/ }));
    expect(confirmEncounterCondition).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: /感冒病/ }),
    ).not.toBeInTheDocument();
  });

  it("does not assume ICD-10 when medical profile loading fails", () => {
    render(
      <EncounterDiagnosisPanel
        encounterId="enc-1"
        currentConfirmedConditions={[]}
        onConditionConfirmed={vi.fn()}
        profileStatus="error"
        profileError="诊所医学类型读取失败"
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("读取失败");
    expect(
      screen.getByRole("button", { name: /正式签署不可用/ }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: /急性上呼吸道感染/ }),
    ).not.toBeInTheDocument();
  });
});
