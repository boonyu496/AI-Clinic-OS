import { describe, expect, it } from "vitest";
import { SyntheticLicensedDrugLeafletProvider } from "../adapters/knowledge/synthetic-licensed-drug-leaflet-provider.js";
import {
  dispenseLeafletCopy,
  leafletIsNotPatientRecord,
} from "./dispense-leaflet.js";

describe("licensed drug leaflet view", () => {
  it("returns a synthetic licensed summary that is not a patient record", async () => {
    const provider = new SyntheticLicensedDrugLeafletProvider(
      () => new Date("2026-09-08T00:00:00.000Z"),
    );
    const view = await provider.readLeaflet({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      drugCode: "SYNTH-DRUG-A",
    });
    expect(view.available).toBe(true);
    if (view.available) {
      expect(view.licenseKind).toBe("SYNTHETIC_TEST_ONLY");
      expect(view.isPatientRecord).toBe(false);
      expect(view.sourceDocumentId).toBe("synth-leaflet-amox-v1");
      expect(view.publisher).toBe(
        "AI Clinic OS first-party synthetic leaflet pack",
      );
      expect(view.archiveReference).toBe("synth-leaflet-amox-v1");
      expect(view.reviewer).toBe("synthetic-reviewer");
    }
    expect(leafletIsNotPatientRecord(view)).toBe(true);
  });

  it("abstains instead of inventing an unlicensed insert", async () => {
    const provider = new SyntheticLicensedDrugLeafletProvider();
    const view = await provider.readLeaflet({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      drugCode: "UNKNOWN-DRUG",
    });
    expect(view).toMatchObject({
      available: false,
      code: "LEAFLET_NOT_LICENSED",
      message: dispenseLeafletCopy.leafletUnavailable,
      isPatientRecord: false,
    });
  });
});
