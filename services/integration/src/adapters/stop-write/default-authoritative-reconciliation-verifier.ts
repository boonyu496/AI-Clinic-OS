import type {
  AuthoritativeReconciliationVerifier,
  AuthoritativeVerifyInput,
  AuthoritativeVerifyResult,
  StopWriteScope,
} from "../../ports/stop-write-latch-repository.js";
import type { ClinicalGateway } from "../../ports/clinical-gateway.js";
import type { PrescriptionDraftRepository } from "../../ports/prescription-draft-repository.js";
import type { BillingProvider } from "../../ports/billing-provider.js";
import type { DispenseVerificationRepository } from "../../ports/dispense-verification-repository.js";
import type { StockPostingRepository } from "../../ports/stock-posting.js";
import type {
  DiscrepancyResolutionInput,
  PaperReconciliationRecord,
  PaperVisitDetails,
  PaperRxDetails,
  PaperChargeDetails,
  PaperDispenseDetails,
  PaperReconcileDetails,
} from "../../domain/stop-write-latch.js";
import type { RequestContext } from "../../domain/patient.js";
import type { FormalPaperEvidenceReader } from "../../ports/formal-paper-evidence-reader.js";

export interface DefaultAuthoritativeVerifierOptions {
  formalEvidenceReader?: FormalPaperEvidenceReader | undefined;
  clinicalGateway?: ClinicalGateway | undefined;
  prescriptionDraftRepository?: PrescriptionDraftRepository | undefined;
  billingProvider?: BillingProvider | undefined;
  dispenseVerificationRepository?: DispenseVerificationRepository | undefined;
  stockPostingRepository?: StockPostingRepository | undefined;
}

function canonicalPaperFacts(
  docType: AuthoritativeVerifyInput["paperDocType"],
  details: AuthoritativeVerifyInput["businessDetails"],
  paper: boolean,
): string | undefined {
  if (!details) return undefined;
  const value = details as Record<string, unknown>;
  const nonEmpty = (item: unknown): string | undefined =>
    typeof item === "string" && item.trim() ? item.trim() : undefined;
  const whole = (item: unknown, positive = false): number | undefined =>
    typeof item === "number" &&
    Number.isSafeInteger(item) &&
    item >= (positive ? 1 : 0)
      ? item
      : undefined;
  const lines = (
    input: unknown,
    fields: readonly string[],
  ): string[] | undefined => {
    if (!Array.isArray(input) || input.length === 0) return undefined;
    const parsed: string[] = [];
    for (const raw of input) {
      if (!raw || typeof raw !== "object") return undefined;
      const row = raw as Record<string, unknown>;
      const values = fields.map((field) =>
        field === "quantity"
          ? whole(row[field], true)
          : field === "amountCents"
            ? whole(row[field])
            : nonEmpty(row[field]),
      );
      if (values.some((item) => item === undefined)) return undefined;
      parsed.push(JSON.stringify(values));
    }
    return parsed.sort();
  };
  switch (docType) {
    case "PAPER-VISIT": {
      const complaint = nonEmpty(value.chiefComplaint);
      const vitals = nonEmpty(value.vitalSignsSummary);
      if (
        !complaint ||
        !vitals ||
        (paper && !nonEmpty(value.physicianSignature))
      )
        return undefined;
      return JSON.stringify([complaint, vitals]);
    }
    case "PAPER-RX": {
      const rxLines = lines(value.lines, [
        "drugCode",
        "quantity",
        "dosageInstruction",
      ]);
      if (!rxLines || (paper && !nonEmpty(value.physicianSignature)))
        return undefined;
      return JSON.stringify(rxLines);
    }
    case "PAPER-CHARGE": {
      const chargeLines = lines(value.items, [
        "itemId",
        "quantity",
        "amountCents",
      ]);
      const total = whole(value.totalAmountCents);
      const settled = whole(value.settledAmountCents);
      if (!chargeLines || total === undefined || settled === undefined)
        return undefined;
      return JSON.stringify([chargeLines, total, settled]);
    }
    case "PAPER-DISPENSE": {
      const dispenseLines = lines(value.lines, [
        "drugCode",
        "batchNumber",
        "quantity",
      ]);
      const at = nonEmpty(value.dispensedAt);
      if (
        !dispenseLines ||
        !at ||
        !/(?:Z|[+-]\d{2}:\d{2})$/.test(at) ||
        Number.isNaN(Date.parse(at)) ||
        (paper && !nonEmpty(value.secondaryChecker))
      )
        return undefined;
      return JSON.stringify([dispenseLines, new Date(at).toISOString()]);
    }
    case "PAPER-RECONCILE": {
      const date = nonEmpty(value.targetDate);
      const expected = whole(value.expectedTotalCents);
      const actual = whole(value.actualSettledCents);
      if (
        !date ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ||
        new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date ||
        expected === undefined ||
        actual === undefined ||
        (paper && !nonEmpty(value.reconciledBy))
      )
        return undefined;
      return JSON.stringify([date, expected, actual]);
    }
  }
}

