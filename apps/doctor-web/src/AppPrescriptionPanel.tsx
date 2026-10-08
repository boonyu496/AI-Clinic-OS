import { Button, StatusBadge } from "@ai-clinic/ui";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  ClinicApiError,
  confirmDispenseVerification,
  declinePrescription,
  evaluatePrescriptionDraft,
  getDispenseVerification,
  getPrescriptionDraft,
  getStockPostings,
  postStockDeduction,
  savePrescriptionDraft,
  searchDrugs,
  signPrescription,
  printPrescription,
  previewPrescriptionPrint,
  printDispenseLabel,
  getDispenseLeaflets,
  getDrugErpItemMapping,
  scanDispenseBarcode,
  type DispenseFefoPreview,
  type DispenseVerification,
  type DrugCatalogItem,
  type DrugErpMappingReadResult,
  type PrescriptionCopiedFrom,
  type PrescriptionDraft,
  type PrescriptionLineInput,
  type PrescriptionSafetyEvaluationSummary,
  type PrescriptionUiCopy,
  type SafetyFactSnapshotSummary,
  type StockPosting,
  type WorkspaceHistoryItem,
} from "./api/clinic-api";
import {
  formatDateTime,
  type DispenseWorkflowDisplayState,
  type PrescriptionWorkflowDisplayState,
} from "./workspace/ui-helpers";
import type { PrescriptionSafetyView } from "./workspace/visit-v4-status";
import {
  frequentCatalogPins,
  mergeCopiedHistoryLines,
  copiedFromTrace,
  MIXED_COPY_SOURCE_MESSAGE,
  toReuseLine,
  type FrequentCatalogPin,
  type PrescriptionHistorySource,
} from "./workspace/prescription-reuse";
import { useEncounterDraftWriteGate } from "./workspace/use-encounter-draft-write-gate";
import { openPrescriptionPrintWindow } from "./workspace/prescription-print-window";
import {
  beginDispenseVerificationWrite,
  clearDispenseVerificationWriteGate,
  isDefiniteDispenseRejection,
  markDispenseVerificationUnverifiable,
  readDispenseVerificationWriteGate,
} from "./workspace/DispenseVerificationWriteGate";
import {
  blockedDraftWriteReason,
  DRAFT_WRITE_OUTCOME_UNKNOWN,
  encounterDraftWriteCopy,
} from "./api/encounter-draft-write-gate";
import {
  dispensingUnitOptions,
  doseUnitOptions,
  evaluatePrescriptionQuantityMismatch,
  prescriptionFrequencyOptions,
  prescriptionRouteOptions,
  suggestedDispenseTotal,
  usageOptionLabel,
} from "./workspace/prescription-usage-copy";

const fallbackCopy: PrescriptionUiCopy = {
  draftStatus: "处方草稿（非正式处方）",
  aiDraftStatus: "AI 处方候选（非正式，须医生签署）",
  signedStatus: "已签署正式处方",
  declinedStatus: "医生已拒绝签署",
  saveAction: "保存处方草稿",
  evaluateAction: "运行安全检查",
  signAction: "签署正式处方",
  declineAction: "拒绝签署",
  signConfirmPrompt:
    "签署后将成为正式处方医嘱。此操作不能由保存、安全检查、护士或 AI 完成。请确认这是您本人的签方。",
  blockedCannotSign: "安全检查已阻断，不能签署。当前不允许覆盖阻断结果。",
  abstainAckRequired:
    "安全检查未完成或规则不足。签署不代表安全通过。若仍要签署，必须选择「已知晓检查未完成」并填写说明。",
  drugNotCoveredAckRequired:
    "该药品暂未纳入基层核心安全规则库，请核对纸质说明书。签署不代表安全通过。若仍要签署，必须填写人工知情理由。",
  evaluationPass:
    "核心安全规则已覆盖且未发现禁忌或超量。仍须医生本人显式签署，检查结果不能替代医师判断。",
  evaluationBlocked: "安全检查已阻断，不能签署。",
  evaluationAbstained: "安全检查未完成或规则不足。签署不代表安全通过。",
  nurseCannotSign: "护士不能签署处方。",
  adminCannotSign: "诊所管理员不能签署处方。",
  aiCannotSign: "AI 不能签署处方。",
  qualificationRequired: "签署处方需要有效医师资格。",
  printAction: "打印正式处方",
  printLargeFontAction: "大字版打印",
  previewAction: "预览正式处方",
  verifyAction: "确认发药核验",
  verifyConfirmPrompt:
    "发药是独立于签方的第二次核验。请核对患者、药品、规格、剂型、数量、用法、批次、效期和实发数量。此操作不能由签署、保存、安全检查或 AI 完成。",
  postAction: "确认库存扣减",
  postConfirmPrompt:
    "库存扣减会写入 ERP 库存事务。核验、签署或保存不能代替本操作。",
  labelPrintAction: "打印发药标签",
  leafletAction: "查看合规说明书",
};

function requestKey(prefix: string): string {
  return `${prefix}:${globalThis.crypto.randomUUID()}`;
}

const fefoExclusionCopy: Record<string, string> = {
  EXPIRED: "过期",
  QUARANTINED: "隔离",
  RECALLED: "召回",
  NO_AVAILABLE_QUANTITY: "无可用量",
  BASE_UNIT_MISMATCH: "基础单位不一致",
};

function fefoPostingLine(
  lineId: string,
  erpItemCode: string,
  identity: {
    batchId: string;
    expiryDate: string;
    allocatedBaseQuantity: string;
    sourceVersion: string;
    validUntil: string;
    asOfDate: string;
    batchNumber: string;
    warehouseCode: string;
    baseStockUnit: string;
    conversionTableVersion: string;
  },
  quantity: string,
) {
  return {
    lineId,
    erpItemCode,
    selectedBatchId: identity.batchId,
    selectedExpiryDate: identity.expiryDate,
    actualBaseQuantity: quantity,
    fefoAllocationIdentity: {
      ...identity,
      allocatedBaseQuantity: quantity,
    },
  };
}

type PrescriptionLineDraft = {
  lineId: string;
  catalogItemId: string;
  drugCode: string;
  drugDisplayName: string;
  allergenCodes: string[];
  doseAmount: string;
  doseUnit: "" | PrescriptionLineInput["doseUnit"];
  route: "" | PrescriptionLineInput["route"];
  frequency: "" | PrescriptionLineInput["frequency"];
  durationDays: string;
  totalQuantity: string;
  dispensingUnit: "" | PrescriptionLineInput["dispensingUnit"];
  doseUnitLabel?: string;
  routeLabel?: string;
  frequencyLabel?: string;
  dispensingUnitLabel?: string;
};

function emptyLine(): PrescriptionLineDraft {
  return {
    lineId: requestKey("line"),
    catalogItemId: "",
    drugCode: "",
    drugDisplayName: "",
    allergenCodes: [],
    doseAmount: "",
    doseUnit: "",
    route: "",
    frequency: "",
    durationDays: "",
    totalQuantity: "",
    dispensingUnit: "",
  };
}

function lineIsComplete(
  line: PrescriptionLineDraft,
): line is PrescriptionLineInput {
  return Boolean(
    line.catalogItemId &&
    line.drugCode &&
    line.drugDisplayName &&
    line.doseAmount.trim() &&
    line.doseUnit &&
    line.route &&
    line.frequency &&
    line.durationDays.trim() &&
    line.totalQuantity.trim() &&
    line.dispensingUnit,
  );
}

function lineHasContent(line: PrescriptionLineDraft): boolean {
  return Boolean(
    line.catalogItemId ||
    line.drugCode ||
    line.drugDisplayName ||
    line.doseAmount.trim() ||
    line.doseUnit ||
    line.route ||
    line.frequency ||
    line.durationDays.trim() ||
    line.totalQuantity.trim() ||
    line.dispensingUnit,
  );
}

function clearedUsage(line: PrescriptionLineDraft): PrescriptionLineDraft {
  return {
    lineId: line.lineId,
    catalogItemId: line.catalogItemId,
    drugCode: line.drugCode,
    drugDisplayName: line.drugDisplayName,
    allergenCodes: [],
    doseAmount: "",
    doseUnit: "",
    route: "",
    frequency: "",
    durationDays: "",
    totalQuantity: "",
    dispensingUnit: "",
  };
}

function toLineInput(line: PrescriptionLineInput): PrescriptionLineInput {
  return {
    ...line,
    allergenCodes: line.allergenCodes ?? [],
  };
}

function lineFingerprint(line: {
  lineId: string;
  catalogItemId: string;
  drugCode: string;
  drugDisplayName: string;
  doseAmount: string;
  doseUnit: string;
  route: string;
  frequency: string;
  durationDays: string;
  totalQuantity: string;
  dispensingUnit: string;
}): string {
  return JSON.stringify({
    lineId: line.lineId,
    catalogItemId: line.catalogItemId,
    drugCode: line.drugCode,
    drugDisplayName: line.drugDisplayName,
    doseAmount: line.doseAmount.trim(),
    doseUnit: line.doseUnit,
    route: line.route,
    frequency: line.frequency,
    durationDays: line.durationDays.trim(),
    totalQuantity: line.totalQuantity.trim(),
    dispensingUnit: line.dispensingUnit,
  });
}

function linesFingerprint(lines: PrescriptionLineDraft[]): string {
  return lines.filter(lineIsComplete).map(lineFingerprint).join("\n");
}

function isImeComposing(event: KeyboardEvent<HTMLInputElement>): boolean {
  const nativeEvent = event.nativeEvent;
  return nativeEvent.isComposing || nativeEvent.keyCode === 229;
}

function catalogDisplayName(drug: DrugCatalogItem): string {
  return [drug.name, drug.specification].filter(Boolean).join(" ");
}

