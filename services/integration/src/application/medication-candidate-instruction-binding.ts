import {
  buildMedicationInstructionEvidence,
  type ProposedMedicationCandidate,
} from "../domain/medication-candidates.js";
import type { StructuredDrugInstruction } from "../domain/knowledge-drug-instruction.js";
import type { KnowledgeEvidencePackItem } from "../domain/knowledge-retrieval.js";
import { isKnowledgeSha256 } from "../domain/knowledge-provenance.js";

export type InstructionBindingFailureReason =
  | "NO_INSTRUCTION_EVIDENCE"
  | "AMBIGUOUS_INSTRUCTION_EVIDENCE"
  | "INSTRUCTION_NOT_FOUND"
  | "AMBIGUOUS_REVIEWED_MATCH"
  | "SCOPE_MISMATCH"
  | "VERSION_MISMATCH"
  | "SOURCE_FILE_HASH_MISSING"
  | "SOURCE_FILE_HASH_MISMATCH"
  | "STRUCTURED_CONTENT_HASH_INVALID"
  | "STRUCTURED_CONTENT_HASH_MISMATCH";

export type WesternInstructionBindingResult =
  | {
      status: "CONFIRMED";
      instruction: StructuredDrugInstruction;
      evidence: KnowledgeEvidencePackItem;
      catalogBoundUsage: NonNullable<
        ProposedMedicationCandidate["catalogBoundUsage"]
      >;
    }
  | {
      status: "NOT_ESTABLISHED";
      reason: InstructionBindingFailureReason;
    };

function isInstructionEvidenceItem(item: KnowledgeEvidencePackItem): boolean {
  return (
    item.identityKind === "drug" &&
    (item.sourceType === "OFFICIAL_DRUG_INSTRUCTION" ||
      item.evidenceId.startsWith("instruction:"))
  );
}

function instructionIdFromEvidence(
  item: KnowledgeEvidencePackItem,
): string | null {
  const prefix = "instruction:";
  if (!item.evidenceId.startsWith(prefix)) {
    return null;
  }
  const id = item.evidenceId.slice(prefix.length).trim();
  return id.length > 0 ? id : null;
}

function catalogBoundUsageFromInstruction(
  instruction: StructuredDrugInstruction,
): NonNullable<ProposedMedicationCandidate["catalogBoundUsage"]> {
  return {
    doseAmount: instruction.adultDosage.doseAmount,
    doseUnit: instruction.adultDosage.doseUnit,
    route: instruction.adultDosage.route,
    frequency: instruction.adultDosage.frequency,
    ...(instruction.adultDosage.minDurationDays !== undefined
      ? {
          durationDays: String(instruction.adultDosage.minDurationDays),
        }
      : {}),
  };
}

function mergeBoundInstructionEvidence(
  existing: readonly KnowledgeEvidencePackItem[],
  bound: KnowledgeEvidencePackItem,
): KnowledgeEvidencePackItem[] {
  const withoutPriorInstruction = existing.filter(
    (item) => !isInstructionEvidenceItem(item),
  );
  return [...withoutPriorInstruction, bound];
}

/**
 * Bind a WESTERN_DRUG candidate to the same already-reviewed instruction
 * identified by candidate evidence (instructionId/release/version/code) within
 * the authoritative reviewedInstructions list. Never selects "latest by code".
 */
