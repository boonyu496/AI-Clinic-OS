import type {
  PrescriptionDraft,
  PrescriptionMedicationItemInput,
} from "./prescription-draft.js";

export type SafetyFindingSeverity = "INFO" | "WARNING" | "BLOCKER";

export interface PrescriptionSafetyFinding {
  code:
    | "MISSING_MEDICATION"
    | "MISSING_DOSE"
    | "INVALID_DOSE"
    | "MISSING_DOSE_UNIT"
    | "UNKNOWN_UNIT"
    | "MISSING_FREQUENCY"
    | "INVALID_QUANTITY"
    | "DUPLICATE_MEDICATION_ITEM"
    | "INCOMPLETE_CODING";
  severity: SafetyFindingSeverity;
  title: string;
  message: string;
  itemId: string;
  blocking: boolean;
  source: "DETERMINISTIC_STRUCTURE_RULE";
}

export interface NotAvailableSafetyCheck {
  code:
    | "ALLERGY_CHECK_NOT_AVAILABLE"
    | "DRUG_INTERACTION_CHECK_NOT_AVAILABLE"
    | "CONTRAINDICATION_CHECK_NOT_AVAILABLE";
  title: string;
  message: string;
}

export interface PrescriptionSafetyResult {
  ruleSetVersion: "prescription-structural-v1";
  findings: PrescriptionSafetyFinding[];
  blockingFindings: PrescriptionSafetyFinding[];
  warnings: PrescriptionSafetyFinding[];
  notAvailableChecks: readonly NotAvailableSafetyCheck[];
}

const NOT_AVAILABLE_CHECKS: readonly NotAvailableSafetyCheck[] = [
  {
    code: "DRUG_INTERACTION_CHECK_NOT_AVAILABLE",
    title: "药物相互作用检查",
    message: "当前没有已治理的权威药物相互作用数据服务；系统未执行该检查。",
  },
  {
    code: "ALLERGY_CHECK_NOT_AVAILABLE",
    title: "过敏检查",
    message: "当前没有可用于本草稿的可靠患者过敏数据入口；系统未执行该检查。",
  },
  {
    code: "CONTRAINDICATION_CHECK_NOT_AVAILABLE",
    title: "禁忌与个体化剂量检查",
    message:
      "当前没有已治理的肾肝功能、妊娠、年龄、体重或诊断禁忌数据服务；系统未执行这些检查。",
  },
] as const;

function normalizeMedicationIdentity(
  item: PrescriptionMedicationItemInput,
): string | undefined {
  if (item.medicationCode && item.codingSystem) {
    return `coded:${item.codingSystem.trim().toLowerCase()}:${item.medicationCode.trim().toLowerCase()}`;
  }
  const normalizedName = item.medicationName
    ?.trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  return normalizedName ? `text:${normalizedName}` : undefined;
}

function finding(
  itemId: string,
  code: PrescriptionSafetyFinding["code"],
  severity: SafetyFindingSeverity,
  title: string,
  message: string,
): PrescriptionSafetyFinding {
  return {
    code,
    severity,
    title,
    message,
    itemId,
    blocking: severity === "BLOCKER",
    source: "DETERMINISTIC_STRUCTURE_RULE",
  };
}

/**
 * 仅评估草稿中可直接验证的结构完整性。该函数不使用 LLM、不使用硬编码药理规则，
 * 不会将未运行的临床检查表述为安全通过。
 */
export function evaluatePrescriptionSafety(
  draft: Pick<PrescriptionDraft, "items">,
): PrescriptionSafetyResult {
  const findings: PrescriptionSafetyFinding[] = [];
  const medicationIdentities = new Map<string, string>();

  for (const item of draft.items) {
    if (
      !item.medicationName?.trim() &&
      !(item.medicationCode && item.codingSystem)
    ) {
      findings.push(
        finding(
          item.id,
          "MISSING_MEDICATION",
          "BLOCKER",
          "缺少药品",
          "每个处方项目都必须填写药品名称，或同时填写可靠的药品编码及编码系统。",
        ),
      );
    }

    if (item.dose === undefined || item.dose === null) {
      findings.push(
        finding(
          item.id,
          "MISSING_DOSE",
          "BLOCKER",
          "缺少剂量",
          "该药品项目尚未填写剂量。",
        ),
      );
    } else if (!Number.isFinite(item.dose) || item.dose <= 0) {
      findings.push(
        finding(
          item.id,
          "INVALID_DOSE",
          "BLOCKER",
          "剂量无效",
          "剂量必须是大于零的有限数字。",
        ),
      );
    }

    if (
      item.dose !== undefined &&
      item.dose !== null &&
      item.doseUnit === undefined
    ) {
      findings.push(
        finding(
          item.id,
          "MISSING_DOSE_UNIT",
          "BLOCKER",
          "缺少剂量单位",
          "填写剂量后必须选择受支持的剂量单位；系统不会猜测或自动换算单位。",
        ),
      );
    } else if (item.doseUnit === "UNKNOWN_UNIT") {
      findings.push(
        finding(
          item.id,
          "UNKNOWN_UNIT",
          "BLOCKER",
          "剂量单位未确认",
          "剂量单位标记为 UNKNOWN_UNIT，不能用于通过结构安全检查。",
        ),
      );
    }

    if (!item.frequency) {
      findings.push(
        finding(
          item.id,
          "MISSING_FREQUENCY",
          "BLOCKER",
          "缺少给药频次",
          "该药品项目尚未选择给药频次。",
        ),
      );
    }

    if (
      item.quantity !== undefined &&
      (!Number.isFinite(item.quantity) || item.quantity <= 0)
    ) {
      findings.push(
        finding(
          item.id,
          "INVALID_QUANTITY",
          "BLOCKER",
          "数量无效",
          "如填写数量，数量必须是大于零的有限数字。",
        ),
      );
    }

    if (!(item.medicationCode && item.codingSystem)) {
      findings.push(
        finding(
          item.id,
          "INCOMPLETE_CODING",
          "WARNING",
          "药品未编码",
          "当前药品项目未关联可靠的药品编码；此警告不阻止保存草稿。",
        ),
      );
    }

    const identity = normalizeMedicationIdentity(item);
    if (identity) {
      const firstItemId = medicationIdentities.get(identity);
      if (firstItemId) {
        findings.push(
          finding(
            item.id,
            "DUPLICATE_MEDICATION_ITEM",
            "WARNING",
            "存在重复药品项目",
            `该项目与处方中的项目 ${firstItemId} 具有相同的明确药品标识；请人工确认是否需要保留。`,
          ),
        );
      } else {
        medicationIdentities.set(identity, item.id);
      }
    }
  }

  const severityOrder: Record<SafetyFindingSeverity, number> = {
    BLOCKER: 0,
    WARNING: 1,
    INFO: 2,
  };
  findings.sort(
    (left, right) =>
      severityOrder[left.severity] - severityOrder[right.severity] ||
      left.itemId.localeCompare(right.itemId) ||
      left.code.localeCompare(right.code),
  );

  return {
    ruleSetVersion: "prescription-structural-v1",
    findings,
    blockingFindings: findings.filter((item) => item.blocking),
    warnings: findings.filter((item) => item.severity === "WARNING"),
    notAvailableChecks: NOT_AVAILABLE_CHECKS,
  };
}
