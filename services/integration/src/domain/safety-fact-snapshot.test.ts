import { describe, expect, it } from "vitest";
import { createSyntheticTestRulePack } from "../adapters/safety/safety-rule-packs.js";
import type { ConditionDto } from "./clinical-history.js";
import type { AllergyDto } from "./clinical-records.js";
import type { MedicationRequestDto } from "./medication-record.js";
import { evaluatePrescriptionSafety } from "./prescription-safety.js";
import {
  SAFETY_FACT_REVIEW_SYSTEM,
  applySafetyFactSnapshot,
  assembleSafetyFactSnapshot,
  safetyFactReviewCodes,
  type SafetyObservationDto,
} from "./safety-fact-snapshot.js";

const capturedAt = "2026-09-14T00:00:00.000Z";
const timeZone = "Asia/Shanghai";

function allergy(overrides: Partial<AllergyDto> = {}): AllergyDto {
  return {
    id: "allergy-1",
    version: "1",
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    code: [{ system: "http://snomed.info/sct", code: "227493005" }],
    recordedDate: "2026-09-05T09:00:00.000Z",
    recorderReference: "PractitionerRole/role-1",
    noKnownAllergy: false,
    ...overrides,
  };
}

function condition(overrides: Partial<ConditionDto> = {}): ConditionDto {
  return {
    id: "cond-1",
    version: "1",
    encounterId: "encounter-1",
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    code: [{ system: "http://snomed.info/sct", code: "38341003" }],
    recordedDate: "2026-09-05T09:00:00.000Z",
    ...overrides,
  };
}

function medication(
  overrides: Partial<MedicationRequestDto> = {},
): MedicationRequestDto {
  return {
    id: "mr-1",
    version: "1",
    encounterId: "encounter-1",
    status: "active",
    intent: "order",
    drugCode: "SYN.AMOX",
    drugDisplayName: "阿莫西林胶囊",
    authoredOn: "2026-09-18T10:00:00.000Z",
    ...overrides,
  };
}

function observation(
  overrides: Partial<SafetyObservationDto> = {},
): SafetyObservationDto {
  return {
    id: "obs-1",
    version: "1",
    status: "final",
    code: [{ system: "http://snomed.info/sct", code: "235856003" }],
    effectiveDateTime: "2026-09-13T10:00:00.000Z",
    ...overrides,
  };
}

function snapshot(
  overrides: Partial<Parameters<typeof assembleSafetyFactSnapshot>[0]> = {},
) {
  return assembleSafetyFactSnapshot({
    capturedAt,
    timeZone,
    patientId: "patient-1",
    encounterId: "encounter-1",
    birthDate: "1990-01-15",
    allergies: [],
    conditions: [],
    ...overrides,
  });
}