const formalReceiptPatterns: Record<
  AuthoritativeVerifyInput["paperDocType"],
  RegExp
> = {
  "PAPER-VISIT": /^fhir:Encounter\/[^\s/]+$/,
  "PAPER-RX": /^fhir:MedicationRequest\/[^\s/]+$/,
  "PAPER-CHARGE": /^erp:SalesInvoice\/[^\s/]+$/,
  "PAPER-DISPENSE": /^(?:erp:StockEntry|fhir:MedicationDispense)\/[^\s/]+$/,
  "PAPER-RECONCILE": /^erp:POSClosingEntry\/[^\s/]+$/,
};

function toRequestContext(scope: StopWriteScope): RequestContext {
  return {
    tenantId: scope.tenantId,
    clinicId: scope.clinicId,
  };
}

function normalizeEncounterId(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("fhir:Encounter/")) {
    return trimmed.slice("fhir:Encounter/".length);
  }
  return trimmed;
}

/** Local checks narrow candidates; only a configured formal source reader can confirm them. */
export class DefaultAuthoritativeReconciliationVerifier implements AuthoritativeReconciliationVerifier {
  readonly verifyResolution?: (input: {
    scope: StopWriteScope;
    record: PaperReconciliationRecord;
    resolutionActorId?: string | undefined;
    dispositionAction: DiscrepancyResolutionInput["dispositionAction"];
    resolutionNote?: string | undefined;
    correctionReferenceId?: string | undefined;
    adjudicationReason?: string | undefined;
  }) => Promise<{
    verified: boolean;
    officialReceiptId?: string;
    reason?: string;
  }>;

  constructor(
    private readonly options: DefaultAuthoritativeVerifierOptions = {},
  ) {
    const hasAnySource = Boolean(
      options.clinicalGateway ||
      options.prescriptionDraftRepository ||
      options.billingProvider ||
      options.dispenseVerificationRepository ||
      options.stockPostingRepository,
    );
    if (hasAnySource) {
      this.verifyResolution = this.verifyResolutionWithProof.bind(this);
    }
  }

  async verify(
    input: AuthoritativeVerifyInput,
  ): Promise<AuthoritativeVerifyResult> {
    if (!input.businessDetails) {
      return {
        matched: false,
        discrepancyNote:
          "PAPER_BUSINESS_DETAILS_REQUIRED: 纸质单据业务明细缺失，无法进行逐字段核验",
      };
    }

    let local: AuthoritativeVerifyResult;
    switch (input.paperDocType) {
      case "PAPER-VISIT":
        local = await this.verifyVisit(input);
        break;
      case "PAPER-RX":
        local = await this.verifyPrescription(input);
        break;
      case "PAPER-CHARGE":
        local = await this.verifyCharge(input);
        break;
      case "PAPER-DISPENSE":
        local = await this.verifyDispense(input);
        break;
      case "PAPER-RECONCILE":
        local = await this.verifyDailyReconcile(input);
        break;
      default:
        return {
          matched: false,
          discrepancyNote: "UNSUPPORTED_PAPER_DOC_TYPE",
        };
    }
    if (!local.matched) return local;
    const paperFacts = canonicalPaperFacts(
      input.paperDocType,
      input.businessDetails,
      true,
    );
    if (!paperFacts) {
      return {
        matched: false,
        discrepancyNote: "PAPER_BUSINESS_DETAILS_INCOMPLETE",
      };
    }
    const reader = this.options.formalEvidenceReader;
    if (!reader) {
      return {
        matched: false,
        discrepancyNote: "FORMAL_SOURCE_READBACK_UNCONFIGURED",
      };
    }
    let fact;
    try {
      fact = await reader.readPaperFact({
        scope: input.scope,
        paperDocType: input.paperDocType,
        electronicReferenceId: input.electronicReferenceId,
        patientIdentifier: input.patientIdentifier,
      });
    } catch {
      return {
        matched: false,
        discrepancyNote: "FORMAL_SOURCE_READBACK_UNKNOWN",
      };
    }
    if (
      !fact ||
      fact.scope.tenantId !== input.scope.tenantId ||
      fact.scope.clinicId !== input.scope.clinicId ||
      fact.paperDocType !== input.paperDocType ||
      fact.electronicReferenceId !== input.electronicReferenceId ||
      fact.patientIdentifier !== input.patientIdentifier ||
      fact.status !== "FINAL" ||
      !fact.sourceVersion.trim() ||
      !formalReceiptPatterns[input.paperDocType].test(fact.officialReceiptId) ||
      canonicalPaperFacts(input.paperDocType, fact.businessDetails, false) !==
        paperFacts
    ) {
      return { matched: false, discrepancyNote: "FORMAL_SOURCE_FACT_MISMATCH" };
    }
    return { matched: true, officialReceiptId: fact.officialReceiptId };
  }

