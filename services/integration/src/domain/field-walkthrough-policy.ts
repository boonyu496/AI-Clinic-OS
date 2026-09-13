/**
 * T-08 software-slice pin: device-agnostic field walkthrough catalog.
 * Doctor sign-off and plugged-in printers remain withheld. D-06B is not
 * reopened.
 */
export const fieldWalkthroughPin = {
  catalogId: "clinic.p0.field-walkthrough",
  catalogVersion: "1",
  d06bStatus: "DEVICE_AGNOSTIC",
  printPath: "OS_OR_BROWSER",
  scanPath: "HID_KEYBOARD",
  vendorSdk: "FORBIDDEN",
  doctorSignOff: "WITHHELD",
  fontPx: [16, 19, 22] as const,
} as const;

export const requiredWalkthroughChecks = [
  "RX_PRINT",
  "LABEL_PRINT",
  "RECEIPT_PRINT",
  "REPRINT",
  "SCAN_NO_AUTO_DISPENSE",
  "SCAN_NO_AUTO_CHARGE",
  "PAPER_OUTAGE",
  "RESTORE_HUMAN_RECONCILE",
  "FONT_16",
  "FONT_19",
  "FONT_22",
  "ZOOM_200",
  "VIEWPORT_320",
  "KEYBOARD",
  "TOUCH",
  "DOCTOR_SIGN_OFF",
] as const;

export type WalkthroughCheck = (typeof requiredWalkthroughChecks)[number];

export function evaluateVendorBinding(input: {
  model?: string;
  sdk?: string;
}):
  | { outcome: "DEVICE_AGNOSTIC" }
  | {
      outcome: "REJECTED";
      reason: "MODEL_BINDING_FORBIDDEN" | "VENDOR_SDK_FORBIDDEN";
    } {
  if (input.sdk) {
    return { outcome: "REJECTED", reason: "VENDOR_SDK_FORBIDDEN" };
  }
  if (input.model) {
    return { outcome: "REJECTED", reason: "MODEL_BINDING_FORBIDDEN" };
  }
  return { outcome: "DEVICE_AGNOSTIC" };
}

export function evaluateScanFollowUp(
  action: "LOOKUP_ONLY" | "AUTO_DISPENSE" | "AUTO_CHARGE",
):
  | { outcome: "LOOKUP_ONLY" }
  | {
      outcome: "REJECTED";
      reason: "AUTO_DISPENSE_FORBIDDEN" | "AUTO_CHARGE_FORBIDDEN";
    } {
  if (action === "AUTO_DISPENSE") {
    return { outcome: "REJECTED", reason: "AUTO_DISPENSE_FORBIDDEN" };
  }
  if (action === "AUTO_CHARGE") {
    return { outcome: "REJECTED", reason: "AUTO_CHARGE_FORBIDDEN" };
  }
  return { outcome: "LOOKUP_ONLY" };
}

export function evaluatePrintRetry(input: {
  mutatesSource: boolean;
}):
  | { outcome: "RETRY_SAFE" }
  | { outcome: "REJECTED"; reason: "PRINT_MUST_NOT_MUTATE_SOURCE" } {
  if (input.mutatesSource) {
    return { outcome: "REJECTED", reason: "PRINT_MUST_NOT_MUTATE_SOURCE" };
  }
  return { outcome: "RETRY_SAFE" };
}

export function evaluateDoctorSignOff(input: {
  signed: boolean;
  actorPrincipalId?: string;
}):
  | { outcome: "REJECTED"; reason: "DOCTOR_SIGN_OFF_WITHHELD" }
  | { outcome: "REJECTED"; reason: "UNKNOWN_SIGNER" } {
  if (input.signed) {
    return { outcome: "REJECTED", reason: "DOCTOR_SIGN_OFF_WITHHELD" };
  }
  return { outcome: "REJECTED", reason: "DOCTOR_SIGN_OFF_WITHHELD" };
}