function lineUsageSummary(item: PrescriptionLineDraft): string {
  const unit =
    item.doseUnitLabel || usageOptionLabel(doseUnitOptions, item.doseUnit);
  const route =
    item.routeLabel || usageOptionLabel(prescriptionRouteOptions, item.route);
  const frequency =
    item.frequencyLabel ||
    usageOptionLabel(prescriptionFrequencyOptions, item.frequency);
  const dispensing =
    item.dispensingUnitLabel ||
    usageOptionLabel(dispensingUnitOptions, item.dispensingUnit);
  const parts = [
    item.doseAmount?.trim() && unit ? `${item.doseAmount} ${unit}` : "",
    route,
    frequency,
    item.durationDays?.trim() ? `${item.durationDays}日` : "",
    item.totalQuantity?.trim() && dispensing
      ? `共${item.totalQuantity} ${dispensing}`
      : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "用法未填完";
}

function hasDrugNotCovered(
  evaluation: PrescriptionSafetyEvaluationSummary | undefined,
): boolean {
  return Boolean(
    evaluation?.findings.some((item) => item.code === "DRUG_NOT_COVERED"),
  );
}

function needsAbstentionAck(
  evaluation: PrescriptionSafetyEvaluationSummary | undefined,
  snapshot: SafetyFactSnapshotSummary | undefined,
  signGateCode: string | undefined,
): boolean {
  if (
    signGateCode === "SAFETY_INCOMPLETE_ACK_REQUIRED" ||
    signGateCode === "DRUG_NOT_COVERED_ACK_REQUIRED"
  ) {
    return true;
  }
  if (!evaluation) return false;
  if (evaluation.overallOutcome === "ABSTAINED") return true;
  if (hasDrugNotCovered(evaluation)) return true;
  return (
    evaluation.overallOutcome === "PASS" && snapshot?.coverageComplete === false
  );
}

function coveredPass(evaluation?: PrescriptionSafetyEvaluationSummary) {
  return evaluation?.overallOutcome === "PASS";
}

function statusTone(
  status: PrescriptionDraft["status"] | undefined,
): "neutral" | "warning" | "success" | "danger" {
  if (status === "SIGNED") return "success";
  if (status === "DECLINED") return "danger";
  if (status === "DRAFT_AI_GENERATED") return "warning";
  return "neutral";
}

function prescriptionDisplayState(
  prescription: PrescriptionDraft | null | undefined,
): PrescriptionWorkflowDisplayState {
  if (!prescription) return "none";
  if (prescription.status === "SIGNED") return "signed";
  if (prescription.status === "DECLINED") return "declined";
  return "draft";
}

function dispenseDisplayState(
  status: DispenseVerification["stockPostingStatus"],
): DispenseWorkflowDisplayState {
  return (
    {
      NOT_POSTED: "verified-not-posted",
      POSTING: "pending-reconciliation",
      POSTED: "posted",
      PARTIALLY_DISPENSED: "partially-dispensed",
      RETURNED: "returned",
      CANCELLED: "cancelled",
      FAILED: "failed",
      COMPENSATED: "returned",
      PENDING_RECONCILIATION: "pending-reconciliation",
    } as const
  )[status];
}

export function DispensePanel({
  encounterId,
  onDispenseState,
}: {
  encounterId: string;
  onDispenseState?: (state: DispenseWorkflowDisplayState) => void;
}) {
  return (
    <PrescriptionWorkspace
      encounterId={encounterId}
      mode="dispense"
      {...(onDispenseState ? { onDispenseState } : {})}
    />
  );
}

export function PrescriptionPanel({
  encounterId,
  confirmedConditionCodes,
  patientDisplayName,
  patientHistory,
  onContinueToBilling,
  onDirtyChange,
  onDispenseState,
  onSafetyChange,
  onWorkflowState,
}: {
  encounterId: string;
  confirmedConditionCodes?: string[];
  patientDisplayName?: string;
  patientHistory?: WorkspaceHistoryItem[];
  onContinueToBilling?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onDispenseState?: (state: DispenseWorkflowDisplayState) => void;
  onSafetyChange?: (state: PrescriptionSafetyView) => void;
  onWorkflowState?: (state: PrescriptionWorkflowDisplayState) => void;
}) {
  return (
    <PrescriptionWorkspace
      encounterId={encounterId}
      mode="prescribe"
      {...(confirmedConditionCodes ? { confirmedConditionCodes } : {})}
      {...(patientDisplayName ? { patientDisplayName } : {})}
      {...(patientHistory ? { patientHistory } : {})}
      {...(onContinueToBilling ? { onContinueToBilling } : {})}
      {...(onDirtyChange ? { onDirtyChange } : {})}
      {...(onDispenseState ? { onDispenseState } : {})}
      {...(onSafetyChange ? { onSafetyChange } : {})}
      {...(onWorkflowState ? { onWorkflowState } : {})}
    />
  );
}

export { PrescriptionPanel as MedicalPrescriptionPad };

function PrescriptionWorkspace({
  encounterId,
  mode,
  confirmedConditionCodes,
  patientDisplayName,
  patientHistory,
  onContinueToBilling,
  onDirtyChange,
  onDispenseState,
  onSafetyChange,
  onWorkflowState,
}: {
  encounterId: string;
  mode: "prescribe" | "dispense";
  confirmedConditionCodes?: string[];
  patientDisplayName?: string;
  patientHistory?: WorkspaceHistoryItem[];
  onContinueToBilling?: () => void;
  onDirtyChange?: (state: boolean) => void;
  onDispenseState?: (state: DispenseWorkflowDisplayState) => void;
  onSafetyChange?: (state: PrescriptionSafetyView) => void;
  onWorkflowState?: (state: PrescriptionWorkflowDisplayState) => void;
}) {
  const isPrescribe = mode === "prescribe";
  const isDispense = mode === "dispense";
  const printEpoch = useRef(0);
  useEffect(() => {
    printEpoch.current += 1;
    return () => {
      printEpoch.current += 1;
    };
  }, [encounterId]);
  const [copy, setCopy] = useState<PrescriptionUiCopy>(fallbackCopy);
  const [draft, setDraft] = useState<PrescriptionDraft | null>(null);
  const [verification, setVerification] = useState<DispenseVerification | null>(
    null,
  );
  const [lines, setLines] = useState<PrescriptionLineDraft[]>(() => [
    emptyLine(),
  ]);
  const [editingLineId, setEditingLineId] = useState(
    () => lines[0]?.lineId ?? "",
  );
  const [savedFingerprint, setSavedFingerprint] = useState("");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogSuggestions, setCatalogSuggestions] = useState<
    DrugCatalogItem[]
  >([]);
  const [catalogSuggestOpen, setCatalogSuggestOpen] = useState(false);
  const [catalogActiveIndex, setCatalogActiveIndex] = useState(-1);
  const [catalogSearching, setCatalogSearching] = useState(false);
  const [catalogLookupFailed, setCatalogLookupFailed] = useState(false);
  const [selectedCatalog, setSelectedCatalog] = useState<DrugCatalogItem>();
  const catalogSuggestGen = useRef(0);
  const catalogListboxId = useId();
  const [ackText, setAckText] = useState("");
  const [patientConfirmId, setPatientConfirmId] = useState("");
  const [fefoPreview, setFefoPreview] = useState<DispenseFefoPreview>();
  const [mapping, setMapping] = useState<DrugErpMappingReadResult>();
  const [secondCheck, setSecondCheck] = useState(false);
  const [scannedBarcode, setScannedBarcode] = useState("");
  const barcodeScanGen = useRef(0);
  const [barcodeStatus, setBarcodeStatus] = useState<
    "MATCHED" | "MISMATCH" | "AMBIGUOUS" | "NOT_SCANNED"
  >("NOT_SCANNED");
  const [barcodeMessage, setBarcodeMessage] = useState<string>();
  const [barcodeScanProof, setBarcodeScanProof] = useState<string>();
  const [dispenseWriteGate, setDispenseWriteGate] = useState(() =>
    readDispenseVerificationWriteGate(encounterId),
  );
  const dispenseOutcomeUnknownKey =
    dispenseWriteGate && dispenseWriteGate !== "UNAVAILABLE"
      ? dispenseWriteGate.operationKey
      : undefined;
  const [postingAck, setPostingAck] = useState(false);
  const [postingQuantity, setPostingQuantity] = useState("");
  const [latestPosting, setLatestPosting] = useState<StockPosting | null>(null);
  const [stockStatus, setStockStatus] = useState<
    DispenseVerification["stockPostingStatus"] | undefined
  >();
  const [leafletView, setLeafletView] = useState<{
    message: string;
    provenance: Array<{ label: string; value: string }>;
  }>();
  const [error, setError] = useState<string>();
  const [working, setWorking] = useState(false);
  const [evaluation, setEvaluation] =
    useState<PrescriptionSafetyEvaluationSummary>();
  const [snapshot, setSnapshot] = useState<SafetyFactSnapshotSummary>();
  const [reviewOpen, setReviewOpen] = useState(false);
  const [safetyUnavailable, setSafetyUnavailable] = useState(false);
  const [historySources, setHistorySources] = useState<
    PrescriptionHistorySource[]
  >([]);
  const [reuseSourceLabel, setReuseSourceLabel] = useState<string>();
  const [copiedFrom, setCopiedFrom] = useState<PrescriptionCopiedFrom>();
  const draftWriteGate = useEncounterDraftWriteGate(encounterId);
  const draftWritesLocked = Boolean(draftWriteGate);

  useEffect(() => {
    setDispenseWriteGate(readDispenseVerificationWriteGate(encounterId));
  }, [encounterId]);

  useEffect(() => {
    let active = true;
    onDispenseState?.("loading");
    onWorkflowState?.("none");
    void getPrescriptionDraft(encounterId)
      .then((result) => {
        if (!active) return;
        setCopy(result.uiCopy ?? fallbackCopy);
        setDraft(result.prescription);
        const restoredCopy = result.prescription?.provenance?.copiedFrom;
        if (restoredCopy) {
          setCopiedFrom(restoredCopy);
          setReuseSourceLabel(
            `本草稿复制自已签署处方（${copiedFromTrace(restoredCopy)}）。旧签名与旧安全结论未带入。`,
          );
        } else {
          setCopiedFrom(undefined);
          setReuseSourceLabel(undefined);
        }
        onWorkflowState?.(prescriptionDisplayState(result.prescription));
        if (result.prescription?.lines.length) {
          const firstLine = result.prescription.lines[0];
          setLines(result.prescription.lines);
          if (firstLine) {
            setEditingLineId(firstLine.lineId);
            setCatalogQuery(firstLine.drugDisplayName);
          }
          setSavedFingerprint(linesFingerprint(result.prescription.lines));
          setPatientConfirmId(result.prescription.patientId);
        } else {
          const created = emptyLine();
          setLines([created]);
          setEditingLineId(created.lineId);
          setCatalogQuery("");
          setSavedFingerprint("");
        }
        if (result.prescription?.boundSafety?.snapshot) {
          setSnapshot(result.prescription.boundSafety.snapshot);
        }
        if (result.prescription?.boundSafety) {
          setEvaluation({
            overallOutcome: result.prescription.boundSafety.overallOutcome,
            findings: [],
          });
        }
        if (result.prescription?.status === "SIGNED") {
          if (!isDispense) {
            onDispenseState?.("ready-to-verify");
            return;
          }
          const pendingGate = readDispenseVerificationWriteGate(encounterId);
          const pendingKey =
            pendingGate && pendingGate !== "UNAVAILABLE"
              ? pendingGate.operationKey
              : undefined;
          void getDispenseVerification(encounterId, pendingKey)
            .then((dispense) => {
              if (!active) return;
              const reconciled = pendingKey
                ? dispense.operationReconciliationStatus === "CONFIRMED"
                : true;
              const visibleVerification = reconciled
                ? dispense.verification
                : null;
              if (pendingKey && visibleVerification) {
                clearDispenseVerificationWriteGate(encounterId, pendingKey);
                setDispenseWriteGate(
                  readDispenseVerificationWriteGate(encounterId),
                );
              }
              setVerification(visibleVerification);
              onDispenseState?.(
                visibleVerification
                  ? dispenseDisplayState(visibleVerification.stockPostingStatus)
                  : pendingKey
                    ? "pending-reconciliation"
                    : "ready-to-verify",
              );
              if (dispense.uiCopy.verifyAction) {
                setCopy({ ...fallbackCopy, ...dispense.uiCopy });
              }
              if (dispense.fefoPreview) {
                setFefoPreview(dispense.fefoPreview);
              }
              if (visibleVerification) {
                void getStockPostings(encounterId)
                  .then((stock) => {
                    if (!active) return;
                    setStockStatus(stock.stockPostingStatus);
                    onDispenseState?.(
                      dispenseDisplayState(stock.stockPostingStatus),
                    );
                    setLatestPosting(stock.postings.at(-1) ?? null);
                    if (stock.uiCopy.postAction) {
                      setCopy((current) => ({ ...current, ...stock.uiCopy }));
                    }
                  })
                  .catch(() => {
                    /* 库存过账未配置时仍可核验与手工扣库。 */
                  });
              }
            })
            .catch(() => {
              if (!active) return;
              const gate = readDispenseVerificationWriteGate(encounterId);
              onDispenseState?.(
                gate ? "pending-reconciliation" : "unavailable",
              );
              /* 未决原键保持锁定。工作流未配置时仍可签方与手工发药。 */
            });
        } else {
          onDispenseState?.("not-ready");
        }
      })
      .catch((requestError) => {
        if (!active) return;
        setError(
          requestError instanceof ClinicApiError
            ? requestError.message
            : "无法读取处方草稿。",
        );
        onWorkflowState?.("none");
        onDispenseState?.("unavailable");
      });
    return () => {
      active = false;
    };
  }, [encounterId, isDispense, onDispenseState, onWorkflowState]);

  useEffect(() => {
    if (!isPrescribe) {
      setHistorySources([]);
      return;
    }
    const prior = (patientHistory ?? []).filter(
      (item) => item.id !== encounterId,
    );
    if (prior.length === 0) {
      setHistorySources([]);
      return;
    }
    let active = true;
    void Promise.all(
      prior.slice(0, 8).map(async (item) => {
        try {
          const result = await getPrescriptionDraft(item.id);
          if (result.prescription?.status !== "SIGNED") return undefined;
          if (result.prescription.lines.length === 0) return undefined;
          return {
            encounterId: item.id,
            ...(item.startedAt ? { startedAt: item.startedAt } : {}),
            ...(item.clinicianDisplay
              ? { clinicianDisplay: item.clinicianDisplay }
              : {}),
            prescriptionId: result.prescription.id,
            version: result.prescription.version,
            lines: result.prescription.lines,
          } satisfies PrescriptionHistorySource;
        } catch {
          return undefined;
        }
      }),
    ).then((rows) => {
      if (!active) return;
      setHistorySources(rows.filter((row) => row !== undefined));
    });
    return () => {
      active = false;
    };
  }, [encounterId, isPrescribe, patientHistory]);

  useEffect(() => {
    if (!isPrescribe) {
      catalogSuggestGen.current += 1;
      setCatalogSuggestions([]);
      setCatalogSuggestOpen(false);
      setCatalogSearching(false);
      setCatalogLookupFailed(false);
      setCatalogActiveIndex(-1);
      return;
    }
    const q = catalogQuery.trim();
    if (q.length < 1) {
      catalogSuggestGen.current += 1;
      setCatalogSuggestions([]);
      setCatalogSuggestOpen(false);
      setCatalogSearching(false);
      setCatalogLookupFailed(false);
      setCatalogActiveIndex(-1);
      return;
    }
    const gen = ++catalogSuggestGen.current;
    setCatalogSearching(true);
    setCatalogLookupFailed(false);
    const timer = window.setTimeout(() => {
      void searchDrugs(q)
        .then((items) => {
          if (gen !== catalogSuggestGen.current) return;
          setCatalogSuggestions(items);
          setCatalogSuggestOpen(items.length > 0);
          setCatalogActiveIndex(items.length > 0 ? 0 : -1);
          setCatalogSearching(false);
        })
        .catch(() => {
          if (gen !== catalogSuggestGen.current) return;
          setCatalogSuggestions([]);
          setCatalogSuggestOpen(false);
          setCatalogActiveIndex(-1);
          setCatalogSearching(false);
          setCatalogLookupFailed(true);
        });
    }, 280);
    return () => window.clearTimeout(timer);
  }, [catalogQuery, isPrescribe]);

  const line =
    lines.find((item) => item.lineId === editingLineId) ??
    lines[0] ??
    emptyLine();
  const signed = draft?.status === "SIGNED";
  const ui = draft?.uiCopy ?? copy;
  const dirty = linesFingerprint(lines) !== savedFingerprint;

  useEffect(() => {
    onDirtyChange?.(isPrescribe && dirty && !signed);
  }, [dirty, isPrescribe, onDirtyChange, signed]);

  useEffect(() => {
    onSafetyChange?.({
      ...(evaluation ? { evaluation } : {}),
      ...(snapshot ? { snapshot } : {}),
      unavailable: safetyUnavailable,
      dirty,
    });
  }, [dirty, evaluation, onSafetyChange, safetyUnavailable, snapshot]);
  const frequentPins = frequentCatalogPins(historySources);
  const canSave =
    !signed &&
    !working &&
    !draftWritesLocked &&
    lines.some(lineIsComplete) &&
    lines.filter(lineHasContent).every(lineIsComplete);
  const mappedErpItemCode =
    mapping?.outcome === "UNIQUE" ? mapping.mapping?.erpItemCode : undefined;
  const mappingReady =
    mapping?.outcome === "UNIQUE" && Boolean(mappedErpItemCode);
  const fefoLine = fefoPreview?.lines[0];
  const fefoIdentity = fefoLine?.recommendedIdentity ?? null;
  const fefoReady = Boolean(fefoIdentity) && !fefoLine?.block;

  useEffect(() => {
    if (!isDispense) {
      setMapping(undefined);
      return;
    }
    const catalogItemId = line.catalogItemId || selectedCatalog?.id;
    if (!catalogItemId) {
      setMapping(undefined);
      return;
    }
    let active = true;
    void getDrugErpItemMapping(catalogItemId)
      .then((result) => {
        if (!active) return;
        setMapping(result);
      })
      .catch(() => {
        if (!active) return;
        setMapping({
          outcome: "NOT_MAPPED",
          mapping: null,
          message:
            "当前临床药品尚未建立本诊所 ERP 商品映射，不能做库存发药。仍可保存病历和签署处方。",
        });
      });
    return () => {
      active = false;
    };
  }, [isDispense, line.catalogItemId, selectedCatalog?.id]);

  function updateLine(patch: Partial<PrescriptionLineDraft>) {
    setLines((current) =>
      current.map((item) =>
        item.lineId === editingLineId ? { ...item, ...patch } : item,
      ),
    );
  }

  function pickCatalogItem(drug: DrugCatalogItem) {
    catalogSuggestGen.current += 1;
    setCatalogSuggestOpen(false);
    setCatalogSuggestions([]);
    setCatalogActiveIndex(-1);
    setCatalogSearching(false);
    setCatalogLookupFailed(false);
    setCatalogQuery(catalogDisplayName(drug));
    if (!drug.clinicalCode) {
      setSelectedCatalog(drug);
      setError("该目录药品尚未建立临床安全编码，不能猜测英文编码。");
      updateLine({
        catalogItemId: "",
        drugCode: "",
        drugDisplayName: "",
      });
      return;
    }
    setError(undefined);
    setSelectedCatalog(drug);
    setEvaluation(undefined);
    setSnapshot(undefined);
    setLines((current) =>
      current.map((item) => {
        if (item.lineId !== editingLineId) return item;
        const nextIdentity = {
          catalogItemId: drug.id,
          drugCode: drug.clinicalCode ?? "",
          drugDisplayName: catalogDisplayName(drug),
        };
        if (item.catalogItemId && item.catalogItemId !== drug.id) {
          return clearedUsage({ ...item, ...nextIdentity });
        }
        return { ...item, ...nextIdentity };
      }),
    );
  }

  function applyFrequentPin(pin: FrequentCatalogPin) {
    setReuseSourceLabel(
      `已填入常用药身份「${pin.drugDisplayName}」。用量须由医生重填，不会沿用历史签名或旧检查。`,
    );
    setError(undefined);
    setEvaluation(undefined);
    setSnapshot(undefined);
    setCatalogQuery(pin.drugDisplayName);
    setSelectedCatalog(undefined);
    setLines((current) =>
      current.map((item) => {
        if (item.lineId !== editingLineId) return item;
        return clearedUsage({
          ...item,
          catalogItemId: pin.catalogItemId,
          drugCode: pin.drugCode,
          drugDisplayName: pin.drugDisplayName,
          allergenCodes: [...pin.allergenCodes],
        });
      }),
    );
  }

  function copyHistorySource(source: PrescriptionHistorySource) {
    if (copiedFrom) {
      setError(MIXED_COPY_SOURCE_MESSAGE);
      return;
    }
    const copied = source.lines.map((line) =>
      toReuseLine(line, requestKey("line")),
    );
    const merged = mergeCopiedHistoryLines(lines, copied);
    if (!merged.ok) {
      setError(merged.message);
      return;
    }
    setError(undefined);
    setEvaluation(undefined);
    setSnapshot(undefined);
    const sourceRef: PrescriptionCopiedFrom = {
      encounterId: source.encounterId,
      prescriptionId: source.prescriptionId,
      version: source.version,
    };
    setCopiedFrom(sourceRef);
    setReuseSourceLabel(
      `已复制 ${formatDateTime(source.startedAt)} 的已签署处方为待审核草稿（${copiedFromTrace(sourceRef)}）。旧签名与旧安全结论未带入。`,
    );
    setLines(merged.lines);
    const first = merged.lines[0];
    if (first) {
      setEditingLineId(first.lineId);
      setCatalogQuery(first.drugDisplayName);
    }
    setSelectedCatalog(undefined);
  }

  function applyCatalogDoseProfile() {
    if (!selectedCatalog?.doseProfile) return;
    const profile = selectedCatalog.doseProfile;
    updateLine({
      doseUnit: profile.strengthUnit,
      dispensingUnit: profile.dispensingUnit,
    });
  }

  function addPrescriptionLine() {
    if (!lineIsComplete(line)) return;
    const created = emptyLine();
    setLines((current) => [...current, created]);
    setEditingLineId(created.lineId);
    setCatalogQuery("");
    setSelectedCatalog(undefined);
    setError(undefined);
  }

  function removeEditingLine() {
    setSelectedCatalog(undefined);
    setEvaluation(undefined);
    setSnapshot(undefined);
    const remaining = lines.filter((item) => item.lineId !== editingLineId);
    if (remaining.length === 0) {
      const created = emptyLine();
      setLines([created]);
      setEditingLineId(created.lineId);
      setCatalogQuery("");
      setCopiedFrom(undefined);
      setReuseSourceLabel(undefined);
      return;
    }
    const next = remaining[remaining.length - 1]!;
    setLines(remaining);
    setEditingLineId(next.lineId);
    setCatalogQuery(next.drugDisplayName);
  }

  async function persistDraft(): Promise<PrescriptionDraft> {
    const completeLines = lines.filter(lineIsComplete);
    if (draftWritesLocked) {
      throw new ClinicApiError(
        DRAFT_WRITE_OUTCOME_UNKNOWN,
        blockedDraftWriteReason(encounterId) ??
          "本接诊有处方写入结果待核实。未当作已保存。",
      );
    }
    if (
      completeLines.length === 0 ||
      !lines.filter(lineHasContent).every(lineIsComplete)
    ) {
      throw new ClinicApiError(
        "PRESCRIPTION_LINE_INCOMPLETE",
        "请先完成或移除未填完的药品行后再保存。",
      );
    }
    const payload = completeLines.map(toLineInput);
    const saved = await savePrescriptionDraft(
      encounterId,
      payload,
      requestKey("rx-draft"),
      {
        ...(draft?.version !== undefined
          ? { expectedVersion: draft.version }
          : {}),
        copiedFrom: copiedFrom ?? null,
      },
    );
    setDraft(saved);
    const persistedCopy = saved.provenance?.copiedFrom;
    if (persistedCopy) {
      setCopiedFrom(persistedCopy);
      setReuseSourceLabel(
        `本草稿复制自已签署处方（${copiedFromTrace(persistedCopy)}）。旧签名与旧安全结论未带入。`,
      );
    } else {
      setCopiedFrom(undefined);
      setReuseSourceLabel(undefined);
    }
    setSavedFingerprint(linesFingerprint(payload));
    if (saved.lines.length) {
      setLines(saved.lines);
      const stillEditing = saved.lines.find(
        (item) => item.lineId === editingLineId,
      );
      if (!stillEditing) {
        const firstSaved = saved.lines[0];
        if (firstSaved) {
          setEditingLineId(firstSaved.lineId);
          setCatalogQuery(firstSaved.drugDisplayName);
        }
        setSelectedCatalog(undefined);
      }
    }
    setEvaluation(undefined);
    setSafetyUnavailable(false);
    setReviewOpen(false);
    onWorkflowState?.(prescriptionDisplayState(saved));
    return saved;
  }

  async function runEvaluation(expectedVersion?: number): Promise<void> {
    setSafetyUnavailable(false);
    try {
      const evaluated = await evaluatePrescriptionDraft(
        encounterId,
        requestKey("rx-eval"),
        expectedVersion,
      );
      setDraft(evaluated.prescription);
      onWorkflowState?.(prescriptionDisplayState(evaluated.prescription));
      setEvaluation(evaluated.evaluation);
      if (evaluated.snapshot) {
        setSnapshot(evaluated.snapshot);
      }
    } catch (requestError) {
      setSafetyUnavailable(true);
      throw requestError;
    }
  }

  async function run<T>(work: () => Promise<T>): Promise<T | undefined> {
    setWorking(true);
    setError(undefined);
    try {
      return await work();
    } catch (requestError) {
      setError(
        requestError instanceof ClinicApiError
          ? requestError.message
          : "处方操作未完成。",
      );
      return undefined;
    } finally {
      setWorking(false);
    }
  }

  const blocked = evaluation?.overallOutcome === "BLOCKED";
  const passCovered =
    coveredPass(evaluation) && snapshot?.coverageComplete === true && !dirty;
  const showAck = needsAbstentionAck(
    evaluation,
    snapshot,
    draft?.signGate?.code,
  );
  const incompleteFamilies =
    snapshot?.families.filter(
      (family) =>
        family.status === "NOT_ESTABLISHED" ||
        family.status === "CONFLICT" ||
        family.status === "EXPIRED" ||
        snapshot.incompleteFamilies.includes(family.id),
    ) ?? [];
  const safetyHeadline = signed
    ? "正式处方已生效。签署不会发药。"
    : safetyUnavailable && !dirty
      ? "暂时无法完成处方检查"
      : dirty
        ? "有未保存修改。须先保存当前药品行后才能检查或签署。"
        : blocked
          ? (ui.evaluationBlocked ?? fallbackCopy.evaluationBlocked)
          : !evaluation
            ? "尚未检查当前处方"
            : passCovered
              ? "已覆盖的规则未发现阻断项"
              : (ui.evaluationAbstained ?? fallbackCopy.evaluationAbstained);
  const safetyTone: "neutral" | "success" | "warning" | "danger" | "info" =
    signed || passCovered
      ? "success"
      : blocked
        ? "danger"
        : safetyUnavailable || dirty || !evaluation || showAck
          ? "warning"
          : "info";
  const currentLineMismatch = evaluatePrescriptionQuantityMismatch(
    line,
    selectedCatalog &&
      line.catalogItemId &&
      selectedCatalog.id === line.catalogItemId
      ? selectedCatalog.doseProfile
      : undefined,
  );
  const anyLineMismatch = lines
    .filter(lineHasContent)
    .some(
      (item) =>
        evaluatePrescriptionQuantityMismatch(
          item,
          selectedCatalog &&
            item.catalogItemId &&
            selectedCatalog.id === item.catalogItemId
            ? selectedCatalog.doseProfile
            : undefined,
        ).isMismatch,
    );
  const signDisabled =
    signed ||
    working ||
    !draft ||
    dirty ||
    blocked ||
    safetyUnavailable ||
    draftWritesLocked ||
    anyLineMismatch;
  const evaluateDisabled =
    signed || working || !draft || dirty || draftWritesLocked;
  const totalSuggestion = suggestedDispenseTotal({
    doseAmount: line.doseAmount,
    doseUnit: line.doseUnit,
    frequency: line.frequency,
    durationDays: line.durationDays,
    dispensingUnit: line.dispensingUnit,
    ...(selectedCatalog &&
    line.catalogItemId &&
    selectedCatalog.id === line.catalogItemId &&
    selectedCatalog.doseProfile
      ? { doseProfile: selectedCatalog.doseProfile }
      : {}),
  });
  const activeCatalogOptionId =
    catalogSuggestOpen && catalogActiveIndex >= 0
      ? `${catalogListboxId}-option-${catalogActiveIndex}`
      : undefined;

  function onCatalogSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (isImeComposing(event)) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setCatalogSuggestOpen(false);
      setCatalogActiveIndex(-1);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (catalogSuggestions.length === 0) {
        return;
      }
      setCatalogSuggestOpen(true);
      setCatalogActiveIndex((current) => {
        if (event.key === "ArrowDown") {
          if (current < 0) return 0;
          return Math.min(current + 1, catalogSuggestions.length - 1);
        }
        if (current <= 0) return 0;
        return current - 1;
      });
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (!catalogSuggestOpen || catalogActiveIndex < 0) {
        return;
      }
      const selected = catalogSuggestions[catalogActiveIndex];
      if (selected) {
        pickCatalogItem(selected);
      }
    }
  }

  return (
    <section
      aria-labelledby="prescription-title"
      className={
        isDispense
          ? "prescription-panel dispense-panel"
          : "prescription-panel medical-prescription-pad"
      }
    >
      {isPrescribe ? (
        <>
          <div className="rx-pad__institution-header">
            <div className="rx-pad__crest">
              <span className="rx-pad__crest-title">医疗机构门诊处方笺</span>
              <span className="rx-pad__crest-sub">
                OUTPATIENT PRESCRIPTION SLIP · 普通处方
              </span>
            </div>
            <div className="rx-pad__safety-status">
              {dirty ? (
                <span className="rx-pad__safety-pill rx-pad__safety-pill--neutral">
                  ○ 处方有未保存修改，须重新核验
                </span>
              ) : blocked || anyLineMismatch ? (
                <span className="rx-pad__safety-pill rx-pad__safety-pill--danger">
                  ⚠️ 存在用药安全警报
                </span>
              ) : passCovered ? (
                <span className="rx-pad__safety-pill rx-pad__safety-pill--pass">
                  ● 已覆盖规则未发现阻断项
                </span>
              ) : (
                <span className="rx-pad__safety-pill rx-pad__safety-pill--neutral">
                  ○ 安全核验未完成
                </span>
              )}
            </div>
            <div className="rx-pad__meta-grid">
              <div>
                <span>草稿标识：</span>
                <strong>{draft?.id ?? "尚未保存"}</strong>
              </div>
              <div>
                <span>费别：</span>
                <strong>未登记</strong>
              </div>
              <div>
                <span>就诊标识：</span>
                <strong>{encounterId}</strong>
              </div>
              <div>
                <span>最近保存：</span>
                <strong>
                  {draft?.updatedAt
                    ? formatDateTime(draft.updatedAt)
                    : "尚未保存"}
                </strong>
              </div>
            </div>
          </div>
          <div className="rx-pad__patient-strip">
            <div className="rx-pad__patient-field">
              <span>患者姓名：</span>
              <strong>{patientDisplayName || "未登记"}</strong>
            </div>
            <div className="rx-pad__patient-field">
              <span>就诊科室：</span>
              <strong>未登记</strong>
            </div>
            <div className="rx-pad__patient-field rx-pad__patient-dx">
              <span>临床诊断：</span>
              <strong>
                {confirmedConditionCodes && confirmedConditionCodes.length > 0
                  ? confirmedConditionCodes.join("、")
                  : "未确认诊断"}
              </strong>
            </div>
          </div>
          <div className="rx-pad__rp-section-header">
            <span className="rx-pad__rp-mark">Rp:</span>
            <span className="rx-pad__rp-guide">（请遵医嘱规范调配使用）</span>
          </div>
        </>
      ) : null}
      <header>
        <h2 id="prescription-title">{isDispense ? "发药" : "处方"}</h2>
        <StatusBadge tone={statusTone(draft?.status)}>
          {draft?.status === "SIGNED"
            ? ui.signedStatus
            : draft?.status === "DECLINED"
              ? ui.declinedStatus
              : draft?.status === "DRAFT_AI_GENERATED"
                ? ui.aiDraftStatus
                : ui.draftStatus}
        </StatusBadge>
      </header>
      {isPrescribe ? (
        <p>
          保存不会签方。只有「{ui.signAction}」会生成正式处方。护士或 AI
          不能签署。
        </p>
      ) : (
        <p>
          发药是独立于签方的第二次核验。签署、保存或安全检查不能代替本操作。未签署时不能发药。
        </p>
      )}
      {isDispense && !signed ? (
        <p role="status">尚未签署正式处方，不能发药。请先完成处方签署。</p>
      ) : null}
      {lines.some(lineHasContent) ? (
        <div className="prescription-lines">
          <table className="prescription-lines__table">
            <caption>处方明细</caption>
            <thead>
              <tr>
                <th scope="col">药品</th>
                <th scope="col">用法</th>
                {isPrescribe && !signed ? <th scope="col">操作</th> : null}
              </tr>
            </thead>
            <tbody>
              {lines.filter(lineHasContent).map((item) => (
                <tr key={item.lineId}>
                  <td>
                    <strong>{item.drugDisplayName || "未填写药品名称"}</strong>
                    {evaluatePrescriptionQuantityMismatch(
                      item,
                      selectedCatalog &&
                        item.catalogItemId &&
                        selectedCatalog.id === item.catalogItemId
                        ? selectedCatalog.doseProfile
                        : undefined,
                    ).isMismatch ? (
                      <div
                        role="alert"
                        style={{
                          color: "#dc2626",
                          fontSize: "12px",
                          fontWeight: 600,
                          marginTop: "2px",
                        }}
                      >
                        ⚠️ 数量与频次不符
                      </div>
                    ) : null}
                    {!dirty &&
                      evaluation?.findings
                        .filter(
                          (finding) =>
                            finding.outcome !== "PASS" &&
                            finding.lineIds.includes(item.lineId),
                        )
                        .map((finding) => (
                          <div
                            key={`${finding.checkKind}:${finding.code}`}
                            role="alert"
                            style={{
                              color: "#b91c1c",
                              fontSize: "12px",
                              fontWeight: 500,
                              marginTop: "2px",
                            }}
                          >
                            ⚠️ {finding.message}
                          </div>
                        ))}
                  </td>
                  <td className="prescription-line-summary">
                    {lineUsageSummary(item)}
                  </td>
                  {isPrescribe && !signed ? (
                    <td>
                      <Button
                        className="prescription-lines__action"
                        disabled={working}
                        onClick={() => {
                          setEditingLineId(item.lineId);
                          setCatalogQuery(item.drugDisplayName);
                          setSelectedCatalog(undefined);
                        }}
                        type="button"
                      >
                        {item.lineId === editingLineId
                          ? "正在编辑"
                          : "编辑此行"}
                      </Button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          {isPrescribe && !signed ? (
            <p>
              <Button
                disabled={working || !lineIsComplete(line)}
                onClick={addPrescriptionLine}
                type="button"
              >
                添加药品
              </Button>{" "}
              <Button
                disabled={working || !lineHasContent(line)}
                onClick={removeEditingLine}
                type="button"
              >
                移除此行
              </Button>
            </p>
          ) : null}
        </div>
      ) : null}
      {isPrescribe && !signed ? (
        <>
          <section
            className="prescription-reuse"
            aria-label="常用药与历史复用"
            id="visit-prescription-reuse"
          >
            <p>
              常用药只填药品身份。历史复制生成待审核草稿。受控诊所模板尚未启用，不会自动配治疗套餐。
            </p>
            {frequentPins.length > 0 ? (
              <div className="prescription-reuse__pins">
                <strong>常用药</strong>
                <ul>
                  {frequentPins.map((pin) => (
                    <li key={pin.catalogItemId}>
                      <Button
                        disabled={working}
                        onClick={() => applyFrequentPin(pin)}
                        type="button"
                        variant="secondary"
                      >
                        {pin.drugDisplayName}
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p>当前患者没有可复用的已签署药品。请从目录检索。</p>
            )}
            {historySources.length > 0 ? (
              <div className="prescription-reuse__history">
                <strong>本患者历史已签署处方</strong>
                <ul>
                  {historySources.map((source) => (
                    <li key={`${source.encounterId}:${source.version}`}>
                      <span>
                        {formatDateTime(source.startedAt)}
                        {source.clinicianDisplay
                          ? ` · ${source.clinicianDisplay}`
                          : ""}
                        ：
                        {source.lines
                          .map((line) => line.drugDisplayName)
                          .join("、")}
                      </span>
                      <Button
                        disabled={working}
                        onClick={() => copyHistorySource(source)}
                        type="button"
                        variant="secondary"
                      >
                        复制为待审核草稿
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p role="note">
              受控诊所处方模板尚未发布。不能把历史处方当作跨患者共享治疗方案，也不能因病名自动配药。
            </p>
            {reuseSourceLabel ? <p role="status">{reuseSourceLabel}</p> : null}
          </section>
          <div className="drug-search" id="visit-drug-search">
            <label className="drug-search__field">
              检索本诊所药品目录
              <input
                aria-activedescendant={activeCatalogOptionId}
                aria-autocomplete="list"
                aria-controls={catalogListboxId}
                aria-expanded={catalogSuggestOpen}
                autoComplete="off"
                disabled={signed || working}
                onChange={(event) => {
                  setCatalogQuery(event.target.value);
                  setSelectedCatalog(undefined);
                }}
                onKeyDown={onCatalogSearchKeyDown}
                placeholder="中文名、拼音或商品名，例如：阿莫西林"
                role="combobox"
                type="search"
                value={catalogQuery}
              />
              {catalogSuggestOpen && catalogSuggestions.length > 0 ? (
                <ul
                  className="drug-search__suggestions"
                  id={catalogListboxId}
                  role="listbox"
                >
                  {catalogSuggestions.map((drug, index) => (
                    <li key={drug.id} role="presentation">
                      <button
                        aria-selected={index === catalogActiveIndex}
                        className="drug-search__suggestion"
                        disabled={signed || working}
                        id={`${catalogListboxId}-option-${index}`}
                        onClick={() => pickCatalogItem(drug)}
                        onMouseEnter={() => setCatalogActiveIndex(index)}
                        role="option"
                        type="button"
                      >
                        <strong>
                          {drug.name}
                          {drug.genericName ? ` / ${drug.genericName}` : ""}
                        </strong>
                        <span>
                          {drug.specification ?? "规格未记录"} ·{" "}
                          {drug.dosageForm ?? "剂型未记录"} ·{" "}
                          {drug.brandName ?? "无商品名"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </label>
            {catalogQuery.trim() &&
            !catalogSearching &&
            !catalogSuggestOpen &&
            catalogLookupFailed ? (
              <p role="status">
                药品目录暂时无法检索。请稍后重试，系统不会编造药品。
              </p>
            ) : null}
            {catalogQuery.trim() &&
            !catalogSearching &&
            !catalogSuggestOpen &&
            !catalogLookupFailed &&
            !line.catalogItemId ? (
              <p role="status">
                未找到本诊所目录药品。系统不会编造药品，请改用中文名、商品名、拼音或已维护的检索词。
              </p>
            ) : null}
          </div>
          {line.drugDisplayName ? (
            <p role="status">已选药品：{line.drugDisplayName}</p>
          ) : (
            <p>请从本诊所目录选择药品。不能手填英文内部编码。</p>
          )}
          {lineHasContent(line) ? (
            <p className="prescription-usage-summary">
              {lineUsageSummary(line)}
            </p>
          ) : null}
          {selectedCatalog?.doseProfile ? (
            <Button
              disabled={signed || working}
              onClick={applyCatalogDoseProfile}
              type="button"
            >
              按目录规格填入剂量单位
            </Button>
          ) : null}
          <div className="prescription-usage-card">
            <label>
              单次剂量
              <input
                value={line.doseAmount}
                disabled={signed || working}
                inputMode="decimal"
                onChange={(event) =>
                  updateLine({ doseAmount: event.target.value })
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" && lineIsComplete(line)) {
                    e.preventDefault();
                    addPrescriptionLine();
                  }
                }}
              />
            </label>
            <label>
              剂量单位
              <select
                value={line.doseUnit}
                disabled={signed || working}
                onChange={(event) =>
                  updateLine({
                    doseUnit: event.target
                      .value as PrescriptionLineDraft["doseUnit"],
                  })
                }
              >
                <option value="">请选择</option>
                {doseUnitOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              给药途径
              <select
                value={line.route}
                disabled={signed || working}
                onChange={(event) =>
                  updateLine({
                    route: event.target.value as PrescriptionLineDraft["route"],
                  })
                }
              >
                <option value="">请选择</option>
                {prescriptionRouteOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              频次
              <select
                value={line.frequency}
                disabled={signed || working}
                onChange={(event) =>
                  updateLine({
                    frequency: event.target
                      .value as PrescriptionLineDraft["frequency"],
                  })
                }
              >
                <option value="">请选择</option>
                {prescriptionFrequencyOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              疗程（日）
              <input
                value={line.durationDays}
                disabled={signed || working}
                inputMode="decimal"
                onChange={(event) =>
                  updateLine({ durationDays: event.target.value })
                }
              />
            </label>
            <label>
              总量
              <input
                value={line.totalQuantity}
                disabled={signed || working}
                inputMode="decimal"
                onChange={(event) =>
                  updateLine({ totalQuantity: event.target.value })
                }
              />
            </label>
            <label>
              发药单位
              <select
                value={line.dispensingUnit}
                disabled={signed || working}
                onChange={(event) =>
                  updateLine({
                    dispensingUnit: event.target
                      .value as PrescriptionLineDraft["dispensingUnit"],
                  })
                }
              >
                <option value="">请选择</option>
                {dispensingUnitOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {totalSuggestion ? (
            <p className="prescription-total-suggestion" role="status">
              按已填单次量、固定频次和疗程，总量可为 {totalSuggestion.quantity}{" "}
              {totalSuggestion.unitLabel}
              。这不是治疗建议，也不会按包装规格改成整盒。确认后才写入总量。
              <Button
                disabled={working}
                onClick={() =>
                  updateLine({ totalQuantity: totalSuggestion.quantity })
                }
                type="button"
              >
                采用建议总量
              </Button>
            </p>
          ) : null}
          {currentLineMismatch.isMismatch ? (
            <p
              className="prescription-quantity-mismatch-alert"
              role="alert"
              style={{
                color: "#dc2626",
                fontWeight: 600,
                fontSize: "13px",
                margin: "6px 0",
              }}
            >
              ⚠️ {currentLineMismatch.message}
            </p>
          ) : null}
        </>
      ) : null}
      {isPrescribe ? (
        <>
          <section
            className="prescription-safety"
            role={hasDrugNotCovered(evaluation) ? "alertdialog" : "status"}
            aria-labelledby="prescription-safety-title"
          >
            <div className="prescription-safety__summary">
              <StatusBadge tone={safetyTone}>安全检查</StatusBadge>
              <p id="prescription-safety-title">{safetyHeadline}</p>
            </div>
            {anyLineMismatch ? (
              <p role="alert" style={{ color: "#dc2626", fontWeight: 600 }}>
                处方存在发药总量与用法频次计算冲突，请修正后再进行签署。
              </p>
            ) : null}
            {dirty && evaluation ? (
              <p>处方已变更，上次安全检查已失效，须保存后重新检查。</p>
            ) : null}
            {blocked ? (
              <p>{ui.blockedCannotSign ?? fallbackCopy.blockedCannotSign}</p>
            ) : null}
            {hasDrugNotCovered(evaluation) ? (
              <p>
                {ui.drugNotCoveredAckRequired ??
                  fallbackCopy.drugNotCoveredAckRequired}
              </p>
            ) : null}
            {incompleteFamilies.map((family) => (
              <p key={family.id}>
                {family.label}：{family.statusLabel}。{family.detail}
              </p>
            ))}
            {evaluation ? (
              <ul>
                {evaluation.findings
                  .filter((item) => item.outcome !== "PASS")
                  .map((item) => (
                    <li
                      key={`${item.checkKind}:${item.code}:${item.lineIds.join(",")}`}
                    >
                      {item.message}
                    </li>
                  ))}
              </ul>
            ) : null}
            {safetyUnavailable && !dirty ? (
              <p>请保留草稿后重试。手工病历仍可继续。</p>
            ) : null}
            <details className="prescription-safety__details">
              <summary>安全检查事实快照</summary>
              <p>
                年龄、过敏、妊娠/哺乳、肝肾功能、诊断、当前用药和红旗均来自服务端临床事实，不能在处方页临时勾选。空过敏史不是无已知过敏。
              </p>
              {snapshot ? (
                <div>
                  <p>
                    采集时间 {snapshot.capturedAt}
                    {snapshot.ageYears !== undefined
                      ? `。按出生日期计算年龄 ${snapshot.ageYears} 岁。`
                      : "。年龄未建立。"}
                  </p>
                  <ul>
                    {snapshot.families.map((family) => (
                      <li key={family.id}>
                        {family.label}：{family.statusLabel}。{family.detail}
                      </li>
                    ))}
                  </ul>
                  {passCovered ? (
                    <p>{ui.evaluationPass ?? fallbackCopy.evaluationPass}</p>
                  ) : null}
                  <p>
                    追踪标识可在需要时核对，不作为临床结论。快照哈希{" "}
                    {snapshot.inputHash}
                  </p>
                </div>
              ) : (
                <p>运行安全检查后显示当时使用的事实快照。</p>
              )}
            </details>
          </section>
          {draft?.signGate && !draft.signGate.allowed ? (
            <p role="status">{draft.signGate.message}</p>
          ) : null}
          {reviewOpen && !signed ? (
            <section
              className="prescription-review"
              aria-labelledby="prescription-review-title"
            >
              <h3 id="prescription-review-title">审阅正式处方</h3>
              <p>{ui.signConfirmPrompt}</p>
              <ul>
                {lines.filter(lineHasContent).map((item) => (
                  <li key={item.lineId}>
                    {item.drugDisplayName || "未填写药品名称"}：
                    {lineUsageSummary(item)}
                  </li>
                ))}
              </ul>
              <p>{safetyHeadline}</p>
              <Button
                disabled={signDisabled}
                onClick={() =>
                  void run(async () => {
                    const signedDraft = await signPrescription(
                      encounterId,
                      requestKey("rx-sign"),
                      ackText.trim()
                        ? {
                            acknowledgmentCode:
                              "SAFETY_INCOMPLETE_ACKNOWLEDGED",
                            acknowledgmentText: ackText.trim(),
                          }
                        : undefined,
                      draft?.version,
                    );
                    setDraft(signedDraft);
                    setReviewOpen(false);
                    onWorkflowState?.(prescriptionDisplayState(signedDraft));
                    onDispenseState?.("ready-to-verify");
                  })
                }
                variant="primary"
              >
                {ui.signAction}
              </Button>
            </section>
          ) : null}
          {showAck && !signed ? (
            <label>
              已知晓检查未完成（仅弃答时签方需要）
              <input
                value={ackText}
                disabled={working}
                onChange={(event) => setAckText(event.target.value)}
              />
            </label>
          ) : null}
          {error ? <p role="alert">{error}</p> : null}
          {draftWritesLocked ? (
            <>
              <p role="alert">{blockedDraftWriteReason(encounterId)}</p>
              <p role="status">{encounterDraftWriteCopy.paperContinuity}</p>
              <p role="status">{encounterDraftWriteCopy.liveRecoveryBlocked}</p>
            </>
          ) : null}
          {isPrescribe ? (
            <div className="rx-pad__signature-strip">
              <div className="rx-pad__sig-item">
                <span>处方医师：</span>
                <strong>
                  {signed ? "已电子签名确认" : "待医师本人显式签署"}
                </strong>
                {signed ? (
                  <span className="rx-pad__seal-stamp">✓ 电子签章有效</span>
                ) : null}
              </div>
              <div className="rx-pad__sig-item">
                <span>调配药师：</span>
                <strong>{signed ? "待调配发药复核" : "未签方"}</strong>
              </div>
              <div className="rx-pad__sig-item">
                <span>处方金额：</span>
                <strong>{signed ? "待收费过账结清" : "草稿待核算"}</strong>
              </div>
            </div>
          ) : null}
          <div className="prescription-panel__actions">
            {!signed ? (
              <Button
                disabled={!canSave}
                onClick={() =>
                  void run(async () => {
                    const saved = await persistDraft();
                    await runEvaluation(saved.version);
                  })
                }
                variant={dirty ? "primary" : "secondary"}
              >
                保存并检查
              </Button>
            ) : null}
            <Button
              disabled={!canSave}
              onClick={() => void run(persistDraft)}
              variant="quiet"
            >
              {ui.saveAction}
            </Button>
            <Button
              disabled={evaluateDisabled}
              onClick={() => void run(() => runEvaluation(draft?.version))}
              variant={
                !signed && !dirty && !evaluation && Boolean(draft)
                  ? "primary"
                  : "secondary"
              }
            >
              {ui.evaluateAction}
            </Button>
            {!signed ? (
              <Button
                disabled={signDisabled || blocked}
                onClick={() => setReviewOpen(true)}
                variant={
                  !dirty && (passCovered || showAck) ? "primary" : "secondary"
                }
              >
                审阅并签署
              </Button>
            ) : null}
            <Button
              disabled={
                signed || working || !draft || dirty || draftWritesLocked
              }
              onClick={() =>
                void run(async () => {
                  const declined = await declinePrescription(
                    encounterId,
                    "CLINICAL_NOT_INDICATED",
                    undefined,
                    requestKey("rx-decline"),
                  );
                  setDraft(declined);
                  onWorkflowState?.(prescriptionDisplayState(declined));
                  onDispenseState?.("not-ready");
                })
              }
              variant="quiet"
            >
              {ui.declineAction}
            </Button>
            <Button
              disabled={!signed || working}
              onClick={() =>
                void run(async () => {
                  const epoch = ++printEpoch.current;
                  await openPrescriptionPrintWindow(
                    () =>
                      printPrescription(encounterId, requestKey("rx-print"), {
                        mode: "standard",
                      }),
                    { isCurrent: () => epoch === printEpoch.current },
                  );
                })
              }
              variant={signed && !onContinueToBilling ? "primary" : "secondary"}
              title="电脑打印 / 保存 PDF"
            >
              {ui.printAction}
            </Button>
            <Button
              disabled={!signed || working}
              onClick={() =>
                void run(async () => {
                  const epoch = ++printEpoch.current;
                  await openPrescriptionPrintWindow(
                    () =>
                      printPrescription(
                        encounterId,
                        requestKey("rx-print-large"),
                        { mode: "large_font" },
                      ),
                    { isCurrent: () => epoch === printEpoch.current },
                  );
                })
              }
              variant="secondary"
              aria-label="大字版打印"
              title="电脑打印 / 保存 PDF"
            >
              {ui.printLargeFontAction || "大字版打印"}
            </Button>
            <Button
              disabled={!signed || working}
              onClick={() =>
                void run(async () => {
                  const epoch = ++printEpoch.current;
                  await openPrescriptionPrintWindow(
                    () => previewPrescriptionPrint(encounterId),
                    {
                      previewOnly: true,
                      isCurrent: () => epoch === printEpoch.current,
                    },
                  );
                })
              }
              variant="quiet"
            >
              {ui.previewAction || "预览正式处方"}
            </Button>
            {signed && onContinueToBilling ? (
              <Button onClick={onContinueToBilling} variant="primary">
                去收费
              </Button>
            ) : null}
          </div>
          {signed ? (
            <p role="status">
              签署不会发药。请到发药步骤核验患者、批次和实发数量后再扣库存。
            </p>
          ) : null}
        </>
      ) : null}
      {isDispense && signed ? (
        <>
          {mapping ? (
            <p role="status" className="drug-erp-mapping-status">
              {mapping.outcome === "UNIQUE" && mapping.mapping
                ? `已映射 ERP 商品 ${mapping.mapping.erpItemCode} · ${mapping.mapping.specification} · 发药单位 ${mapping.mapping.dispensingUnit} · 映射版本 ${mapping.mapping.mappingVersion}`
                : mapping.message}
            </p>
          ) : null}
          <p>
            签署不会发药。核验不会扣库存。只有「
            {ui.postAction ?? "确认库存扣减"}
            」才会写入 ERP 库存事务。
          </p>
          <label>
            核验患者标识
            <input
              value={patientConfirmId}
              disabled={!signed || working || Boolean(verification)}
              onChange={(event) => setPatientConfirmId(event.target.value)}
            />
          </label>
          {mapping?.outcome === "UNIQUE" && mapping.mapping ? (
            <p role="status">已映射 ERP 商品 {mapping.mapping.erpItemCode}</p>
          ) : null}
          {signed ? (
            <section aria-labelledby="fefo-preview-title">
              <h4 id="fefo-preview-title">ERP FEFO 发药候选</h4>
              {fefoIdentity ? (
                <p role="status">
                  推荐批次 {fefoIdentity.batchNumber} · 效期{" "}
                  {fefoIdentity.expiryDate} · 可用{" "}
                  {fefoLine?.preview?.allocations[0]?.availableBaseQuantity ??
                    fefoIdentity.allocatedBaseQuantity}{" "}
                  {fefoIdentity.baseStockUnit} · 分配{" "}
                  {fefoIdentity.allocatedBaseQuantity}{" "}
                  {fefoIdentity.baseStockUnit} · 库位{" "}
                  {fefoIdentity.warehouseCode}
                </p>
              ) : (
                <p>尚未生成可用的 FEFO 推荐批次。</p>
              )}
              <p>批次、效期和库存数量来自 ERP，普通流程不能手填覆盖。</p>
              {fefoLine?.preview?.excludedBatches.length ? (
                <p>
                  已排除：
                  {fefoLine.preview.excludedBatches
                    .map(
                      (item) =>
                        `${item.batchId}（${fefoExclusionCopy[item.reason] ?? item.reason}）`,
                    )
                    .join("、")}
                </p>
              ) : null}
              {fefoLine?.block ? (
                <p role="alert">{fefoLine.block.message}</p>
              ) : null}
              <Button
                disabled={!signed || working || Boolean(verification)}
                onClick={() =>
                  void run(async () => {
                    const dispense = await getDispenseVerification(encounterId);
                    if (dispense.fefoPreview)
                      setFefoPreview(dispense.fefoPreview);
                  })
                }
              >
                刷新批次预览
              </Button>
            </section>
          ) : null}
          <label>
            药品条形码 / 电子监管码扫码复核
            <input
              value={scannedBarcode}
              placeholder="扫描或输入药品条形码进行复核"
              disabled={!signed || working || Boolean(verification)}
              onChange={(event) => {
                const code = event.target.value;
                barcodeScanGen.current += 1;
                setScannedBarcode(code);
                setBarcodeStatus("NOT_SCANNED");
                setBarcodeMessage(undefined);
                setBarcodeScanProof(undefined);
              }}
            />
          </label>
          <Button
            disabled={
              !signed ||
              working ||
              Boolean(verification) ||
              !scannedBarcode.trim()
            }
            onClick={() =>
              void run(async () => {
                const generation = barcodeScanGen.current;
                try {
                  const result = await scanDispenseBarcode(encounterId, {
                    rawBarcode: scannedBarcode.trim(),
                    lineId: line.lineId,
                  });
                  if (generation !== barcodeScanGen.current) return;
                  setBarcodeStatus(
                    result.outcome === "MATCHED" ? "MATCHED" : "MISMATCH",
                  );
                  setBarcodeScanProof(
                    result.outcome === "MATCHED" ? result.scanProof : undefined,
                  );
                  setBarcodeMessage(result.message);
                } catch (error) {
                  if (generation !== barcodeScanGen.current) return;
                  setBarcodeStatus("MISMATCH");
                  setBarcodeScanProof(undefined);
                  setBarcodeMessage(
                    error instanceof ClinicApiError
                      ? error.message
                      : "扫码核对失败，禁止发药。",
                  );
                }
              })
            }
          >
            核对条形码
          </Button>
          {barcodeMessage ? (
            <p
              role={barcodeStatus === "MISMATCH" ? "alert" : "status"}
              className={`dispense-barcode-status ${barcodeStatus.toLowerCase()}`}
            >
              {barcodeMessage}
            </p>
          ) : null}
          <label>
            <input
              type="checkbox"
              checked={secondCheck}
              disabled={!signed || working || Boolean(verification)}
              onChange={(event) => setSecondCheck(event.target.checked)}
            />
            我已二次核对患者、药品、批次、效期和实发数量
          </label>
          <div>
            <Button
              disabled={
                working ||
                Boolean(verification) ||
                !secondCheck ||
                !mappingReady ||
                !fefoReady ||
                barcodeStatus !== "MATCHED" ||
                !barcodeScanProof ||
                Boolean(dispenseWriteGate)
              }
              onClick={() =>
                void run(async () => {
                  if (!fefoIdentity || !mappedErpItemCode || !barcodeScanProof)
                    return;
                  const operationKey = requestKey("rx-dispense");
                  if (
                    !beginDispenseVerificationWrite(encounterId, operationKey)
                  ) {
                    setDispenseWriteGate(
                      readDispenseVerificationWriteGate(encounterId),
                    );
                    throw new ClinicApiError(
                      "DISPENSE_RECOVERY_UNAVAILABLE",
                      "无法保留发药核验原操作键，已停止提交。请先核对未决操作。",
                    );
                  }
                  setDispenseWriteGate(
                    readDispenseVerificationWriteGate(encounterId),
                  );
                  let confirmed: DispenseVerification;
                  try {
                    confirmed = await confirmDispenseVerification(
                      encounterId,
                      {
                        confirmedPatientId: patientConfirmId,
                        secondVerificationAcknowledged: true,
                        lines: [
                          {
                            lineId: line.lineId,
                            drugCode: line.drugCode,
                            drugDisplayName: line.drugDisplayName,
                            erpItemCode: mappedErpItemCode,
                            requestedQuantity:
                              fefoLine?.requestedQuantity ?? line.totalQuantity,
                            requestedUnit:
                              fefoLine?.requestedUnit ??
                              line.dispensingUnitLabel ??
                              "片",
                            selectedBatchId: fefoIdentity.batchId,
                            selectedExpiryDate: fefoIdentity.expiryDate,
                            actualBaseQuantity:
                              fefoIdentity.allocatedBaseQuantity,
                            fefoAllocationIdentity: fefoIdentity,
                            scannedBarcode: scannedBarcode.trim(),
                            barcodeScanProof,
                          },
                        ],
                      },
                      operationKey,
                    );
                  } catch (requestError) {
                    if (isDefiniteDispenseRejection(requestError)) {
                      clearDispenseVerificationWriteGate(
                        encounterId,
                        operationKey,
                      );
                    } else {
                      markDispenseVerificationUnverifiable(
                        encounterId,
                        operationKey,
                      );
                      onDispenseState?.("pending-reconciliation");
                    }
                    setDispenseWriteGate(
                      readDispenseVerificationWriteGate(encounterId),
                    );
                    if (
                      requestError instanceof ClinicApiError &&
                      requestError.code === "BARCODE_SCAN_REQUIRED"
                    ) {
                      setBarcodeStatus("NOT_SCANNED");
                      setBarcodeScanProof(undefined);
                    }
                    throw requestError;
                  }
                  clearDispenseVerificationWriteGate(encounterId, operationKey);
                  setDispenseWriteGate(
                    readDispenseVerificationWriteGate(encounterId),
                  );
                  setVerification(confirmed);
                  onDispenseState?.(
                    dispenseDisplayState(confirmed.stockPostingStatus),
                  );
                })
              }
            >
              {ui.verifyAction ?? "确认发药核验"}
            </Button>
          </div>
          <p>{ui.verifyConfirmPrompt ?? fallbackCopy.verifyConfirmPrompt}</p>
          {error ? <p role="alert">{error}</p> : null}
          {dispenseWriteGate ? (
            <div role="alert">
              {dispenseOutcomeUnknownKey
                ? `发药核验结果未明，请保留操作键 ${dispenseOutcomeUnknownKey}，只读核对后再继续。`
                : "无法读取本标签页的发药核验恢复材料，禁止新核验；请人工核对原操作。"}
              <Button
                disabled={working || !dispenseOutcomeUnknownKey}
                onClick={() =>
                  void run(async () => {
                    if (!dispenseOutcomeUnknownKey) return;
                    const current = await getDispenseVerification(
                      encounterId,
                      dispenseOutcomeUnknownKey,
                    );
                    if (
                      current.operationReconciliationStatus === "CONFIRMED" &&
                      current.verification
                    ) {
                      setVerification(current.verification);
                      clearDispenseVerificationWriteGate(
                        encounterId,
                        dispenseOutcomeUnknownKey,
                      );
                      setDispenseWriteGate(
                        readDispenseVerificationWriteGate(encounterId),
                      );
                      onDispenseState?.(
                        dispenseDisplayState(
                          current.verification.stockPostingStatus,
                        ),
                      );
                    } else {
                      onDispenseState?.("pending-reconciliation");
                      throw new ClinicApiError(
                        "DISPENSE_VERIFICATION_UNRESOLVED",
                        "原操作键仍未核实，禁止发起新核验，请继续人工对账。",
                      );
                    }
                  })
                }
              >
                核对发药状态
              </Button>
            </div>
          ) : null}

          {verification ? (
            <div
              className="dispense-verification-receipt"
              id="dispense-stock-receipt"
              role="status"
              style={{
                background: "#f0fdf4",
                border: "1px solid #86efac",
                borderRadius: "6px",
                padding: "10px",
                margin: "8px 0",
              }}
            >
              <p style={{ margin: "0 0 4px", fontWeight: "600" }}>
                {verification.verificationKind === "NURSE_DISPENSE_VERIFIED"
                  ? "护士发药核验已完成。"
                  : "医生自助发药核验已完成。"}
                {stockStatus
                  ? ` 库存状态：${stockStatus}。`
                  : " 尚未扣减库存。"}
              </p>
              {latestPosting?.operation === "DEDUCT" &&
              latestPosting.status === "POSTED" &&
              latestPosting.stockMutated ? (
                <p
                  className="fefo-batch-info"
                  id="fefo-batch-info"
                  style={{ margin: "4px 0", fontSize: "13px" }}
                >
                  <strong>FEFO 出库批次：</strong>
                  <code id="dispense-posted-batch-number">
                    {latestPosting.lines?.[0]?.fefoAllocationIdentity
                      ?.batchNumber ?? "待核对"}
                  </code>
                  {" · "}
                  <strong>本次过账记录：</strong>
                  <code id="dispense-erp-posting-id">{latestPosting.id}</code>
                  {" · "}
                  <strong>ERP 事务：</strong>
                  <code id="dispense-erp-document-id">
                    {latestPosting.erpDocumentId ?? "待核对"}
                  </code>
                </p>
              ) : null}
            </div>
          ) : null}
          <label>
            本次扣减基础数量
            <input
              value={
                postingQuantity || fefoIdentity?.allocatedBaseQuantity || ""
              }
              disabled={!verification || working}
              onChange={(event) => setPostingQuantity(event.target.value)}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={postingAck}
              disabled={!verification || working}
              onChange={(event) => setPostingAck(event.target.checked)}
            />
            我确认写入 ERP 库存事务，而不是把核验当作扣库
          </label>
          <div>
            <Button
              disabled={
                !verification || working || !postingAck || !fefoIdentity
              }
              onClick={() =>
                void run(async () => {
                  if (!fefoIdentity) return;
                  const result = await postStockDeduction(
                    encounterId,
                    {
                      operation: "DEDUCT",
                      postingKind: "FULL",
                      acknowledged: true,
                      lines: [
                        fefoPostingLine(
                          line.lineId,
                          mappedErpItemCode ?? "",
                          fefoIdentity,
                          fefoIdentity.allocatedBaseQuantity,
                        ),
                      ],
                    },
                    requestKey("rx-stock-full"),
                  );
                  setLatestPosting(result.posting);
                  setStockStatus(result.stockPostingStatus);
                  onDispenseState?.(
                    dispenseDisplayState(result.stockPostingStatus),
                  );
                })
              }
            >
              {ui.postAction ?? "确认库存扣减"}
            </Button>
            <Button
              disabled={
                !verification || working || !postingAck || !fefoIdentity
              }
              onClick={() =>
                void run(async () => {
                  if (!fefoIdentity) return;
                  const result = await postStockDeduction(
                    encounterId,
                    {
                      operation: "DEDUCT",
                      postingKind: "PARTIAL",
                      reasonCode: "PARTIAL_SUPPLY",
                      acknowledged: true,
                      lines: [
                        fefoPostingLine(
                          line.lineId,
                          mappedErpItemCode ?? "",
                          fefoIdentity,
                          postingQuantity || fefoIdentity.allocatedBaseQuantity,
                        ),
                      ],
                    },
                    requestKey("rx-stock-partial"),
                  );
                  setLatestPosting(result.posting);
                  setStockStatus(result.stockPostingStatus);
                  onDispenseState?.(
                    dispenseDisplayState(result.stockPostingStatus),
                  );
                })
              }
            >
              部分发药扣减
            </Button>
            <Button
              disabled={
                !verification ||
                working ||
                !postingAck ||
                !latestPosting ||
                !fefoIdentity
              }
              onClick={() =>
                void run(async () => {
                  if (!latestPosting || !fefoIdentity) return;
                  const result = await postStockDeduction(
                    encounterId,
                    {
                      operation: "RETURN",
                      relatedPostingId: latestPosting.id,
                      reasonCode: "DISPENSE_ERROR",
                      acknowledged: true,
                      lines: [
                        fefoPostingLine(
                          line.lineId,
                          mappedErpItemCode ?? "",
                          fefoIdentity,
                          postingQuantity || fefoIdentity.allocatedBaseQuantity,
                        ),
                      ],
                    },
                    requestKey("rx-stock-return"),
                  );
                  setLatestPosting(result.posting);
                  setStockStatus(result.stockPostingStatus);
                  onDispenseState?.(
                    dispenseDisplayState(result.stockPostingStatus),
                  );
                })
              }
            >
              退药入库
            </Button>
            <Button
              disabled={
                !verification || working || !postingAck || !fefoIdentity
              }
              onClick={() =>
                void run(async () => {
                  if (!fefoIdentity) return;
                  const result = await postStockDeduction(
                    encounterId,
                    {
                      operation: "CANCEL_REMAINDER",
                      reasonCode: "PATIENT_UNAVAILABLE",
                      acknowledged: true,
                      lines: [
                        fefoPostingLine(
                          line.lineId,
                          mappedErpItemCode ?? "",
                          fefoIdentity,
                          fefoIdentity.allocatedBaseQuantity,
                        ),
                      ],
                    },
                    requestKey("rx-stock-cancel"),
                  );
                  setLatestPosting(result.posting);
                  setStockStatus(result.stockPostingStatus);
                  onDispenseState?.(
                    dispenseDisplayState(result.stockPostingStatus),
                  );
                })
              }
            >
              撤销未发剩余
            </Button>
          </div>
          <p>{ui.postConfirmPrompt ?? fallbackCopy.postConfirmPrompt}</p>
          <p>
            库存扣减不会打印标签。只有「
            {ui.labelPrintAction ?? fallbackCopy.labelPrintAction}
            」才会生成发药标签。打印失败不会回滚库存。
          </p>
          <div>
            <Button
              disabled={
                !verification ||
                working ||
                (stockStatus !== "POSTED" &&
                  stockStatus !== "PARTIALLY_DISPENSED")
              }
              onClick={() =>
                void run(async () => {
                  const printed = await printDispenseLabel(
                    encounterId,
                    requestKey("rx-label"),
                  );
                  const popup = window.open(
                    "",
                    "_blank",
                    "noopener,noreferrer",
                  );
                  if (!popup) {
                    throw new ClinicApiError(
                      "DISPENSE_LABEL_WINDOW_BLOCKED",
                      "无法打开标签打印窗口。",
                    );
                  }
                  popup.document.write(printed.html);
                  popup.document.close();
                  popup.focus();
                  popup.print();
                })
              }
            >
              {ui.labelPrintAction ?? "打印发药标签"}
            </Button>
            <Button
              disabled={!signed || working}
              onClick={() =>
                void run(async () => {
                  const result = await getDispenseLeaflets(encounterId);
                  const first = result.leaflets[0];
                  if (!first?.available) {
                    setLeafletView({
                      message:
                        first?.message ?? "当前药品没有已授权的说明书摘要。",
                      provenance: [],
                    });
                    return;
                  }
                  setLeafletView({
                    message: `${first.title}。${first.usageSummary ?? ""} ${first.contraindicationSummary ?? ""} 说明书摘要属于知识层，不是患者病历。`,
                    provenance: [
                      ["发布机构", first.publisher],
                      ["版本", first.sourceVersion],
                      ["适用范围", first.applicability],
                      ["发布日期", first.publicationDate],
                      ["存档", first.archiveReference ?? first.sourceUrl],
                      [
                        "章节/页码",
                        [first.chapter, first.pageOrParagraph]
                          .filter(Boolean)
                          .join(" / "),
                      ],
                      ["复核人", first.reviewer],
                    ]
                      .filter((entry): entry is [string, string] =>
                        Boolean(entry[1]),
                      )
                      .map(([label, value]) => ({ label, value })),
                  });
                })
              }
            >
              {ui.leafletAction ?? "查看合规说明书"}
            </Button>
          </div>
          {leafletView ? (
            <div role="status">
              <p>{leafletView.message}</p>
              {leafletView.provenance.length > 0 ? (
                <details className="visit-tech-details">
                  <summary>来源与适用范围</summary>
                  <dl>
                    {leafletView.provenance.map((item) => (
                      <div key={item.label}>
                        <dt>{item.label}</dt>
                        <dd>{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
