import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createClinicP0TcmCoreRulePack } from "../adapters/safety/clinic-p0-tcm-core-rule-pack.js";
import { hashCanonicalJson } from "./canonical-json-hash.js";
import { tcmProcessingCatalogVersion } from "./tcm-processing.js";
import {
  evaluateTcmPrescriptionSafety,
  parseValidatedTcmSafetyRulePack,
  tcmPrescriptionSafetyInputSchema,
  tcmSafetyCheckKinds,
  TcmSafetyRulePackIntegrityError,
  tcmSafetyRulePackSchema,
  type TcmPrescriptionSafetyInput,
  type TcmSafetyRulePack,
} from "./tcm-prescription-safety.js";

const pack = createClinicP0TcmCoreRulePack();

function herb(
  lineId: string,
  herbCode: string,
  herbName: string,
  amountG = "9",
) {
  return {
    lineId,
    herbCode,
    herbName,
    amountG,
    processingCode: "RAW" as const,
    processingSourceVersion: tcmProcessingCatalogVersion,
  };
}

function input(
  overrides: Partial<TcmPrescriptionSafetyInput> = {},
): TcmPrescriptionSafetyInput {
  return {
    patientId: "11111111-1111-4111-8111-111111111111",
    actorQualification: "PHYSICIAN",
    pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
    herbs: [herb("line-1", "gancao", "甘草")],
    ...overrides,
  };
}

function payloadWithoutHash(
  value: TcmSafetyRulePack,
): Omit<TcmSafetyRulePack, "contentHash"> {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => key !== "contentHash"),
  ) as Omit<TcmSafetyRulePack, "contentHash">;
}

function clonePack(): TcmSafetyRulePack {
  return structuredClone(pack);
}

