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

  it("fail-closes mixed western and TCM proposals without a cross-check pack", () => {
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
    expect(result.candidates).toEqual([]);
    expect(result.abstention?.code).toBe("CROSS_FORMULARY_UNAVAILABLE");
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
});
