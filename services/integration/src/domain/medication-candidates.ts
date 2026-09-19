import { hashCanonicalJson } from "./canonical-json-hash.js";
import {
  isConfirmedConditionFact,
  type ConditionDto,
} from "./clinical-history.js";
import type { DrugCatalogItem } from "./drug-catalog.js";
import type { KnowledgeEvidencePackItem } from "./knowledge-retrieval.js";
import type { DrugIndication } from "./knowledge-drug-instruction.js";
import {
  adultDosageAppliesToPatient,
  matchInstructionIndications,
} from "./medication-candidate-applicability.js";
import {
  evaluatePrescriptionSafety,
  type PatientSafetyContext,
  type PrescriptionSafetyEvaluation,
  type SafetyOverallOutcome,
  type SafetyRulePack,
} from "./prescription-safety.js";
import { safetyEngineVersion } from "./prescription-safety.js";
import type { SafetyFactSnapshot } from "./safety-fact-snapshot.js";
import {
  evaluateTcmPrescriptionSafety,
  tcmSafetyEngineVersion,
  type TcmPrescriptionSafetyEvaluation,
  type TcmSafetyOverallOutcome,
  type TcmSafetyRulePack,
} from "./tcm-prescription-safety.js";
import {
  expandTcmCandidateForSafety,
  type TcmFormulaCompositionLine,
  type TcmFormulaExpansionFailureCode,
} from "./tcm-formula-expansion.js";
import {
  crossFormularyEngineVersion,
  evaluateCrossFormularyMix,
  type CrossFormularyAbstentionCode,
  type CrossFormularyIngredient,
  type CrossFormularyPackPin,
} from "./cross-formulary.js";
import { unsignedCrossCheckSafetyIdentity } from "./cross-check-rule-pack-cosign.js";

export const l4MedicationCandidateMax = 4;
export const l4SoftwareSliceId = "aci-0232-wp32-software-slice";
export const l4SyntheticProposerVersion = "synthetic-medication-proposer-v1";
export const l4PromptVersion = "l4-medication-candidate-name-only-v1";

export const medicationCandidateKinds = [
  "WESTERN_DRUG",
  "TCM_HERB",
  "TCM_FORMULA",
] as const;

export type MedicationCandidateKind = (typeof medicationCandidateKinds)[number];

export const medicationCandidateAbstentionCodes = [
  "NO_CONFIRMED_DIAGNOSIS",
  "INSUFFICIENT_EVIDENCE",
  "CROSS_FORMULARY_UNAVAILABLE",
  "KNOWLEDGE_UNAVAILABLE",
  "SAFETY_ENGINE_UNAVAILABLE",
] as const;

export type MedicationCandidateAbstentionCode =
  (typeof medicationCandidateAbstentionCodes)[number];

export interface ProposedMedicationCandidate {
  candidateId: string;
  kind: MedicationCandidateKind;
  code: string;
  displayName: string;
  evidence: KnowledgeEvidencePackItem[];
  catalogItemId?: string;
  instructionStatus?: "CONFIRMED" | "NOT_ESTABLISHED" | undefined;
  catalogBoundUsage?: {
    doseAmount: string;
    doseUnit: "mg" | "mcg" | "g" | "mL" | "IU" | "unit";
    route: "oral" | "iv" | "im" | "sc" | "topical" | "inhale" | "rectal";
    frequency: "once" | "bid" | "tid" | "qid" | "qhs" | "prn" | "q8h";
    durationDays?: string | undefined;
  };
  indications?: readonly DrugIndication[];
  herbAmountG?: string;
  herbProcessing?: string;
  herbProcessingSourceVersion?: string;
  formulaComposition?: readonly TcmFormulaCompositionLine[];
  tcmCatalogBindFailure?: TcmFormulaExpansionFailureCode;
  knowledgeDrugType?: "WESTERN" | "TCM_PATENT";
}

export interface MedicationCandidateSafetySummary {
  engineVersion: string;
  rulePackId: string;
  rulePackVersion: string;
  rulePackContentHash: string;
  rulePackProductionPinned: boolean;
  engineOverall: SafetyOverallOutcome | TcmSafetyOverallOutcome;
  l4Overall: SafetyOverallOutcome;
  l4SafetyPassed: boolean;
  findings: Array<{ checkKind: string; outcome: string; code: string }>;
}

