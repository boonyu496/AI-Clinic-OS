import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClinicApiError } from "../api/clinic-api";
import {
  beginDispenseVerificationWrite,
  clearDispenseVerificationWriteGate,
  isDefiniteDispenseRejection,
  markDispenseVerificationUnverifiable,
  readDispenseVerificationWriteGate,
} from "./DispenseVerificationWriteGate";

const encounterId = "encounter-7";
const operationKey = "rx-dispense:11111111-1111-4111-8111-111111111111";

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("dispense verification write gate", () => {
  it("retains the original key across reads and refuses a new key until confirmed", () => {
    expect(beginDispenseVerificationWrite(encounterId, operationKey)).toBe(
      true,
    );
    expect(readDispenseVerificationWriteGate(encounterId)).toEqual({
      encounterId,
      operationKey,
      phase: "in-flight",
    });
    expect(
      beginDispenseVerificationWrite(
        encounterId,
        "rx-dispense:22222222-2222-4222-8222-222222222222",
      ),
    ).toBe(false);
    markDispenseVerificationUnverifiable(encounterId, operationKey);
    expect(readDispenseVerificationWriteGate(encounterId)).toMatchObject({
      phase: "unverifiable",
      operationKey,
    });
    clearDispenseVerificationWriteGate(encounterId, "wrong-operation");
    expect(readDispenseVerificationWriteGate(encounterId)).not.toBeNull();
    clearDispenseVerificationWriteGate(encounterId, operationKey);
    expect(readDispenseVerificationWriteGate(encounterId)).toBeNull();
  });

  it("fails closed when recovery storage is corrupt or unavailable", () => {
    sessionStorage.setItem(
      `clinic.dispense-verification-write-gate.v1:${encounterId}`,
      "invalid-json",
    );
    expect(readDispenseVerificationWriteGate(encounterId)).toBe("UNAVAILABLE");
    expect(beginDispenseVerificationWrite(encounterId, operationKey)).toBe(
      false,
    );
    sessionStorage.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("storage denied");
      },
    });
    expect(beginDispenseVerificationWrite(encounterId, operationKey)).toBe(
      false,
    );
  });

  it("keeps network and ambiguous server failures locked", () => {
    expect(isDefiniteDispenseRejection(new Error("network lost"))).toBe(false);
    expect(
      isDefiniteDispenseRejection(
        new ClinicApiError(
          "DISPENSE_VERIFICATION_OUTCOME_UNKNOWN",
          "unknown",
          503,
        ),
      ),
    ).toBe(false);
    expect(
      isDefiniteDispenseRejection(
        new ClinicApiError("DISPENSE_AUDIT_FAILED", "rolled back", 503),
      ),
    ).toBe(true);
    expect(
      isDefiniteDispenseRejection(
        new ClinicApiError("BARCODE_SCAN_REQUIRED", "rejected", 409),
      ),
    ).toBe(true);
    expect(
      isDefiniteDispenseRejection(
        new ClinicApiError("IDEMPOTENCY_KEY_REUSE", "other actor", 409),
      ),
    ).toBe(false);
  });
});
