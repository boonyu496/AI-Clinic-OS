import { describe, expect, it } from "vitest";
import {
  evaluateIdempotentReplay,
  evaluateLiveBoundary,
  evaluateManualHandle,
  evaluateT09Claim,
  liveReliabilityPin,
  requiredLiveInjections,
  runSyntheticLiveInjectionCatalogDrill,
} from "./live-reliability-injection-policy.js";

describe("live reliability pin", () => {
  it("records ACI-0187 synthetic matrix and withholds live platforms", () => {
    expect(liveReliabilityPin).toMatchObject({
      syntheticMatrix: "ACI-0187",
      durableOutbox: "EXISTING_CLINICAL_WRITE_INTENT",
      livePostgres: "WITHHELD",
      liveMedplum: "WITHHELD",
      liveErpnext: "WITHHELD",
    });
    expect(requiredLiveInjections).toHaveLength(7);
  });
});

describe("live boundary and replay", () => {
  it("allows the synthetic matrix and rejects live PG/Medplum/ERPNext", () => {
    expect(evaluateLiveBoundary("SYNTHETIC_MATRIX")).toEqual({
      outcome: "SYNTHETIC_MATRIX_RECORDED",
      workItem: "ACI-0187",
    });
    expect(evaluateLiveBoundary("POSTGRES")).toEqual({
      outcome: "REJECTED",
      reason: "UNAVAILABLE_LIVE_INJECTION",
    });
    expect(evaluateLiveBoundary("MEDPLUM")).toEqual({
      outcome: "REJECTED",
      reason: "UNAVAILABLE_LIVE_INJECTION",
    });
    expect(evaluateLiveBoundary("ERPNEXT")).toEqual({
      outcome: "REJECTED",
      reason: "UNAVAILABLE_LIVE_INJECTION",
    });
  });

  it("keeps same-key different payload fail-closed and forbids auto-repair", () => {
    expect(
      evaluateIdempotentReplay({
        firstKey: "k1",
        secondKey: "k1",
        samePayload: true,
      }),
    ).toEqual({ outcome: "REPLAY_SAFE" });
    expect(
      evaluateIdempotentReplay({
        firstKey: "k1",
        secondKey: "k1",
        samePayload: false,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "IDEMPOTENCY_CONFLICT" });
    expect(evaluateManualHandle({ autoRepair: true })).toEqual({
      outcome: "REJECTED",
      reason: "AUTO_REPAIR_FORBIDDEN",
    });
    expect(evaluateT09Claim("SYNTHETIC_TESTED")).toEqual({
      outcome: "SYNTHETIC_TESTED",
      productionReady: false,
    });
    expect(evaluateT09Claim("LIVE_VERIFIED")).toEqual({
      outcome: "REJECTED",
      reason: "LIVE_INJECTION_WITHHELD",
    });
    expect(evaluateT09Claim("T09_COMPLETE")).toEqual({
      outcome: "REJECTED",
      reason: "T09_COMPLETE_WITHHELD",
    });
  });
});

describe("runSyntheticLiveInjectionCatalogDrill", () => {
  it("lists remaining live injections without claiming them run", () => {
    const drill = runSyntheticLiveInjectionCatalogDrill();
    expect(drill.ok).toBe(true);
    expect(drill.injections).toEqual([...requiredLiveInjections]);
    expect(drill.liveBoundary).toBe("WITHHELD");
    expect(drill.notClaimed).toEqual(
      expect.arrayContaining(["PRODUCTION-READY", "INTEGRATION-VERIFIED"]),
    );
  });
});
