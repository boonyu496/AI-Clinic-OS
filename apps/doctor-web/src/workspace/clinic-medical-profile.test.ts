import { describe, expect, it } from "vitest";
import {
  acupunctureUiEnabled,
  diagnosisCatalogFor,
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
});