export interface MedicationCandidateItem {
  candidateId: string;
  kind: MedicationCandidateKind;
  code: string;
  displayName: string;
  catalogItemId: string | null;
  evidence: KnowledgeEvidencePackItem[];
  safety: MedicationCandidateSafetySummary;
  instructionStatus?: "CONFIRMED" | "NOT_ESTABLISHED" | undefined;
  dosageInstruction?: {
    doseAmount: string;
    doseUnit: string;
    route: string;
    frequency: string;
    durationDays?: string | undefined;
  };
  selectable: boolean;
  draftOnly: true;
  formalState: "blocked";
  isL4: true;
  assistanceOnly: true;
}

export interface MedicationCandidateAbstention {
  code: MedicationCandidateAbstentionCode;
  message: string;
}

export interface MedicationCandidateResult {
  state: "ready" | "abstained" | "degraded";
  draftOnly: true;
  formalState: "blocked";
  isL4: true;
  assistanceOnly: true;
  tcmPackProductionPinned: false;
  softwareSliceId: typeof l4SoftwareSliceId;
  proposer: {
    id: string;
    version: string;
    liveLlm: false;
  };
  promptVersion: typeof l4PromptVersion;
  snapshotHash: string;
  inputHash: string;
  outputHash: string;
  candidates: MedicationCandidateItem[];
  abstention: MedicationCandidateAbstention | null;
  knowledgeDegraded: boolean;
}

const ABSTENTION_MESSAGES: Record<MedicationCandidateAbstentionCode, string> = {
  NO_CONFIRMED_DIAGNOSIS:
    "当前接诊没有已确认诊断，不能生成用药候选。请先确认诊断，或继续手工开方。",
  INSUFFICIENT_EVIDENCE:
    "现行已审核知识不足以提出用药候选。系统不会编造药名。请继续手工开方。",
  CROSS_FORMULARY_UNAVAILABLE:
    "中西药并用缺少跨药种安全规则包，不能输出 L4 安全通过。请分别手工开方或等待跨药种规则授权。",
  KNOWLEDGE_UNAVAILABLE:
    "知识检索暂不可用，未生成用药候选。手工开方、签方、收费和发药仍可继续。",
  SAFETY_ENGINE_UNAVAILABLE:
    "安全规则引擎暂不可用，未生成用药候选。手工开方仍可继续。",
};

export function encounterConfirmedDiagnoses(
  conditions: readonly ConditionDto[],
  encounterId: string,
): ConditionDto[] {
  return conditions.filter(
    (item) =>
      isConfirmedConditionFact(item) && item.encounterId === encounterId,
  );
}

export function diagnosisQueryText(diagnoses: readonly ConditionDto[]): string {
  return diagnoses
    .flatMap((item) =>
      item.code.map((coding) =>
        [coding.display, coding.code].filter(Boolean).join(" "),
      ),
    )
    .filter((part) => part.trim().length > 0)
    .join(" ")
    .trim();
}

export function isWesternCandidateKind(kind: MedicationCandidateKind): boolean {
  return kind === "WESTERN_DRUG";
}

export function isTcmCandidateKind(kind: MedicationCandidateKind): boolean {
  return kind === "TCM_HERB" || kind === "TCM_FORMULA";
}

export function isMixedFormulary(
  proposed: readonly Pick<ProposedMedicationCandidate, "kind">[],
): boolean {
  return (
    proposed.some((item) => isWesternCandidateKind(item.kind)) &&
    proposed.some((item) => isTcmCandidateKind(item.kind))
  );
}

export function medicationCandidateAbstention(
  code: MedicationCandidateAbstentionCode,
): MedicationCandidateAbstention {
  return { code, message: ABSTENTION_MESSAGES[code] };
}

