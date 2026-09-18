import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
        medicalProfile={{
          configured: false,
          medicineType: null,
          rxModes: [],
          knowledgeDomains: [],
          safetyRulePacks: [],
          knowledgeProfileId: null,
          diagnosisSystems: ["http://hl7.org/fhir/sid/icd-10"],
          unconfiguredBanner: "医学类型未配置。当前接诊仍按既有 ICD-10 诊断路径。",
          version: 0,
          updatedAt: null,
          updatedBy: null,
        }}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("医学类型未配置");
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

  it("switches a TCM clinic onto the synthetic GB/T fixture system", async () => {
    window.confirm = vi.fn(() => true);
    confirmEncounterCondition.mockResolvedValue({});
    render(
      <EncounterDiagnosisPanel
        encounterId="enc-1"
        currentConfirmedConditions={[]}
        onConditionConfirmed={vi.fn()}
        medicalProfile={{
          configured: true,
          medicineType: "TCM",
          rxModes: ["TCM_HERBAL_RX", "TCM_PATENT_RX", "ACUPUNCTURE", "MOXIBUSTION"],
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
      screen.getByRole("heading", { name: /中医病证合成夹具/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /感冒病/ }));
    await waitFor(() =>
      expect(confirmEncounterCondition).toHaveBeenCalledWith(
        "enc-1",
        expect.objectContaining({
          code: [
            expect.objectContaining({
              system: "urn:cn:gb-t-15657:2021",
              code: "SYN-TCM-COLD",
            }),
          ],
        }),
      ),
    );
  });
});
