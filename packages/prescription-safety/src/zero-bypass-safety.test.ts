import { describe, expect, it } from "vitest";
import {
  assertNoSafetyBypassAttempt,
  detectBypassAttempt,
  evaluateCompositeSafety,
  FORBIDDEN_BYPASS_KEYS,
  SafetyBypassAttemptError,
} from "./zero-bypass-safety.js";

describe("Zero-Bypass Invariant and Composite Safety", () => {
  describe("detectBypassAttempt and assertNoSafetyBypassAttempt", () => {
    it("returns undefined for clean requests", () => {
      const cleanRequest = {
        patientId: "patient-1",
        encounterId: "encounter-1",
        patientContext: {
          ageYears: 30,
          pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
        },
        lines: [{ drugCode: "AMOXICILLIN", doseAmount: "500", doseUnit: "mg" }],
      };
      expect(detectBypassAttempt(cleanRequest)).toBeUndefined();
      expect(() => assertNoSafetyBypassAttempt(cleanRequest)).not.toThrow();
    });

    it.each(FORBIDDEN_BYPASS_KEYS)(
      "detects root-level forbidden bypass parameter: %s",
      (key) => {
        const payload = { [key]: true, patientId: "patient-1" };
        expect(detectBypassAttempt(payload)).toBe(key);
        expect(() => assertNoSafetyBypassAttempt(payload)).toThrowError(
          SafetyBypassAttemptError,
        );
      },
    );

    it("detects string 'true' and numeric 1 bypass values", () => {
      expect(detectBypassAttempt({ bypassSafety: "true" })).toBe(
        "bypassSafety",
      );
      expect(detectBypassAttempt({ emergencyOverride: 1 })).toBe(
        "emergencyOverride",
      );
      expect(detectBypassAttempt({ skipContraindication: "1" })).toBe(
        "skipContraindication",
      );
    });

    it("rejects bypass keys regardless of value or case", () => {
      expect(detectBypassAttempt({ bypassSafety: false })).toBe("bypassSafety");
      expect(detectBypassAttempt({ BYPASS_SAFETY: "off" })).toBe(
        "BYPASS_SAFETY",
      );
      expect(detectBypassAttempt({ "skip-safety-checks": 0 })).toBe(
        "skip-safety-checks",
      );
    });

    it("fails closed when a bypass is hidden beyond the former depth limit", () => {
      let payload: unknown = { bypassSafety: true };
      for (let index = 0; index < 12; index++) payload = { nested: payload };
      expect(detectBypassAttempt(payload)).toBe("bypassSafety");
    });

    it("detects deeply nested bypass parameters in patientContext or lines", () => {
      const nestedInContext = {
        patientContext: {
          ageYears: 25,
          overrideSafetyEngine: true,
        },
      };
      expect(detectBypassAttempt(nestedInContext)).toBe("overrideSafetyEngine");

      const nestedInLine = {
        lines: [
          {
            drugCode: "WARFARIN",
            skipSafetyChecks: true,
          },
        ],
      };
      expect(detectBypassAttempt(nestedInLine)).toBe("skipSafetyChecks");
    });
  });

  describe("evaluateCompositeSafety", () => {
    it("does not turn a blocked or empty sub-engine result into PASS", () => {
      const blocked = evaluateCompositeSafety({
        hasWesternItems: true,
        hasTcmItems: false,
        westernEvaluation: { overallOutcome: "BLOCKED", findings: [] },
      });
      expect(blocked.overallOutcome).toBe("BLOCKED");
      const empty = evaluateCompositeSafety({
        hasWesternItems: false,
        hasTcmItems: true,
        tcmEvaluation: { overallOutcome: "PASS", findings: [] },
      });
      expect(empty.overallOutcome).toBe("ABSTAINED");
    });
    it("hard-blocks with SECURITY finding when bypass parameter is present in request", () => {
      const result = evaluateCompositeSafety({
        requestPayload: { emergencyOverride: true },
        hasWesternItems: true,
        hasTcmItems: false,
        westernEvaluation: {
          overallOutcome: "PASS",
          findings: [
            {
              outcome: "PASS",
              code: "ALL_PASS",
              message: "西药检查全部通过",
            },
          ],
        },
      });

      expect(result.overallOutcome).toBe("BLOCKED");
      expect(result.zeroBypassVerified).toBe(false);
      expect(result.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            checkCategory: "SECURITY",
            outcome: "BLOCK",
            code: "SAFETY_BYPASS_ATTEMPT_REJECTED",
          }),
        ]),
      );
    });

    it("abstains when Western evaluation is omitted for Western prescription", () => {
      const result = evaluateCompositeSafety({
        hasWesternItems: true,
        hasTcmItems: false,
      });

      expect(result.overallOutcome).toBe("ABSTAINED");
      expect(result.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            checkCategory: "WESTERN",
            outcome: "ABSTAIN",
            code: "WESTERN_EVALUATION_OMITTED",
          }),
        ]),
      );
    });

    it("abstains when TCM evaluation is omitted for TCM prescription", () => {
      const result = evaluateCompositeSafety({
        hasWesternItems: false,
        hasTcmItems: true,
      });

      expect(result.overallOutcome).toBe("ABSTAINED");
      expect(result.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            checkCategory: "TCM",
            outcome: "ABSTAIN",
            code: "TCM_EVALUATION_OMITTED",
          }),
        ]),
      );
    });

    it("abstains when Cross-Formulary evaluation is omitted or unverified for mixed prescription", () => {
      const result = evaluateCompositeSafety({
        hasWesternItems: true,
        hasTcmItems: true,
        westernEvaluation: {
          overallOutcome: "PASS",
          findings: [{ outcome: "PASS", code: "PASS", message: "ok" }],
        },
        tcmEvaluation: {
          overallOutcome: "PASS",
          findings: [{ outcome: "PASS", code: "PASS", message: "ok" }],
        },
      });

      expect(result.overallOutcome).toBe("ABSTAINED");
      expect(result.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            checkCategory: "CROSS_CHECK",
            outcome: "ABSTAIN",
            code: "CROSS_CHECK_OMITTED",
          }),
        ]),
      );
    });

    it("abstains when a mixed prescription receives an ambiguous single-formulary result", () => {
      const result = evaluateCompositeSafety({
        requestPayload: { clean: true },
        hasWesternItems: true,
        hasTcmItems: true,
        westernEvaluation: {
          overallOutcome: "PASS",
          findings: [{ outcome: "PASS", code: "W_PASS", message: "ok" }],
        },
        tcmEvaluation: {
          overallOutcome: "PASS",
          findings: [{ outcome: "PASS", code: "T_PASS", message: "ok" }],
        },
        crossCheckDecision: { outcome: "SINGLE_FORMULARY" },
      });

      expect(result.overallOutcome).toBe("ABSTAINED");
      expect(result.zeroBypassVerified).toBe(true);
      expect(result.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            checkCategory: "CROSS_CHECK",
            code: "CROSS_CHECK_RESULT_INSUFFICIENT",
          }),
        ]),
      );
      expect(result.evaluatedCategories).toEqual([
        "WESTERN",
        "TCM",
        "CROSS_CHECK",
      ]);
    });
  });
});
