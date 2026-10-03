import { describe, expect, it } from "vitest";
import { createClinicP0CoreRulePack } from "../adapters/safety/clinic-p0-core-rule-pack.js";
import { createClinicP0TcmCoreRulePack } from "../adapters/safety/clinic-p0-tcm-core-rule-pack.js";
import type { ConditionDto } from "./clinical-history.js";
import type { AllergyDto } from "./clinical-records.js";
import type { KnowledgeEvidencePackItem } from "./knowledge-retrieval.js";
import {
  assembleMedicationCandidateResult,
  candidateIsSelectableForDraft,
  capMedicationCandidates,
  encounterConfirmedDiagnoses,
  l4OutcomeForTcm,
  l4OutcomeForWestern,
  type MedicationCandidateItem,
  type ProposedMedicationCandidate,
} from "./medication-candidates.js";
import { assembleSafetyFactSnapshot } from "./safety-fact-snapshot.js";
import { tcmProcessingCatalogVersion } from "./tcm-processing.js";

const westernPack = createClinicP0CoreRulePack();
const tcmPack = createClinicP0TcmCoreRulePack();

function condition(overrides: Partial<ConditionDto> = {}): ConditionDto {
  return {
    id: "cond-1",
    version: "1",
    encounterId: "encounter-1",
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    code: [
      {
        system: "http://snomed.info/sct",
        code: "54150009",
        display: "上呼吸道感染",
      },
    ],
    recordedDate: "2026-09-17T00:00:00.000Z",
    ...overrides,
  };
}

function nka(): AllergyDto {
  return {
    id: "nka-1",
    version: "1",
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    code: [{ system: "http://snomed.info/sct", code: "716186003" }],
    recordedDate: "2026-09-17T00:00:00.000Z",
    recorderReference: "PractitionerRole/role-1",
    noKnownAllergy: true,
  };
}

function penicillinAllergy(): AllergyDto {
  return {
    id: "allergy-1",
    version: "1",
    clinicalStatus: "active",
    verificationStatus: "confirmed",
    code: [{ system: "http://snomed.info/sct", code: "PENICILLIN" }],
    recordedDate: "2026-09-17T00:00:00.000Z",
    recorderReference: "PractitionerRole/role-1",
    noKnownAllergy: false,
  };
}

function snapshot(allergies: AllergyDto[] = [nka()]) {
  return assembleSafetyFactSnapshot({
    capturedAt: "2026-09-17T00:00:00.000Z",
    timeZone: "Asia/Shanghai",
    patientId: "patient-1",
    encounterId: "encounter-1",
    birthDate: "1990-01-15",
    allergies,
    conditions: [condition()],
  });
}

function evidence(
  overrides: Partial<KnowledgeEvidencePackItem> = {},
): KnowledgeEvidencePackItem {
  return {
    evidenceId: "rel-1:drug:PARACETAMOL",
    chunkId: "rel-1:drug:PARACETAMOL:identity",
    knowledgeDomain: "KB-SYNTHETIC-TEST",
    sourceType: "SYNTHETIC_TEST_ONLY",
    title: "对乙酰氨基酚",
    version: "wp32-v1",
    displayLabel: "合成夹具（非官方出处）",
    snippet: "对乙酰氨基酚（PARACETAMOL）",
    code: "PARACETAMOL",
    identityKind: "drug",
    releaseId: "rel-1",
    contentSha256: "a".repeat(64),
    originalSource: "synthetic",
    keywordScore: 1,
    vectorScore: null,
    weightedScore: 1,
    isL4Candidate: false,
    assistanceOnly: true,
    ...overrides,
  };
}

function proposed(
  overrides: Partial<ProposedMedicationCandidate> = {},
): ProposedMedicationCandidate {
  return {
    candidateId: "l4:rel-1:drug:PARACETAMOL",
    kind: "WESTERN_DRUG",
    code: "PARACETAMOL",
    displayName: "对乙酰氨基酚",
    evidence: [evidence()],
    ...overrides,
  };
}

