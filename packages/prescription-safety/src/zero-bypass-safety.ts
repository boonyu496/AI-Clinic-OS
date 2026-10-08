import type {
  RulePackCategory,
  SafetyOverallOutcome,
  UnifiedSafetyEvaluationResult,
  UnifiedSafetyFinding,
} from "./types.js";

export const FORBIDDEN_BYPASS_KEYS = [
  "bypassSafety",
  "bypass_safety",
  "emergencyOverride",
  "emergency_override",
  "skipSafety",
  "skip_safety",
  "skipSafetyChecks",
  "skip_safety_checks",
  "skipContraindication",
  "skip_contraindication",
  "overrideSafetyEngine",
  "override_safety_engine",
  "ignoreAllergies",
  "ignore_allergies",
  "adminForceApprove",
  "admin_force_approve",
  "disableSafetyChecks",
  "disable_safety_checks",
  "forcePrescribe",
  "force_prescribe",
] as const;

const forbiddenKeyNames = new Set(
  FORBIDDEN_BYPASS_KEYS.map((key) => key.replace(/[_-]/g, "").toLowerCase()),
);

function isForbiddenBypassKey(key: string): boolean {
  return forbiddenKeyNames.has(key.replace(/[_-]/g, "").toLowerCase());
}

export class SafetyBypassAttemptError extends Error {
  readonly code = "SAFETY_BYPASS_ATTEMPT_REJECTED";
  constructor(public readonly key: string) {
    super(
      `Zero-Bypass 约束违背：临床安全规则不得被请求参数或特性开关绕过（检测到绕过参数: ${key}）。`,
    );
    this.name = "SafetyBypassAttemptError";
  }
}

/**
 * Recursively scans an object, record, or array for any forbidden safety bypass parameters.
 */
export function detectBypassAttempt(obj: unknown): string | undefined {
  const seen = new WeakSet<object>();
  const pending: { value: unknown; depth: number }[] = [
    { value: obj, depth: 0 },
  ];
  let visited = 0;
  while (pending.length > 0) {
    const entry = pending.pop();
    if (!entry || !entry.value || typeof entry.value !== "object") continue;
    if (entry.depth > 64 || ++visited > 10_000) {
      return "SAFETY_PAYLOAD_INSPECTION_LIMIT";
    }
    if (seen.has(entry.value)) continue;
    seen.add(entry.value);
    for (const key of Object.keys(entry.value)) {
      if (isForbiddenBypassKey(key)) return key;
      const value = (entry.value as Record<string, unknown>)[key];
      if (value && typeof value === "object") {
        pending.push({ value, depth: entry.depth + 1 });
      }
    }
  }
  return undefined;
}

/**
 * Asserts that no parameter in the request attempts to bypass safety checks.
 * Throws SafetyBypassAttemptError if any bypass key is present.
 */
export function assertNoSafetyBypassAttempt(request: unknown): void {
  const detected = detectBypassAttempt(request);
  if (detected) {
    throw new SafetyBypassAttemptError(detected);
  }
}

export interface SubEngineEvaluation {
  readonly overallOutcome: SafetyOverallOutcome;
  readonly findings: readonly {
    readonly outcome: "PASS" | "BLOCK" | "ABSTAIN";
    readonly code: string;
    readonly message: string;
    readonly [key: string]: unknown;
  }[];
}

export interface CrossCheckEvaluationDecision {
  readonly outcome: "SINGLE_FORMULARY" | "ABSTAIN";
  readonly code?: string;
}

export interface EvaluateCompositeSafetyInput {
  readonly requestPayload?: unknown;
  readonly hasWesternItems: boolean;
  readonly hasTcmItems: boolean;
  readonly westernEvaluation?: SubEngineEvaluation;
  readonly tcmEvaluation?: SubEngineEvaluation;
  readonly crossCheckDecision?: CrossCheckEvaluationDecision;
}

