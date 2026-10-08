export type RulePackCategory = "WESTERN" | "TCM" | "CROSS_CHECK";

export interface RulePackPin {
  readonly category: RulePackCategory;
  readonly rulePackId: string;
  readonly rulePackVersion: string;
  readonly contentHash: string;
  readonly signerPrincipalId?: string;
  readonly productionPinned: boolean;
}

export interface ProposedRulePackIdentity {
  readonly rulePackId: string;
  readonly rulePackVersion: string;
  readonly contentHash: string;
}

export type RulePackChangeEvaluationOutcome =
  | {
      readonly outcome: "CURRENT_PIN";
      readonly pin: RulePackPin;
    }
  | {
      readonly outcome: "REJECTED";
      readonly reason:
        | "IN_PLACE_MUTATION_FORBIDDEN"
        | "UNSIGNED_PACK_FORBIDDEN"
        | "HASH_REUSED_ACROSS_VERSIONS"
        | "UNKNOWN_PACK_ID"
        | "HOSPITAL_PNT_NOT_REQUIRED";
    }
  | {
      readonly outcome: "CANDIDATE_REQUIRES_NEW_CLINIC_DOCTOR_SIGNOFF";
      readonly currentPin: RulePackPin;
      readonly proposed: ProposedRulePackIdentity;
    };

export type SafetyFindingOutcome = "PASS" | "BLOCK" | "ABSTAIN";
export type SafetyOverallOutcome = "PASS" | "BLOCKED" | "ABSTAINED";

export interface UnifiedSafetyFinding {
  readonly checkCategory: RulePackCategory | "AUTHORITY" | "SECURITY";
  readonly outcome: SafetyFindingOutcome;
  readonly code: string;
  readonly message: string;
  readonly details?: Record<string, unknown>;
}

export interface UnifiedSafetyEvaluationResult {
  readonly overallOutcome: SafetyOverallOutcome;
  readonly findings: readonly UnifiedSafetyFinding[];
  readonly zeroBypassVerified: boolean;
  readonly evaluatedCategories: readonly RulePackCategory[];
}