  private async verifyVisit(
    input: AuthoritativeVerifyInput,
  ): Promise<AuthoritativeVerifyResult> {
    if (!this.options.clinicalGateway) {
      return {
        matched: false,
        discrepancyNote: "CLINICAL_GATEWAY_UNAVAILABLE: 门诊临床网关未装配",
      };
    }
    const encounterId = normalizeEncounterId(input.electronicReferenceId);
    if (!encounterId) {
      return {
        matched: false,
        discrepancyNote: "ENCOUNTER_ID_REQUIRED: 门诊电子引用不可为空",
      };
    }

    const details = input.businessDetails as unknown as PaperVisitDetails;
    if (
      !details ||
      !details.chiefComplaint?.trim() ||
      !details.vitalSignsSummary?.trim() ||
      !details.physicianSignature?.trim()
    ) {
      return {
        matched: false,
        discrepancyNote:
          "VISIT_DETAILS_INCOMPLETE: 纸质接诊单必须包含主诉要点、体征要点与医生签名",
      };
    }

    const encounter = await this.options.clinicalGateway.getEncounter(
      { tenantId: input.scope.tenantId, clinicId: input.scope.clinicId },
      encounterId,
    );

    if (!encounter) {
      return {
        matched: false,
        discrepancyNote: `ENCOUNTER_NOT_FOUND: 未找到就诊记录 ${encounterId}`,
      };
    }

    if (encounter.patientId !== input.patientIdentifier) {
      return {
        matched: false,
        discrepancyNote: `PATIENT_MISMATCH: 就诊记录患者 ${encounter.patientId} 与纸单患者 ${input.patientIdentifier} 不一致`,
      };
    }

    const invalidStatuses = ["entered-in-error", "cancelled"];
    if (invalidStatuses.includes(encounter.status?.toLowerCase() ?? "")) {
      return {
        matched: false,
        discrepancyNote: `ENCOUNTER_STATUS_INVALID: 就诊记录状态为 ${encounter.status}，非有效门诊事实`,
      };
    }

    // 逐字段核查主诉一致性（若电子记录有主诉或摘要）
    const electronicSummary =
      (encounter as unknown as { summary?: string; chiefComplaint?: string })
        .chiefComplaint ??
      (encounter as unknown as { summary?: string }).summary;
    if (
      electronicSummary &&
      !electronicSummary.includes(details.chiefComplaint) &&
      !details.chiefComplaint.includes(electronicSummary)
    ) {
      return {
        matched: false,
        discrepancyNote: "CHIEF_COMPLAINT_MISMATCH: 纸面主诉与系统记录不一致",
      };
    }

    return { matched: true };
  }

  private async verifyPrescription(
    input: AuthoritativeVerifyInput,
  ): Promise<AuthoritativeVerifyResult> {
    if (!this.options.prescriptionDraftRepository) {
      return {
        matched: false,
        discrepancyNote: "PRESCRIPTION_SOURCE_UNAVAILABLE: 处方事实源未装配",
      };
    }

    const details = input.businessDetails as unknown as PaperRxDetails;
    if (
      !details ||
      !Array.isArray(details.lines) ||
      details.lines.length === 0 ||
      !details.physicianSignature?.trim()
    ) {
      return {
        matched: false,
        discrepancyNote:
          "PRESCRIPTION_DETAILS_INCOMPLETE: 纸质处方必须包含处方明细行与医生手签",
      };
    }

    const context = toRequestContext(input.scope);
    const draft = await this.options.prescriptionDraftRepository.findDraft({
      context,
      encounterId: input.electronicReferenceId,
      patientId: input.patientIdentifier,
    });

    if (!draft) {
      return {
        matched: false,
        discrepancyNote: `PRESCRIPTION_NOT_FOUND: 未找到就诊 ${input.electronicReferenceId} 对应的已归档处方`,
      };
    }

    if (draft.patientId !== input.patientIdentifier) {
      return {
        matched: false,
        discrepancyNote: `PATIENT_MISMATCH: 处方患者 ${draft.patientId} 与纸单患者 ${input.patientIdentifier} 不一致`,
      };
    }

    if (draft.status !== "SIGNED") {
      return {
        matched: false,
        discrepancyNote: `PRESCRIPTION_NOT_SIGNED: 处方状态为 ${draft.status}，未正式签署生效`,
      };
    }

    // 严禁使用本地草稿 ID 充当正式回执（F2）
    if (
      !draft.medicationRequestIds ||
      draft.medicationRequestIds.length === 0
    ) {
      return {
        matched: false,
        discrepancyNote:
          "FORMAL_MEDICATION_REQUESTS_NOT_ISSUED: 处方未取得 Medplum 官方正式资源回执",
      };
    }

    // 双向逐行严格比对药品明细（F1）
    if (details.lines.length !== draft.lines.length) {
      return {
        matched: false,
        discrepancyNote: `PRESCRIPTION_LINES_COUNT_MISMATCH: 纸单处方开具 ${details.lines.length} 行与电子处方 ${draft.lines.length} 行不一致`,
      };
    }

    for (const paperLine of details.lines) {
      const match = draft.lines.find(
        (dl) =>
          (dl.drugCode === paperLine.drugCode ||
            dl.catalogItemId === paperLine.drugCode) &&
          (dl.totalQuantity === String(paperLine.quantity) ||
            Number(dl.totalQuantity) === paperLine.quantity ||
            (dl as unknown as { quantity?: number }).quantity ===
              paperLine.quantity),
      );
      if (!match) {
        return {
          matched: false,
          discrepancyNote: `PRESCRIPTION_LINE_MISMATCH: 纸单药品 ${paperLine.drugCode}（数量: ${paperLine.quantity}）在电子处方中未找到严格匹配行`,
        };
      }
      const matchDosage = (match as unknown as { dosageInstruction?: string })
        .dosageInstruction;
      if (
        paperLine.dosageInstruction &&
        matchDosage &&
        paperLine.dosageInstruction.trim() !== matchDosage.trim()
      ) {
        return {
          matched: false,
          discrepancyNote: `PRESCRIPTION_DOSAGE_MISMATCH: 药品 ${paperLine.drugCode} 的纸面与电子用法不一致`,
        };
      }
    }

    return { matched: true };
  }

