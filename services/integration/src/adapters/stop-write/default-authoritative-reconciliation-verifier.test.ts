import { describe, expect, it } from "vitest";
import { DefaultAuthoritativeReconciliationVerifier } from "./default-authoritative-reconciliation-verifier.js";
import type { ClinicalGateway } from "../../ports/clinical-gateway.js";
import type { PrescriptionDraftRepository } from "../../ports/prescription-draft-repository.js";
import type { BillingProvider } from "../../ports/billing-provider.js";
import type { DispenseVerificationRepository } from "../../ports/dispense-verification-repository.js";
import type { StockPostingRepository } from "../../ports/stock-posting.js";
import type {
  PaperDocType,
  PaperReconciliationRecord,
  PaperVisitDetails,
  PaperRxDetails,
  PaperChargeDetails,
  PaperDispenseDetails,
  PaperReconcileDetails,
} from "../../domain/stop-write-latch.js";
type ClinicalEncounter = Awaited<ReturnType<ClinicalGateway["getEncounter"]>>;
import type { PrescriptionDraft } from "../../domain/prescription.js";
import type { BillingCharge, DailySummary } from "../../domain/billing.js";
import type { DispenseVerificationRecord } from "../../domain/dispensing.js";
import type { StockPostingRecord } from "../../domain/stock-posting.js";
import type { FormalPaperEvidenceReader } from "../../ports/formal-paper-evidence-reader.js";

const scope = { tenantId: "tenant-test", clinicId: "clinic-test" };

const formalFacts: Record<
  string,
  {
    receipt: string;
    businessDetails:
      | PaperVisitDetails
      | PaperRxDetails
      | PaperChargeDetails
      | PaperDispenseDetails
      | PaperReconcileDetails;
  }
> = {
  "PAPER-VISIT:fhir:Encounter/enc-valid-1": {
    receipt: "fhir:Encounter/enc-valid-1",
    businessDetails: {
      chiefComplaint: "发热头痛2天",
      vitalSignsSummary: "BP 120/80 mmHg, HR 78 bpm, T 38.5 C",
      physicianSignature: "DR-ZHANG",
    },
  },
  "PAPER-RX:enc-rx-valid": {
    receipt: "fhir:MedicationRequest/medplum-req-001",
    businessDetails: {
      lines: [
        {
          drugCode: "DRUG-AMOX",
          quantity: 2,
          dosageInstruction: "0.5g tid po",
        },
      ],
      physicianSignature: "DR-ZHANG",
    },
  },
  "PAPER-CHARGE:chg-formal-1": {
    receipt: "erp:SalesInvoice/ACC-SINV-2026-00001",
    businessDetails: {
      items: [{ itemId: "SRV-CONSULT", quantity: 1, amountCents: 6800 }],
      totalAmountCents: 6800,
      settledAmountCents: 6800,
    },
  },
  "PAPER-DISPENSE:enc-disp-1": {
    receipt: "erp:StockEntry/MAT-STE-2026-00001",
    businessDetails: {
      lines: [
        { drugCode: "DRUG-AMOX", batchNumber: "BATCH-2026-A", quantity: 3 },
      ],
      dispensedAt: "2026-09-30T10:00:00Z",
      secondaryChecker: "PHARM-LI",
    },
  },
  "PAPER-RECONCILE:2026-09-30": {
    receipt: "erp:POSClosingEntry/POS-CLS-2026-001",
    businessDetails: {
      targetDate: "2026-09-30",
      expectedTotalCents: 50000,
      actualSettledCents: 50000,
      reconciledBy: "ACCOUNTANT-WANG",
    },
  },
};

