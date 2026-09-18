import { afterEach, describe, expect, it } from "vitest";
import {
  beginEncounterDraftWrite,
  blockedDraftWriteReason,
  confirmEncounterDraftWriteOutcome,
  encounterDraftWriteCopy,
  getEncounterDraftWriteGate,
  isDefiniteDraftWriteRejection,
  isUnknownDraftWriteFailure,
  l4ApplyOperationKey,
  markEncounterDraftWriteUnverifiable,
  readMedicationCandidateApplyReceipt,
  resetEncounterDraftWriteGateForTests,
  restoreEncounterDraftWriteGateFromStorageForTests,
} from "./encounter-draft-write-gate";
import { ClinicApiError } from "./clinic-api";

afterEach(() => {
  resetEncounterDraftWriteGateForTests();
});

describe("encounter draft write gate", () => {
  it("keeps a stable apply key and does not treat GET-shaped data as an outcome", () => {
    const key = l4ApplyOperationKey("encounter-7", "l4-ok", "nonce-1");
    expect(key).toBe("l4-apply:encounter-7:l4-ok:nonce-1");
    expect(l4ApplyOperationKey("encounter-7", "l4-ok", "nonce-1")).toBe(key);
    beginEncounterDraftWrite({
      encounterId: "encounter-7",
      operationKey: key,
      kind: "l4-apply",
    });
    expect(getEncounterDraftWriteGate("encounter-7")?.phase).toBe("in-flight");
    markEncounterDraftWriteUnverifiable({
      encounterId: "encounter-7",
      operationKey: key,
      kind: "l4-apply",
    });
    expect(blockedDraftWriteReason("encounter-7")).toContain(key);
    expect(blockedDraftWriteReason("encounter-7")).toContain(
      encounterDraftWriteCopy.serverReceiptMissing,
    );
    expect(blockedDraftWriteReason("encounter-8")).toBeUndefined();
    confirmEncounterDraftWriteOutcome("encounter-7", "other-key");
    expect(getEncounterDraftWriteGate("encounter-7")?.operationKey).toBe(key);
    confirmEncounterDraftWriteOutcome("encounter-7", key);
    expect(getEncounterDraftWriteGate("encounter-7")).toBeNull();
  });

  it("promotes an in-flight gate to unverifiable after reload", () => {
    const key = l4ApplyOperationKey("encounter-7", "l4-ok", "nonce-2");
    beginEncounterDraftWrite({
      encounterId: "encounter-7",
      operationKey: key,
      kind: "l4-apply",
    });
    const raw = sessionStorage.getItem("clinic.encounter-draft-write-gate.v1");
    expect(raw).toContain("in-flight");
    restoreEncounterDraftWriteGateFromStorageForTests();
    expect(getEncounterDraftWriteGate("encounter-7")).toEqual({
      encounterId: "encounter-7",
      operationKey: key,
      kind: "l4-apply",
      phase: "unverifiable",
    });
  });

  it("does not overwrite an occupied encounter gate", () => {
    expect(
      beginEncounterDraftWrite({
        encounterId: "encounter-7",
        operationKey: "l4-apply:encounter-7:l4-ok:nonce-1",
        kind: "l4-apply",
      }),
    ).toBe(true);
    expect(
      beginEncounterDraftWrite({
        encounterId: "encounter-7",
        operationKey: "rx-draft-other",
        kind: "rx-draft",
      }),
    ).toBe(false);
    expect(getEncounterDraftWriteGate("encounter-7")?.operationKey).toBe(
      "l4-apply:encounter-7:l4-ok:nonce-1",
    );
  });

  it("classifies only allowlisted pre-write 4xx codes as definite", () => {
    expect(isUnknownDraftWriteFailure(new TypeError("Failed to fetch"))).toBe(
      true,
    );
    expect(
      isDefiniteDraftWriteRejection(
        new ClinicApiError("MEDICATION_CANDIDATE_BLOCKED", "阻断", 409),
      ),
    ).toBe(true);
    expect(
      isDefiniteDraftWriteRejection(
        new ClinicApiError(
          "MEDICATION_CANDIDATE_CATALOG_UNBOUND",
          "未绑定",
          409,
        ),
      ),
    ).toBe(true);
    expect(
      isDefiniteDraftWriteRejection(
        new ClinicApiError(
          "MEDICATION_CANDIDATE_ACCESS_FORBIDDEN",
          "越权",
          403,
        ),
      ),
    ).toBe(true);
    expect(
      isDefiniteDraftWriteRejection(
        new ClinicApiError("VALIDATION_ERROR", "至少一行", 400),
      ),
    ).toBe(true);
    expect(
      isDefiniteDraftWriteRejection(
        new ClinicApiError("REQUEST_FAILED", "upstream", 503),
      ),
    ).toBe(false);
    expect(
      isUnknownDraftWriteFailure(
        new ClinicApiError("REQUEST_FAILED", "upstream", 503),
      ),
    ).toBe(true);
    expect(
      isDefiniteDraftWriteRejection(
        new ClinicApiError("PRESCRIPTION_VERSION_CONFLICT", "版本冲突", 409),
      ),
    ).toBe(false);
    expect(
      isDefiniteDraftWriteRejection(
        new ClinicApiError("MEDICATION_CANDIDATE_BLOCKED", "阻断", 503),
      ),
    ).toBe(false);
    expect(
      isDefiniteDraftWriteRejection(
        new ClinicApiError("MEDICATION_CANDIDATE_BLOCKED", "阻断"),
      ),
    ).toBe(false);
    expect(
      isDefiniteDraftWriteRejection(new TypeError("Failed to fetch")),
    ).toBe(false);
  });

  it("rejects apply receipts that are missing, signed, or contradictory", () => {
    expect(readMedicationCandidateApplyReceipt({ data: null }).ok).toBe(false);
    expect(
      readMedicationCandidateApplyReceipt({
        data: { signed: true, draftOnly: true, formalState: "blocked" },
      }).ok,
    ).toBe(false);
    expect(
      readMedicationCandidateApplyReceipt({
        data: {
          signed: false,
          draftOnly: true,
          formalState: "passed",
          prescription: { id: "rx-1", encounterId: "encounter-7", version: 1 },
        },
      }).ok,
    ).toBe(false);
    expect(
      readMedicationCandidateApplyReceipt({
        data: {
          signed: false,
          draftOnly: true,
          formalState: "blocked",
        },
      }).ok,
    ).toBe(false);
    expect(
      readMedicationCandidateApplyReceipt({
        data: {
          signed: false,
          draftOnly: true,
          formalState: "blocked",
          prescription: {
            id: "rx-1",
            encounterId: "encounter-7",
            version: 1,
          },
        },
      }),
    ).toEqual({
      ok: true,
      value: {
        signed: false,
        draftOnly: true,
        formalState: "blocked",
        prescription: {
          id: "rx-1",
          encounterId: "encounter-7",
          version: 1,
        },
      },
    });
  });
});