export function emptyMedicationCandidateResult(input: {
  snapshotHash: string;
  inputHash: string;
  abstention: MedicationCandidateAbstention;
  knowledgeDegraded?: boolean;
  proposerId?: string;
  proposerVersion?: string;
}): MedicationCandidateResult {
  const result: MedicationCandidateResult = {
    state: input.knowledgeDegraded ? "degraded" : "abstained",
    draftOnly: true,
    formalState: "blocked",
    isL4: true,
    assistanceOnly: true,
    tcmPackProductionPinned: false,
    softwareSliceId: l4SoftwareSliceId,
    proposer: {
      id: input.proposerId ?? l4SyntheticProposerVersion,
      version: input.proposerVersion ?? l4SyntheticProposerVersion,
      liveLlm: false,
    },
    promptVersion: l4PromptVersion,
    snapshotHash: input.snapshotHash,
    inputHash: input.inputHash,
    outputHash: "",
    candidates: [],
    abstention: input.abstention,
    knowledgeDegraded: input.knowledgeDegraded === true,
  };
  return {
    ...result,
    outputHash: hashCanonicalJson(resultWithoutOutputHash(result)),
  };
}

function resultWithoutOutputHash(
  result: MedicationCandidateResult,
): Omit<MedicationCandidateResult, "outputHash"> {
  const { outputHash: _outputHash, ...rest } = result;
  void _outputHash;
  return rest;
}

export function capMedicationCandidates<T>(items: readonly T[]): T[] {
  return items.slice(0, l4MedicationCandidateMax);
}

export function l4OutcomeForWestern(engineOverall: SafetyOverallOutcome): {
  l4Overall: SafetyOverallOutcome;
  l4SafetyPassed: boolean;
  selectable: boolean;
} {
  return {
    l4Overall: engineOverall,
    l4SafetyPassed: engineOverall === "PASS",
    selectable: engineOverall !== "BLOCKED",
  };
}

export function l4OutcomeForTcm(engineOverall: TcmSafetyOverallOutcome): {
  l4Overall: SafetyOverallOutcome;
  l4SafetyPassed: false;
  selectable: boolean;
} {
  if (engineOverall === "BLOCKED") {
    return {
      l4Overall: "BLOCKED",
      l4SafetyPassed: false,
      selectable: false,
    };
  }
  return {
    l4Overall: "ABSTAINED",
    l4SafetyPassed: false,
    selectable: true,
  };
}

function westernSafetyLine(candidate: ProposedMedicationCandidate) {
  return {
    lineId: candidate.candidateId,
    drugCode: candidate.code,
    allergenCodes: [] as string[],
    ...(candidate.catalogBoundUsage
      ? {
          doseAmount: candidate.catalogBoundUsage.doseAmount,
          doseUnit: candidate.catalogBoundUsage.doseUnit,
          route: candidate.catalogBoundUsage.route,
          frequency: candidate.catalogBoundUsage.frequency,
          durationDays: candidate.catalogBoundUsage.durationDays,
        }
      : {}),
  };
}

function tcmExpansionSafetyItem(input: {
  candidate: ProposedMedicationCandidate;
  tcmPack: TcmSafetyRulePack;
  code: string;
}): MedicationCandidateItem {
  const outcome = l4OutcomeForTcm("ABSTAINED");
  return {
    candidateId: input.candidate.candidateId,
    kind: input.candidate.kind,
    code: input.candidate.code,
    displayName: input.candidate.displayName,
    catalogItemId: input.candidate.catalogItemId ?? null,
    evidence: input.candidate.evidence,
    safety: {
      engineVersion: tcmSafetyEngineVersion,
      rulePackId: input.tcmPack.rulePackId,
      rulePackVersion: input.tcmPack.rulePackVersion,
      rulePackContentHash: input.tcmPack.contentHash,
      rulePackProductionPinned: false,
      engineOverall: "ABSTAINED",
      l4Overall: outcome.l4Overall,
      l4SafetyPassed: false,
      findings: [
        {
          checkKind: "TCM_FORMULA_EXPANSION",
          outcome: "ABSTAIN",
          code: input.code,
        },
      ],
    },
    selectable: false,
    draftOnly: true,
    formalState: "blocked",
    isL4: true,
    assistanceOnly: true,
  };
}

function findingSummary(
  evaluation: PrescriptionSafetyEvaluation | TcmPrescriptionSafetyEvaluation,
): Array<{ checkKind: string; outcome: string; code: string }> {
  return evaluation.findings.map((item) => ({
    checkKind: item.checkKind,
    outcome: item.outcome,
    code: item.code,
  }));
}