const simulatedFormalReader: FormalPaperEvidenceReader = {
  readPaperFact: async (input) => {
    const fact =
      formalFacts[`${input.paperDocType}:${input.electronicReferenceId}`];
    return fact &&
      input.scope.tenantId === scope.tenantId &&
      input.scope.clinicId === scope.clinicId
      ? {
          scope: input.scope,
          paperDocType: input.paperDocType,
          electronicReferenceId: input.electronicReferenceId,
          patientIdentifier: input.patientIdentifier,
          sourceVersion: "simulated-v1",
          status: "FINAL",
          officialReceiptId: fact.receipt,
          businessDetails: fact.businessDetails,
        }
      : undefined;
  },
  readResolutionFact: async (input) => ({
    scope: input.scope,
    recordId: input.record.id,
    paperDocType: input.record.paperDocType,
    paperSerialNo: input.record.paperSerialNo,
    patientIdentifier: input.record.patientIdentifier,
    originalReferenceId: input.record.electronicReferenceId,
    dispositionAction: input.dispositionAction,
    ...(input.correctionReferenceId
      ? {
          correctionReferenceId: input.correctionReferenceId,
          originalOperationId: "simulated-op-1",
          beforeVersion: "v1",
          afterVersion: "v2",
        }
      : { paperControlEventId: "simulated-control-1" }),
    qualifiedDecisionActorId: "independent-doctor-2",
    auditEventId: "simulated-audit-1",
    officialReceiptId:
      input.dispositionAction === "FORMAL_CORRECTION_FILED"
        ? "fhir:MedicationRequest/medplum-req-corr-001"
        : "audit:PaperDisposition/simulated-audit-1",
    status: "COMMITTED",
  }),
};

