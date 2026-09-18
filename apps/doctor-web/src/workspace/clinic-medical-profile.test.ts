import { describe, expect, it } from "vitest";
import {
  acupunctureUiEnabled,
  diagnosisCatalogFor,
  formalDiagnosisSigningEnabled,
  SYNTHETIC_GBT_15657_SYSTEM,
  tcmSyntheticDiagnoses,
} from "./clinic-medical-profile";
import type { ClinicMedicalProfileView } from "../api/clinic-api";

const western: ClinicMedicalProfileView = {
  configured: true,
  medicineType: "WESTERN",
  rxModes: ["WESTERN_RX", "TCM_PATENT_RX"],
  knowledgeDomains: ["KB-DRUG-OFFICIAL"],
  safetyRulePacks: [
    { packId: "clinic.p0.core", signed: true, productionPinned: true },
  ],
  knowledgeProfileId: "clinic.p0.western-default.v1",
  diagnosisSystems: ["http://hl7.org/fhir/sid/icd-10"],
  unconfiguredBanner: null,
  version: 1,
  updatedAt: "2026-09-18T00:00:00.000Z",
  updatedBy: "platform-admin-1",
};

const tcm: ClinicMedicalProfileView = {
  ...western,
  medicineType: "TCM",
  rxModes: ["TCM_HERBAL_RX", "TCM_PATENT_RX"],
  diagnosisSystems: ["urn:cn:gb-t-15657:2021"],
  knowledgeProfileId: "clinic.p0.tcm-default.v1",
};

describe("clinic medical profile UI helpers", () => {
  it("hides acupuncture for western clinics and keeps it for unconfigured clinics", () => {
    expect(acupunctureUiEnabled(western)).toBe(false);
    expect(acupunctureUiEnabled(undefined)).toBe(true);
    expect(
      diagnosisCatalogFor(western).every((item) =>
        item.system.includes("icd-10"),
      ),
    ).toBe(true);
  });

  it("keeps synthetic TCM fixtures off the confirmable catalog", () => {
    expect(diagnosisCatalogFor(tcm)).toEqual([]);
    expect(formalDiagnosisSigningEnabled(tcm)).toBe(false);
    expect(
      tcmSyntheticDiagnoses.every(
        (item) =>
          item.system === SYNTHETIC_GBT_15657_SYSTEM && !item.confirmable,
      ),
    ).toBe(true);
  });
});