describe("assembleSafetyFactSnapshot", () => {
  it("computes age from Patient birthDate in the clinic timezone", () => {
    const result = snapshot();
    expect(result.ageYears).toBe(36);
    expect(result.families.find((item) => item.id === "AGE")).toMatchObject({
      status: "CONFIRMED",
      statusLabel: "已确认",
    });
    expect(result.patientContext.ageYears).toBe(36);
  });

  it("does not treat an empty allergy history as no-known-allergy", () => {
    const result = snapshot({ allergies: [] });
    expect(result.patientContext.allergyEstablishment).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.allergies).toEqual([]);
    expect(result.families.find((item) => item.id === "ALLERGY")?.status).toBe(
      "NOT_ESTABLISHED",
    );
    expect(result.coverageComplete).toBe(false);
    expect(result.incompleteFamilies).toContain("ALLERGY");
  });

  it("keeps confirmed NKA distinct from an empty history", () => {
    const result = snapshot({
      allergies: [
        allergy({
          id: "nka-1",
          noKnownAllergy: true,
          code: [{ system: "http://snomed.info/sct", code: "716186003" }],
        }),
      ],
    });
    expect(result.patientContext.allergyEstablishment).toBe("NO_KNOWN_ALLERGY");
    expect(result.families.find((item) => item.id === "ALLERGY")?.status).toBe(
      "CONFIRMED",
    );
  });

  it.each([
    "否认过敏史。",
    "患者否认药物过敏史。",
    "患者自述无食物及药物过敏史。",
    "否认食物、药物过敏史。",
    "无已知过敏。",
    "过敏史：否认。",
    "药物过敏史: 无。",
    "Denies any drug allergies.",
    "No known allergies.",
    "No known drug allergies.",
    "Allergies: denied.",
  ])("keeps clinician-confirmed NKA with explicit denial: %s", (text) => {
    const result = snapshot({
      allergies: [allergy({ noKnownAllergy: true })],
      clinicalNoteText: text,
    });
    expect(result.patientContext.allergyEstablishment).toBe("NO_KNOWN_ALLERGY");
    expect(result.families.find((item) => item.id === "ALLERGY")?.status).toBe(
      "CONFIRMED",
    );
  });

  it.each([
    { allergies: [] },
    {
      allergies: [
        allergy({ noKnownAllergy: true, verificationStatus: "unconfirmed" }),
      ],
    },
  ])(
    "never establishes NKA from denial text without a confirmed fact: %j",
    ({ allergies }) => {
      const result = snapshot({
        allergies,
        clinicalNoteText: "否认药物过敏史。",
      });
      expect(result.patientContext.allergyEstablishment).toBe(
        "NOT_ESTABLISHED",
      );
      expect(result.incompleteFamilies).toContain("ALLERGY");
      expect(
        result.families.find((item) => item.id === "ALLERGY")?.status,
      ).toBe("NOT_ESTABLISHED");
    },
  );

  it.each([
    "疑似青霉素过敏。",
    "过敏史不详。",
    "不能排除药物过敏。",
    "不能否认过敏史。",
    "并非没有过敏史。",
    "无明显过敏史。",
    "既往青霉素过敏，现在无过敏症状。",
    "否认过敏史，但有青霉素过敏。",
    "否认过敏史；疑似药物过敏。",
    "否认过敏史\n既往药物过敏",
    "Allergies to penicillin.",
    "No known allergies, possible penicillin allergy.",
    "Does not deny allergies.",
  ])("preserves conflict with NKA for unresolved allergy text: %s", (text) => {
    const result = snapshot({
      allergies: [allergy({ noKnownAllergy: true })],
      clinicalNoteText: text,
    });
    expect(result.families.find((item) => item.id === "ALLERGY")?.status).toBe(
      "CONFLICT",
    );
    expect(result.patientContext.allergyEstablishment).toBe("NOT_ESTABLISHED");
  });

  it("does not erase a confirmed active allergy when the note denies it", () => {
    const result = snapshot({
      allergies: [allergy()],
      clinicalNoteText: "否认过敏史。",
    });
    expect(result.patientContext.allergyEstablishment).toBe("HAS_ALLERGIES");
    expect(result.patientContext.allergies).toHaveLength(1);
  });

  it("marks allergy conflict when NKA and active allergies coexist", () => {
    const result = snapshot({
      allergies: [
        allergy({
          id: "nka-1",
          noKnownAllergy: true,
          code: [{ system: "http://snomed.info/sct", code: "716186003" }],
        }),
        allergy({ id: "allergy-2" }),
      ],
    });
    expect(result.families.find((item) => item.id === "ALLERGY")?.status).toBe(
      "CONFLICT",
    );
    expect(result.patientContext.allergyEstablishment).toBe("NOT_ESTABLISHED");
  });

  it("marks allergy conflict when free text mentions allergy keyword but structured allergy is not established", () => {
    const result = snapshot({
      allergies: [],
      clinicalNoteText: "患者自述有青霉素过敏史，皮疹瘙痒。",
    });
    expect(result.families.find((item) => item.id === "ALLERGY")).toMatchObject(
      {
        status: "CONFLICT",
        statusLabel: "冲突",
      },
    );
    expect(result.incompleteFamilies).toContain("ALLERGY");
  });

  it("marks allergy conflict when free text mentions allergy keyword but NKA was declared", () => {
    const result = snapshot({
      allergies: [
        allergy({
          id: "nka-1",
          noKnownAllergy: true,
          code: [{ system: "http://snomed.info/sct", code: "716186003" }],
        }),
      ],
      clinicalNoteText: "阿莫西林过敏，既往有严重过敏反应。",
    });
    expect(result.families.find((item) => item.id === "ALLERGY")).toMatchObject(
      {
        status: "CONFLICT",
        statusLabel: "冲突",
      },
    );
  });

  it("does not infer allergy from a medicine name alone", () => {
    const result = snapshot({
      allergies: [],
      clinicalNoteText: "阿莫西林胶囊每日三次，疗程五天。",
    });
    expect(result.families.find((item) => item.id === "ALLERGY")?.status).toBe(
      "NOT_ESTABLISHED",
    );
  });

  it("does not invent not-pregnant, normal organs, or no current meds from empty facts", () => {
    const result = snapshot();
    expect(result.patientContext.pregnancyLactation).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.hepaticFunction).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.renalFunction).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.currentMedicationCodes).toEqual([]);
    expect(
      result.families.find((item) => item.id === "CURRENT_MEDICATION")?.status,
    ).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.redFlagEstablishment).toBe("NOT_ESTABLISHED");
  });

  it("maps a confirmed pregnancy condition without treating empty as not-pregnant", () => {
    const result = snapshot({
      conditions: [
        condition({
          code: [{ system: "http://snomed.info/sct", code: "77386006" }],
        }),
      ],
    });
    expect(result.patientContext.pregnancyLactation).toBe("PREGNANT");
    expect(
      result.families.find((item) => item.id === "PREGNANCY_LACTATION")?.status,
    ).toBe("CONFIRMED");
  });

  it("leaves age unestablished when birthDate is missing", () => {
    const result = snapshot({ birthDate: undefined });
    expect(result.ageYears).toBeUndefined();
    expect(result.patientContext.ageYears).toBeUndefined();
    expect(result.families.find((item) => item.id === "AGE")?.status).toBe(
      "NOT_ESTABLISHED",
    );
  });

  it("confirms current medication when clinical facts return an empty medication list", () => {
    const result = snapshot({ medications: [] });
    expect(result.patientContext.currentMedicationCodes).toEqual([]);
    const currentMed = result.families.find(
      (item) => item.id === "CURRENT_MEDICATION",
    );
    expect(currentMed?.status).toBe("CONFIRMED");
    expect(currentMed?.detail).toContain("未见活动在用药记录");
  });

  it("extracts active medication codes into currentMedicationCodes and includes sourceRefs", () => {
    const result = snapshot({
      medications: [
        medication({
          id: "mr-1",
          drugCode: "SYN.AMOX",
          drugDisplayName: "阿莫西林胶囊",
          status: "active",
        }),
        medication({
          id: "mr-2",
          drugCode: "SYN.IBU",
          drugDisplayName: "布洛芬片",
          status: "active",
        }),
        medication({
          id: "mr-3",
          drugCode: "SYN.STOPPED",
          status: "stopped",
        }),
      ],
    });
    expect(result.patientContext.currentMedicationCodes).toEqual([
      "SYN.AMOX",
      "SYN.IBU",
    ]);
    const currentMed = result.families.find(
      (item) => item.id === "CURRENT_MEDICATION",
    );
    expect(currentMed?.status).toBe("CONFIRMED");
    expect(currentMed?.detail).toContain("已确认 2 条活动在用药（2 种药品）");

    const medRefs = result.sourceRefs.filter(
      (ref) => ref.resourceType === "MedicationRequest",
    );
    expect(medRefs).toEqual([
      { resourceType: "MedicationRequest", id: "mr-1", version: "1" },
      { resourceType: "MedicationRequest", id: "mr-2", version: "1" },
      { resourceType: "MedicationRequest", id: "mr-3", version: "1" },
    ]);
  });

  it("blocks evaluation due to duplicate therapy when active in-use medication matches prescription line", () => {
    const snap = snapshot({
      medications: [
        medication({
          id: "mr-1",
          drugCode: "SYN.AMOX",
          status: "active",
        }),
      ],
    });
    const evaluation = evaluatePrescriptionSafety(
      {
        patientId: "patient-1",
        encounterId: "encounter-1",
        actorQualification: "PHYSICIAN",
        patientContext: snap.patientContext,
        lines: [
          {
            lineId: "line-1",
            drugCode: "SYN.AMOX",
            allergenCodes: [],
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "3",
          },
        ],
      },
      createSyntheticTestRulePack(),
    );
    expect(evaluation.overallOutcome).toBe("BLOCKED");
    expect(
      evaluation.findings.some(
        (f) =>
          f.checkKind === "DUPLICATE_THERAPY" &&
          f.code === "DUPLICATE_THERAPY_DRUG",
      ),
    ).toBe(true);
  });

  it("marks CURRENT_MEDICATION as NOT_ESTABLISHED when active medication is uncoded", () => {
    const snap = snapshot({
      medications: [
        medication({
          id: "mr-uncoded",
          drugCode: "",
          status: "active",
        }),
      ],
    });
    const family = snap.families.find(
      (item) => item.id === "CURRENT_MEDICATION",
    );
    expect(family?.status).toBe("NOT_ESTABLISHED");
    expect(snap.incompleteFamilies).toContain("CURRENT_MEDICATION");
    expect(snap.patientContext.currentMedicationCodes).toEqual([]);
  });

  it("marks CURRENT_MEDICATION as NOT_ESTABLISHED when active uncoded is mixed with stopped coded", () => {
    const snap = snapshot({
      medications: [
        medication({
          id: "mr-uncoded-active",
          drugCode: "",
          status: "active",
        }),
        medication({
          id: "mr-stopped",
          drugCode: "SYN.AMOX",
          status: "stopped",
        }),
      ],
    });
    const family = snap.families.find(
      (item) => item.id === "CURRENT_MEDICATION",
    );
    expect(family?.status).toBe("NOT_ESTABLISHED");
    expect(snap.incompleteFamilies).toContain("CURRENT_MEDICATION");
  });

  it("marks CURRENT_MEDICATION as CONFIRMED empty when only completed medications exist", () => {
    const snap = snapshot({
      medications: [
        medication({
          id: "mr-completed",
          drugCode: "SYN.AMOX",
          status: "completed",
        }),
      ],
    });
    const family = snap.families.find(
      (item) => item.id === "CURRENT_MEDICATION",
    );
    expect(family?.status).toBe("CONFIRMED");
    expect(snap.incompleteFamilies).not.toContain("CURRENT_MEDICATION");
    expect(snap.patientContext.currentMedicationCodes).toEqual([]);
  });

  it("accepts an explicit clinician review and still rejects an empty chart", () => {
    const empty = snapshot({
      allergies: [
        allergy({
          id: "nka-1",
          noKnownAllergy: true,
          code: [{ system: "http://snomed.info/sct", code: "716186003" }],
        }),
      ],
      conditions: [condition()],
      medications: [],
    });
    expect(empty.coverageComplete).toBe(false);
    expect(empty.incompleteFamilies).toEqual(
      expect.arrayContaining([
        "PREGNANCY_LACTATION",
        "HEPATIC",
        "RENAL",
        "RED_FLAG",
      ]),
    );

    const reviewed = snapshot({
      allergies: [
        allergy({
          id: "nka-1",
          noKnownAllergy: true,
          code: [{ system: "http://snomed.info/sct", code: "716186003" }],
        }),
      ],
      conditions: [condition()],
      medications: [],
      observations: [
        observation({
          id: "preg",
          code: [
            {
              system: SAFETY_FACT_REVIEW_SYSTEM,
              code: safetyFactReviewCodes.PREGNANCY_LACTATION,
            },
          ],
        }),
        observation({
          id: "hepatic",
          code: [
            {
              system: SAFETY_FACT_REVIEW_SYSTEM,
              code: safetyFactReviewCodes.HEPATIC,
            },
          ],
        }),
        observation({
          id: "renal",
          code: [
            {
              system: SAFETY_FACT_REVIEW_SYSTEM,
              code: safetyFactReviewCodes.RENAL,
            },
          ],
        }),
        observation({
          id: "red-flag",
          code: [
            {
              system: SAFETY_FACT_REVIEW_SYSTEM,
              code: safetyFactReviewCodes.RED_FLAG,
            },
          ],
        }),
      ],
    });
    expect(reviewed.coverageComplete).toBe(true);
    expect(reviewed.patientContext.pregnancyLactation).toBe(
      "NOT_PREGNANT_OR_LACTATING",
    );
    expect(reviewed.patientContext.hepaticFunction).toBe("NORMAL");
    expect(reviewed.patientContext.renalFunction).toBe("NORMAL");
    expect(reviewed.patientContext.redFlagEstablishment).toBe("ESTABLISHED");
  });

  it("does not let an explicit normal liver review override an impaired diagnosis", () => {
    const snap = snapshot({
      observations: [
        observation({
          id: "normal-liver",
          code: [
            {
              system: SAFETY_FACT_REVIEW_SYSTEM,
              code: safetyFactReviewCodes.HEPATIC,
            },
          ],
        }),
      ],
      conditions: [
        condition({
          code: [{ system: "http://snomed.info/sct", code: "235856003" }],
        }),
      ],
    });
    expect(snap.families.find((item) => item.id === "HEPATIC")?.status).toBe(
      "CONFLICT",
    );
    expect(snap.patientContext.hepaticFunction).toBe("NOT_ESTABLISHED");
  });
});