function applyWesternApplicabilityGate(
  item: MedicationCandidateItem,
  input: {
    confirmedDiagnoses: readonly { system: string; code: string }[];
    indications?: readonly DrugIndication[];
    ageYears?: number;
  },
): MedicationCandidateItem {
  if (item.safety.l4Overall === "BLOCKED") {
    return item;
  }
  const extra: Array<{ checkKind: string; outcome: string; code: string }> = [];
  let selectable = item.selectable;
  if (input.indications) {
    const indication = matchInstructionIndications({
      confirmedDiagnoses: input.confirmedDiagnoses,
      indications: input.indications,
    });
    if (indication.outcome === "ABSTAIN") {
      selectable = false;
      extra.push({
        checkKind: "CATALOG",
        outcome: "ABSTAIN",
        code: indication.code,
      });
    }
  }
  if (item.dosageInstruction) {
    const dosage = adultDosageAppliesToPatient({
      ...(input.ageYears !== undefined ? { ageYears: input.ageYears } : {}),
    });
    if (dosage.outcome === "ABSTAIN") {
      selectable = false;
      extra.push({
        checkKind: "AGE",
        outcome: "ABSTAIN",
        code: dosage.code,
      });
    }
  }
  if (extra.length === 0) {
    return item;
  }
  return {
    ...item,
    selectable,
    safety: {
      ...item.safety,
      l4Overall: "ABSTAINED",
      l4SafetyPassed: false,
      findings: [...item.safety.findings, ...extra],
    },
  };
}

function candidateCrossFormularyIngredients(
  candidate: ProposedMedicationCandidate,
): { unexpanded: boolean; ingredients: CrossFormularyIngredient[] } {
  if (candidate.knowledgeDrugType === "TCM_PATENT") {
    return { unexpanded: true, ingredients: [] };
  }
  if (candidate.kind === "WESTERN_DRUG") {
    return {
      unexpanded: false,
      ingredients: [
        { source: "CANDIDATE", code: candidate.code, side: "WESTERN" },
      ],
    };
  }
  if (candidate.kind === "TCM_HERB") {
    return {
      unexpanded: false,
      ingredients: [{ source: "CANDIDATE", code: candidate.code, side: "TCM" }],
    };
  }
  if (
    candidate.tcmCatalogBindFailure ||
    !candidate.formulaComposition?.length
  ) {
    return { unexpanded: true, ingredients: [] };
  }
  return {
    unexpanded: false,
    ingredients: candidate.formulaComposition.map((line) => ({
      source: "CANDIDATE" as const,
      code: line.herbCode,
      side: "TCM" as const,
    })),
  };
}

function crossFormularySafetyItem(input: {
  candidate: ProposedMedicationCandidate;
  code: CrossFormularyAbstentionCode;
}): MedicationCandidateItem {
  const pack = unsignedCrossCheckSafetyIdentity();
  return {
    candidateId: input.candidate.candidateId,
    kind: input.candidate.kind,
    code: input.candidate.code,
    displayName: input.candidate.displayName,
    catalogItemId: input.candidate.catalogItemId ?? null,
    evidence: input.candidate.evidence,
    safety: {
      engineVersion: crossFormularyEngineVersion,
      rulePackId: pack.rulePackId,
      rulePackVersion: pack.rulePackVersion,
      rulePackContentHash: pack.contentHash,
      rulePackProductionPinned: false,
      engineOverall: "ABSTAINED",
      l4Overall: "ABSTAINED",
      l4SafetyPassed: false,
      findings: [
        {
          checkKind: "CROSS_FORMULARY_MIX",
          outcome: "ABSTAIN",
          code: input.code,
        },
      ],
    },
    selectable: false,
    draftOnly: true,
    formalState: "blocked",
    isL4: true,
    assistanceOnly: true,
  };
}