describe("evaluateTcmPrescriptionSafety", () => {
  it("passes a covered adult licorice-only candidate", () => {
    const result = evaluateTcmPrescriptionSafety(input(), pack);
    expect(result.overallOutcome).toBe("PASS");
    expect(result.findings).toHaveLength(tcmSafetyCheckKinds.length);
    expect(result.findings.every((item) => item.outcome === "PASS")).toBe(true);
  });

  it("blocks 十八反 甘草反甘遂", () => {
    const result = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          herb("line-1", "gancao", "甘草"),
          herb("line-2", "gansui", "甘遂", "1"),
        ],
      }),
      pack,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_EIGHTEEN_INCOMPATIBLES",
          outcome: "BLOCK",
          code: "EIGHTEEN_INCOMPATIBLE_MATCH",
        }),
      ]),
    );
  });

  it("blocks 乌头组 aliases such as 附子 + 半夏", () => {
    const result = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          herb("line-1", "fuzi", "附子", "9"),
          herb("line-2", "banxia", "半夏", "9"),
        ],
      }),
      pack,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_EIGHTEEN_INCOMPATIBLES",
          code: "EIGHTEEN_INCOMPATIBLE_MATCH",
        }),
      ]),
    );
  });

  it("blocks 十九畏 人参畏五灵脂", () => {
    const result = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          herb("line-1", "renshen", "人参"),
          herb("line-2", "wulingzhi", "五灵脂"),
        ],
      }),
      pack,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_NINETEEN_FEARS",
          outcome: "BLOCK",
          code: "NINETEEN_FEAR_MATCH",
        }),
      ]),
    );
  });

  it("blocks pregnancy-forbidden herbs and does not treat caution as a pass", () => {
    const forbidden = evaluateTcmPrescriptionSafety(
      input({
        pregnancyLactation: "PREGNANT",
        herbs: [herb("line-1", "banxia", "半夏")],
      }),
      pack,
    );
    expect(forbidden.overallOutcome).toBe("BLOCKED");
    expect(forbidden.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PREGNANCY_FORBIDDEN",
          code: "TCM_PREGNANCY_HERB_FORBIDDEN",
        }),
      ]),
    );

    const caution = evaluateTcmPrescriptionSafety(
      input({
        pregnancyLactation: "PREGNANT",
        herbs: [herb("line-1", "honghua", "红花")],
      }),
      pack,
    );
    expect(caution.overallOutcome).toBe("BLOCKED");
    expect(caution.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PREGNANCY_FORBIDDEN",
          code: "TCM_PREGNANCY_HERB_CAUTION",
        }),
      ]),
    );
  });

  it("abstains when pregnancy status is missing or the herb has no written pregnancy rule", () => {
    const missingStatus = evaluateTcmPrescriptionSafety(
      input({ pregnancyLactation: "NOT_ESTABLISHED" }),
      pack,
    );
    expect(missingStatus.overallOutcome).toBe("ABSTAINED");
    expect(missingStatus.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PREGNANCY_FORBIDDEN",
          code: "TCM_PREGNANCY_STATUS_NOT_ESTABLISHED",
        }),
      ]),
    );

    const unwritten = evaluateTcmPrescriptionSafety(
      input({
        pregnancyLactation: "PREGNANT",
        herbs: [herb("line-1", "gancao", "甘草")],
      }),
      pack,
    );
    expect(unwritten.overallOutcome).toBe("ABSTAINED");
    expect(unwritten.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PREGNANCY_FORBIDDEN",
          code: "TCM_PREGNANCY_RULE_UNWRITTEN",
        }),
      ]),
    );
  });

  it("blocks toxic herbs over the recorded maximum and missing toxic doses", () => {
    const over = evaluateTcmPrescriptionSafety(
      input({ herbs: [herb("line-1", "fuzi", "附子", "20")] }),
      pack,
    );
    expect(over.overallOutcome).toBe("BLOCKED");
    expect(over.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_TOXIC_HERB",
          code: "TCM_TOXIC_HERB_OVER_LIMIT",
        }),
      ]),
    );

    const missing = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          {
            lineId: "line-1",
            herbCode: "fuzi",
            herbName: "附子",
            processingCode: "RAW",
            processingSourceVersion: tcmProcessingCatalogVersion,
          },
        ],
      }),
      pack,
    );
    expect(missing.overallOutcome).toBe("BLOCKED");
    expect(missing.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_TOXIC_HERB",
          code: "TCM_TOXIC_HERB_MISSING_DOSE",
        }),
        expect.objectContaining({
          checkKind: "TCM_DOSE_RANGE",
          code: "TCM_MISSING_DOSE",
        }),
      ]),
    );
  });

  it("abstains for herbs outside the core catalog and blocks non-physicians", () => {
    const uncovered = evaluateTcmPrescriptionSafety(
      input({ herbs: [herb("line-1", "unknown-herb", "未收录饮片")] }),
      pack,
    );
    expect(uncovered.overallOutcome).toBe("ABSTAINED");
    expect(uncovered.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_CATALOG",
          code: "TCM_HERB_NOT_COVERED",
        }),
      ]),
    );

    const nurse = evaluateTcmPrescriptionSafety(
      input({ actorQualification: "NONE" }),
      pack,
    );
    expect(nurse.overallOutcome).toBe("BLOCKED");
    expect(nurse.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PROFESSIONAL_AUTHORITY",
          code: "TCM_PHYSICIAN_REQUIRED",
        }),
      ]),
    );
  });

  it("abstains when a catalog herb has no written dose rule, including abnormal amounts", () => {
    const result = evaluateTcmPrescriptionSafety(
      input({ herbs: [herb("line-1", "banxia", "半夏", "999")] }),
      pack,
    );
    expect(result.overallOutcome).toBe("ABSTAINED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_DOSE_RANGE",
          outcome: "ABSTAIN",
          code: "TCM_DOSE_RULE_UNWRITTEN",
        }),
      ]),
    );
    expect(result.findings).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_DOSE_RANGE",
          outcome: "PASS",
        }),
      ]),
    );
  });

  it("blocks same-substance aliases as duplicates and does not treat incompatibility members as one drug", () => {
    const aliases = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          herb("line-1", "guangui", "官桂", "1"),
          herb("line-2", "rougui", "肉桂", "1"),
        ],
      }),
      pack,
    );
    expect(aliases.overallOutcome).toBe("BLOCKED");
    expect(aliases.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_DUPLICATE_HERB",
          outcome: "BLOCK",
          code: "TCM_DUPLICATE_HERB_IN_PRESCRIPTION",
        }),
      ]),
    );

    const differentHerbs = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          herb("line-1", "fuzi", "附子", "9"),
          herb("line-2", "chuanwu", "川乌", "3"),
        ],
      }),
      pack,
    );
    expect(differentHerbs.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_DUPLICATE_HERB",
          outcome: "PASS",
          code: "TCM_NO_DUPLICATE_HERB",
        }),
      ]),
    );
  });

  it("rejects zero, negative, and non-decimal doses in the input schema", () => {
    expect(() =>
      tcmPrescriptionSafetyInputSchema.parse(
        input({ herbs: [herb("line-1", "chansu", "蟾酥", "0")] }),
      ),
    ).toThrow();
    expect(() =>
      tcmPrescriptionSafetyInputSchema.parse(
        input({ herbs: [herb("line-1", "chansu", "蟾酥", "0.0")] }),
      ),
    ).toThrow();
    expect(() =>
      tcmPrescriptionSafetyInputSchema.parse(
        input({ herbs: [herb("line-1", "chansu", "蟾酥", "-1")] }),
      ),
    ).toThrow();
    expect(() =>
      tcmPrescriptionSafetyInputSchema.parse(
        input({ herbs: [herb("line-1", "chansu", "蟾酥", "1e-2")] }),
      ),
    ).toThrow();
  });

  it("rejects inverted dose ranges in the rule schema", () => {
    expect(() =>
      tcmSafetyRulePackSchema.parse({
        ...payloadWithoutHash(pack),
        contentHash: pack.contentHash,
        herbDoseRanges: [
          ...pack.herbDoseRanges,
          { herbCode: "gancao-dup", minDoseG: "10", maxDoseG: "2", unit: "g" },
        ],
      }),
    ).toThrow();
  });
});

