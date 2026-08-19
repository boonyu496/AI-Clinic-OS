import { describe, expect, it } from "vitest";
import { evaluatePrescriptionSafety } from "./prescription-safety.js";

const completeItem = {
  id: "item-1",
  medicationName: "合成药品 A",
  dose: 1,
  doseUnit: "tablet" as const,
  frequency: "TWICE_DAILY" as const,
  quantity: 10,
};

describe("evaluatePrescriptionSafety", () => {
  it("returns deterministic structural blockers for missing medication, dose, unit, and frequency", () => {
    const result = evaluatePrescriptionSafety({
      items: [{ id: "item-1", dose: 1 }],
    });

    expect(result.blockingFindings.map((finding) => finding.code)).toEqual([
      "MISSING_DOSE_UNIT",
      "MISSING_FREQUENCY",
      "MISSING_MEDICATION",
    ]);
    expect(result.warnings.map((finding) => finding.code)).toEqual([
      "INCOMPLETE_CODING",
    ]);
    expect(
      result.findings.every(
        (finding) => finding.source === "DETERMINISTIC_STRUCTURE_RULE",
      ),
    ).toBe(true);
  });

  it("flags invalid dose and quantity without inventing clinical dose limits", () => {
    const result = evaluatePrescriptionSafety({
      items: [
        {
          ...completeItem,
          dose: 0,
          quantity: -1,
        },
      ],
    });

    expect(result.blockingFindings.map((finding) => finding.code)).toEqual([
      "INVALID_DOSE",
      "INVALID_QUANTITY",
    ]);
    expect(
      result.findings.some((finding) => finding.code === "INCOMPLETE_CODING"),
    ).toBe(true);
  });

  it("flags UNKNOWN_UNIT as a blocker rather than guessing a conversion", () => {
    const result = evaluatePrescriptionSafety({
      items: [{ ...completeItem, doseUnit: "UNKNOWN_UNIT" }],
    });

    expect(result.blockingFindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "UNKNOWN_UNIT", blocking: true }),
      ]),
    );
  });

  it("warns about normalized exact-match duplicate medication identity", () => {
    const result = evaluatePrescriptionSafety({
      items: [
        { ...completeItem, medicationName: "  合成   药品 A " },
        { ...completeItem, id: "item-2", medicationName: "合成 药品 a" },
      ],
    });

    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "DUPLICATE_MEDICATION_ITEM",
          itemId: "item-2",
          blocking: false,
        }),
      ]),
    );
  });

  it("warns on missing reliable coding but does not block a structurally complete draft", () => {
    const result = evaluatePrescriptionSafety({ items: [completeItem] });

    expect(result.blockingFindings).toEqual([]);
    expect(result.warnings).toEqual([
      expect.objectContaining({
        code: "INCOMPLETE_CODING",
        severity: "WARNING",
      }),
    ]);
  });

  it("returns identical ordered findings and explicit unavailable checks for the same input", () => {
    const input = {
      items: [
        { id: "b", medicationName: "B" },
        { id: "a", medicationName: "A", dose: -2, quantity: 0 },
      ],
    };
    const first = evaluatePrescriptionSafety(input);
    const second = evaluatePrescriptionSafety(input);

    expect(first).toEqual(second);
    expect(first.notAvailableChecks.map((check) => check.code)).toEqual([
      "DRUG_INTERACTION_CHECK_NOT_AVAILABLE",
      "ALLERGY_CHECK_NOT_AVAILABLE",
      "CONTRAINDICATION_CHECK_NOT_AVAILABLE",
    ]);
  });
});
