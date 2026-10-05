import type {
  ClinicalHistorySection,
  PrescriptionSafetyEvaluationSummary,
  SafetyFactSnapshotSummary,
} from "../api/clinic-api";
import {
  dispenseWorkflowLabel,
  type DispenseWorkflowDisplayState,
  type DraftWorkflowState,
} from "./ui-helpers";

export interface PrescriptionSafetyView {
  evaluation?: PrescriptionSafetyEvaluationSummary;
  snapshot?: SafetyFactSnapshotSummary;
  unavailable: boolean;
  dirty: boolean;
}

export interface VisitVitalPill {
  id: string;
  text: string;
  highlight: boolean;
}

export type VisitSafetyTone = "neutral" | "success" | "warning" | "danger";

export interface VisitSafetyDimension {
  id: "conflict" | "dose" | "inventory";
  title: string;
  statusLabel: string;
  detail: string;
  tone: VisitSafetyTone;
}

export interface VisitSafetySummary {
  overallLabel: string;
  overallTone: VisitSafetyTone;
  dimensions: VisitSafetyDimension[];
  /** Present only when structured coverage is complete and no finding blocks or abstains. */
  structuredClearance?: string;
}

const CONFLICT_KINDS = new Set([
  "ALLERGY",
  "INTERACTION",
  "DUPLICATE_THERAPY",
  "CONTRAINDICATION",
]);

const DOSE_KINDS = new Set([
  "DOSE",
  "AGE",
  "PREGNANCY_LACTATION",
  "ROUTE",
  "HEPATIC",
  "RENAL",
  "DURATION",
  "FREQUENCY",
]);

export function vitalPillsFromHistory(
  state: "loading" | "ready" | "error",
  section: ClinicalHistorySection | undefined,
):
  | { kind: "status"; message: string }
  | { kind: "pills"; pills: VisitVitalPill[] } {
  if (state === "loading") {
    return { kind: "status", message: "正在读取生命体征…" };
  }
  if (state === "error") {
    return { kind: "status", message: "生命体征来源不可用，未当作正常。" };
  }
  if (!section || section.items.length === 0) {
    return { kind: "status", message: "未建立已确认生命体征" };
  }
  return {
    kind: "pills",
    pills: section.items.slice(0, 4).map((item) => ({
      id: item.id,
      text: item.summary,
      highlight: item.summary.includes("血压"),
    })),
  };
}

export function draftDockLabel(
  state: DraftWorkflowState,
  noteDirty: boolean,
): string {
  if (state === "loading") return "正在恢复病历草稿";
  if (state === "error") return "病历草稿恢复失败";
  if (state === "version-conflict") return "病历草稿版本冲突，请先处理";
  if (noteDirty || state === "unsaved") return "有未保存的病历或处方草稿";
  if (state === "saved") return "病历草稿已保存";
  return "病历草稿已载入";
}

function dimensionFromFindings(input: {
  id: "conflict" | "dose";
  title: string;
  kinds: Set<string>;
  pendingDetail: string;
  safety: PrescriptionSafetyView | undefined;
}): VisitSafetyDimension {
  const { id, title, kinds, pendingDetail, safety } = input;
  if (!safety || safety.unavailable) {
    return {
      id,
      title,
      statusLabel: safety?.unavailable ? "引擎不可用" : "未评估",
      detail: safety?.unavailable
        ? "安全引擎暂不可用。未视为通过，手工病历与开方仍可继续。"
        : pendingDetail,
      tone: "warning",
    };
  }
  if (!safety.evaluation) {
    return {
      id,
      title,
      statusLabel: "未评估",
      detail: pendingDetail,
      tone: "warning",
    };
  }
  if (safety.dirty) {
    return {
      id,
      title,
      statusLabel: "已失效",
      detail: "处方已变更，上次安全检查已失效，须保存后重新检查。",
      tone: "warning",
    };
  }
  const relevant = (safety.evaluation.findings ?? []).filter((item) =>
    kinds.has(item.checkKind),
  );
  const blocked = relevant.find((item) => item.outcome === "BLOCK");
  if (blocked) {
    return {
      id,
      title,
      statusLabel: "已阻断",
      detail: blocked.message,
      tone: "danger",
    };
  }
  const abstained = relevant.find((item) => item.outcome === "ABSTAIN");
  if (abstained || safety.evaluation.overallOutcome === "ABSTAINED") {
    return {
      id,
      title,
      statusLabel: "未完成",
      detail:
        abstained?.message ?? "安全检查未完成或规则不足。签署不代表安全通过。",
      tone: "warning",
    };
  }
  if (safety.evaluation.overallOutcome === "BLOCKED") {
    return {
      id,
      title,
      statusLabel: "整方已阻断",
      detail:
        relevant.length === 0
          ? "本维未见专门发现，但整方确定性检查已阻断，不能当作通过。"
          : (relevant[0]?.message ?? "整方确定性检查已阻断。"),
      tone: "danger",
    };
  }
  return {
    id,
    title,
    statusLabel: "本维通过",
    detail:
      safety.snapshot?.coverageComplete === false
        ? "本维未见阻断，但安全事实覆盖不完整，不能把整方当作已通过。"
        : "本维未见阻断或弃答。这不是库存结论。",
    tone: safety.snapshot?.coverageComplete === false ? "warning" : "success",
  };
}