describe("TCM rule pack integrity", () => {
  it("recomputes the committed snapshot hash and compares the full structure", () => {
    const snapshotPath = join(
      dirname(fileURLToPath(import.meta.url)),
      "../../resources/safety/clinic-p0-tcm-core-v1.json",
    );
    const raw = JSON.parse(readFileSync(snapshotPath, "utf8")) as unknown;
    const parsed = parseValidatedTcmSafetyRulePack(raw);
    expect(parsed).toEqual(pack);
    expect(parsed.contentHash).toBe(
      hashCanonicalJson(payloadWithoutHash(parsed)),
    );
  });

  it("fail-closes empty COVERED families and forged or stale content hashes", () => {
    const emptied = clonePack();
    emptied.eighteenIncompatibleRules = [];
    expect(() => parseValidatedTcmSafetyRulePack(emptied)).toThrow(
      TcmSafetyRulePackIntegrityError,
    );

    const forged = clonePack();
    forged.contentHash = "0".repeat(64);
    expect(() => evaluateTcmPrescriptionSafety(input(), forged)).toThrow(
      TcmSafetyRulePackIntegrityError,
    );

    const tampered = clonePack();
    tampered.toxicHerbs = tampered.toxicHerbs.map((rule, index) =>
      index === 0 ? { ...rule, maxDoseG: "999" } : rule,
    );
    expect(() => parseValidatedTcmSafetyRulePack(tampered)).toThrow(
      TcmSafetyRulePackIntegrityError,
    );
  });

  it("blocks cumulative same-substance dose against the canonical range", () => {
    const syntheticPayload = payloadWithoutHash(pack);
    const withDose = {
      ...syntheticPayload,
      herbDoseRanges: [
        ...syntheticPayload.herbDoseRanges,
        {
          herbCode: "guangui",
          minDoseG: "1",
          maxDoseG: "10",
          unit: "g" as const,
        },
      ],
      herbFamilyApplicability: syntheticPayload.herbFamilyApplicability.map(
        (row) =>
          row.herbCode === "guangui" || row.herbCode === "rougui"
            ? { ...row, TCM_DOSE_RANGE: "RULE" as const }
            : row,
      ),
    };
    const synthetic = parseValidatedTcmSafetyRulePack({
      ...withDose,
      contentHash: hashCanonicalJson(withDose),
    });
    const result = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          herb("line-1", "guangui", "官桂", "6"),
          herb("line-2", "rougui", "肉桂", "6"),
        ],
      }),
      synthetic,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_DOSE_RANGE",
          code: "TCM_DOSE_OUT_OF_RANGE",
        }),
        expect.objectContaining({
          checkKind: "TCM_DUPLICATE_HERB",
          code: "TCM_DUPLICATE_HERB_IN_PRESCRIPTION",
        }),
      ]),
    );
  });
});