  private async verifyCharge(
    input: AuthoritativeVerifyInput,
  ): Promise<AuthoritativeVerifyResult> {
    if (!this.options.billingProvider) {
      return {
        matched: false,
        discrepancyNote: "BILLING_SOURCE_UNAVAILABLE: 财务过账事实源未装配",
      };
    }

    const details = input.businessDetails as unknown as PaperChargeDetails;
    if (
      !details ||
      typeof details.totalAmountCents !== "number" ||
      typeof details.settledAmountCents !== "number" ||
      !Array.isArray(details.items) ||
      details.items.length === 0
    ) {
      return {
        matched: false,
        discrepancyNote:
          "CHARGE_DETAILS_INCOMPLETE: 纸质收费单必须包含收费项目明细、总金额与实收金额",
      };
    }

    const context = toRequestContext(input.scope);
    const charge = await this.options.billingProvider.getCharge(
      context,
      input.electronicReferenceId,
    );

    if (!charge) {
      return {
        matched: false,
        discrepancyNote: `CHARGE_NOT_FOUND: 未找到收费单 ${input.electronicReferenceId}`,
      };
    }

    if (!charge.patientId || charge.patientId !== input.patientIdentifier) {
      return {
        matched: false,
        discrepancyNote: `CHARGE_PATIENT_MISMATCH: 收费记录患者关联缺失或与纸单患者 ${input.patientIdentifier} 不匹配`,
      };
    }

    if (charge.status !== "POSTED") {
      return {
        matched: false,
        discrepancyNote: `CHARGE_NOT_POSTED: 收费单状态为 ${charge.status}，未正式记账`,
      };
    }

    // 严禁拿本地临时投影 ID 伪充正式 ERP 凭证（F2）
    const externalInvoiceId =
      charge.providerReference &&
      charge.providerReference !== charge.id &&
      !charge.providerReference.startsWith("chg-local")
        ? charge.providerReference
        : (charge as unknown as { erpInvoiceNo?: string }).erpInvoiceNo;

    if (!externalInvoiceId) {
      return {
        matched: false,
        discrepancyNote:
          "FORMAL_ERP_INVOICE_MISSING: 收费记录缺少 ERPNext 外部正式发票凭单编号",
      };
    }

    // 逐分核对金额（F1）
    if (details.totalAmountCents !== charge.postedChargeTotalMinor) {
      return {
        matched: false,
        discrepancyNote: `CHARGE_AMOUNT_MISMATCH: 纸面总额 ${details.totalAmountCents} 分与电子记账金额 ${charge.postedChargeTotalMinor} 分不符`,
      };
    }
    if (details.settledAmountCents !== charge.postedChargeTotalMinor) {
      return {
        matched: false,
        discrepancyNote: `CHARGE_SETTLED_MISMATCH: 纸面实收 ${details.settledAmountCents} 分与记账结算金额 ${charge.postedChargeTotalMinor} 分不符`,
      };
    }

    // 逐项核对明细数量与金额
    const chargeLines = Array.isArray(charge.lines) ? charge.lines : [];
    if (chargeLines.length === 0) {
      return {
        matched: false,
        discrepancyNote: "CHARGE_LINES_MISSING: 电子收费单缺少明细行",
      };
    }

    for (const paperItem of details.items) {
      const match = chargeLines.find(
        (l) =>
          l.serviceItemId === paperItem.itemId ||
          l.serviceCodeSnapshot === paperItem.itemId ||
          l.erpItemCode === paperItem.itemId,
      );
      if (!match) {
        return {
          matched: false,
          discrepancyNote: `CHARGE_ITEM_MISMATCH: 纸面收费项目 ${paperItem.itemId} 在电子收费明细中不存在`,
        };
      }
      if (match.lineAmountMinor !== paperItem.amountCents) {
        return {
          matched: false,
          discrepancyNote: `CHARGE_ITEM_AMOUNT_MISMATCH: 项目 ${paperItem.itemId} 纸面金额 ${paperItem.amountCents} 分与记账明细 ${match.lineAmountMinor} 分不符`,
        };
      }
    }

    return { matched: true };
  }