describe("applySafetyFactSnapshot", () => {
  it("forces ABSTAINED when families are incomplete even if the engine returned PASS", () => {
    const evaluation = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        encounterId: "22222222-2222-4222-8222-222222222222",
        actorQualification: "PHYSICIAN",
        patientContext: {
          allergyEstablishment: "NO_KNOWN_ALLERGY",
          allergies: [],
          ageYears: 30,
          pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
          hepaticFunction: "NORMAL",
          renalFunction: "NORMAL",
          conditionEstablishment: "ESTABLISHED",
          conditionCodes: [],
          currentMedicationCodes: [],
          redFlagEstablishment: "ESTABLISHED",
          redFlagCodes: [],
        },
        lines: [
          {
            lineId: "line-1",
            drugCode: "SYN.AMOX",
            allergenCodes: ["SYN.PENICILLIN"],
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "7",
          },
        ],
      },
      createSyntheticTestRulePack(),
    );
    expect(evaluation.overallOutcome).toBe("PASS");
    const bound = applySafetyFactSnapshot(evaluation, snapshot());
    expect(bound.overallOutcome).toBe("ABSTAINED");
    expect(
      bound.findings.some((item) => item.code.startsWith("SAFETY_FACT_")),
    ).toBe(true);
  });

  it("keeps BLOCKED when the engine already blocked", () => {
    const evaluation = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        actorQualification: "PHYSICIAN",
        patientContext: {
          allergyEstablishment: "HAS_ALLERGIES",
          allergies: [
            { substanceCode: "SYN.PENICILLIN", clinicalStatus: "active" },
          ],
          ageYears: 30,
          pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
          hepaticFunction: "NORMAL",
          renalFunction: "NORMAL",
          conditionEstablishment: "ESTABLISHED",
          conditionCodes: [],
          currentMedicationCodes: [],
          redFlagEstablishment: "ESTABLISHED",
          redFlagCodes: [],
        },
        lines: [
          {
            lineId: "line-1",
            drugCode: "SYN.AMOX",
            allergenCodes: ["SYN.PENICILLIN"],
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "7",
          },
        ],
      },
      createSyntheticTestRulePack(),
    );
    expect(evaluation.overallOutcome).toBe("BLOCKED");
    const bound = applySafetyFactSnapshot(evaluation, snapshot());
    expect(bound.overallOutcome).toBe("BLOCKED");
  });

  it("emits ABSTAIN findings for both DUPLICATE_THERAPY and INTERACTION when CURRENT_MEDICATION is incomplete", () => {
    const snap = snapshot({
      medications: undefined,
    });
    const evaluation = evaluatePrescriptionSafety(
      {
        patientId: "11111111-1111-4111-8111-111111111111",
        encounterId: "22222222-2222-4222-8222-222222222222",
        actorQualification: "PHYSICIAN",
        patientContext: snap.patientContext,
        lines: [
          {
            lineId: "line-1",
            drugCode: "SYN.AMOX",
            allergenCodes: ["SYN.PENICILLIN"],
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "7",
          },
        ],
      },
      createSyntheticTestRulePack(),
    );
    const bound = applySafetyFactSnapshot(evaluation, snap);
    expect(bound.overallOutcome).toBe("ABSTAINED");
    expect(
      bound.findings.some(
        (f) =>
          f.checkKind === "DUPLICATE_THERAPY" &&
          f.code === "SAFETY_FACT_CURRENT_MEDICATION_INCOMPLETE",
      ),
    ).toBe(true);
    expect(
      bound.findings.some(
        (f) =>
          f.checkKind === "INTERACTION" &&
          f.code === "SAFETY_FACT_CURRENT_MEDICATION_INCOMPLETE",
      ),
    ).toBe(true);
  });

  it("does not treat an empty Observation list as normal hepatic, renal, or not-pregnant", () => {
    const result = snapshot({ observations: [] });
    expect(result.patientContext.hepaticFunction).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.renalFunction).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.pregnancyLactation).toBe("NOT_ESTABLISHED");
    expect(result.families.find((item) => item.id === "HEPATIC")?.status).toBe(
      "NOT_ESTABLISHED",
    );
  });

  it("does not invent NORMAL organs when Observation read failed", () => {
    const result = snapshot({ observations: null });
    expect(result.patientContext.hepaticFunction).toBe("NOT_ESTABLISHED");
    expect(result.patientContext.renalFunction).toBe("NOT_ESTABLISHED");
    expect(result.coverageComplete).toBe(false);
  });

  it("establishes hepatic impairment from a final Observation using the existing code map", () => {
    const result = snapshot({
      observations: [observation()],
    });
    expect(result.patientContext.hepaticFunction).toBe("IMPAIRED");
    expect(result.families.find((item) => item.id === "HEPATIC")?.status).toBe(
      "CONFIRMED",
    );
    expect(result.sourceRefs).toEqual(
      expect.arrayContaining([
        { resourceType: "Observation", id: "obs-1", version: "1" },
      ]),
    );
  });

  it("marks pregnancy conflict when Condition and Observation map opposing states", () => {
    const result = snapshot({
      conditions: [
        condition({
          code: [{ system: "http://snomed.info/sct", code: "77386006" }],
        }),
      ],
      observations: [
        observation({
          id: "obs-lact",
          code: [{ system: "http://snomed.info/sct", code: "69840006" }],
          effectiveDateTime: "2026-09-13T10:00:00.000Z",
        }),
      ],
    });
    expect(
      result.families.find((item) => item.id === "PREGNANCY_LACTATION")?.status,
    ).toBe("CONFLICT");
    expect(result.patientContext.pregnancyLactation).toBe("NOT_ESTABLISHED");
  });

  it("does not establish hepatic impairment from a LOINC coding that reuses a SNOMED code", () => {
    const result = snapshot({
      observations: [
        observation({
          code: [{ system: "http://loinc.org", code: "235856003" }],
        }),
      ],
    });
    expect(result.patientContext.hepaticFunction).toBe("NOT_ESTABLISHED");
    expect(result.families.find((item) => item.id === "HEPATIC")?.status).toBe(
      "NOT_ESTABLISHED",
    );
  });

  it("marks hepatic EXPIRED when a mapped Observation has no effective time", () => {
    const result = snapshot({
      observations: [
        observation({
          effectiveDateTime: undefined,
        }),
      ],
    });
    expect(result.patientContext.hepaticFunction).toBe("NOT_ESTABLISHED");
    expect(result.families.find((item) => item.id === "HEPATIC")?.status).toBe(
      "EXPIRED",
    );
  });

  it("marks hepatic EXPIRED when Observation time is later than the ADR-008 five-minute clock skew", () => {
    const result = snapshot({
      observations: [
        observation({
          effectiveDateTime: "2026-09-14T00:06:00.000Z",
        }),
      ],
    });
    expect(result.patientContext.hepaticFunction).toBe("NOT_ESTABLISHED");
    expect(result.families.find((item) => item.id === "HEPATIC")?.status).toBe(
      "EXPIRED",
    );
  });
});
