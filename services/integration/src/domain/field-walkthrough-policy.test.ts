import { describe, expect, it } from "vitest";
import {
  evaluateA11yCatalog,
  evaluateDoctorSignOff,
  evaluatePrintRetry,
  evaluateScanFollowUp,
  evaluateVendorBinding,
  evaluateWalkthroughClaim,
  fieldWalkthroughPin,
  requiredWalkthroughChecks,
  runSyntheticFieldWalkthroughDrill,
} from "./field-walkthrough-policy.js";

describe("field walkthrough pin", () => {
  it("stays device-agnostic and withholds doctor sign-off", () => {
    expect(fieldWalkthroughPin).toMatchObject({
      d06bStatus: "DEVICE_AGNOSTIC",
      printPath: "OS_OR_BROWSER",
      scanPath: "HID_KEYBOARD",
      vendorSdk: "FORBIDDEN",
      doctorSignOff: "WITHHELD",
      fontPx: [16, 19, 22],
    });
    expect(requiredWalkthroughChecks).toEqual(
      expect.arrayContaining([
        "RX_PRINT",
        "SCAN_NO_AUTO_DISPENSE",
        "PAPER_OUTAGE",
        "FONT_22",
        "DOCTOR_SIGN_OFF",
      ]),
    );
  });
});

describe("device, scan, print, and field claims", () => {
  it("rejects model binding, vendor SDK, auto-dispense and auto-charge", () => {
    expect(evaluateVendorBinding({})).toEqual({ outcome: "DEVICE_AGNOSTIC" });
    expect(evaluateVendorBinding({ model: "LabelPrinter-X" })).toEqual({
      outcome: "REJECTED",
      reason: "MODEL_BINDING_FORBIDDEN",
    });
    expect(evaluateVendorBinding({ sdk: "vendor-print-sdk" })).toEqual({
      outcome: "REJECTED",
      reason: "VENDOR_SDK_FORBIDDEN",
    });
    expect(evaluateScanFollowUp("LOOKUP_ONLY")).toEqual({
      outcome: "LOOKUP_ONLY",
    });
    expect(evaluateScanFollowUp("AUTO_DISPENSE")).toEqual({
      outcome: "REJECTED",
      reason: "AUTO_DISPENSE_FORBIDDEN",
    });
    expect(evaluateScanFollowUp("AUTO_CHARGE")).toEqual({
      outcome: "REJECTED",
      reason: "AUTO_CHARGE_FORBIDDEN",
    });
    expect(evaluatePrintRetry({ mutatesSource: false })).toEqual({
      outcome: "RETRY_SAFE",
    });
    expect(evaluatePrintRetry({ mutatesSource: true })).toEqual({
      outcome: "REJECTED",
      reason: "PRINT_MUST_NOT_MUTATE_SOURCE",
    });
  });

  it("catalogues a11y sizes and withholds field completion and doctor sign-off", () => {
    expect(
      evaluateA11yCatalog({ fontPx: 22, zoomPercent: 200, viewportPx: 320 }),
    ).toEqual({ outcome: "A11Y_CATALOGUED" });
    expect(
      evaluateA11yCatalog({ fontPx: 18, zoomPercent: 200, viewportPx: 320 }),
    ).toEqual({ outcome: "REJECTED", reason: "A11Y_CHECK_INCOMPLETE" });
    expect(evaluateWalkthroughClaim("SYNTHETIC_CATALOG")).toEqual({
      outcome: "ALLOWED_SYNTHETIC_ONLY",
    });
    expect(evaluateWalkthroughClaim("FIELD_COMPLETE")).toEqual({
      outcome: "REJECTED",
      reason: "FIELD_WALKTHROUGH_WITHHELD",
    });
    expect(evaluateWalkthroughClaim("PRINTER_E2E")).toEqual({
      outcome: "REJECTED",
      reason: "PRINTER_E2E_FORBIDDEN",
    });
    expect(evaluateDoctorSignOff({ signed: false })).toEqual({
      outcome: "REJECTED",
      reason: "DOCTOR_SIGN_OFF_WITHHELD",
    });
  });
});

describe("runSyntheticFieldWalkthroughDrill", () => {
  it("lists required checks and does not claim field E2E", () => {
    const drill = runSyntheticFieldWalkthroughDrill();
    expect(drill.ok).toBe(true);
    expect(drill.checks).toEqual([...requiredWalkthroughChecks]);
    expect(drill.doctorSignOff).toBe("WITHHELD");
    expect(drill.notClaimed).toEqual(
      expect.arrayContaining(["PRODUCTION-READY", "E2E-VERIFIED"]),
    );
  });
});