  private async verifyDispense(
    input: AuthoritativeVerifyInput,
  ): Promise<AuthoritativeVerifyResult> {
    if (
      !this.options.dispenseVerificationRepository ||
      !this.options.stockPostingRepository
    ) {
      return {
        matched: false,
        discrepancyNote:
          "DISPENSE_OR_STOCK_SOURCE_UNAVAILABLE: 发药或库存过账事实源未装配",
      };
    }

    const details = input.businessDetails as unknown as PaperDispenseDetails;
    if (
      !details ||
      !Array.isArray(details.lines) ||
      details.lines.length === 0 ||
      !details.secondaryChecker?.trim()
    ) {
      return {
        matched: false,
        discrepancyNote:
          "DISPENSE_DETAILS_INCOMPLETE: 纸质发药核验单必须包含药品批次明细与二次核对签名",
      };
    }

    const context = toRequestContext(input.scope);
    const verification =
      await this.options.dispenseVerificationRepository.findByEncounter({
        context,
        encounterId: input.electronicReferenceId,
        patientId: input.patientIdentifier,
      });

    if (!verification) {
      return {
        matched: false,
        discrepancyNote: `DISPENSE_NOT_FOUND: 未找到就诊 ${input.electronicReferenceId} 对应的发药记录`,
      };
    }

    if (!verification.stockMutated) {
      return {
        matched: false,
        discrepancyNote: "STOCK_NOT_MUTATED: 发药记录未完成真实库存过账扣减",
      };
    }

    const postings = await this.options.stockPostingRepository.listByEncounter({
      context,
      encounterId: input.electronicReferenceId,
      patientId: input.patientIdentifier,
    });

    const successfulPosting = postings.find(
      (p) => p.status === "POSTED" && p.stockMutated,
    );

    if (!successfulPosting) {
      return {
        matched: false,
        discrepancyNote:
          "FORMAL_STOCK_POSTING_NOT_FOUND: 未找到正式库存扣减过账凭单",
      };
    }

    // 严禁使用本地临时 ID，必须具有真实外部单据凭单（F2）
    const formalReceipt = successfulPosting.erpDocumentId
      ? `erp:StockEntry/${successfulPosting.erpDocumentId}`
      : successfulPosting.fhirMedicationDispenseId
        ? `fhir:MedicationDispense/${successfulPosting.fhirMedicationDispenseId}`
        : undefined;

    if (!formalReceipt) {
      return {
        matched: false,
        discrepancyNote:
          "FORMAL_STOCK_RECEIPT_MISSING: 过账记录缺少 ERP 或 FHIR 正式凭证编号",
      };
    }

    // 逐行核对批号与整数基准扣减数量（F1）
    const actualLines = successfulPosting.lines ?? [];
    for (const paperLine of details.lines) {
      const match = actualLines.find(
        (al) =>
          al.selectedBatchId === paperLine.batchNumber ||
          (al as unknown as { batchNo?: string }).batchNo ===
            paperLine.batchNumber,
      );
      if (!match) {
        return {
          matched: false,
          discrepancyNote: `DISPENSE_BATCH_MISMATCH: 纸单批号 ${paperLine.batchNumber} 在正式出库过账明细中不存在`,
        };
      }
      const actualQty = parseInt(match.actualBaseQuantity, 10);
      if (actualQty !== paperLine.quantity) {
        return {
          matched: false,
          discrepancyNote: `DISPENSE_QUANTITY_MISMATCH: 批号 ${paperLine.batchNumber} 纸面数量 ${paperLine.quantity} 与实际出库基准扣减数量 ${actualQty} 不一致`,
        };
      }
    }

    return { matched: true };
  }