export function bindWesternDrugCandidateToReviewedInstruction(input: {
  tenantId: string;
  clinicId: string;
  candidate: Pick<ProposedMedicationCandidate, "kind" | "code" | "evidence">;
  reviewedInstructions: readonly StructuredDrugInstruction[];
}): WesternInstructionBindingResult {
  if (input.candidate.kind !== "WESTERN_DRUG") {
    return { status: "NOT_ESTABLISHED", reason: "NO_INSTRUCTION_EVIDENCE" };
  }

  const instructionEvidenceItems = input.candidate.evidence.filter(
    isInstructionEvidenceItem,
  );
  if (instructionEvidenceItems.length === 0) {
    return { status: "NOT_ESTABLISHED", reason: "NO_INSTRUCTION_EVIDENCE" };
  }

  const evidenceIds = new Set(
    instructionEvidenceItems
      .map(instructionIdFromEvidence)
      .filter((id): id is string => id !== null),
  );
  if (evidenceIds.size !== 1) {
    return {
      status: "NOT_ESTABLISHED",
      reason: "AMBIGUOUS_INSTRUCTION_EVIDENCE",
    };
  }
  const instructionId = [...evidenceIds][0]!;
  const anchor = instructionEvidenceItems.find(
    (item) => instructionIdFromEvidence(item) === instructionId,
  )!;

  const releaseIds = new Set(
    instructionEvidenceItems.map((item) => item.releaseId),
  );
  const versions = new Set(
    instructionEvidenceItems.map((item) => item.version),
  );
  const codes = new Set(instructionEvidenceItems.map((item) => item.code));
  if (releaseIds.size !== 1 || versions.size !== 1 || codes.size !== 1) {
    return {
      status: "NOT_ESTABLISHED",
      reason: "AMBIGUOUS_INSTRUCTION_EVIDENCE",
    };
  }
  if (anchor.code !== input.candidate.code) {
    return { status: "NOT_ESTABLISHED", reason: "SCOPE_MISMATCH" };
  }

  const matches = input.reviewedInstructions.filter(
    (instruction) =>
      instruction.id === instructionId &&
      instruction.releaseId === anchor.releaseId &&
      instruction.versionLabel === anchor.version &&
      instruction.drugCode === input.candidate.code &&
      instruction.drugCode === anchor.code &&
      instruction.tenantId === input.tenantId &&
      instruction.clinicId === input.clinicId &&
      instruction.reviewStatus === "APPROVED",
  );

  if (matches.length === 0) {
    const sameId = input.reviewedInstructions.filter(
      (instruction) => instruction.id === instructionId,
    );
    if (sameId.length === 0) {
      return { status: "NOT_ESTABLISHED", reason: "INSTRUCTION_NOT_FOUND" };
    }
    const scopeOrVersionMismatch = sameId.some(
      (instruction) =>
        instruction.tenantId !== input.tenantId ||
        instruction.clinicId !== input.clinicId ||
        instruction.drugCode !== input.candidate.code ||
        instruction.releaseId !== anchor.releaseId ||
        instruction.versionLabel !== anchor.version,
    );
    return {
      status: "NOT_ESTABLISHED",
      reason: scopeOrVersionMismatch ? "SCOPE_MISMATCH" : "VERSION_MISMATCH",
    };
  }
  if (matches.length > 1) {
    return { status: "NOT_ESTABLISHED", reason: "AMBIGUOUS_REVIEWED_MATCH" };
  }

  const instruction = matches[0]!;
  if (!isKnowledgeSha256(instruction.sourceFileSha256)) {
    return {
      status: "NOT_ESTABLISHED",
      reason: "SOURCE_FILE_HASH_MISSING",
    };
  }

  // Authoritative structured digest from the current reviewed snapshot only.
  // Never regenerate/replace candidate hashes to bless a stale evidence row.
  const evidence = buildMedicationInstructionEvidence(instruction);
  const authoritativeContentSha256 = evidence.contentSha256;

  for (const item of instructionEvidenceItems) {
    if (
      typeof item.sourceFileSha256 === "string" &&
      item.sourceFileSha256.length > 0 &&
      item.sourceFileSha256 !== instruction.sourceFileSha256
    ) {
      return {
        status: "NOT_ESTABLISHED",
        reason: "SOURCE_FILE_HASH_MISMATCH",
      };
    }
    if (!isKnowledgeSha256(item.contentSha256)) {
      return {
        status: "NOT_ESTABLISHED",
        reason: "STRUCTURED_CONTENT_HASH_INVALID",
      };
    }
    if (item.contentSha256 !== authoritativeContentSha256) {
      return {
        status: "NOT_ESTABLISHED",
        reason: "STRUCTURED_CONTENT_HASH_MISMATCH",
      };
    }
  }

  return {
    status: "CONFIRMED",
    instruction,
    evidence,
    catalogBoundUsage: catalogBoundUsageFromInstruction(instruction),
  };
}

export function applyWesternInstructionBindingToCandidate(
  candidate: ProposedMedicationCandidate,
  binding: WesternInstructionBindingResult,
): ProposedMedicationCandidate {
  if (binding.status !== "CONFIRMED") {
    const {
      catalogBoundUsage: _discardUsage,
      indications: _discardIndications,
      ...rest
    } = candidate;
    void _discardUsage;
    void _discardIndications;
    return {
      ...rest,
      instructionStatus: "NOT_ESTABLISHED",
    };
  }
  return {
    ...candidate,
    instructionStatus: "CONFIRMED",
    indications: binding.instruction.indications,
    catalogBoundUsage: binding.catalogBoundUsage,
    evidence: mergeBoundInstructionEvidence(
      candidate.evidence,
      binding.evidence,
    ),
  };
}