function candidateMixIsUnexpanded(input: {
  candidate: ProposedMedicationCandidate;
  extractedUnexpanded: boolean;
  background: readonly CrossFormularyIngredient[];
  backgroundUnexpanded?: boolean;
}): boolean {
  if (input.backgroundUnexpanded === true) {
    return true;
  }
  if (input.candidate.knowledgeDrugType === "TCM_PATENT") {
    return true;
  }
  if (!input.extractedUnexpanded) {
    return false;
  }
  const hasWesternBackground = input.background.some(
    (item) => item.side === "WESTERN",
  );
  const hasTcmBackground = input.background.some((item) => item.side === "TCM");
  if (hasWesternBackground && input.candidate.kind !== "WESTERN_DRUG") {
    return true;
  }
  if (hasTcmBackground && input.candidate.kind === "WESTERN_DRUG") {
    return true;
  }
  return false;
}

export function evaluateProposedMedicationCandidate(input: {
  candidate: ProposedMedicationCandidate;
  patientId: string;
  encounterId: string;
  patientContext: PatientSafetyContext;
  westernPack: SafetyRulePack;
  tcmPack: TcmSafetyRulePack;
  confirmedDiagnoses?: readonly { system: string; code: string }[];
  backgroundIngredients?: readonly CrossFormularyIngredient[];
  backgroundUnexpanded?: boolean;
  currentMedicationNotEstablished?: boolean;
  crossCheckPack?: CrossFormularyPackPin;
}): MedicationCandidateItem {
  const extracted = candidateCrossFormularyIngredients(input.candidate);
  const background = input.backgroundIngredients ?? [];
  const mix = evaluateCrossFormularyMix({
    background,
    candidate: extracted.ingredients,
    unexpanded: candidateMixIsUnexpanded({
      candidate: input.candidate,
      extractedUnexpanded: extracted.unexpanded,
      background,
      ...(input.backgroundUnexpanded === true
        ? { backgroundUnexpanded: true }
        : {}),
    }),
    ...(input.currentMedicationNotEstablished === true
      ? { currentMedicationNotEstablished: true }
      : {}),
    pack: input.crossCheckPack ?? unsignedCrossCheckSafetyIdentity(),
  });
  if (mix.outcome === "ABSTAIN") {
    return crossFormularySafetyItem({
      candidate: input.candidate,
      code: mix.code,
    });
  }
  if (isWesternCandidateKind(input.candidate.kind)) {
    const evaluation = evaluatePrescriptionSafety(
      {
        patientId: input.patientId,
        encounterId: input.encounterId,
        actorQualification: "PHYSICIAN",
        patientContext: input.patientContext,
        lines: [westernSafetyLine(input.candidate)],
      },
      input.westernPack,
    );
    const outcome = l4OutcomeForWestern(evaluation.overallOutcome);
    const item: MedicationCandidateItem = {
      candidateId: input.candidate.candidateId,
      kind: input.candidate.kind,
      code: input.candidate.code,
      displayName: input.candidate.displayName,
      catalogItemId: input.candidate.catalogItemId ?? null,
      evidence: input.candidate.evidence,
      ...(input.candidate.instructionStatus !== undefined
        ? { instructionStatus: input.candidate.instructionStatus }
        : {}),
      ...(input.candidate.catalogBoundUsage
        ? {
            dosageInstruction: {
              doseAmount: input.candidate.catalogBoundUsage.doseAmount,
              doseUnit: input.candidate.catalogBoundUsage.doseUnit,
              route: input.candidate.catalogBoundUsage.route,
              frequency: input.candidate.catalogBoundUsage.frequency,
              ...(input.candidate.catalogBoundUsage.durationDays
                ? {
                    durationDays:
                      input.candidate.catalogBoundUsage.durationDays,
                  }
                : {}),
            },
          }
        : {}),
      safety: {
        engineVersion: evaluation.engineVersion,
        rulePackId: evaluation.rulePackId,
        rulePackVersion: evaluation.rulePackVersion,
        rulePackContentHash: evaluation.rulePackContentHash,
        rulePackProductionPinned: true,
        engineOverall: evaluation.overallOutcome,
        l4Overall: outcome.l4Overall,
        l4SafetyPassed: outcome.l4SafetyPassed,
        findings: findingSummary(evaluation),
      },
      selectable: outcome.selectable,
      draftOnly: true,
      formalState: "blocked",
      isL4: true,
      assistanceOnly: true,
    };
    return applyWesternApplicabilityGate(item, {
      confirmedDiagnoses: input.confirmedDiagnoses ?? [],
      ...(input.candidate.indications
        ? { indications: input.candidate.indications }
        : {}),
      ...(input.patientContext.ageYears !== undefined
        ? { ageYears: input.patientContext.ageYears }
        : {}),
    });
  }

  const expansion = input.candidate.tcmCatalogBindFailure
    ? { ok: false as const, code: input.candidate.tcmCatalogBindFailure }
    : expandTcmCandidateForSafety(input.candidate);
  if (!expansion.ok) {
    return tcmExpansionSafetyItem({
      candidate: input.candidate,
      tcmPack: input.tcmPack,
      code: expansion.code,
    });
  }
  const evaluation = evaluateTcmPrescriptionSafety(
    {
      patientId: input.patientId,
      encounterId: input.encounterId,
      actorQualification: "PHYSICIAN",
      pregnancyLactation: input.patientContext.pregnancyLactation,
      herbs: expansion.herbs,
    },
    input.tcmPack,
  );
  const outcome = l4OutcomeForTcm(evaluation.overallOutcome);
  return {
    candidateId: input.candidate.candidateId,
    kind: input.candidate.kind,
    code: input.candidate.code,
    displayName: input.candidate.displayName,
    catalogItemId: input.candidate.catalogItemId ?? null,
    evidence: input.candidate.evidence,
    safety: {
      engineVersion: evaluation.engineVersion,
      rulePackId: evaluation.rulePackId,
      rulePackVersion: evaluation.rulePackVersion,
      rulePackContentHash: evaluation.rulePackContentHash,
      rulePackProductionPinned: false,
      engineOverall: evaluation.overallOutcome,
      l4Overall: outcome.l4Overall,
      l4SafetyPassed: outcome.l4SafetyPassed,
      findings: findingSummary(evaluation),
    },
    selectable: outcome.selectable,
    draftOnly: true,
    formalState: "blocked",
    isL4: true,
    assistanceOnly: true,
  };
}

