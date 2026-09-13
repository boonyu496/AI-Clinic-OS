/**
 * T-09 software-slice pin: remaining live-boundary fault injections.
 * ACI-0187 already covers the synthetic matrix. Live PostgreSQL/Medplum/
 * ERPNext injection remains withheld. Do not add a second durable outbox.
 */
export const liveReliabilityPin = {
  catalogId: "clinic.p0.live-reliability",
  catalogVersion: "1",
  syntheticMatrix: "ACI-0187",
  durableOutbox: "EXISTING_CLINICAL_WRITE_INTENT",
  livePostgres: "WITHHELD",
  liveMedplum: "WITHHELD",
  liveErpnext: "WITHHELD",
} as const;

export const requiredLiveInjections = [
  "NOTE_TIMEOUT_AFTER_SUCCESS",
  "CONDITION_DUPLICATE",
  "ENCOUNTER_OUT_OF_ORDER",
  "SIGN_AUDIT_FAILURE",
  "DISPENSE_CONCURRENCY",
  "STOCK_NETWORK_PARTITION",
  "BILLING_TIMEOUT_AFTER_SUCCESS",
] as const;

export type LiveInjectionId = (typeof requiredLiveInjections)[number];

export function evaluateLiveBoundary(
  target: "SYNTHETIC_MATRIX" | "POSTGRES" | "MEDPLUM" | "ERPNEXT",
):
  | { outcome: "SYNTHETIC_MATRIX_RECORDED"; workItem: "ACI-0187" }
  | { outcome: "REJECTED"; reason: "UNAVAILABLE_LIVE_INJECTION" } {
  if (target === "SYNTHETIC_MATRIX") {
    return { outcome: "SYNTHETIC_MATRIX_RECORDED", workItem: "ACI-0187" };
  }
  return { outcome: "REJECTED", reason: "UNAVAILABLE_LIVE_INJECTION" };
}

export function evaluateIdempotentReplay(input: {
  firstKey: string;
  secondKey: string;
  samePayload: boolean;
}):
  | { outcome: "REPLAY_SAFE" }
  | {
      outcome: "REJECTED";
      reason: "IDEMPOTENCY_CONFLICT" | "EMPTY_IDEMPOTENCY_KEY";
    } {
  if (!input.firstKey || !input.secondKey) {
    return { outcome: "REJECTED", reason: "EMPTY_IDEMPOTENCY_KEY" };
  }
  if (input.firstKey === input.secondKey && !input.samePayload) {
    return { outcome: "REJECTED", reason: "IDEMPOTENCY_CONFLICT" };
  }
  return { outcome: "REPLAY_SAFE" };
}

export function evaluateManualHandle(input: {
  autoRepair: boolean;
}):
  | { outcome: "MANUAL_HANDLE_REQUIRED" }
  | { outcome: "REJECTED"; reason: "AUTO_REPAIR_FORBIDDEN" } {
  if (input.autoRepair) {
    return { outcome: "REJECTED", reason: "AUTO_REPAIR_FORBIDDEN" };
  }
  return { outcome: "MANUAL_HANDLE_REQUIRED" };
}

export function evaluateT09Claim(
  claim: "SYNTHETIC_TESTED" | "LIVE_VERIFIED" | "T09_COMPLETE",
):
  | { outcome: "SYNTHETIC_TESTED"; productionReady: false }
  | {
      outcome: "REJECTED";
      reason: "LIVE_INJECTION_WITHHELD" | "T09_COMPLETE_WITHHELD";
    } {
  if (claim === "SYNTHETIC_TESTED") {
    return { outcome: "SYNTHETIC_TESTED", productionReady: false };
  }
  if (claim === "T09_COMPLETE") {
    return { outcome: "REJECTED", reason: "T09_COMPLETE_WITHHELD" };
  }
  return { outcome: "REJECTED", reason: "LIVE_INJECTION_WITHHELD" };
}

export function runSyntheticLiveInjectionCatalogDrill(): {
  ok: true;
  classification: "SYNTHETIC_TEST_ONLY";
  evidenceGrade: "TESTED";
  injections: readonly LiveInjectionId[];
  liveBoundary: "WITHHELD";
  notClaimed: readonly string[];
} {
  const synthetic = evaluateLiveBoundary("SYNTHETIC_MATRIX");
  if (synthetic.outcome !== "SYNTHETIC_MATRIX_RECORDED") {
    throw new Error(
      "ACI-0187 synthetic matrix must remain the recorded baseline",
    );
  }
  for (const target of ["POSTGRES", "MEDPLUM", "ERPNEXT"] as const) {
    const live = evaluateLiveBoundary(target);
    if (
      live.outcome !== "REJECTED" ||
      live.reason !== "UNAVAILABLE_LIVE_INJECTION"
    ) {
      throw new Error(`${target} live injection must stay withheld`);
    }
  }
  const complete = evaluateT09Claim("T09_COMPLETE");
  if (
    complete.outcome !== "REJECTED" ||
    complete.reason !== "T09_COMPLETE_WITHHELD"
  ) {
    throw new Error("T-09 complete must stay withheld");
  }
  return {
    ok: true,
    classification: "SYNTHETIC_TEST_ONLY",
    evidenceGrade: "TESTED",
    injections: requiredLiveInjections,
    liveBoundary: "WITHHELD",
    notClaimed: ["PRODUCTION-READY", "INTEGRATION-VERIFIED", "E2E-VERIFIED"],
  };
}
