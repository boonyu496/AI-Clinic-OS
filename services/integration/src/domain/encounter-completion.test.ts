import { describe, expect, it } from "vitest";
import {
  evaluateEncounterCompletionReadiness,
  type EncounterCompletionReadinessInput,
} from "./encounter-completion.js";

function readyInput(
  overrides: Partial<EncounterCompletionReadinessInput> = {},
): EncounterCompletionReadinessInput {
  return {
    identityConfirmed: true,
    noteFormalState: "confirmed",
    currentEncounterDiagnosisConfirmed: true,
    prescriptionStatus: "SIGNED",
    billingStatus: "PAID",
    dispenseVerificationPresent: true,
    stockLedger: {
      aggregateStatus: "POSTED",
      cancelledRemainder: false,
      hasPendingReconciliation: false,
      stockMutated: true,
      lines: [],
    },
    ...overrides,
  };
}

describe("Encounter completion readiness", () => {
  it("allows an explicitly resolved signed-prescription visit", () => {
    expect(evaluateEncounterCompletionReadiness(readyInput())).toEqual({
      allowed: true,
      blockers: [],
    });
  });

  it("allows an explicitly declined prescription without dispensing", () => {
    expect(
      evaluateEncounterCompletionReadiness(
        readyInput({
          prescriptionStatus: "DECLINED",
          dispenseVerificationPresent: false,
          stockLedger: undefined,
          billingStatus: "PAYMENT_DUE",
        }),
      ),
    ).toEqual({ allowed: true, blockers: [] });
  });

  it("allows partial supply only after the remainder is explicitly cancelled", () => {
    expect(
      evaluateEncounterCompletionReadiness(
        readyInput({
          stockLedger: {
            aggregateStatus: "PARTIALLY_DISPENSED",
            cancelledRemainder: true,
            hasPendingReconciliation: false,
            stockMutated: true,
            lines: [],
          },
        }),
      ).allowed,
    ).toBe(true);
  });

  it("fails closed for every unresolved formal prerequisite", () => {
    const result = evaluateEncounterCompletionReadiness(
      readyInput({
        identityConfirmed: false,
        noteFormalState: "blocked",
        currentEncounterDiagnosisConfirmed: false,
        prescriptionStatus: "DRAFT",
        billingStatus: "DRAFT",
        dispenseVerificationPresent: false,
        stockLedger: undefined,
      }),
    );
    expect(result.allowed).toBe(false);
    if (result.allowed) throw new Error("expected blockers");
    expect(result.blockers.map((item) => item.code)).toEqual([
      "PATIENT_CONFIRMATION_REQUIRED",
      "FORMAL_NOTE_REQUIRED",
      "CONFIRMED_DIAGNOSIS_REQUIRED",
      "PRESCRIPTION_DECISION_REQUIRED",
      "BILLING_RESOLUTION_REQUIRED",
      "DISPENSE_RESOLUTION_REQUIRED",
    ]);
  });

  it("blocks any pending inventory reconciliation", () => {
    const result = evaluateEncounterCompletionReadiness(
      readyInput({
        stockLedger: {
          aggregateStatus: "PENDING_RECONCILIATION",
          cancelledRemainder: true,
          hasPendingReconciliation: true,
          stockMutated: true,
          lines: [],
        },
      }),
    );
    expect(result.allowed).toBe(false);
    if (result.allowed) throw new Error("expected blockers");
    expect(result.blockers).toContainEqual(
      expect.objectContaining({ code: "DISPENSE_RESOLUTION_REQUIRED" }),
    );
  });
});