function optionalProposer(input: {
  proposerId?: string;
  proposerVersion?: string;
}) {
  return {
    ...(input.proposerId ? { proposerId: input.proposerId } : {}),
    ...(input.proposerVersion
      ? { proposerVersion: input.proposerVersion }
      : {}),
  };
}

export function assembleMedicationCandidateResult(input: {
  snapshot: SafetyFactSnapshot;
  diagnoses: readonly ConditionDto[];
  proposed: readonly ProposedMedicationCandidate[];
  westernPack: SafetyRulePack;
  tcmPack: TcmSafetyRulePack;
  patientId: string;
  encounterId: string;
  proposerId?: string;
  proposerVersion?: string;
  backgroundIngredients?: readonly CrossFormularyIngredient[];
  backgroundUnexpanded?: boolean;
  currentMedicationNotEstablished?: boolean;
  crossCheckPack?: CrossFormularyPackPin;
}): MedicationCandidateResult {
  const crossCheckPack =
    input.crossCheckPack ?? unsignedCrossCheckSafetyIdentity();
  const inputHash = hashCanonicalJson({
    snapshotHash: input.snapshot.inputHash,
    diagnosisCodes: input.diagnoses.flatMap((item) =>
      item.code.map((coding) => `${coding.system}|${coding.code}`),
    ),
    proposed: input.proposed.map((item) => ({
      candidateId: item.candidateId,
      kind: item.kind,
      code: item.code,
      knowledgeDrugType: item.knowledgeDrugType ?? null,
      knowledgeReleaseId: item.evidence[0]?.releaseId ?? null,
      knowledgeVersion: item.evidence[0]?.version ?? null,
      knowledgeContentSha256: item.evidence[0]?.contentSha256 ?? null,
      ...(item.herbAmountG ? { herbAmountG: item.herbAmountG } : {}),
      ...(item.herbProcessing ? { herbProcessing: item.herbProcessing } : {}),
      ...(item.herbProcessingSourceVersion
        ? { herbProcessingSourceVersion: item.herbProcessingSourceVersion }
        : {}),
      ...(item.formulaComposition
        ? { formulaComposition: item.formulaComposition }
        : {}),
      ...(item.tcmCatalogBindFailure
        ? { tcmCatalogBindFailure: item.tcmCatalogBindFailure }
        : {}),
    })),
    westernPackHash: input.westernPack.contentHash,
    tcmPackHash: input.tcmPack.contentHash,
    crossCheckPack: {
      rulePackId: crossCheckPack.rulePackId,
      rulePackVersion: crossCheckPack.rulePackVersion,
      contentHash: crossCheckPack.contentHash,
      signed: crossCheckPack.signed,
      productionPinned: crossCheckPack.productionPinned,
      coverage: crossCheckPack.coverage,
      hasPairwiseCoverage: crossCheckPack.hasPairwiseCoverage,
    },
    engineVersions: [
      safetyEngineVersion,
      tcmSafetyEngineVersion,
      crossFormularyEngineVersion,
    ],
    backgroundIngredients: input.backgroundIngredients ?? [],
    backgroundUnexpanded: input.backgroundUnexpanded === true,
    currentMedicationNotEstablished:
      input.currentMedicationNotEstablished === true,
  });

  if (input.diagnoses.length === 0) {
    return emptyMedicationCandidateResult({
      snapshotHash: input.snapshot.inputHash,
      inputHash,
      abstention: medicationCandidateAbstention("NO_CONFIRMED_DIAGNOSIS"),
      ...optionalProposer(input),
    });
  }

  const capped = capMedicationCandidates(input.proposed);
  if (capped.length === 0) {
    return emptyMedicationCandidateResult({
      snapshotHash: input.snapshot.inputHash,
      inputHash,
      abstention: medicationCandidateAbstention("INSUFFICIENT_EVIDENCE"),
      ...optionalProposer(input),
    });
  }

  const confirmedDiagnoses = input.diagnoses.flatMap((item) => item.code);
  const candidates = capped.map((candidate) =>
    evaluateProposedMedicationCandidate({
      candidate,
      patientId: input.patientId,
      encounterId: input.encounterId,
      patientContext: input.snapshot.patientContext,
      westernPack: input.westernPack,
      tcmPack: input.tcmPack,
      confirmedDiagnoses,
      ...(input.backgroundIngredients
        ? { backgroundIngredients: input.backgroundIngredients }
        : {}),
      ...(input.backgroundUnexpanded === true
        ? { backgroundUnexpanded: true }
        : {}),
      ...(input.currentMedicationNotEstablished === true
        ? { currentMedicationNotEstablished: true }
        : {}),
      ...(input.crossCheckPack ? { crossCheckPack: input.crossCheckPack } : {}),
    }),
  );

  const result: MedicationCandidateResult = {
    state: "ready",
    draftOnly: true,
    formalState: "blocked",
    isL4: true,
    assistanceOnly: true,
    tcmPackProductionPinned: false,
    softwareSliceId: l4SoftwareSliceId,
    proposer: {
      id: input.proposerId ?? l4SyntheticProposerVersion,
      version: input.proposerVersion ?? l4SyntheticProposerVersion,
      liveLlm: false,
    },
    promptVersion: l4PromptVersion,
    snapshotHash: input.snapshot.inputHash,
    inputHash,
    outputHash: "",
    candidates,
    abstention: null,
    knowledgeDegraded: false,
  };
  return {
    ...result,
    outputHash: hashCanonicalJson(resultWithoutOutputHash(result)),
  };
}

export function bindCatalogToProposedCandidate(input: {
  candidate: Omit<ProposedMedicationCandidate, "catalogItemId">;
  catalogItems: readonly DrugCatalogItem[];
}): ProposedMedicationCandidate {
  const match = input.catalogItems.find(
    (item) =>
      item.status === "ACTIVE" &&
      (item.clinicalCode === input.candidate.code ||
        item.name === input.candidate.displayName ||
        item.genericName === input.candidate.displayName),
  );
  return match
    ? { ...input.candidate, catalogItemId: match.id }
    : { ...input.candidate };
}

export function candidateIsSelectableForDraft(
  candidate: MedicationCandidateItem,
): boolean {
  return (
    candidate.selectable &&
    candidate.safety.l4Overall !== "BLOCKED" &&
    candidate.draftOnly === true &&
    candidate.formalState === "blocked"
  );
}