function appendSubEvaluation(
  findings: UnifiedSafetyFinding[],
  category: "WESTERN" | "TCM",
  evaluation: SubEngineEvaluation,
): void {
  for (const item of evaluation.findings) {
    findings.push({
      checkCategory: category,
      outcome: item.outcome,
      code: item.code,
      message: item.message,
    });
  }
  const hasBlock = evaluation.findings.some((item) => item.outcome === "BLOCK");
  const hasAbstain = evaluation.findings.some(
    (item) => item.outcome === "ABSTAIN",
  );
  if (evaluation.overallOutcome === "BLOCKED" && !hasBlock) {
    findings.push({
      checkCategory: category,
      outcome: "BLOCK",
      code: `${category}_EVALUATION_BLOCKED`,
      message: "子引擎已阻断，但明细不完整。",
    });
  } else if (
    (evaluation.overallOutcome === "ABSTAINED" && !hasBlock && !hasAbstain) ||
    evaluation.findings.length === 0
  ) {
    findings.push({
      checkCategory: category,
      outcome: "ABSTAIN",
      code: `${category}_EVALUATION_INCOMPLETE`,
      message: "子引擎评估明细不完整，不能视为通过。",
    });
  }
}

/**
 * Evaluates the unified safety outcome across Western, TCM, and Cross-Formulary checks,
 * strictly enforcing the Zero-Bypass Invariant.
 */
export function evaluateCompositeSafety(
  input: EvaluateCompositeSafetyInput,
): UnifiedSafetyEvaluationResult {
  const findings: UnifiedSafetyFinding[] = [];
  const evaluatedCategories: RulePackCategory[] = [];

  // 1. Zero-Bypass check: if request payload contains bypass attempts, hard block with SECURITY finding
  const bypassKey = detectBypassAttempt(input.requestPayload);
  if (bypassKey) {
    findings.push({
      checkCategory: "SECURITY",
      outcome: "BLOCK",
      code: "SAFETY_BYPASS_ATTEMPT_REJECTED",
      message: `检测到非法安全绕过参数 [${bypassKey}]。根据宪法与平台安全基线，核心临床安全检查严禁任何形式的绕过。`,
      details: { detectedBypassKey: bypassKey },
    });
  }

  // 2. Western checks
  if (input.hasWesternItems) {
    evaluatedCategories.push("WESTERN");
    if (!input.westernEvaluation) {
      findings.push({
        checkCategory: "WESTERN",
        outcome: "ABSTAIN",
        code: "WESTERN_EVALUATION_OMITTED",
        message: "处方包含西药项目，但未提供西药安全规则评估结果。",
      });
    } else {
      appendSubEvaluation(findings, "WESTERN", input.westernEvaluation);
    }
  }

  // 3. TCM checks
  if (input.hasTcmItems) {
    evaluatedCategories.push("TCM");
    if (!input.tcmEvaluation) {
      findings.push({
        checkCategory: "TCM",
        outcome: "ABSTAIN",
        code: "TCM_EVALUATION_OMITTED",
        message: "处方包含中药项目，但未提供中药安全规则评估结果。",
      });
    } else {
      appendSubEvaluation(findings, "TCM", input.tcmEvaluation);
    }
  }

  // 4. Cross-Formulary checks
  if (input.hasWesternItems && input.hasTcmItems) {
    evaluatedCategories.push("CROSS_CHECK");
    if (!input.crossCheckDecision) {
      findings.push({
        checkCategory: "CROSS_CHECK",
        outcome: "ABSTAIN",
        code: "CROSS_CHECK_OMITTED",
        message: "处方同时包含中西药项目，但未执行中西跨药典混合安全性评估。",
      });
    } else if (input.crossCheckDecision.outcome === "ABSTAIN") {
      findings.push({
        checkCategory: "CROSS_CHECK",
        outcome: "ABSTAIN",
        code: input.crossCheckDecision.code ?? "CROSS_FORMULARY_UNAVAILABLE",
        message:
          "中西跨药典配伍校验未能通过覆盖度或成对确认要求，判定结构化弃权。",
      });
    } else {
      findings.push({
        checkCategory: "CROSS_CHECK",
        outcome: "ABSTAIN",
        code: "CROSS_CHECK_RESULT_INSUFFICIENT",
        message: "混合处方收到单药典结果，不能据此确认中西跨药典配伍安全。",
      });
    }
  }

  // Compute composite overall outcome
  let overallOutcome: SafetyOverallOutcome = "PASS";
  if (findings.some((f) => f.outcome === "BLOCK")) {
    overallOutcome = "BLOCKED";
  } else if (findings.some((f) => f.outcome === "ABSTAIN")) {
    overallOutcome = "ABSTAINED";
  }

  return {
    overallOutcome,
    findings,
    zeroBypassVerified: !bypassKey,
    evaluatedCategories,
  };
}