  private async verifyDailyReconcile(
    input: AuthoritativeVerifyInput,
  ): Promise<AuthoritativeVerifyResult> {
    if (!this.options.billingProvider) {
      return {
        matched: false,
        discrepancyNote: "BILLING_SOURCE_UNAVAILABLE: 财务事实源未装配",
      };
    }

    const details = input.businessDetails as unknown as PaperReconcileDetails;
    if (
      !details ||
      !details.targetDate ||
      typeof details.actualSettledCents !== "number" ||
      !details.reconciledBy?.trim()
    ) {
      return {
        matched: false,
        discrepancyNote:
          "DAILY_RECONCILE_DETAILS_INCOMPLETE: 日结对账单必须包含业务日期、实收总额与对账人签名",
      };
    }

    const context = toRequestContext(input.scope);
    const dateStr = details.targetDate;
    const summary = await this.options.billingProvider.getDailySummary(
      context,
      { date: dateStr },
    );

    if (!summary) {
      return {
        matched: false,
        discrepancyNote: `DAILY_SUMMARY_NOT_FOUND: 未找到日期 ${dateStr} 的日结数据`,
      };
    }

    // 逐分核对日结金额（F1）
    if (details.actualSettledCents !== summary.postedChargeTotalMinor) {
      return {
        matched: false,
        discrepancyNote: `DAILY_RECONCILE_AMOUNT_MISMATCH: 纸面实收 ${details.actualSettledCents} 分与系统实结 ${summary.postedChargeTotalMinor} 分不符`,
      };
    }

    // 严禁拼接日期伪造官方凭证，必须取得财务日结正式凭单（F2）
    const closingEntryId =
      (summary as unknown as { erpClosingEntryId?: string })
        .erpClosingEntryId ??
      (summary as unknown as { closingVoucherId?: string }).closingVoucherId;

    if (!closingEntryId) {
      return {
        matched: false,
        discrepancyNote:
          "FORMAL_DAILY_CLOSING_VOUCHER_MISSING: 未找到 ERPNext POSClosingEntry 正式结账凭单",
      };
    }

    return { matched: true };
  }

  private async verifyResolutionWithProof(input: {
    scope: StopWriteScope;
    record: PaperReconciliationRecord;
    resolutionActorId?: string | undefined;
    dispositionAction: DiscrepancyResolutionInput["dispositionAction"];
    resolutionNote?: string | undefined;
    correctionReferenceId?: string | undefined;
    adjudicationReason?: string | undefined;
  }): Promise<{
    verified: boolean;
    officialReceiptId?: string;
    reason?: string;
  }> {
    const local = await this.doVerifyResolution(input);
    if (!local.verified) return local;
    const reader = this.options.formalEvidenceReader?.readResolutionFact;
    if (!reader) {
      return {
        verified: false,
        reason: "FORMAL_RESOLUTION_READBACK_UNCONFIGURED",
      };
    }
    let proof;
    try {
      proof = await reader({
        scope: input.scope,
        record: input.record,
        dispositionAction: input.dispositionAction,
        ...(input.correctionReferenceId
          ? { correctionReferenceId: input.correctionReferenceId }
          : {}),
      });
    } catch {
      return { verified: false, reason: "FORMAL_RESOLUTION_READBACK_UNKNOWN" };
    }
    if (
      !proof ||
      !(input.resolutionActorId ?? input.record.resolvedBy?.id)?.trim() ||
      proof.scope.tenantId !== input.scope.tenantId ||
      proof.scope.clinicId !== input.scope.clinicId ||
      proof.recordId !== input.record.id ||
      proof.paperDocType !== input.record.paperDocType ||
      proof.paperSerialNo !== input.record.paperSerialNo ||
      proof.patientIdentifier !== input.record.patientIdentifier ||
      proof.originalReferenceId !== input.record.electronicReferenceId ||
      proof.dispositionAction !== input.dispositionAction ||
      proof.status !== "COMMITTED" ||
      !proof.auditEventId ||
      !proof.officialReceiptId ||
      !proof.qualifiedDecisionActorId ||
      proof.qualifiedDecisionActorId !==
        (input.resolutionActorId ?? input.record.resolvedBy?.id) ||
      (input.dispositionAction !== "FORMAL_CORRECTION_FILED" &&
        proof.qualifiedDecisionActorId === input.record.reconciledBy.id) ||
      (input.dispositionAction === "FORMAL_CORRECTION_FILED" &&
        (proof.correctionReferenceId !== input.correctionReferenceId ||
          proof.correctionReferenceId === input.record.electronicReferenceId ||
          proof.officialReceiptId !== local.officialReceiptId ||
          !formalReceiptPatterns[input.record.paperDocType].test(
            proof.officialReceiptId,
          ) ||
          !proof.originalOperationId ||
          !proof.beforeVersion ||
          !proof.afterVersion ||
          proof.beforeVersion === proof.afterVersion)) ||
      (input.dispositionAction !== "FORMAL_CORRECTION_FILED" &&
        (!proof.paperControlEventId ||
          proof.officialReceiptId !==
            `audit:PaperDisposition/${proof.auditEventId}`))
    ) {
      return { verified: false, reason: "FORMAL_RESOLUTION_EVIDENCE_MISMATCH" };
    }
    return { verified: true, officialReceiptId: proof.officialReceiptId };
  }