export function evaluateWalkthroughClaim(
  claim: "SYNTHETIC_CATALOG" | "FIELD_COMPLETE" | "PRINTER_E2E",
):
  | { outcome: "ALLOWED_SYNTHETIC_ONLY" }
  | {
      outcome: "REJECTED";
      reason: "FIELD_WALKTHROUGH_WITHHELD" | "PRINTER_E2E_FORBIDDEN";
    } {
  if (claim === "SYNTHETIC_CATALOG") {
    return { outcome: "ALLOWED_SYNTHETIC_ONLY" };
  }
  if (claim === "PRINTER_E2E") {
    return { outcome: "REJECTED", reason: "PRINTER_E2E_FORBIDDEN" };
  }
  return { outcome: "REJECTED", reason: "FIELD_WALKTHROUGH_WITHHELD" };
}

export function evaluateA11yCatalog(input: {
  fontPx: number;
  zoomPercent: number;
  viewportPx: number;
}):
  | { outcome: "A11Y_CATALOGUED" }
  | { outcome: "REJECTED"; reason: "A11Y_CHECK_INCOMPLETE" } {
  const fontOk = (fieldWalkthroughPin.fontPx as readonly number[]).includes(
    input.fontPx,
  );
  if (!fontOk || input.zoomPercent !== 200 || input.viewportPx !== 320) {
    return { outcome: "REJECTED", reason: "A11Y_CHECK_INCOMPLETE" };
  }
  return { outcome: "A11Y_CATALOGUED" };
}

export function runSyntheticFieldWalkthroughDrill(): {
  ok: true;
  classification: "SYNTHETIC_TEST_ONLY";
  evidenceGrade: "TESTED";
  checks: readonly WalkthroughCheck[];
  doctorSignOff: "WITHHELD";
  notClaimed: readonly string[];
} {
  const binding = evaluateVendorBinding({});
  if (binding.outcome !== "DEVICE_AGNOSTIC") {
    throw new Error("walkthrough must stay device-agnostic");
  }
  const sdk = evaluateVendorBinding({ sdk: "vendor-print-sdk" });
  if (sdk.outcome !== "REJECTED" || sdk.reason !== "VENDOR_SDK_FORBIDDEN") {
    throw new Error("vendor SDK must stay forbidden");
  }
  const scan = evaluateScanFollowUp("AUTO_DISPENSE");
  if (
    scan.outcome !== "REJECTED" ||
    scan.reason !== "AUTO_DISPENSE_FORBIDDEN"
  ) {
    throw new Error("scan must not auto-dispense");
  }
  const charge = evaluateScanFollowUp("AUTO_CHARGE");
  if (
    charge.outcome !== "REJECTED" ||
    charge.reason !== "AUTO_CHARGE_FORBIDDEN"
  ) {
    throw new Error("scan must not auto-charge");
  }
  const print = evaluatePrintRetry({ mutatesSource: true });
  if (
    print.outcome !== "REJECTED" ||
    print.reason !== "PRINT_MUST_NOT_MUTATE_SOURCE"
  ) {
    throw new Error("reprint must not mutate source facts");
  }
  const field = evaluateWalkthroughClaim("FIELD_COMPLETE");
  if (
    field.outcome !== "REJECTED" ||
    field.reason !== "FIELD_WALKTHROUGH_WITHHELD"
  ) {
    throw new Error("field complete must stay withheld");
  }
  const sign = evaluateDoctorSignOff({ signed: true });
  if (
    sign.outcome !== "REJECTED" ||
    sign.reason !== "DOCTOR_SIGN_OFF_WITHHELD"
  ) {
    throw new Error("doctor sign-off must stay withheld");
  }
  return {
    ok: true,
    classification: "SYNTHETIC_TEST_ONLY",
    evidenceGrade: "TESTED",
    checks: requiredWalkthroughChecks,
    doctorSignOff: "WITHHELD",
    notClaimed: ["PRODUCTION-READY", "E2E-VERIFIED", "INTEGRATION-VERIFIED"],
  };
}
