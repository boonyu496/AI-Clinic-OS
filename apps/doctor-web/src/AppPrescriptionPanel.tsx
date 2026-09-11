import { Button, StatusBadge } from "@ai-clinic/ui";
import { useEffect, useState } from "react";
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
  signPrescription,
  printPrescription,
  printDispenseLabel,
  getDispenseLeaflets,
  type DispenseVerification,
  type PrescriptionDraft,
  type PrescriptionLineInput,
  type PrescriptionSafetyEvaluationSummary,
  type PrescriptionUiCopy,
  type StockPosting,
} from "./api/clinic-api";
import {
  type DispenseWorkflowDisplayState,
  type PrescriptionWorkflowDisplayState,
} from "./workspace/ui-helpers";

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

function emptyLine(): PrescriptionLineInput {
  return {
    lineId: requestKey("line"),
    drugCode: "",
    drugDisplayName: "",
    allergenCodes: [],
    doseAmount: "1",
    doseUnit: "mg",
    route: "oral",
    frequency: "once",
    durationDays: "1",
  };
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
  confirmedConditionCodes,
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
  const [line, setLine] = useState<PrescriptionLineInput>(emptyLine());
  const [ackText, setAckText] = useState("");
  const [patientConfirmId, setPatientConfirmId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [actualQuantity, setActualQuantity] = useState("");
  const [requestedQuantity, setRequestedQuantity] = useState("");
  const [erpItemCode, setErpItemCode] = useState("");
  const [secondCheck, setSecondCheck] = useState(false);
  const [postingAck, setPostingAck] = useState(false);
  const [postingQuantity, setPostingQuantity] = useState("");
  const [latestPosting, setLatestPosting] = useState<StockPosting | null>(null);
  const [stockStatus, setStockStatus] = useState<
    DispenseVerification["stockPostingStatus"] | undefined
  >();
  const [leafletSummary, setLeafletSummary] = useState<string>();
  const [error, setError] = useState<string>();
  const [working, setWorking] = useState(false);
  const [evaluation, setEvaluation] =
    useState<PrescriptionSafetyEvaluationSummary>();
  const [allergyEstablishment, setAllergyEstablishment] = useState<
    "NOT_ESTABLISHED" | "NO_KNOWN_ALLERGY" | "HAS_ALLERGIES"
  >("NOT_ESTABLISHED");
  const [allergyCodes, setAllergyCodes] = useState("");
  const [ageYears, setAgeYears] = useState("");
  const [pregnancyLactation, setPregnancyLactation] = useState<
    "NOT_ESTABLISHED" | "NOT_PREGNANT_OR_LACTATING" | "PREGNANT" | "LACTATING"
  >("NOT_ESTABLISHED");
  const [redFlagEstablishment, setRedFlagEstablishment] = useState<
    "NOT_ESTABLISHED" | "ESTABLISHED"
  >("NOT_ESTABLISHED");
  const [redFlagCodes, setRedFlagCodes] = useState("");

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
          setErpItemCode(result.prescription.lines[0].drugCode);
          setPatientConfirmId(result.prescription.patientId);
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

  const signed = draft?.status === "SIGNED";
  const ui = draft?.uiCopy ?? copy;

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
                <th scope="col">编码</th>
                <th scope="col">剂量</th>
                <th scope="col">途径</th>
                <th scope="col">频次</th>
                <th scope="col">疗程</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              {draft.lines.map((item) => (
                <tr key={item.lineId}>
                  <td>{item.drugDisplayName || "未填写药品名称"}</td>
                  <td>{item.drugCode || "未填写编码"}</td>
                  <td>
                    {item.doseAmount} {item.doseUnit}
                  </td>
                  <td>{item.route}</td>
                  <td>{item.frequency}</td>
                  <td>{item.durationDays} 日</td>
                  <td>
                    <Button
                      className="prescription-lines__action"
                      disabled={signed || working}
                      onClick={() => setLine(item)}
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
      <label>
        药品编码
        <input
          value={line.drugCode}
          disabled={signed || working}
          onChange={(event) =>
            setLine({ ...line, drugCode: event.target.value })
          }
        />
      </label>
      <label>
        药品名称
        <input
          value={line.drugDisplayName}
          disabled={signed || working}
          onChange={(event) =>
            setLine({ ...line, drugDisplayName: event.target.value })
          }
        />
      </label>
      <label>
        剂量
        <input
          value={line.doseAmount}
          disabled={signed || working}
          onChange={(event) =>
            setLine({ ...line, doseAmount: event.target.value })
          }
        />
      </label>
      <fieldset>
        <legend>安全检查上下文</legend>
        <p>
          要通过核心规则检查，须由医生确认过敏状态；不得把未建立当作无过敏。
        </p>
        <label>
          过敏状态
          <select
            value={allergyEstablishment}
            disabled={signed || working}
            onChange={(event) =>
              setAllergyEstablishment(
                event.target.value as typeof allergyEstablishment,
              )
            }
          >
            <option value="NOT_ESTABLISHED">未建立</option>
            <option value="NO_KNOWN_ALLERGY">无已知过敏</option>
            <option value="HAS_ALLERGIES">有过敏</option>
          </select>
        </label>
        <label>
          过敏编码（逗号分隔）
          <input
            value={allergyCodes}
            disabled={
              signed || working || allergyEstablishment !== "HAS_ALLERGIES"
            }
            onChange={(event) => setAllergyCodes(event.target.value)}
          />
        </label>
        <label>
          年龄（岁）
          <input
            value={ageYears}
            disabled={signed || working}
            inputMode="numeric"
            onChange={(event) => setAgeYears(event.target.value)}
          />
        </label>
        <label>
          妊娠/哺乳
          <select
            value={pregnancyLactation}
            disabled={signed || working}
            onChange={(event) =>
              setPregnancyLactation(
                event.target.value as typeof pregnancyLactation,
              )
            }
          >
            <option value="NOT_ESTABLISHED">未建立</option>
            <option value="NOT_PREGNANT_OR_LACTATING">非妊娠非哺乳</option>
            <option value="PREGNANT">妊娠</option>
            <option value="LACTATING">哺乳</option>
          </select>
        </label>
        <label>
          红旗状态
          <select
            value={redFlagEstablishment}
            disabled={signed || working}
            onChange={(event) =>
              setRedFlagEstablishment(
                event.target.value as typeof redFlagEstablishment,
              )
            }
          >
            <option value="NOT_ESTABLISHED">未建立</option>
            <option value="ESTABLISHED">已建立</option>
          </select>
        </label>
        <label>
          红旗编码（逗号分隔，如 SEVERE_BRADYCARDIA、SHOCK）
          <input
            value={redFlagCodes}
            disabled={
              signed || working || redFlagEstablishment !== "ESTABLISHED"
            }
            onChange={(event) => setRedFlagCodes(event.target.value)}
          />
        </label>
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
            {evaluation.overallOutcome === "PASS"
              ? (ui.evaluationPass ?? fallbackCopy.evaluationPass)
              : evaluation.overallOutcome === "BLOCKED"
                ? (ui.evaluationBlocked ?? fallbackCopy.evaluationBlocked)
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
          disabled={signed || working}
          onClick={() =>
            void run(async () => {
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
                {
                  allergyEstablishment,
                  allergies:
                    allergyEstablishment === "HAS_ALLERGIES"
                      ? allergyCodes
                          .split(",")
                          .map((code) => code.trim())
                          .filter(Boolean)
                          .map((substanceCode) => ({
                            substanceCode,
                            clinicalStatus: "active" as const,
                          }))
                      : [],
                  ...(ageYears.trim()
                    ? { ageYears: Number(ageYears.trim()) }
                    : {}),
                  pregnancyLactation,
                  hepaticFunction: "NOT_ESTABLISHED",
                  renalFunction: "NOT_ESTABLISHED",
                  conditionEstablishment:
                    confirmedConditionCodes &&
                    confirmedConditionCodes.length > 0
                      ? "ESTABLISHED"
                      : "NOT_ESTABLISHED",
                  conditionCodes: confirmedConditionCodes ?? [],
                  currentMedicationCodes: [],
                  redFlagEstablishment,
                  redFlagCodes:
                    redFlagEstablishment === "ESTABLISHED"
                      ? redFlagCodes
                          .split(",")
                          .map((code) => code.trim())
                          .filter(Boolean)
                      : [],
                },
              );
              setDraft(evaluated.prescription);
              onWorkflowState?.(
                prescriptionDisplayState(evaluated.prescription),
              );
              setEvaluation(evaluated.evaluation);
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
          disabled={!signed || working || Boolean(verification) || !secondCheck}
          onClick={() =>
            void run(async () => {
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
                      erpItemCode: erpItemCode || line.drugCode,
                      requestedQuantity: requestedQuantity,
                      requestedUnit: "片",
                      selectedBatchId: batchId,
                      selectedExpiryDate: expiryDate,
                      actualBaseQuantity: actualQuantity,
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
      <label>
        ERP 药品编码
        <input
          value={erpItemCode}
          disabled={!signed || working || Boolean(verification)}
          onChange={(event) => setErpItemCode(event.target.value)}
        />
      </label>
      <label>
        请发数量
        <input
          value={requestedQuantity}
          disabled={!signed || working || Boolean(verification)}
          onChange={(event) => setRequestedQuantity(event.target.value)}
        />
      </label>
      <label>
        核验批次
        <input
          value={batchId}
          disabled={!signed || working || Boolean(verification)}
          onChange={(event) => setBatchId(event.target.value)}
        />
      </label>
      <label>
        核验效期
        <input
          value={expiryDate}
          disabled={!signed || working || Boolean(verification)}
          onChange={(event) => setExpiryDate(event.target.value)}
        />
      </label>
      <label>
        实发基础数量
        <input
          value={actualQuantity}
          disabled={!signed || working || Boolean(verification)}
          onChange={(event) => setActualQuantity(event.target.value)}
        />
      </label>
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
          value={postingQuantity || actualQuantity}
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
          disabled={!verification || working || !postingAck}
          onClick={() =>
            void run(async () => {
              const result = await postStockDeduction(
                encounterId,
                {
                  operation: "DEDUCT",
                  postingKind: "FULL",
                  acknowledged: true,
                  lines: [
                    {
                      lineId: line.lineId,
                      erpItemCode: erpItemCode || line.drugCode,
                      selectedBatchId: batchId,
                      selectedExpiryDate: expiryDate,
                      actualBaseQuantity: actualQuantity,
                    },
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
          disabled={!verification || working || !postingAck}
          onClick={() =>
            void run(async () => {
              const result = await postStockDeduction(
                encounterId,
                {
                  operation: "DEDUCT",
                  postingKind: "PARTIAL",
                  reasonCode: "PARTIAL_SUPPLY",
                  acknowledged: true,
                  lines: [
                    {
                      lineId: line.lineId,
                      erpItemCode: erpItemCode || line.drugCode,
                      selectedBatchId: batchId,
                      selectedExpiryDate: expiryDate,
                      actualBaseQuantity: postingQuantity || actualQuantity,
                    },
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
          disabled={!verification || working || !postingAck || !latestPosting}
          onClick={() =>
            void run(async () => {
              if (!latestPosting) return;
              const result = await postStockDeduction(
                encounterId,
                {
                  operation: "RETURN",
                  relatedPostingId: latestPosting.id,
                  reasonCode: "DISPENSE_ERROR",
                  acknowledged: true,
                  lines: [
                    {
                      lineId: line.lineId,
                      erpItemCode: erpItemCode || line.drugCode,
                      selectedBatchId: batchId,
                      selectedExpiryDate: expiryDate,
                      actualBaseQuantity: postingQuantity || actualQuantity,
                    },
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
          disabled={!verification || working || !postingAck}
          onClick={() =>
            void run(async () => {
              const result = await postStockDeduction(
                encounterId,
                {
                  operation: "CANCEL_REMAINDER",
                  reasonCode: "PATIENT_UNAVAILABLE",
                  acknowledged: true,
                  lines: [
                    {
                      lineId: line.lineId,
                      erpItemCode: erpItemCode || line.drugCode,
                      selectedBatchId: batchId,
                      selectedExpiryDate: expiryDate,
                      actualBaseQuantity: actualQuantity,
                    },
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
                setLeafletSummary(
                  first?.message ?? "当前药品没有已授权的说明书摘要。",
                );
                return;
              }
              setLeafletSummary(
                `${first.title}。${first.usageSummary ?? ""} ${first.contraindicationSummary ?? ""} 说明书摘要属于知识层，不是患者病历。`,
              );
            })
          }
        >
          {ui.leafletAction ?? "查看合规说明书"}
        </Button>
      </div>
      {leafletSummary ? <p role="status">{leafletSummary}</p> : null}
    </section>
  );
}