describe("DefaultAuthoritativeReconciliationVerifier - Candidate R8 Comprehensive Suite", () => {
  describe("1. Unconfigured and Baseline Safety (Fail-Closed)", () => {
    const cases: Array<[PaperDocType, string]> = [
      ["PAPER-VISIT", "enc-101"],
      ["PAPER-RX", "enc-rx-1"],
      ["PAPER-CHARGE", "chg-posted-1"],
      ["PAPER-DISPENSE", "enc-disp-1"],
      ["PAPER-RECONCILE", "2026-09-30"],
    ];

    it.each(cases)(
      "keeps %s open when factual source is unconfigured",
      async (paperDocType, electronicReferenceId) => {
        const verifier = new DefaultAuthoritativeReconciliationVerifier();
        const result = await verifier.verify({
          scope,
          paperDocType,
          electronicReferenceId,
          patientIdentifier: "pat-1",
          businessDetails: {
            chiefComplaint: "主诉",
            vitalSignsSummary: "正常",
            physicianSignature: "DR-TEST",
          },
        });
        expect(result.matched).toBe(false);
        expect(result.officialReceiptId).toBeUndefined();
        expect(result.discrepancyNote).toContain("未装配");
      },
    );

    it("rejects immediately when businessDetails is missing (F1)", async () => {
      const verifier = new DefaultAuthoritativeReconciliationVerifier();
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-VISIT",
        electronicReferenceId: "enc-101",
        patientIdentifier: "pat-1",
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain(
        "PAPER_BUSINESS_DETAILS_REQUIRED",
      );
    });
  });

  describe("2. PAPER-VISIT Authoritative Verification", () => {
    const mockClinicalGateway: ClinicalGateway = {
      getEncounter: async (
        _scope: Parameters<ClinicalGateway["getEncounter"]>[0],
        encounterId: string,
      ) => {
        if (encounterId === "enc-valid-1") {
          return {
            id: "enc-valid-1",
            patientId: "pat-1",
            status: "finished",
            periodStart: "2026-09-30T09:00:00Z",
            chiefComplaint: "发热头痛2天",
          } as unknown as ClinicalEncounter;
        }
        if (encounterId === "enc-cancelled-1") {
          return {
            id: "enc-cancelled-1",
            patientId: "pat-1",
            status: "cancelled",
          } as unknown as ClinicalEncounter;
        }
        return null;
      },
    } as unknown as ClinicalGateway;

    const verifier = new DefaultAuthoritativeReconciliationVerifier({
      clinicalGateway: mockClinicalGateway,
      formalEvidenceReader: simulatedFormalReader,
    });

    const validDetails: PaperVisitDetails = {
      chiefComplaint: "发热头痛2天",
      vitalSignsSummary: "BP 120/80 mmHg, HR 78 bpm, T 38.5 C",
      physicianSignature: "DR-ZHANG",
    };

    it("matches a valid completed encounter and issues official receipt", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-VISIT",
        electronicReferenceId: "fhir:Encounter/enc-valid-1",
        patientIdentifier: "pat-1",
        businessDetails: validDetails,
      });
      expect(result.matched).toBe(true);
      expect(result.officialReceiptId).toBe("fhir:Encounter/enc-valid-1");
    });

    it("does not accept a matching local Encounter without formal readback", async () => {
      const localOnly = new DefaultAuthoritativeReconciliationVerifier({
        clinicalGateway: mockClinicalGateway,
      });
      const result = await localOnly.verify({
        scope,
        paperDocType: "PAPER-VISIT",
        electronicReferenceId: "fhir:Encounter/enc-valid-1",
        patientIdentifier: "pat-1",
        businessDetails: validDetails,
      });
      expect(result).toEqual({
        matched: false,
        discrepancyNote: "FORMAL_SOURCE_READBACK_UNCONFIGURED",
      });
    });

    it("rejects stale, cross-scope and content-mismatched formal readback", async () => {
      const base = await simulatedFormalReader.readPaperFact({
        scope,
        paperDocType: "PAPER-VISIT",
        electronicReferenceId: "fhir:Encounter/enc-valid-1",
        patientIdentifier: "pat-1",
      });
      expect(base).toBeDefined();
      for (const altered of [
        { ...base!, status: "DRAFT" as "FINAL" },
        { ...base!, scope: { tenantId: "other", clinicId: scope.clinicId } },
        { ...base!, officialReceiptId: "erp:SalesInvoice/enc-valid-1" },
        {
          ...base!,
          businessDetails: {
            chiefComplaint: "发热头痛2天",
            vitalSignsSummary: "BP 200/120 mmHg",
          },
        },
      ]) {
        const verifier = new DefaultAuthoritativeReconciliationVerifier({
          clinicalGateway: mockClinicalGateway,
          formalEvidenceReader: { readPaperFact: async () => altered },
        });
        const result = await verifier.verify({
          scope,
          paperDocType: "PAPER-VISIT",
          electronicReferenceId: "fhir:Encounter/enc-valid-1",
          patientIdentifier: "pat-1",
          businessDetails: validDetails,
        });
        expect(result.matched).toBe(false);
        expect(result.officialReceiptId).toBeUndefined();
      }
    });

    it("rejects when chief complaint does not match (F1)", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-VISIT",
        electronicReferenceId: "enc-valid-1",
        patientIdentifier: "pat-1",
        businessDetails: {
          ...validDetails,
          chiefComplaint: "腹痛腹泻1天",
        },
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain("CHIEF_COMPLAINT_MISMATCH");
    });

    it("rejects when required visit details are incomplete", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-VISIT",
        electronicReferenceId: "enc-valid-1",
        patientIdentifier: "pat-1",
        businessDetails: {
          chiefComplaint: "",
          vitalSignsSummary: "正常",
          physicianSignature: "DR-ZHANG",
        },
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain("VISIT_DETAILS_INCOMPLETE");
    });

    it("rejects when patient does not match encounter", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-VISIT",
        electronicReferenceId: "enc-valid-1",
        patientIdentifier: "pat-stranger",
        businessDetails: validDetails,
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain("PATIENT_MISMATCH");
    });

    it("rejects when encounter is cancelled", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-VISIT",
        electronicReferenceId: "enc-cancelled-1",
        patientIdentifier: "pat-1",
        businessDetails: validDetails,
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain("ENCOUNTER_STATUS_INVALID");
    });
  });

  describe("3. PAPER-RX Authoritative Verification", () => {
    const mockPrescriptionRepo: PrescriptionDraftRepository = {
      findDraft: async ({
        encounterId,
      }: Parameters<PrescriptionDraftRepository["findDraft"]>[0]) => {
        if (encounterId === "enc-rx-valid") {
          return {
            id: "draft-local-1",
            encounterId: "enc-rx-valid",
            patientId: "pat-1",
            status: "SIGNED",
            medicationRequestIds: ["medplum-req-001"],
            lines: [
              {
                drugCode: "DRUG-AMOX",
                catalogItemId: "CAT-AMOX",
                quantity: 2,
                dosageInstruction: "0.5g tid po",
              },
            ],
          } as unknown as PrescriptionDraft;
        }
        if (encounterId === "enc-rx-no-external") {
          return {
            id: "draft-local-2",
            encounterId: "enc-rx-no-external",
            patientId: "pat-1",
            status: "SIGNED",
            medicationRequestIds: [], // 模拟本地草稿无外部回执
            lines: [
              {
                drugCode: "DRUG-AMOX",
                quantity: 2,
                dosageInstruction: "0.5g tid po",
              },
            ],
          } as unknown as PrescriptionDraft;
        }
        return null;
      },
    } as unknown as PrescriptionDraftRepository;

    const verifier = new DefaultAuthoritativeReconciliationVerifier({
      prescriptionDraftRepository: mockPrescriptionRepo,
      formalEvidenceReader: simulatedFormalReader,
    });

    const validRxDetails: PaperRxDetails = {
      lines: [
        {
          drugCode: "DRUG-AMOX",
          quantity: 2,
          dosageInstruction: "0.5g tid po",
        },
      ],
      physicianSignature: "DR-ZHANG",
    };

    it("matches signed prescription with valid external MedicationRequest", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-RX",
        electronicReferenceId: "enc-rx-valid",
        patientIdentifier: "pat-1",
        businessDetails: validRxDetails,
      });
      expect(result.matched).toBe(true);
      expect(result.officialReceiptId).toBe(
        "fhir:MedicationRequest/medplum-req-001",
      );
    });

    it("rejects a saved MedicationRequest ID when no formal resource can be read", async () => {
      const localOnly = new DefaultAuthoritativeReconciliationVerifier({
        prescriptionDraftRepository: mockPrescriptionRepo,
      });
      const input = {
        scope,
        paperDocType: "PAPER-RX" as const,
        electronicReferenceId: "enc-rx-valid",
        patientIdentifier: "pat-1",
        businessDetails: validRxDetails,
      };
      expect(await localOnly.verify(input)).toEqual({
        matched: false,
        discrepancyNote: "FORMAL_SOURCE_READBACK_UNCONFIGURED",
      });
      const missing = new DefaultAuthoritativeReconciliationVerifier({
        prescriptionDraftRepository: mockPrescriptionRepo,
        formalEvidenceReader: { readPaperFact: async () => undefined },
      });
      expect(await missing.verify(input)).toEqual({
        matched: false,
        discrepancyNote: "FORMAL_SOURCE_FACT_MISMATCH",
      });
    });

    it("rejects and keeps discrepancy when prescription only has local ID without external MedicationRequest (F2)", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-RX",
        electronicReferenceId: "enc-rx-no-external",
        patientIdentifier: "pat-1",
        businessDetails: validRxDetails,
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain(
        "FORMAL_MEDICATION_REQUESTS_NOT_ISSUED",
      );
    });

    it("rejects when prescription item quantity does not match (F1)", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-RX",
        electronicReferenceId: "enc-rx-valid",
        patientIdentifier: "pat-1",
        businessDetails: {
          ...validRxDetails,
          lines: [
            {
              drugCode: "DRUG-AMOX",
              quantity: 5, // 纸单开具 5 盒，系统仅 2 盒
              dosageInstruction: "0.5g tid po",
            },
          ],
        },
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain("PRESCRIPTION_LINE_MISMATCH");
    });

    it("rejects when prescription lines count does not match (F1)", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-RX",
        electronicReferenceId: "enc-rx-valid",
        patientIdentifier: "pat-1",
        businessDetails: {
          ...validRxDetails,
          lines: [
            ...validRxDetails.lines!,
            {
              drugCode: "DRUG-EXTRA",
              quantity: 1,
              dosageInstruction: "1片 qd",
            },
          ],
        },
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain(
        "PRESCRIPTION_LINES_COUNT_MISMATCH",
      );
    });

    it("rejects when prescription dosage instruction does not match (F1)", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-RX",
        electronicReferenceId: "enc-rx-valid",
        patientIdentifier: "pat-1",
        businessDetails: {
          ...validRxDetails,
          lines: [
            {
              drugCode: "DRUG-AMOX",
              quantity: 2,
              dosageInstruction: "1.0g bid po", // 用法不符
            },
          ],
        },
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain("PRESCRIPTION_DOSAGE_MISMATCH");
    });
  });

  describe("4. PAPER-CHARGE Authoritative Verification", () => {
    const mockBillingProvider: BillingProvider = {
      getCharge: async (
        _context: Parameters<BillingProvider["getCharge"]>[0],
        chargeId: string,
      ) => {
        if (chargeId === "chg-formal-1") {
          return {
            id: "chg-formal-1",
            patientId: "pat-1",
            status: "POSTED",
            postedChargeTotalMinor: 6800,
            providerReference: "ACC-SINV-2026-00001",
            lines: [
              {
                serviceItemId: "SRV-CONSULT",
                quantityDecimal: "1",
                unitAmountMinor: 6800,
                lineAmountMinor: 6800,
              },
            ],
          } as unknown as BillingCharge;
        }
        if (chargeId === "chg-local-only") {
          return {
            id: "chg-local-only",
            patientId: "pat-1",
            status: "POSTED",
            postedChargeTotalMinor: 6800,
            providerReference: "chg-local-only", // 本地投影无正式 ERP 发票
            lines: [],
          } as unknown as BillingCharge;
        }
        return null;
      },
    } as unknown as BillingProvider;

    const verifier = new DefaultAuthoritativeReconciliationVerifier({
      billingProvider: mockBillingProvider,
      formalEvidenceReader: simulatedFormalReader,
    });

    const validChargeDetails: PaperChargeDetails = {
      items: [
        {
          itemId: "SRV-CONSULT",
          quantity: 1,
          amountCents: 6800,
        },
      ],
      totalAmountCents: 6800,
      settledAmountCents: 6800,
    };

    it("matches posted charge with formal ERP invoice and issues erp:SalesInvoice receipt", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-CHARGE",
        electronicReferenceId: "chg-formal-1",
        patientIdentifier: "pat-1",
        businessDetails: validChargeDetails,
      });
      expect(result.matched).toBe(true);
      expect(result.officialReceiptId).toBe(
        "erp:SalesInvoice/ACC-SINV-2026-00001",
      );
    });

    it("rejects when charge lacks formal ERP invoice number (F2)", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-CHARGE",
        electronicReferenceId: "chg-local-only",
        patientIdentifier: "pat-1",
        businessDetails: validChargeDetails,
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain("FORMAL_ERP_INVOICE_MISSING");
    });

    it("rejects when paper charge amount is 1 cent different (F1)", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-CHARGE",
        electronicReferenceId: "chg-formal-1",
        patientIdentifier: "pat-1",
        businessDetails: {
          ...validChargeDetails,
          totalAmountCents: 6801, // 差 1 分
        },
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain("CHARGE_AMOUNT_MISMATCH");
    });
  });

  describe("5. PAPER-DISPENSE Authoritative Verification", () => {
    const mockDispenseRepo: DispenseVerificationRepository = {
      findByEncounter: async ({
        encounterId,
      }: Parameters<DispenseVerificationRepository["findByEncounter"]>[0]) => {
        if (encounterId === "enc-disp-1") {
          return {
            id: "ver-1",
            encounterId: "enc-disp-1",
            patientId: "pat-1",
            stockMutated: true,
          } as unknown as DispenseVerificationRecord;
        }
        return null;
      },
    } as unknown as DispenseVerificationRepository;

    const mockStockRepo: StockPostingRepository = {
      listByEncounter: async ({
        encounterId,
      }: Parameters<StockPostingRepository["listByEncounter"]>[0]) => {
        if (encounterId === "enc-disp-1") {
          return [
            {
              id: "post-1",
              encounterId: "enc-disp-1",
              status: "POSTED",
              stockMutated: true,
              erpDocumentId: "MAT-STE-2026-00001",
              lines: [
                {
                  selectedBatchId: "BATCH-2026-A",
                  actualBaseQuantity: "3",
                },
              ],
            } as unknown as StockPostingRecord,
          ];
        }
        return [];
      },
    } as unknown as StockPostingRepository;

    const verifier = new DefaultAuthoritativeReconciliationVerifier({
      dispenseVerificationRepository: mockDispenseRepo,
      stockPostingRepository: mockStockRepo,
      formalEvidenceReader: simulatedFormalReader,
    });

    const validDispenseDetails: PaperDispenseDetails = {
      lines: [
        {
          drugCode: "DRUG-AMOX",
          batchNumber: "BATCH-2026-A",
          quantity: 3,
        },
      ],
      dispensedAt: "2026-09-30T10:00:00Z",
      secondaryChecker: "PHARM-LI",
    };

    it("matches posted stock entry and issues erp:StockEntry receipt", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-DISPENSE",
        electronicReferenceId: "enc-disp-1",
        patientIdentifier: "pat-1",
        businessDetails: validDispenseDetails,
      });
      expect(result.matched).toBe(true);
      expect(result.officialReceiptId).toBe(
        "erp:StockEntry/MAT-STE-2026-00001",
      );
    });

    it("rejects when dispense batch number does not match (F1)", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-DISPENSE",
        electronicReferenceId: "enc-disp-1",
        patientIdentifier: "pat-1",
        businessDetails: {
          ...validDispenseDetails,
          lines: [
            {
              drugCode: "DRUG-AMOX",
              batchNumber: "BATCH-2026-OTHER", // 批号不符
              quantity: 3,
            },
          ],
        },
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain("DISPENSE_BATCH_MISMATCH");
    });

    it("rejects when dispense integer quantity does not match (F1)", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-DISPENSE",
        electronicReferenceId: "enc-disp-1",
        patientIdentifier: "pat-1",
        businessDetails: {
          ...validDispenseDetails,
          lines: [
            {
              drugCode: "DRUG-AMOX",
              batchNumber: "BATCH-2026-A",
              quantity: 2, // 数量不符
            },
          ],
        },
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain("DISPENSE_QUANTITY_MISMATCH");
    });
  });

  describe("6. PAPER-RECONCILE Authoritative Verification", () => {
    const mockBillingProvider: BillingProvider = {
      getDailySummary: async (
        _context: Parameters<BillingProvider["getDailySummary"]>[0],
        { date }: Parameters<BillingProvider["getDailySummary"]>[1],
      ) => {
        if (date === "2026-09-30") {
          return {
            businessDate: "2026-09-30",
            postedChargeTotalMinor: 50000,
            erpClosingEntryId: "POS-CLS-2026-001", // 正式财务关账单
          } as unknown as DailySummary;
        }
        if (date === "2026-09-29") {
          return {
            businessDate: "2026-09-29",
            postedChargeTotalMinor: 50000,
            // 缺 erpClosingEntryId
          } as unknown as DailySummary;
        }
        return null;
      },
    } as unknown as BillingProvider;

    const verifier = new DefaultAuthoritativeReconciliationVerifier({
      billingProvider: mockBillingProvider,
      formalEvidenceReader: simulatedFormalReader,
    });

    const validReconcileDetails: PaperReconcileDetails = {
      targetDate: "2026-09-30",
      expectedTotalCents: 50000,
      actualSettledCents: 50000,
      reconciledBy: "ACCOUNTANT-WANG",
    };

    it("matches daily close with formal POSClosingEntry voucher", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-RECONCILE",
        electronicReferenceId: "2026-09-30",
        patientIdentifier: "CLINIC-ALL",
        businessDetails: validReconcileDetails,
      });
      expect(result.matched).toBe(true);
      expect(result.officialReceiptId).toBe(
        "erp:POSClosingEntry/POS-CLS-2026-001",
      );
    });

    it("rejects and does NOT synthesize receipt when closing voucher is missing (F2)", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-RECONCILE",
        electronicReferenceId: "2026-09-29",
        patientIdentifier: "CLINIC-ALL",
        businessDetails: {
          ...validReconcileDetails,
          targetDate: "2026-09-29",
        },
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain(
        "FORMAL_DAILY_CLOSING_VOUCHER_MISSING",
      );
    });

    it("rejects when daily close amount does not match (F1)", async () => {
      const result = await verifier.verify({
        scope,
        paperDocType: "PAPER-RECONCILE",
        electronicReferenceId: "2026-09-30",
        patientIdentifier: "CLINIC-ALL",
        businessDetails: {
          ...validReconcileDetails,
          actualSettledCents: 49900,
        },
      });
      expect(result.matched).toBe(false);
      expect(result.discrepancyNote).toContain(
        "DAILY_RECONCILE_AMOUNT_MISMATCH",
      );
    });
  });

  describe("7. Discrepancy Resolution & Causality Verification (F3)", () => {
    const mockPrescriptionRepo: PrescriptionDraftRepository = {
      findDraft: async ({
        encounterId,
        patientId,
      }: Parameters<PrescriptionDraftRepository["findDraft"]>[0]) => {
        if (encounterId === "enc-corr-valid" && patientId === "pat-1") {
          return {
            id: "draft-corr-1",
            encounterId: "enc-corr-valid",
            patientId: "pat-1",
            status: "SIGNED",
            medicationRequestIds: ["medplum-req-corr-001"],
          } as unknown as PrescriptionDraft;
        }
        if (
          encounterId === "enc-unrelated-patient" &&
          patientId === "pat-stranger"
        ) {
          return {
            id: "draft-stranger",
            encounterId: "enc-unrelated-patient",
            patientId: "pat-stranger",
            status: "SIGNED",
            medicationRequestIds: ["medplum-req-stranger"],
          } as unknown as PrescriptionDraft;
        }
        return null;
      },
    } as unknown as PrescriptionDraftRepository;

    const verifier = new DefaultAuthoritativeReconciliationVerifier({
      prescriptionDraftRepository: mockPrescriptionRepo,
      formalEvidenceReader: simulatedFormalReader,
    });

    const originalRecord: PaperReconciliationRecord = {
      id: "rec-orig-1",
      tenantId: "tenant-test",
      clinicId: "clinic-test",
      paperDocType: "PAPER-RX",
      paperSerialNo: "PRX-001",
      electronicReferenceId: "enc-orig-1",
      patientIdentifier: "pat-1",
      status: "DISCREPANCY_FLAGGED",
      reconciledBy: { id: "doc-1", role: "DOCTOR", name: "张医生" },
      reconciledAt: "2026-09-30T10:00:00Z",
      createdAt: "2026-09-30T10:00:00Z",
    };

    it("verifies FORMAL_CORRECTION_FILED with same-patient valid external prescription", async () => {
      const res = await verifier.verifyResolution!({
        scope,
        record: originalRecord,
        resolutionActorId: "independent-doctor-2",
        dispositionAction: "FORMAL_CORRECTION_FILED",
        resolutionNote: "原处方录入遗漏，已由医生补签正式处方",
        correctionReferenceId: "enc-corr-valid",
      });
      expect(res.verified).toBe(true);
      expect(res.officialReceiptId).toBe(
        "fhir:MedicationRequest/medplum-req-corr-001",
      );
    });

    it("FAIL-CLOSED on cross-patient correction reference (F3 adversarial probe)", async () => {
      const res = await verifier.verifyResolution!({
        scope,
        record: originalRecord,
        resolutionActorId: "independent-doctor-2",
        dispositionAction: "FORMAL_CORRECTION_FILED",
        resolutionNote: "试图使用另一个患者的处方来充当更正",
        correctionReferenceId: "enc-unrelated-patient",
      });
      expect(res.verified).toBe(false);
      expect(res.reason).toContain("未找到患者 pat-1 的更正处方");
    });

    it("verifies OVERWRITE_DENIED when qualified adjudication reason >= 10 chars is provided", async () => {
      const res = await verifier.verifyResolution!({
        scope,
        record: originalRecord,
        resolutionActorId: "independent-doctor-2",
        dispositionAction: "OVERWRITE_DENIED",
        adjudicationReason:
          "经主治医生核实，该纸单因患者退号已废弃，无需重开处方",
      });
      expect(res.verified).toBe(true);
      expect(res.officialReceiptId).toBe(
        "audit:PaperDisposition/simulated-audit-1",
      );
    });

    it("does not self-issue a void receipt from a reason alone", async () => {
      const localOnly = new DefaultAuthoritativeReconciliationVerifier({
        prescriptionDraftRepository: mockPrescriptionRepo,
      });
      const res = await localOnly.verifyResolution!({
        scope,
        record: originalRecord,
        resolutionActorId: "independent-doctor-2",
        dispositionAction: "PAPER_VOIDED",
        adjudicationReason: "单据污损经双人核实作废并收回原稿留存归档",
      });
      expect(res).toEqual({
        verified: false,
        reason: "FORMAL_RESOLUTION_READBACK_UNCONFIGURED",
      });
    });

    it("rejects a claimed committed disposition without independent actor and paper control event", async () => {
      const verifier = new DefaultAuthoritativeReconciliationVerifier({
        prescriptionDraftRepository: mockPrescriptionRepo,
        formalEvidenceReader: {
          readPaperFact: simulatedFormalReader.readPaperFact,
          readResolutionFact: async (input) => ({
            scope: input.scope,
            recordId: input.record.id,
            paperDocType: input.record.paperDocType,
            paperSerialNo: input.record.paperSerialNo,
            patientIdentifier: input.record.patientIdentifier,
            originalReferenceId: input.record.electronicReferenceId,
            dispositionAction: input.dispositionAction,
            qualifiedDecisionActorId: input.record.reconciledBy.id,
            auditEventId: "claim-1",
            officialReceiptId: "audit:PaperDisposition/claim-1",
            status: "COMMITTED",
          }),
        },
      });
      const res = await verifier.verifyResolution!({
        scope,
        record: originalRecord,
        resolutionActorId: "independent-doctor-2",
        dispositionAction: "PAPER_VOIDED",
        adjudicationReason: "单据污损经双人核实作废并收回原稿留存归档",
      });
      expect(res).toEqual({
        verified: false,
        reason: "FORMAL_RESOLUTION_EVIDENCE_MISMATCH",
      });
    });

    it("rejects OVERWRITE_DENIED when adjudication reason is less than 10 characters (F3)", async () => {
      const res = await verifier.verifyResolution!({
        scope,
        record: originalRecord,
        resolutionActorId: "independent-doctor-2",
        dispositionAction: "OVERWRITE_DENIED",
        adjudicationReason: "太短理由",
      });
      expect(res.verified).toBe(false);
      expect(res.reason).toContain("QUALIFIED_ADJUDICATION_REASON_REQUIRED");
    });

    it("verifies PAPER_VOIDED when qualified void reason >= 10 chars is provided", async () => {
      const res = await verifier.verifyResolution!({
        scope,
        record: originalRecord,
        resolutionActorId: "independent-doctor-2",
        dispositionAction: "PAPER_VOIDED",
        adjudicationReason: "单据污损经双人核实作废并收回原稿留存归档",
      });
      expect(res.verified).toBe(true);
      expect(res.officialReceiptId).toBe(
        "audit:PaperDisposition/simulated-audit-1",
      );
    });
  });
});
