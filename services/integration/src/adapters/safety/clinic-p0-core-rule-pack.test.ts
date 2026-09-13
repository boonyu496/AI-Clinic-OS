import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { productionSignedClinicP0CorePin } from "../../domain/safety-rule-pack-governance.js";
import {
  clinicP0CoreV1ContentHash,
  createClinicP0CoreRulePack,
} from "./clinic-p0-core-rule-pack.js";
import {
  loadSignedClinicP0CoreRulePack,
  SafetyRulePackIntegrityError,
} from "./signed-clinic-rule-pack-loader.js";
import { createEmptyClinicRulePack } from "./safety-rule-packs.js";
import { evaluatePrescriptionSafety } from "../../domain/prescription-safety.js";

function adultContext() {
  return {
    allergyEstablishment: "NO_KNOWN_ALLERGY" as const,
    allergies: [],
    ageYears: 35,
    pregnancyLactation: "NOT_PREGNANT_OR_LACTATING" as const,
    hepaticFunction: "NORMAL" as const,
    renalFunction: "NORMAL" as const,
    conditionEstablishment: "ESTABLISHED" as const,
    conditionCodes: [],
    currentMedicationCodes: [],
    redFlagEstablishment: "ESTABLISHED" as const,
    redFlagCodes: [],
  };
}

function amoxicillinLine(overrides: Record<string, unknown> = {}) {
  return {
    lineId: "line-1",
    drugCode: "AMOXICILLIN",
    allergenCodes: [],
    doseAmount: "500",
    doseUnit: "mg",
    route: "oral",
    frequency: "tid",
    durationDays: "7",
    ...overrides,
  };
}