  /** Local source checks are necessary, but never sufficient to close a discrepancy. */
  private async doVerifyResolution(input: {
    scope: StopWriteScope;
    record: PaperReconciliationRecord;
    resolutionActorId?: string | undefined;
    dispositionAction: DiscrepancyResolutionInput["dispositionAction"];
    resolutionNote?: string | undefined;
    correctionReferenceId?: string | undefined;
    adjudicationReason?: string | undefined;
  }): Promise<{
    verified: boolean;
    officialReceiptId?: string;
    reason?: string;
  }> {
    switch (input.dispositionAction) {
      case "FORMAL_CORRECTION_FILED": {
        const corrRef = input.correctionReferenceId?.trim();
        if (!corrRef) {
          return {
            verified: false,
            reason:
              "CORRECTION_REFERENCE_REQUIRED: 正式更正处置必须提供更正后生效资源引用",
          };
        }
        if (corrRef === input.record.electronicReferenceId) {
          return { verified: false, reason: "CORRECTION_REFERENCE_UNCHANGED" };
        }

        // 严格因果关系与同患者/同诊所绑定查验（F3）
        const result = await this.verifyCorrectionReference(
          input.scope,
          input.record.paperDocType,
          corrRef,
          input.record.patientIdentifier,
          input.record.electronicReferenceId,
        );

        if (!result.verified || !result.externalReceiptId) {
          return {
            verified: false,
            reason:
              result.reason ??
              `FORMAL_CORRECTION_NOT_FOUND: 更正凭证 ${corrRef} 未在正式事实源中查实生效`,
          };
        }

        return { verified: true, officialReceiptId: result.externalReceiptId };
      }

      case "OVERWRITE_DENIED": {
        const reason =
          input.adjudicationReason?.trim() ||
          input.resolutionNote?.trim() ||
          input.record.resolutionNote?.trim() ||
          "";
        if (reason.length < 10) {
          return {
            verified: false,
            reason:
              "QUALIFIED_ADJUDICATION_REASON_REQUIRED: 拒绝覆盖纸单必须提供不少于10字符的专业裁决理由",
          };
        }

        return { verified: true };
      }

      case "PAPER_VOIDED": {
        const note =
          input.adjudicationReason?.trim() ||
          input.resolutionNote?.trim() ||
          input.record.resolutionNote?.trim() ||
          "";
        if (note.length < 10) {
          return {
            verified: false,
            reason:
              "QUALIFIED_VOID_REASON_REQUIRED: 纸单作废处置必须提供不少于10字符的专业作废理由与核验依据",
          };
        }

        return { verified: true };
      }

      default:
        return {
          verified: false,
          reason: "UNSUPPORTED_DISPOSITION_ACTION",
        };
    }
  }

