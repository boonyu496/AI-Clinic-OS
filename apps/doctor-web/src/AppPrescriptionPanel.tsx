import { Button, StatusBadge } from "@ai-clinic/ui";
import { useEffect, useId, useRef, useState } from "react";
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
  printDispenseLabel,
  getDispenseLeaflets,
  getDrugErpItemMapping,
  type DispenseFefoPreview,
  type DispenseVerification,
  type DrugCatalogItem,
  type DrugErpMappingReadResult,
  type PrescriptionDraft,
  type PrescriptionLineInput,
  type PrescriptionSafetyEvaluationSummary,
  type PrescriptionUiCopy,
  type SafetyFactSnapshotSummary,
  type StockPosting,
} from "./api/clinic-api";
import {
  type DispenseWorkflowDisplayState,
  type PrescriptionWorkflowDisplayState,
} from "./workspace/ui-helpers";
import {
  dispensingUnitOptions,
  doseUnitOptions,
  prescriptionFrequencyOptions,
  prescriptionRouteOptions,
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

function catalogDisplayName(drug: DrugCatalogItem): string {
  return [drug.name, drug.specification].filter(Boolean).join(" ");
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

export function PrescriptionPanel({
  encounterId,
  onDispenseState,
  onWorkflowState,
}: {
  encounterId: string;
  confirmedConditionCodes?: string[];
  onDispenseState?: (state: DispenseWorkflowDisplayState) => void;
  onWorkflowState?: (state: PrescriptionWorkflowDisplayState) => void;
}) {
  const [copy, setCopy] = useState<PrescriptionUiCopy>(fallbackCopy);
  const [draft, setDraft] = useState<PrescriptionDraft | null>(null);
  const [verification, setVerification] = useState<DispenseVerification | null>(
    null,
  );
  const [line, setLine] = useState<PrescriptionLineDraft>(emptyLine());
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogSuggestions, setCatalogSuggestions] = useState<
    DrugCatalogItem[]
  >([]);
  const [catalogSuggestOpen, setCatalogSuggestOpen] = useState(false);
  const [selectedCatalog, setSelectedCatalog] = useState<DrugCatalogItem>();
  const catalogSuggestGen = useRef(0);
  const catalogListboxId = useId();
  const [ackText, setAckText] = useState("");
  const [patientConfirmId, setPatientConfirmId] = useState("");
  const [fefoPreview, setFefoPreview] = useState<DispenseFefoPreview>();
  const [mapping, setMapping] = useState<DrugErpMappingReadResult>();
  const [secondCheck, setSecondCheck] = useState(false);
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

  useEffect(() => {
    let active = true;
    onDispenseState?.("loading");
    onWorkflowState?.("none");
    void getPrescriptionDraft(encounterId)
      .then((result) => {
        if (!active) return;
        setCopy(result.uiCopy ?? fallbackCopy);
        setDraft(result.prescription);
        onWorkflowState?.(prescriptionDisplayState(result.prescription));
        if (result.prescription?.lines[0]) {
          setLine(result.prescription.lines[0]);
          setCatalogQuery(result.prescription.lines[0].drugDisplayName);
          setPatientConfirmId(result.prescription.patientId);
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
          void getDispenseVerification(encounterId)
            .then((dispense) => {
              if (!active) return;
              setVerification(dispense.verification);
              onDispenseState?.(
                dispense.verification
                  ? dispenseDisplayState(
                      dispense.verification.stockPostingStatus,
                    )
                  : "ready-to-verify",
              );
              if (dispense.uiCopy.verifyAction) {
                setCopy({ ...fallbackCopy, ...dispense.uiCopy });
              }
              if (dispense.fefoPreview) {
                setFefoPreview(dispense.fefoPreview);
              }
              if (dispense.verification) {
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
              if (active) onDispenseState?.("unavailable");
              /* 发药工作流未配置时仍可签方与手工发药。 */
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
  }, [encounterId, onDispenseState, onWorkflowState]);

  useEffect(() => {
    const q = catalogQuery.trim();
    if (q.length < 1) {
      setCatalogSuggestions([]);
      setCatalogSuggestOpen(false);
      return;
    }
    const gen = ++catalogSuggestGen.current;
    const timer = window.setTimeout(() => {
      void searchDrugs(q)
        .then((items) => {
          if (gen !== catalogSuggestGen.current) return;
          setCatalogSuggestions(items);
          setCatalogSuggestOpen(items.length > 0);
        })
        .catch(() => {
          if (gen !== catalogSuggestGen.current) return;
          setCatalogSuggestions([]);
          setCatalogSuggestOpen(false);
        });
    }, 280);
    return () => window.clearTimeout(timer);
  }, [catalogQuery]);

  const signed = draft?.status === "SIGNED";
  const ui = draft?.uiCopy ?? copy;
  const usageComplete = lineIsComplete(line);
  const mappedErpItemCode =
    mapping?.outcome === "UNIQUE" ? mapping.mapping?.erpItemCode : undefined;
  const mappingReady = mapping?.outcome === "UNIQUE" && Boolean(mappedErpItemCode);
  const fefoLine = fefoPreview?.lines[0];
  const fefoIdentity = fefoLine?.recommendedIdentity ?? null;
  const fefoReady = Boolean(fefoIdentity) && !fefoLine?.block;

  useEffect(() => {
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
  }, [line.catalogItemId, selectedCatalog?.id]);

  function pickCatalogItem(drug: DrugCatalogItem) {
    catalogSuggestGen.current += 1;
    setCatalogSuggestOpen(false);
    setCatalogSuggestions([]);
    setCatalogQuery(catalogDisplayName(drug));
    if (!drug.clinicalCode) {
      setSelectedCatalog(drug);
      setError("该目录药品尚未建立临床安全编码，不能猜测英文编码。");
      setLine((current) => ({
        ...current,
        catalogItemId: "",
        drugCode: "",
        drugDisplayName: "",
      }));
      return;
    }
    setError(undefined);
    setSelectedCatalog(drug);
    setLine((current) => ({
      ...current,
      catalogItemId: drug.id,
      drugCode: drug.clinicalCode ?? "",
      drugDisplayName: catalogDisplayName(drug),
    }));
  }

  function applyCatalogDoseProfile() {
    if (!selectedCatalog?.doseProfile) return;
    setLine((current) => ({
      ...current,
      doseAmount: selectedCatalog.doseProfile?.strengthAmount ?? current.doseAmount,
      doseUnit: selectedCatalog.doseProfile?.strengthUnit ?? current.doseUnit,
      dispensingUnit:
        selectedCatalog.doseProfile?.dispensingUnit ?? current.dispensingUnit,
    }));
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

  return (
    <section
      aria-labelledby="prescription-title"
      className="prescription-panel"
    >
      <header>
        <h2 id="prescription-title">处方</h2>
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
      <p>
        保存不会签方。只有「{ui.signAction}」会生成正式处方。护士或 AI
        不能签署。
      </p>
      {draft?.lines.length ? (
        <div className="prescription-lines">
          <table className="prescription-lines__table">
            <caption>处方明细</caption>
            <thead>
              <tr>
                <th scope="col">药品</th>
                <th scope="col">剂量</th>
                <th scope="col">途径</th>
                <th scope="col">频次</th>
                <th scope="col">疗程</th>
                <th scope="col">总量</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              {draft.lines.map((item) => (
                <tr key={item.lineId}>
                  <td>{item.drugDisplayName || "未填写药品名称"}</td>
                  <td>
                    {item.doseAmount}{" "}
                    {item.doseUnitLabel ||
                      usageOptionLabel(doseUnitOptions, item.doseUnit)}
                  </td>
                  <td>
                    {item.routeLabel ||
                      usageOptionLabel(prescriptionRouteOptions, item.route)}
                  </td>
                  <td>
                    {item.frequencyLabel ||
                      usageOptionLabel(
                        prescriptionFrequencyOptions,
                        item.frequency,
                      )}
                  </td>
                  <td>{item.durationDays} 日</td>
                  <td>
                    {item.totalQuantity}{" "}
                    {item.dispensingUnitLabel ||
                      usageOptionLabel(
                        dispensingUnitOptions,
                        item.dispensingUnit,
                      )}
                  </td>
                  <td>
                    <Button
                      className="prescription-lines__action"
                      disabled={signed || working}
                      onClick={() => {
                        setLine(item);
                        setCatalogQuery(item.drugDisplayName);
                      }}
                      type="button"
                    >
                      编辑此行
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="drug-search">
        <label className="drug-search__field">
          检索本诊所药品目录
          <input
            aria-autocomplete="list"
            aria-controls={catalogListboxId}
            aria-expanded={catalogSuggestOpen}
            autoComplete="off"
            disabled={signed || working}
            onChange={(event) => {
              setCatalogQuery(event.target.value);
              setLine((current) => ({
                ...current,
                catalogItemId: "",
                drugCode: "",
                drugDisplayName: "",
              }));
              setSelectedCatalog(undefined);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setCatalogSuggestOpen(false);
              }
            }}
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
              {catalogSuggestions.map((drug) => (
                <li key={drug.id} role="presentation">
                  <button
                    className="drug-search__suggestion"
                    disabled={signed || working}
                    onClick={() => pickCatalogItem(drug)}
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
      </div>
      {line.drugDisplayName ? (
        <p role="status">已选药品：{line.drugDisplayName}</p>
      ) : (
        <p>请从本诊所目录选择药品。不能手填英文内部编码。</p>
      )}
      {mapping ? (
        <p role="status" className="drug-erp-mapping-status">
          {mapping.outcome === "UNIQUE" && mapping.mapping
            ? `已映射 ERP 商品 ${mapping.mapping.erpItemCode} · ${mapping.mapping.specification} · 发药单位 ${mapping.mapping.dispensingUnit} · 映射版本 ${mapping.mapping.mappingVersion}`
            : mapping.message}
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
              setLine({ ...line, doseAmount: event.target.value })
            }
          />
        </label>
        <label>
          剂量单位
          <select
            value={line.doseUnit}
            disabled={signed || working}
            onChange={(event) =>
              setLine({
                ...line,
                doseUnit: event.target.value as PrescriptionLineDraft["doseUnit"],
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
              setLine({
                ...line,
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
              setLine({
                ...line,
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
              setLine({ ...line, durationDays: event.target.value })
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
              setLine({ ...line, totalQuantity: event.target.value })
            }
          />
        </label>
        <label>
          发药单位
          <select
            value={line.dispensingUnit}
            disabled={signed || working}
            onChange={(event) =>
              setLine({
                ...line,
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
      <fieldset>
        <legend>安全检查事实快照</legend>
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
          </div>
        ) : (
          <p>运行安全检查后显示当时使用的事实快照。</p>
        )}
      </fieldset>
      {evaluation ? (
        <div
          role={
            evaluation.findings.some((item) => item.code === "DRUG_NOT_COVERED")
              ? "alertdialog"
              : "status"
          }
        >
          <p>
            {evaluation.overallOutcome === "BLOCKED"
              ? (ui.evaluationBlocked ?? fallbackCopy.evaluationBlocked)
              : evaluation.overallOutcome === "PASS" &&
                  snapshot?.coverageComplete
                ? (ui.evaluationPass ?? fallbackCopy.evaluationPass)
                : evaluation.findings.some(
                      (item) => item.code === "DRUG_NOT_COVERED",
                    )
                  ? (ui.drugNotCoveredAckRequired ??
                    fallbackCopy.drugNotCoveredAckRequired)
                  : (ui.evaluationAbstained ??
                    fallbackCopy.evaluationAbstained)}
          </p>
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
        </div>
      ) : null}
      {draft?.signGate && !draft.signGate.allowed ? (
        <p role="status">{draft.signGate.message}</p>
      ) : (
        <p role="note">{ui.signConfirmPrompt}</p>
      )}
      <label>
        已知晓检查未完成（仅弃答时签方需要）
        <input
          value={ackText}
          disabled={signed || working}
          onChange={(event) => setAckText(event.target.value)}
        />
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <div className="prescription-panel__actions">
        <Button
          disabled={signed || working || !usageComplete}
          onClick={() =>
            void run(async () => {
              if (!lineIsComplete(line)) {
                throw new ClinicApiError(
                  "PRESCRIPTION_LINE_INCOMPLETE",
                  "请先选择目录药品并填写完整用法。",
                );
              }
              const saved = await savePrescriptionDraft(
                encounterId,
                [{ ...line, allergenCodes: line.allergenCodes ?? [] }],
                requestKey("rx-draft"),
                draft?.version,
              );
              setDraft(saved);
              onWorkflowState?.(prescriptionDisplayState(saved));
            })
          }
        >
          {ui.saveAction}
        </Button>
        <Button
          disabled={signed || working || !draft}
          onClick={() =>
            void run(async () => {
              const evaluated = await evaluatePrescriptionDraft(
                encounterId,
                requestKey("rx-eval"),
                draft?.version,
              );
              setDraft(evaluated.prescription);
              onWorkflowState?.(
                prescriptionDisplayState(evaluated.prescription),
              );
              setEvaluation(evaluated.evaluation);
              if (evaluated.snapshot) {
                setSnapshot(evaluated.snapshot);
              }
            })
          }
        >
          {ui.evaluateAction}
        </Button>
        <Button
          disabled={signed || working || !draft}
          onClick={() =>
            void run(async () => {
              const signedDraft = await signPrescription(
                encounterId,
                requestKey("rx-sign"),
                ackText.trim()
                  ? {
                      acknowledgmentCode: "SAFETY_INCOMPLETE_ACKNOWLEDGED",
                      acknowledgmentText: ackText.trim(),
                    }
                  : undefined,
              );
              setDraft(signedDraft);
              onWorkflowState?.(prescriptionDisplayState(signedDraft));
              onDispenseState?.("ready-to-verify");
            })
          }
        >
          {ui.signAction}
        </Button>
        <Button
          disabled={signed || working || !draft}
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
        >
          {ui.declineAction}
        </Button>
        <Button
          disabled={!signed || working}
          onClick={() =>
            void run(async () => {
              const printed = await printPrescription(
                encounterId,
                requestKey("rx-print"),
              );
              const popup = window.open("", "_blank", "noopener,noreferrer");
              if (!popup) {
                throw new ClinicApiError(
                  "PRESCRIPTION_PRINT_WINDOW_BLOCKED",
                  "无法打开打印窗口。",
                );
              }
              popup.document.write(printed.html);
              popup.document.close();
              popup.focus();
              popup.print();
            })
          }
        >
          {ui.printAction}
        </Button>
        <Button
          disabled={!signed || working || Boolean(verification) || !secondCheck || !mappingReady || !fefoReady}
          onClick={() =>
            void run(async () => {
              if (!fefoIdentity || !mappedErpItemCode) return;
              const confirmed = await confirmDispenseVerification(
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
                      requestedQuantity: fefoLine?.requestedQuantity ?? line.totalQuantity,
                      requestedUnit: fefoLine?.requestedUnit ?? line.dispensingUnitLabel ?? "片",
                      selectedBatchId: fefoIdentity.batchId,
                      selectedExpiryDate: fefoIdentity.expiryDate,
                      actualBaseQuantity: fefoIdentity.allocatedBaseQuantity,
                      fefoAllocationIdentity: fefoIdentity,
                    },
                  ],
                },
                requestKey("rx-dispense"),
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
      <p>
        签署不会发药。核验不会扣库存。只有「{ui.postAction ?? "确认库存扣减"}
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
        <p role="status">
          已映射 ERP 商品 {mapping.mapping.erpItemCode}
        </p>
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
              {fefoIdentity.allocatedBaseQuantity} {fefoIdentity.baseStockUnit}{" "}
              · 库位 {fefoIdentity.warehouseCode}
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
                if (dispense.fefoPreview) setFefoPreview(dispense.fefoPreview);
              })
            }
          >
            刷新批次预览
          </Button>
        </section>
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
      {verification ? (
        <p role="status">
          {verification.verificationKind === "NURSE_DISPENSE_VERIFIED"
            ? "护士发药核验已完成。"
            : "医生自助发药核验已完成。"}
          {stockStatus ? ` 库存状态：${stockStatus}。` : " 尚未扣减库存。"}
        </p>
      ) : null}
      <label>
        本次扣减基础数量
        <input
          value={postingQuantity || fefoIdentity?.allocatedBaseQuantity || ""}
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
          disabled={!verification || working || !postingAck || !fefoIdentity}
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
          disabled={!verification || working || !postingAck || !fefoIdentity}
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
          disabled={!verification || working || !postingAck || !latestPosting || !fefoIdentity}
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
          disabled={!verification || working || !postingAck || !fefoIdentity}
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
            (stockStatus !== "POSTED" && stockStatus !== "PARTIALLY_DISPENSED")
          }
          onClick={() =>
            void run(async () => {
              const printed = await printDispenseLabel(
                encounterId,
                requestKey("rx-label"),
              );
              const popup = window.open("", "_blank", "noopener,noreferrer");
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
                  ["章节/页码", [first.chapter, first.pageOrParagraph].filter(Boolean).join(" / ")],
                  ["复核人", first.reviewer],
                ]
                  .filter((entry): entry is [string, string] => Boolean(entry[1]))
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
    </section>
  );
}