describe("TCM processing family", () => {
  it("passes a controlled RAW identity that participates in findings", () => {
    const result = evaluateTcmPrescriptionSafety(input(), pack);
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PROCESSING",
          outcome: "PASS",
          code: "TCM_PROCESSING_COVERED",
        }),
      ]),
    );
  });

  it("abstains when processing source version does not match the pack", () => {
    const result = evaluateTcmPrescriptionSafety(
      input({
        herbs: [
          {
            ...herb("line-1", "gancao", "甘草", "6"),
            processingSourceVersion: "stale-processing-v0",
          },
        ],
      }),
      pack,
    );
    expect(result.overallOutcome).toBe("ABSTAINED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PROCESSING",
          outcome: "ABSTAIN",
          code: "TCM_PROCESSING_SOURCE_VERSION_MISMATCH",
        }),
      ]),
    );
  });

  it("abstains processing that the herb rule does not allow", () => {
    const syntheticPayload = payloadWithoutHash(pack);
    const narrowed = {
      ...syntheticPayload,
      processingRules: syntheticPayload.processingRules.map((rule) =>
        rule.herbCode === "gancao"
          ? { ...rule, allowedCodes: ["PREPARED"] as Array<"PREPARED"> }
          : rule,
      ),
    };
    const synthetic = parseValidatedTcmSafetyRulePack({
      ...narrowed,
      contentHash: hashCanonicalJson(narrowed),
    });
    const result = evaluateTcmPrescriptionSafety(input(), synthetic);
    expect(result.overallOutcome).toBe("ABSTAINED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PROCESSING",
          outcome: "ABSTAIN",
          code: "TCM_PROCESSING_NOT_COVERED",
        }),
      ]),
    );
  });

  it("abstains when the processing family is unwritten for the herb", () => {
    const syntheticPayload = payloadWithoutHash(pack);
    const unwritten = {
      ...syntheticPayload,
      processingRules: syntheticPayload.processingRules.filter(
        (rule) => rule.herbCode !== "gancao",
      ),
      herbFamilyApplicability: syntheticPayload.herbFamilyApplicability.map(
        (row) =>
          row.herbCode === "gancao"
            ? { ...row, TCM_PROCESSING: "UNWRITTEN" as const }
            : row,
      ),
    };
    const synthetic = parseValidatedTcmSafetyRulePack({
      ...unwritten,
      contentHash: hashCanonicalJson(unwritten),
    });
    const result = evaluateTcmPrescriptionSafety(input(), synthetic);
    expect(result.overallOutcome).toBe("ABSTAINED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PROCESSING",
          code: "TCM_PROCESSING_UNWRITTEN",
        }),
      ]),
    );
  });

  it("abstains when processing is not applicable to the herb", () => {
    const syntheticPayload = payloadWithoutHash(pack);
    const notApplicable = {
      ...syntheticPayload,
      processingRules: syntheticPayload.processingRules.filter(
        (rule) => rule.herbCode !== "gancao",
      ),
      herbFamilyApplicability: syntheticPayload.herbFamilyApplicability.map(
        (row) =>
          row.herbCode === "gancao"
            ? { ...row, TCM_PROCESSING: "NOT_APPLICABLE" as const }
            : row,
      ),
    };
    const synthetic = parseValidatedTcmSafetyRulePack({
      ...notApplicable,
      contentHash: hashCanonicalJson(notApplicable),
    });
    const result = evaluateTcmPrescriptionSafety(input(), synthetic);
    expect(result.overallOutcome).toBe("ABSTAINED");
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_PROCESSING",
          code: "TCM_PROCESSING_NOT_APPLICABLE",
        }),
      ]),
    );
  });
});