describe("clinic P0 core rule pack", () => {
  const pack = createClinicP0CoreRulePack();

  it("locks the authored snapshot hash", () => {
    expect(pack.license).toBe("FIRST_PARTY_CLINIC_AUTHORED");
    expect(pack.contentHash).toBe(clinicP0CoreV1ContentHash);
    expect(pack.contentHash).toBe(productionSignedClinicP0CorePin.contentHash);
    expect(pack.coreDrugCodes).toHaveLength(26);
    expect(loadSignedClinicP0CoreRulePack().contentHash).toBe(
      clinicP0CoreV1ContentHash,
    );
  });

  it("passes a covered adult oral amoxicillin candidate", () => {
    const result = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: adultContext(),
        lines: [amoxicillinLine()],
      },
      pack,
    );
    expect(result.overallOutcome).toBe("PASS");
    expect(result.findings.every((item) => item.outcome === "PASS")).toBe(true);
  });

  it("blocks penicillin-class drugs against a penicillin allergy, including cephalosporin cross-map", () => {
    const context = {
      ...adultContext(),
      allergyEstablishment: "HAS_ALLERGIES" as const,
      allergies: [
        { substanceCode: "PENICILLIN", clinicalStatus: "active" as const },
      ],
    };
    const amox = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: context,
        lines: [amoxicillinLine()],
      },
      pack,
    );
    expect(amox.overallOutcome).toBe("BLOCKED");
    const cefixime = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: context,
        lines: [amoxicillinLine({ drugCode: "CEFIXIME", doseAmount: "200" })],
      },
      pack,
    );
    expect(cefixime.overallOutcome).toBe("BLOCKED");
  });

  it("blocks warfarin plus aspirin and does not treat paracetamol as an NSAID", () => {
    const warfarinAspirin = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: adultContext(),
        lines: [
          amoxicillinLine({
            lineId: "w",
            drugCode: "WARFARIN",
            doseAmount: "5",
            frequency: "once",
          }),
          amoxicillinLine({
            lineId: "a",
            drugCode: "ASPIRIN",
            doseAmount: "100",
            frequency: "once",
          }),
        ],
      },
      pack,
    );
    expect(warfarinAspirin.overallOutcome).toBe("BLOCKED");
    expect(warfarinAspirin.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "INTERACTION",
          code: "INTERACTION_MATCH",
        }),
      ]),
    );

    const nsaidPair = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: adultContext(),
        lines: [
          amoxicillinLine({
            lineId: "i",
            drugCode: "IBUPROFEN",
            doseAmount: "400",
            frequency: "tid",
          }),
          amoxicillinLine({
            lineId: "d",
            drugCode: "DICLOFENAC",
            doseAmount: "25",
            frequency: "tid",
          }),
        ],
      },
      pack,
    );
    expect(nsaidPair.overallOutcome).toBe("BLOCKED");

    const ibuParacetamol = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: adultContext(),
        lines: [
          amoxicillinLine({
            lineId: "i",
            drugCode: "IBUPROFEN",
            doseAmount: "400",
            frequency: "tid",
          }),
          amoxicillinLine({
            lineId: "p",
            drugCode: "PARACETAMOL",
            doseAmount: "500",
            frequency: "tid",
          }),
        ],
      },
      pack,
    );
    expect(ibuParacetamol.overallOutcome).toBe("PASS");
    expect(
      ibuParacetamol.findings.some(
        (item) =>
          item.checkKind === "DUPLICATE_THERAPY" && item.outcome === "BLOCK",
      ),
    ).toBe(false);
  });

  it("blocks fluoroquinolones under 18 and ACEI in pregnancy", () => {
    const child = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: { ...adultContext(), ageYears: 12 },
        lines: [
          amoxicillinLine({
            drugCode: "LEVOFLOXACIN",
            doseAmount: "500",
            frequency: "once",
          }),
        ],
      },
      pack,
    );
    expect(child.overallOutcome).toBe("BLOCKED");

    const pregnant = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: { ...adultContext(), pregnancyLactation: "PREGNANT" },
        lines: [
          amoxicillinLine({
            drugCode: "ENALAPRIL",
            doseAmount: "10",
            frequency: "once",
          }),
        ],
      },
      pack,
    );
    expect(pregnant.overallOutcome).toBe("BLOCKED");
  });

  it("blocks single-dose and daily maxima, and abstains for uncovered drugs", () => {
    const single = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: adultContext(),
        lines: [amoxicillinLine({ doseAmount: "1500" })],
      },
      pack,
    );
    expect(single.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DOSE",
          code: "DOSE_OUT_OF_RANGE",
        }),
      ]),
    );

    const daily = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: adultContext(),
        lines: [amoxicillinLine({ doseAmount: "1000", frequency: "qid" })],
      },
      pack,
    );
    expect(daily.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "DOSE",
          code: "DOSE_DAILY_EXCEEDED",
        }),
      ]),
    );

    const uncovered = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: adultContext(),
        lines: [amoxicillinLine({ drugCode: "UNKNOWN_HERB" })],
      },
      pack,
    );
    expect(uncovered.overallOutcome).toBe("ABSTAINED");
    expect(uncovered.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "CATALOG",
          code: "DRUG_NOT_COVERED",
          message: expect.stringContaining("暂未纳入基层核心安全规则库"),
        }),
      ]),
    );
  });

  it("blocks metoprolol when severe bradycardia is established", () => {
    const result = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: {
          ...adultContext(),
          redFlagCodes: ["SEVERE_BRADYCARDIA"],
        },
        lines: [
          amoxicillinLine({
            drugCode: "METOPROLOL",
            doseAmount: "50",
            frequency: "bid",
          }),
        ],
      },
      pack,
    );
    expect(result.overallOutcome).toBe("BLOCKED");
  });

  it("keeps the empty pack fail-closed and never treats it as a pass", () => {
    const result = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: adultContext(),
        lines: [amoxicillinLine()],
      },
      createEmptyClinicRulePack(),
    );
    expect(result.overallOutcome).toBe("ABSTAINED");
  });

  it("abstains for unwritten pediatric, pregnancy, hepatic and renal cases on the signed pack", () => {
    const child = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: { ...adultContext(), ageYears: 5 },
        lines: [amoxicillinLine()],
      },
      pack,
    );
    expect(child.overallOutcome).toBe("ABSTAINED");
    expect(child.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "AGE",
          code: "PEDIATRIC_RULE_UNWRITTEN",
        }),
      ]),
    );

    const pregnant = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: { ...adultContext(), pregnancyLactation: "PREGNANT" },
        lines: [amoxicillinLine()],
      },
      pack,
    );
    expect(pregnant.overallOutcome).toBe("ABSTAINED");
    expect(pregnant.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "PREGNANCY_LACTATION",
          code: "PREGNANCY_RULE_UNWRITTEN",
        }),
      ]),
    );

    const hepatic = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: { ...adultContext(), hepaticFunction: "IMPAIRED" },
        lines: [amoxicillinLine()],
      },
      pack,
    );
    expect(hepatic.overallOutcome).toBe("ABSTAINED");
    expect(hepatic.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "HEPATIC",
          code: "HEPATIC_RULE_UNWRITTEN",
        }),
      ]),
    );

    const renal = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: { ...adultContext(), renalFunction: "IMPAIRED" },
        lines: [amoxicillinLine()],
      },
      pack,
    );
    expect(renal.overallOutcome).toBe("ABSTAINED");
    expect(renal.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "RENAL",
          code: "RENAL_RULE_UNWRITTEN",
        }),
      ]),
    );
  });

  it("still passes elderly catalog amoxicillin when no max-age rule is written", () => {
    const result = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: { ...adultContext(), ageYears: 82 },
        lines: [amoxicillinLine()],
      },
      pack,
    );
    expect(result.overallOutcome).toBe("PASS");
  });
});

describe("signed clinic rule pack loader", () => {
  it("rejects a tampered snapshot", () => {
    const dir = mkdtempSync(join(tmpdir(), "aci0155-pack-"));
    const path = join(dir, "tampered.json");
    const pack = createClinicP0CoreRulePack();
    writeFileSync(
      path,
      JSON.stringify({ ...pack, rulePackVersion: "999" }, null, 2),
    );
    expect(() => loadSignedClinicP0CoreRulePack({ filePath: path })).toThrow(
      SafetyRulePackIntegrityError,
    );
  });

  it("rejects a missing file", () => {
    expect(() =>
      loadSignedClinicP0CoreRulePack({
        filePath: join(tmpdir(), "missing-clinic-pack.json"),
      }),
    ).toThrow(/未找到已签名的第一方安全规则包/);
  });
});