function inventoryDimension(
  dispenseState: DispenseWorkflowDisplayState,
): VisitSafetyDimension {
  if (dispenseState === "posted") {
    return {
      id: "inventory",
      title: "3. 院内库存核验",
      statusLabel: "已扣库",
      detail: "发药步骤已完成库存扣减。库存结论不来自处方安全引擎。",
      tone: "success",
    };
  }
  if (
    dispenseState === "failed" ||
    dispenseState === "pending-reconciliation" ||
    dispenseState === "unavailable"
  ) {
    return {
      id: "inventory",
      title: "3. 院内库存核验",
      statusLabel: "未完成",
      detail: `发药库存仍未完成：${dispenseWorkflowLabel(dispenseState)}。未当作发药成功。`,
      tone: "danger",
    };
  }
  return {
    id: "inventory",
    title: "3. 院内库存核验",
    statusLabel: "待发药核验",
    detail: `库存不参与临床建议。${dispenseWorkflowLabel(dispenseState)}`,
    tone: "neutral",
  };
}

export function summarizeVisitSafety(input: {
  allergies?: ClinicalHistorySection;
  historyState: "loading" | "ready" | "error";
  safety?: PrescriptionSafetyView;
  dispenseState: DispenseWorkflowDisplayState;
}): VisitSafetySummary {
  const allergyContext =
    input.historyState === "loading"
      ? "正在读取过敏史，不能当作已排除过敏。"
      : input.historyState === "error"
        ? "过敏史来源不可用，未解释为无过敏。"
        : input.allergies?.items.length
          ? `已确认过敏/相关事实：${input.allergies.items.map((item) => item.summary).join("；")}。仍须在处方步骤运行确定性检查。`
          : "未建立已确认过敏记录。这不是无已知过敏。待处方步骤运行确定性检查。";

  const conflict = dimensionFromFindings({
    id: "conflict",
    title: "1. 药物配伍与禁忌核验",
    kinds: CONFLICT_KINDS,
    pendingDetail: allergyContext,
    safety: input.safety,
  });
  const dose = dimensionFromFindings({
    id: "dose",
    title: "2. 每日极量与用法核规",
    kinds: DOSE_KINDS,
    pendingDetail: "待处方步骤运行确定性用量检查。未评估时不会显示通过。",
    safety: input.safety,
  });
  const inventory = inventoryDimension(input.dispenseState);
  const dimensions = [conflict, dose, inventory];
  if (dimensions.some((item) => item.tone === "danger")) {
    return {
      overallLabel: "存在阻断或失败，不能当作安全通过",
      overallTone: "danger",
      dimensions,
    };
  }
  const clinicalReady =
    conflict.tone === "success" &&
    dose.tone === "success" &&
    input.safety?.evaluation?.overallOutcome === "PASS" &&
    input.safety.snapshot?.coverageComplete === true &&
    !input.safety.dirty &&
    !input.safety.unavailable;
  if (clinicalReady) {
    return {
      overallLabel: "确定性安全检查通过。库存仍待发药核验。",
      overallTone: "success",
      structuredClearance: "适用规则已覆盖，没有阻断，没有弃答。",
      dimensions,
    };
  }
  return {
    overallLabel: "未评估或未完成，不会显示安全通过",
    overallTone: "warning",
    dimensions,
  };
}