  private async verifyCorrectionReference(
    scope: StopWriteScope,
    docType: string,
    corrRef: string,
    expectedPatientId: string,
    originalRef: string,
  ): Promise<{
    verified: boolean;
    externalReceiptId?: string;
    reason?: string;
  }> {
    const context = toRequestContext(scope);
    switch (docType) {
      case "PAPER-VISIT": {
        if (!this.options.clinicalGateway) {
          return { verified: false, reason: "CLINICAL_GATEWAY_UNAVAILABLE" };
        }
        try {
          const encounterId = normalizeEncounterId(corrRef);
          if (encounterId === normalizeEncounterId(originalRef)) {
            return {
              verified: false,
              reason:
                "CORRECTION_CANNOT_BE_ORIGINAL_RECORD: 更正引用不能为原错误记录本身",
            };
          }
          const encounter = await this.options.clinicalGateway.getEncounter(
            { tenantId: scope.tenantId, clinicId: scope.clinicId },
            encounterId,
          );
          if (!encounter) {
            return { verified: false, reason: "ENCOUNTER_NOT_FOUND" };
          }
          if (encounter.patientId !== expectedPatientId) {
            return {
              verified: false,
              reason: `CORRECTION_PATIENT_MISMATCH: 更正就诊患者 ${encounter.patientId} 与纸单患者 ${expectedPatientId} 不一致`,
            };
          }
          if (
            ["entered-in-error", "cancelled"].includes(
              encounter.status?.toLowerCase() ?? "",
            )
          ) {
            return { verified: false, reason: "ENCOUNTER_STATUS_INVALID" };
          }
          return {
            verified: true,
            externalReceiptId: `fhir:Encounter/${encounter.id}`,
          };
        } catch {
          return { verified: false, reason: "ENCOUNTER_QUERY_FAILED" };
        }
      }

      case "PAPER-RX": {
        if (!this.options.prescriptionDraftRepository) {
          return { verified: false, reason: "PRESCRIPTION_SOURCE_UNAVAILABLE" };
        }
        try {
          const draft =
            await this.options.prescriptionDraftRepository.findDraft({
              context,
              encounterId: corrRef,
              patientId: expectedPatientId,
            });
          if (!draft) {
            return {
              verified: false,
              reason: `PRESCRIPTION_NOT_FOUND_FOR_PATIENT: 未找到患者 ${expectedPatientId} 的更正处方`,
            };
          }
          if (draft.patientId !== expectedPatientId) {
            return {
              verified: false,
              reason: "CORRECTION_PATIENT_MISMATCH",
            };
          }
          if (draft.status !== "SIGNED") {
            return { verified: false, reason: "PRESCRIPTION_NOT_SIGNED" };
          }
          if (
            !draft.medicationRequestIds ||
            draft.medicationRequestIds.length === 0
          ) {
            return {
              verified: false,
              reason: "FORMAL_MEDICATION_REQUESTS_NOT_ISSUED",
            };
          }
          return {
            verified: true,
            externalReceiptId: `fhir:MedicationRequest/${draft.medicationRequestIds[0]}`,
          };
        } catch {
          return { verified: false, reason: "PRESCRIPTION_QUERY_FAILED" };
        }
      }

      case "PAPER-CHARGE": {
        if (!this.options.billingProvider) {
          return { verified: false, reason: "BILLING_SOURCE_UNAVAILABLE" };
        }
        try {
          const charge = await this.options.billingProvider.getCharge(
            context,
            corrRef,
          );
          if (!charge) {
            return { verified: false, reason: "CHARGE_NOT_FOUND" };
          }
          if (charge.patientId !== expectedPatientId) {
            return {
              verified: false,
              reason: `CORRECTION_PATIENT_MISMATCH: 收费患者 ${charge.patientId} 与纸单患者 ${expectedPatientId} 不一致`,
            };
          }
          if (charge.status !== "POSTED") {
            return { verified: false, reason: "CHARGE_NOT_POSTED" };
          }
          const externalInvoiceId =
            charge.providerReference &&
            charge.providerReference !== charge.id &&
            !charge.providerReference.startsWith("chg-local")
              ? charge.providerReference
              : (charge as unknown as { erpInvoiceNo?: string }).erpInvoiceNo;
          if (!externalInvoiceId) {
            return { verified: false, reason: "FORMAL_ERP_INVOICE_MISSING" };
          }
          return {
            verified: true,
            externalReceiptId: `erp:SalesInvoice/${externalInvoiceId}`,
          };
        } catch {
          return { verified: false, reason: "CHARGE_QUERY_FAILED" };
        }
      }

      case "PAPER-DISPENSE": {
        if (!this.options.stockPostingRepository) {
          return { verified: false, reason: "STOCK_SOURCE_UNAVAILABLE" };
        }
        try {
          const postings =
            await this.options.stockPostingRepository.listByEncounter({
              context,
              encounterId: corrRef,
              patientId: expectedPatientId,
            });
          const successfulPosting = postings.find(
            (p) => p.status === "POSTED" && p.stockMutated,
          );
          if (!successfulPosting) {
            return { verified: false, reason: "STOCK_POSTING_NOT_FOUND" };
          }
          const formalReceipt = successfulPosting.erpDocumentId
            ? `erp:StockEntry/${successfulPosting.erpDocumentId}`
            : successfulPosting.fhirMedicationDispenseId
              ? `fhir:MedicationDispense/${successfulPosting.fhirMedicationDispenseId}`
              : undefined;
          if (!formalReceipt) {
            return { verified: false, reason: "FORMAL_STOCK_RECEIPT_MISSING" };
          }
          return {
            verified: true,
            externalReceiptId: formalReceipt,
          };
        } catch {
          return { verified: false, reason: "STOCK_QUERY_FAILED" };
        }
      }

      case "PAPER-RECONCILE": {
        if (!this.options.billingProvider) {
          return { verified: false, reason: "BILLING_SOURCE_UNAVAILABLE" };
        }
        try {
          const summary = await this.options.billingProvider.getDailySummary(
            context,
            { date: corrRef },
          );
          if (!summary) {
            return { verified: false, reason: "DAILY_SUMMARY_NOT_FOUND" };
          }
          const closingEntryId =
            (summary as unknown as { erpClosingEntryId?: string })
              .erpClosingEntryId ??
            (summary as unknown as { closingVoucherId?: string })
              .closingVoucherId;
          if (!closingEntryId) {
            return {
              verified: false,
              reason: "FORMAL_DAILY_CLOSING_VOUCHER_MISSING",
            };
          }
          return {
            verified: true,
            externalReceiptId: `erp:POSClosingEntry/${closingEntryId}`,
          };
        } catch {
          return { verified: false, reason: "DAILY_SUMMARY_QUERY_FAILED" };
        }
      }

      default:
        return { verified: false, reason: "UNSUPPORTED_DOC_TYPE" };
    }
  }
}