describe("medication candidate domain", () => {
  it("requires confirmed active conditions on the current encounter", () => {
    expect(
      encounterConfirmedDiagnoses(
        [
          condition({ encounterId: "other" }),
          condition({
            id: "prov",
            verificationStatus: "provisional",
          }),
          condition(),
        ],
        "encounter-1",
      ),
    ).toHaveLength(1);
  });

  it("abstains when the current encounter has no confirmed diagnosis", () => {
    const result = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [],
      proposed: [proposed()],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(result.candidates).toEqual([]);
    expect(result.abstention?.code).toBe("NO_CONFIRMED_DIAGNOSIS");
    expect(result.draftOnly).toBe(true);
    expect(result.formalState).toBe("blocked");
  });

  it("evaluates mixed western and TCM proposal alternatives separately", () => {
    const result = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [
        proposed(),
        proposed({
          candidateId: "l4:herb:gancao",
          kind: "TCM_HERB",
          code: "gancao",
          displayName: "甘草",
          herbAmountG: "6",
          herbProcessing: "RAW",
          herbProcessingSourceVersion: tcmProcessingCatalogVersion,
          evidence: [
            evidence({
              evidenceId: "rel-1:herb:gancao",
              identityKind: "herb",
              code: "gancao",
              title: "甘草",
            }),
          ],
        }),
      ],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(result.abstention).toBeNull();
    expect(result.candidates).toHaveLength(2);
    expect(
      result.candidates.map((item) =>
        item.safety.findings.some(
          (finding) => finding.code === "CROSS_FORMULARY_UNAVAILABLE",
        ),
      ),
    ).toEqual([false, false]);
    expect(result.candidates[0]?.kind).toBe("WESTERN_DRUG");
    expect(result.candidates[1]?.kind).toBe("TCM_HERB");
    expect(result.candidates[1]?.safety.l4SafetyPassed).toBe(false);
  });

  it("abstains a TCM candidate when a current western medication is already in use", () => {
    const result = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [
        proposed({
          candidateId: "l4:herb:gancao",
          kind: "TCM_HERB",
          code: "gancao",
          displayName: "甘草",
          herbAmountG: "6",
          herbProcessing: "RAW",
          herbProcessingSourceVersion: tcmProcessingCatalogVersion,
          evidence: [
            evidence({
              identityKind: "herb",
              code: "gancao",
              title: "甘草",
            }),
          ],
        }),
      ],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
      backgroundIngredients: [
        {
          source: "CURRENT_MEDICATION",
          code: "AMOXICILLIN",
          side: "WESTERN",
        },
      ],
    });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.selectable).toBe(false);
    expect(result.candidates[0]?.safety.l4SafetyPassed).toBe(false);
    expect(result.candidates[0]?.safety.findings[0]?.code).toBe(
      "CROSS_FORMULARY_UNAVAILABLE",
    );
  });

  it("abstains a western candidate when the current draft already has a TCM herb", () => {
    const result = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [proposed()],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
      backgroundIngredients: [{ source: "DRAFT", code: "gancao", side: "TCM" }],
    });
    expect(result.candidates[0]?.selectable).toBe(false);
    expect(result.candidates[0]?.safety.findings[0]?.code).toBe(
      "CROSS_FORMULARY_UNAVAILABLE",
    );
  });

  it("abstains a TCM patent candidate without expandable composition", () => {
    const result = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [
        proposed({
          candidateId: "l4:patent:pudilan",
          code: "PUDILAN",
          displayName: "蒲地蓝",
          knowledgeDrugType: "TCM_PATENT",
        }),
      ],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(result.candidates[0]?.selectable).toBe(false);
    expect(result.candidates[0]?.safety.l4SafetyPassed).toBe(false);
    expect(result.candidates[0]?.safety.findings[0]?.code).toBe(
      "CROSS_FORMULARY_INGREDIENT_UNEXPANDED",
    );
    expect(result.candidates[0]?.safety.engineVersion).toBe(
      "cross-formulary-mix-v1",
    );
  });

  it("changes inputHash when candidate knowledge classification or cross-check pack identity changes", () => {
    const baseline = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [proposed()],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    const classified = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [proposed({ knowledgeDrugType: "TCM_PATENT" })],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    const knowledgeVersion = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [
        proposed({
          evidence: [
            evidence({ version: "wp32-v2", contentSha256: "b".repeat(64) }),
          ],
        }),
      ],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    const otherPack = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [proposed()],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
      crossCheckPack: {
        rulePackId: "clinic.p0.cross-check",
        rulePackVersion: "1",
        contentHash: "c".repeat(64),
        signed: false,
        productionPinned: false,
        coverage: "NOT_COVERED",
        hasPairwiseCoverage: false,
      },
    });
    const replay = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [proposed()],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(classified.inputHash).not.toBe(baseline.inputHash);
    expect(knowledgeVersion.inputHash).not.toBe(baseline.inputHash);
    expect(otherPack.inputHash).not.toBe(baseline.inputHash);
    expect(replay.inputHash).toBe(baseline.inputHash);
  });

  it("fails closed when current medications are not established", () => {
    const result = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [proposed()],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
      currentMedicationNotEstablished: true,
    });
    expect(result.candidates[0]?.selectable).toBe(false);
    expect(result.candidates[0]?.safety.l4SafetyPassed).toBe(false);
    expect(result.candidates[0]?.safety.findings[0]?.code).toBe(
      "CROSS_FORMULARY_INGREDIENT_UNEXPANDED",
    );
  });

  it("does not treat TCM engine PASS as an L4 safety pass", () => {
    expect(l4OutcomeForTcm("PASS")).toEqual({
      l4Overall: "ABSTAINED",
      l4SafetyPassed: false,
      selectable: true,
    });
    const snap = snapshot();
    const result = assembleMedicationCandidateResult({
      snapshot: {
        ...snap,
        patientContext: {
          ...snap.patientContext,
          pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
        },
      },
      diagnoses: [condition()],
      proposed: [
        proposed({
          candidateId: "l4:herb:gancao",
          kind: "TCM_HERB",
          code: "gancao",
          displayName: "甘草",
          herbAmountG: "6",
          herbProcessing: "RAW",
          herbProcessingSourceVersion: tcmProcessingCatalogVersion,
          evidence: [
            evidence({
              identityKind: "herb",
              code: "gancao",
              title: "甘草",
              displayLabel: "合成夹具（非官方出处）",
            }),
          ],
        }),
      ],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.safety.engineOverall).toBe("PASS");
    expect(result.candidates[0]?.safety.l4SafetyPassed).toBe(false);
    expect(result.candidates[0]?.safety.l4Overall).toBe("ABSTAINED");
    expect(result.candidates[0]?.safety.rulePackProductionPinned).toBe(false);
    expect(result.candidates[0]?.selectable).toBe(true);
    expect(result.tcmPackProductionPinned).toBe(false);
  });

  it("marks allergy-blocked western candidates unselectable", () => {
    const result = assembleMedicationCandidateResult({
      snapshot: snapshot([penicillinAllergy()]),
      diagnoses: [condition()],
      proposed: [
        proposed({
          candidateId: "l4:drug:AMOXICILLIN",
          code: "AMOXICILLIN",
          displayName: "阿莫西林",
          catalogBoundUsage: {
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "7",
          },
          evidence: [
            evidence({
              code: "AMOXICILLIN",
              title: "阿莫西林",
            }),
          ],
        }),
      ],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(result.candidates[0]?.safety.l4Overall).toBe("BLOCKED");
    expect(result.candidates[0]?.selectable).toBe(false);
    expect(result.candidates[0]?.draftOnly).toBe(true);
  });

  it("keeps synthetic evidence labeled as a fixture, not an official leaflet", () => {
    const result = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [proposed()],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(result.candidates[0]?.evidence[0]?.sourceType).toBe(
      "SYNTHETIC_TEST_ONLY",
    );
    expect(result.candidates[0]?.evidence[0]?.displayLabel).toBe(
      "合成夹具（非官方出处）",
    );
    expect(result.candidates[0]?.evidence[0]?.knowledgeDomain).toBe(
      "KB-SYNTHETIC-TEST",
    );
    expect(result.candidates[0]?.evidence[0]?.isL4Candidate).toBe(false);
  });

  it("caps proposals at four items", () => {
    expect(capMedicationCandidates([1, 2, 3, 4, 5, 6])).toEqual([1, 2, 3, 4]);
  });

  it("maps western engine PASS to selectable L4 assistance, never a signed act", () => {
    expect(l4OutcomeForWestern("PASS")).toEqual({
      l4Overall: "PASS",
      l4SafetyPassed: true,
      selectable: true,
    });
  });

  it("rejects contradictory selectable+BLOCKED candidates before draft write", () => {
    const contradictory: MedicationCandidateItem = {
      candidateId: "l4:contradiction",
      kind: "WESTERN_DRUG",
      code: "AMOXICILLIN",
      displayName: "阿莫西林",
      catalogItemId: "cat-1",
      evidence: [],
      safety: {
        engineVersion: "1",
        rulePackId: "p0",
        rulePackVersion: "1",
        rulePackContentHash: "a".repeat(64),
        rulePackProductionPinned: false,
        engineOverall: "BLOCKED",
        l4Overall: "BLOCKED",
        l4SafetyPassed: false,
        findings: [],
      },
      selectable: true,
      draftOnly: true,
      formalState: "blocked",
      isL4: true,
      assistanceOnly: true,
    };
    expect(candidateIsSelectableForDraft(contradictory)).toBe(false);
  });

  it("expands a formula and runs incompatibility on the herb list, never as L4 pass", () => {
    const snap = snapshot();
    const result = assembleMedicationCandidateResult({
      snapshot: {
        ...snap,
        patientContext: {
          ...snap.patientContext,
          pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
        },
      },
      diagnoses: [condition()],
      proposed: [
        proposed({
          candidateId: "l4:formula:incompat",
          kind: "TCM_FORMULA",
          code: "CLINIC-INCOMPAT",
          displayName: "甘草甘遂方",
          formulaComposition: [
            {
              herbCode: "gancao",
              herbName: "甘草",
              amountG: "6",
              processing: "RAW",
              processingSourceVersion: tcmProcessingCatalogVersion,
            },
            {
              herbCode: "gansui",
              herbName: "甘遂",
              amountG: "1.5",
              processing: "PREPARED",
              processingSourceVersion: tcmProcessingCatalogVersion,
            },
          ],
          evidence: [
            evidence({
              identityKind: "formula",
              code: "CLINIC-INCOMPAT",
              title: "甘草甘遂方",
            }),
          ],
        }),
      ],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.safety.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_EIGHTEEN_INCOMPATIBLES",
          code: "EIGHTEEN_INCOMPATIBLE_MATCH",
        }),
      ]),
    );
    expect(result.candidates[0]?.safety.engineOverall).toBe("BLOCKED");
    expect(result.candidates[0]?.safety.l4SafetyPassed).toBe(false);
    expect(result.candidates[0]?.selectable).toBe(false);
    expect(result.candidates[0]?.draftOnly).toBe(true);
    expect(result.candidates[0]?.formalState).toBe("blocked");
    expect(result.tcmPackProductionPinned).toBe(false);
  });

  it("accumulates same-substance formula lines instead of evaluating a formula name", () => {
    const snap = snapshot();
    const result = assembleMedicationCandidateResult({
      snapshot: {
        ...snap,
        patientContext: {
          ...snap.patientContext,
          pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
        },
      },
      diagnoses: [condition()],
      proposed: [
        proposed({
          candidateId: "l4:formula:dup",
          kind: "TCM_FORMULA",
          code: "CLINIC-DUP",
          displayName: "桂枝重复方",
          formulaComposition: [
            {
              herbCode: "guangui",
              herbName: "官桂",
              amountG: "3",
              processing: "RAW",
              processingSourceVersion: tcmProcessingCatalogVersion,
            },
            {
              herbCode: "rougui",
              herbName: "肉桂",
              amountG: "3",
              processing: "RAW",
              processingSourceVersion: tcmProcessingCatalogVersion,
            },
          ],
        }),
      ],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(result.candidates[0]?.safety.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          checkKind: "TCM_DUPLICATE_HERB",
          code: "TCM_DUPLICATE_HERB_IN_PRESCRIPTION",
        }),
      ]),
    );
    expect(result.candidates[0]?.safety.l4SafetyPassed).toBe(false);
  });

  it("abstains a formula without inventing 9g when amount or processing is missing", () => {
    const unnamed = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [
        proposed({
          candidateId: "l4:formula:name-only",
          kind: "TCM_FORMULA",
          code: "CLINIC-COLD",
          displayName: "感冒方",
        }),
      ],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(unnamed.candidates[0]?.safety.engineOverall).toBe("ABSTAINED");
    expect(unnamed.candidates[0]?.safety.l4SafetyPassed).toBe(false);
    expect(unnamed.candidates[0]?.safety.findings[0]?.code).toBe(
      "TCM_FORMULA_COMPOSITION_UNEXPANDED",
    );
    expect(JSON.stringify(unnamed.candidates[0]?.safety)).not.toContain('"9"');

    const missingAmount = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [
        proposed({
          candidateId: "l4:formula:no-dose",
          kind: "TCM_FORMULA",
          code: "CLINIC-COLD",
          displayName: "感冒方",
          formulaComposition: [
            {
              herbCode: "gancao",
              herbName: "甘草",
              processing: "RAW",
            },
          ],
        }),
      ],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(missingAmount.candidates[0]?.safety.findings[0]?.code).toBe(
      "TCM_AMOUNT_NOT_ESTABLISHED",
    );

    const missingProcessing = assembleMedicationCandidateResult({
      snapshot: snapshot(),
      diagnoses: [condition()],
      proposed: [
        proposed({
          candidateId: "l4:formula:no-process",
          kind: "TCM_FORMULA",
          code: "CLINIC-COLD",
          displayName: "感冒方",
          formulaComposition: [
            {
              herbCode: "gancao",
              herbName: "甘草",
              amountG: "6",
            },
          ],
        }),
      ],
      westernPack,
      tcmPack,
      patientId: "patient-1",
      encounterId: "encounter-1",
    });
    expect(missingProcessing.candidates[0]?.safety.findings[0]?.code).toBe(
      "TCM_PROCESSING_NOT_ESTABLISHED",
    );
  });
});
