import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * ACI-0278: Dual-Host Cross-System Integration, Contract, Idempotency, and Reconciliation Verifier.
 *
 * Verifies Delivery Plan Section 13.1 gate §13.1-03:
 * "Medplum 与 ERPNext/Marley 使用合成数据完成真实认证、contract、集成、幂等、失败和对账验证。"
 *
 * Strict fail-closed rules:
 * - Refuses VERIFIED_PASS without explicit, caller-bound correlationId, timestamp, and receipts.
 * - Refuses any forged, missing, or FAILED idempotency, failure-blocking, or credential statuses.
 * - Forbids negative stock and invalid watermarks (Number.isInteger(v) && v >= 0).
 * - Requires explicit official document IDs (ACC-SINV-*, ACC-PAY-*, MAT-STE-*) and mapping versions.
 * - Requires explicit auditTrailAligned === true.
 * - Dynamically computes ledger deltas and enforces business invariants.
 * - CLI exits with code 1 if report is not ok.
 * - Strictly enforces GO_LIVE_WITHHELD.
 */

const DEFAULT_ROOT = process.cwd();
const WORKSPACE_ROOT = path.resolve(
  fileURLToPath(import.meta.url),
  "../../../..",
);

export const REQUIRED_RECEIPT_FILES = [
  "01-medplum-encounter.json",
  "02-medplum-medication-request.json",
  "03-medplum-medication-dispense.json",
  "04-erpnext-sales-invoice.json",
  "05-erpnext-payment-entry.json",
  "06-erpnext-stock-entry.json",
  "07-watermark-reconciliation.json",
];

export const DEFAULT_RAW_RECEIPTS_DIR = path.join(
  WORKSPACE_ROOT,
  ".agents",
  "work-items",
  "evidence",
  "raw-receipts",
  "ACI-0278",
);

export const HISTORICAL_FROZEN_RAW_RECEIPTS_DIR = path.join(
  WORKSPACE_ROOT,
  ".agents",
  "work-items",
  "evidence",
  "raw-receipts",
  "ACI-0278-historical-run01",
);

export const HISTORICAL_503_REPLAYS_DIR = path.join(
  WORKSPACE_ROOT,
  ".agents",
  "work-items",
  "evidence",
  "raw-receipts",
  "ACI-0278-historical-run02",
);

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

export function computeSha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

export const SECTION_13_1_03_CONTRACT = {
  gateId: "§13.1-03",
  title:
    "Medplum 与 ERPNext/Marley 使用合成数据完成真实认证、contract、集成、幂等、失败和对账验证",
  classification: "SYNTHETIC_TEST_ONLY",
  topology: {
    clinicalHost: "82.156.85.60",
    operationsHost: "154.8.237.187",
    tunnelService: "clinic-erp-tunnel.service",
    tunnelPort: 8104,
    erpSiteHost: "erp.internal",
  },
  credentials: {
    medplumAuth: "OAUTH2_CLIENT_CREDENTIALS",
    erpInventoryUser: "integration-inventory@clinic.local",
    erpInventoryRole: "Stock User",
    erpBillingUser: "integration-billing@clinic.local",
    erpBillingRoles: ["Sales User", "Accounts User"],
  },
  mappingVersions: {
    billing: "aci0147-billing-posting-v1",
    inventory: "aci0127-stock-posting-v1",
  },
  safeDefault: "STOP_NO_WRITE",
  goLiveStatus: "GO_LIVE_WITHHELD",
};

export const REMAINING_WITHHELD_GATES = [
  "§13.1-01 (Release BOM and SHA freeze)",
  "§13.1-02 (Production IAM/MFA live walkthrough)",
  "§13.1-04 (Doctor live chart and safety walkthrough)",
  "§13.1-05 (Audio notice and privacy approval)",
  "§13.1-06 (Dispense compliance policy approval)",
  "§13.1-08 (Paper continuity offline drill completion)",
  "§13.1-09 (Empty start and tri-party signoff)",
];

/**
 * Evaluates live evidence and computes watermark deltas dynamically.
 * Fails closed if live evidence is missing, contradictory, incomplete, or contains forged/failed states.
 */
export function generateVerificationReport(liveEvidence = null) {
  if (
    !liveEvidence ||
    typeof liveEvidence !== "object" ||
    Object.keys(liveEvidence).length === 0
  ) {
    return {
      workItemId: "ACI-0278",
      gateId: "§13.1-03",
      classification: "SYNTHETIC_TEST_ONLY",
      ok: false,
      gateStatus: "UNVERIFIED_MISSING_LIVE_EVIDENCE",
      goLiveStatus: "GO_LIVE_WITHHELD",
      error:
        "Missing required live host integration evidence. Call with verified liveEvidence object.",
      reconciliationEvidence: null,
      remainingWithheldGates: REMAINING_WITHHELD_GATES,
    };
  }

  const mismatchReasons = [];

  // 1. Verify caller-bound correlationId and timestamp (no auto-generated random fallbacks)
  if (
    typeof liveEvidence.correlationId !== "string" ||
    liveEvidence.correlationId.trim().length === 0
  ) {
    mismatchReasons.push(
      "Missing or invalid correlationId: must be a non-empty string provided by caller",
    );
  }

  if (
    typeof liveEvidence.timestamp !== "string" ||
    Number.isNaN(Date.parse(liveEvidence.timestamp))
  ) {
    mismatchReasons.push(
      "Missing or invalid timestamp: must be a valid ISO timestamp provided by caller",
    );
  }

  // 2. Verify explicit audit trail alignment
  if (liveEvidence.auditTrailAligned !== true) {
    mismatchReasons.push(
      "Audit trail alignment is not confirmed: auditTrailAligned must be explicitly true",
    );
  }

  // 3. Verify credentials section
  const creds = liveEvidence.credentialsVerified;
  if (!creds || typeof creds !== "object") {
    mismatchReasons.push("Missing credentialsVerified section");
  } else {
    if (creds.medplumOAuth2ClientCredentials?.status !== "PASS_VERIFIED") {
      mismatchReasons.push(
        "Medplum OAuth2 client credentials status is not PASS_VERIFIED",
      );
    }
    if (creds.erpStockUser?.status !== "PASS_VERIFIED") {
      mismatchReasons.push(
        "ERP Stock User credential status is not PASS_VERIFIED",
      );
    }
    if (creds.erpBillingUser?.status !== "PASS_VERIFIED") {
      mismatchReasons.push(
        "ERP Billing User credential status is not PASS_VERIFIED",
      );
    }
    if (creds.unauthorizedTokenRejection?.status !== "PASS_VERIFIED") {
      mismatchReasons.push(
        "Unauthorized token rejection verification is not PASS_VERIFIED",
      );
    }
  }

  // 4. Verify idempotency section (do not hardcode or overwrite caller input)
  const idemp = liveEvidence.idempotencyVerified;
  if (!idemp || typeof idemp !== "object") {
    mismatchReasons.push("Missing idempotencyVerified section");
  } else {
    if (idemp.salesInvoiceReplay?.status !== "PASS_VERIFIED") {
      mismatchReasons.push(
        `Idempotency salesInvoiceReplay is not PASS_VERIFIED: observed '${idemp.salesInvoiceReplay?.status}'`,
      );
    }
    if (idemp.paymentEntryReplay?.status !== "PASS_VERIFIED") {
      mismatchReasons.push(
        `Idempotency paymentEntryReplay is not PASS_VERIFIED: observed '${idemp.paymentEntryReplay?.status}'`,
      );
    }
    if (idemp.stockMovementReplay?.status !== "PASS_VERIFIED") {
      mismatchReasons.push(
        `Idempotency stockMovementReplay is not PASS_VERIFIED: observed '${idemp.stockMovementReplay?.status}'`,
      );
    }
  }

  // 5. Verify failure handling section (do not hardcode or overwrite caller input)
  const failure = liveEvidence.failureHandlingVerified;
  if (!failure || typeof failure !== "object") {
    mismatchReasons.push("Missing failureHandlingVerified section");
  } else {
    if (failure.invalidBatchRejected?.status !== "PASS_VERIFIED") {
      mismatchReasons.push(
        `Failure handling invalidBatchRejected is not PASS_VERIFIED: observed '${failure.invalidBatchRejected?.status}'`,
      );
    }
    if (failure.overDeductionBlocked?.status !== "PASS_VERIFIED") {
      mismatchReasons.push(
        `Failure handling overDeductionBlocked is not PASS_VERIFIED: observed '${failure.overDeductionBlocked?.status}'`,
      );
    }
  }

  // 6. Verify watermarks and calculate dynamic deltas (strictly non-negative integers!)
  const baseline = liveEvidence.baselineWatermarks;
  const final = liveEvidence.finalWatermarks;
  let deltas = null;

  if (
    !baseline ||
    typeof baseline !== "object" ||
    !final ||
    typeof final !== "object"
  ) {
    mismatchReasons.push(
      "Missing baselineWatermarks or finalWatermarks object",
    );
  } else {
    const requiredWatermarkKeys = [
      "salesInvoices",
      "payments",
      "stockEntries",
      "binQty",
      "batchQty",
    ];
    let watermarksValid = true;
    for (const key of requiredWatermarkKeys) {
      const bVal = baseline[key];
      const fVal = final[key];

      if (typeof bVal !== "number" || !Number.isInteger(bVal) || bVal < 0) {
        mismatchReasons.push(
          `Watermark baseline.${key} must be a non-negative integer, observed ${bVal} (negative stock forbidden)`,
        );
        watermarksValid = false;
      }
      if (typeof fVal !== "number" || !Number.isInteger(fVal) || fVal < 0) {
        mismatchReasons.push(
          `Watermark final.${key} must be a non-negative integer, observed ${fVal} (negative stock forbidden)`,
        );
        watermarksValid = false;
      }
    }

    if (watermarksValid) {
      const salesInvoiceDelta = final.salesInvoices - baseline.salesInvoices;
      const paymentEntryDelta = final.payments - baseline.payments;
      const stockEntryDelta = final.stockEntries - baseline.stockEntries;
      const binStockDeductionDelta = baseline.binQty - final.binQty;
      const batchDeductionDelta = baseline.batchQty - final.batchQty;
      const unpaidBalanceDelta =
        (final.unpaidBalance ?? 0) - (baseline.unpaidBalance ?? 0);

      deltas = {
        salesInvoiceDelta,
        paymentEntryDelta,
        stockEntryDelta,
        binStockDeductionDelta,
        batchDeductionDelta,
        unpaidBalanceDelta,
        auditTrailAligned: liveEvidence.auditTrailAligned === true,
      };

      if (salesInvoiceDelta !== 1) {
        mismatchReasons.push(
          `Sales invoice delta mismatch: expected 1, observed ${salesInvoiceDelta} (${baseline.salesInvoices} -> ${final.salesInvoices})`,
        );
      }
      if (paymentEntryDelta !== 1) {
        mismatchReasons.push(
          `Payment entry delta mismatch: expected 1, observed ${paymentEntryDelta} (${baseline.payments} -> ${final.payments})`,
        );
      }
      if (stockEntryDelta !== 1) {
        mismatchReasons.push(
          `Stock entry delta mismatch: expected 1, observed ${stockEntryDelta} (${baseline.stockEntries} -> ${final.stockEntries})`,
        );
      }
      if (binStockDeductionDelta !== 1) {
        mismatchReasons.push(
          `Bin stock deduction delta mismatch: expected 1, observed ${binStockDeductionDelta} (${baseline.binQty} -> ${final.binQty})`,
        );
      }
      if (batchDeductionDelta !== 1) {
        mismatchReasons.push(
          `Batch deduction delta mismatch: expected 1, observed ${batchDeductionDelta} (${baseline.batchQty} -> ${final.batchQty})`,
        );
      }
      if (unpaidBalanceDelta !== 0) {
        mismatchReasons.push(
          `Unpaid balance delta mismatch: expected 0, observed ${unpaidBalanceDelta}`,
        );
      }
    }
  }

  // 7. Verify documents (strictly require valid IDs and mapping versions)
  const docs = liveEvidence.documents;
  if (!docs || typeof docs !== "object") {
    mismatchReasons.push("Missing documents section");
  } else {
    // Sales Invoice
    if (!docs.salesInvoice || typeof docs.salesInvoice !== "object") {
      mismatchReasons.push("Missing salesInvoice document object");
    } else {
      if (
        typeof docs.salesInvoice.id !== "string" ||
        !docs.salesInvoice.id.startsWith("ACC-SINV-")
      ) {
        mismatchReasons.push(
          `Sales invoice id is required and must match ACC-SINV-*, observed '${docs.salesInvoice.id}'`,
        );
      }
      if (docs.salesInvoice.docstatus !== 1) {
        mismatchReasons.push(
          `Sales invoice docstatus must be 1, observed ${docs.salesInvoice.docstatus}`,
        );
      }
      if (docs.salesInvoice.status !== "Paid") {
        mismatchReasons.push(
          `Sales invoice status must be 'Paid', observed '${docs.salesInvoice.status}'`,
        );
      }
      if (docs.salesInvoice.outstanding !== 0) {
        mismatchReasons.push(
          `Sales invoice outstanding must be 0, observed ${docs.salesInvoice.outstanding}`,
        );
      }
      if (
        docs.salesInvoice.mappingVersion !==
        SECTION_13_1_03_CONTRACT.mappingVersions.billing
      ) {
        mismatchReasons.push(
          `Sales invoice mappingVersion mismatch: expected '${SECTION_13_1_03_CONTRACT.mappingVersions.billing}', observed '${docs.salesInvoice.mappingVersion}'`,
        );
      }
    }

    // Payment Entry
    if (!docs.paymentEntry || typeof docs.paymentEntry !== "object") {
      mismatchReasons.push("Missing paymentEntry document object");
    } else {
      if (
        typeof docs.paymentEntry.id !== "string" ||
        !docs.paymentEntry.id.startsWith("ACC-PAY-")
      ) {
        mismatchReasons.push(
          `Payment entry id is required and must match ACC-PAY-*, observed '${docs.paymentEntry.id}'`,
        );
      }
      if (docs.paymentEntry.docstatus !== 1) {
        mismatchReasons.push(
          `Payment entry docstatus must be 1, observed ${docs.paymentEntry.docstatus}`,
        );
      }
      if (
        docs.paymentEntry.mappingVersion !==
        SECTION_13_1_03_CONTRACT.mappingVersions.billing
      ) {
        mismatchReasons.push(
          `Payment entry mappingVersion mismatch: expected '${SECTION_13_1_03_CONTRACT.mappingVersions.billing}', observed '${docs.paymentEntry.mappingVersion}'`,
        );
      }
    }

    // Stock Entry
    if (!docs.stockEntry || typeof docs.stockEntry !== "object") {
      mismatchReasons.push("Missing stockEntry document object");
    } else {
      if (
        typeof docs.stockEntry.id !== "string" ||
        !docs.stockEntry.id.startsWith("MAT-STE-")
      ) {
        mismatchReasons.push(
          `Stock entry id is required and must match MAT-STE-*, observed '${docs.stockEntry.id}'`,
        );
      }
      if (docs.stockEntry.docstatus !== 1) {
        mismatchReasons.push(
          `Stock entry docstatus must be 1, observed ${docs.stockEntry.docstatus}`,
        );
      }
      if (docs.stockEntry.purpose !== "Material Issue") {
        mismatchReasons.push(
          `Stock entry purpose must be 'Material Issue', observed '${docs.stockEntry.purpose}'`,
        );
      }
      if (
        docs.stockEntry.mappingVersion !==
        SECTION_13_1_03_CONTRACT.mappingVersions.inventory
      ) {
        mismatchReasons.push(
          `Stock entry mappingVersion mismatch: expected '${SECTION_13_1_03_CONTRACT.mappingVersions.inventory}', observed '${docs.stockEntry.mappingVersion}'`,
        );
      }
    }
  }

  // 8. Real host receipt verification
  // Disallow promoting to VERIFIED_PASS based on a caller-supplied boolean flag alone.
  if (liveEvidence.verifiedRealHostReceipt !== undefined) {
    if (typeof liveEvidence.verifiedRealHostReceipt !== "boolean") {
      mismatchReasons.push(
        `verifiedRealHostReceipt must be a boolean if provided, observed ${typeof liveEvidence.verifiedRealHostReceipt} (${JSON.stringify(liveEvidence.verifiedRealHostReceipt)})`,
      );
    } else if (liveEvidence.verifiedRealHostReceipt === true) {
      mismatchReasons.push(
        "Self-reported verifiedRealHostReceipt=true is rejected: §13.1-03 real integration requires out-of-band audit of frozen raw receipts and remains UNVERIFIED_REAL_INTEGRATION (WITHHELD)",
      );
    }
  }

  const receipts = liveEvidence.realHostReceipts;
  if (receipts !== undefined) {
    if (!receipts || typeof receipts !== "object") {
      mismatchReasons.push("realHostReceipts must be an object if provided");
    } else {
      // Helper: check for dummy or all-identical/all-zero hash
      const isDummySha256 = (h) =>
        typeof h !== "string" ||
        !/^[0-9a-f]{64}$/.test(h) ||
        /^(.)\1{63}$/.test(h);

      // Medplum receipt
      const medplum = receipts.medplum;
      if (!medplum || typeof medplum !== "object") {
        mismatchReasons.push("Missing realHostReceipts.medplum");
      } else {
        if (
          typeof medplum.encounterId !== "string" ||
          !medplum.encounterId.trim()
        ) {
          mismatchReasons.push(
            "Missing or empty realHostReceipts.medplum.encounterId",
          );
        }
        if (
          typeof medplum.medicationRequestId !== "string" ||
          !medplum.medicationRequestId.trim()
        ) {
          mismatchReasons.push(
            "Missing or empty realHostReceipts.medplum.medicationRequestId",
          );
        }
        if (isDummySha256(medplum.rawResourceSha256)) {
          mismatchReasons.push(
            `realHostReceipts.medplum.rawResourceSha256 must be a valid non-dummy 64-char hex SHA-256, observed '${medplum.rawResourceSha256}'`,
          );
        }
        if (medplum.host !== SECTION_13_1_03_CONTRACT.topology.clinicalHost) {
          mismatchReasons.push(
            `realHostReceipts.medplum.host mismatch: expected '${SECTION_13_1_03_CONTRACT.topology.clinicalHost}', observed '${medplum.host}'`,
          );
        }
      }

      // Integration receipt
      const integration = receipts.integration;
      if (!integration || typeof integration !== "object") {
        mismatchReasons.push("Missing realHostReceipts.integration");
      } else {
        if (
          typeof integration.intentId !== "string" ||
          !integration.intentId.trim()
        ) {
          mismatchReasons.push(
            "Missing or empty realHostReceipts.integration.intentId",
          );
        }
        if (isDummySha256(integration.mappingAuditSha256)) {
          mismatchReasons.push(
            `realHostReceipts.integration.mappingAuditSha256 must be a valid non-dummy 64-char hex SHA-256, observed '${integration.mappingAuditSha256}'`,
          );
        }
        if (integration.correlationId !== liveEvidence.correlationId) {
          mismatchReasons.push(
            `realHostReceipts.integration.correlationId mismatch: expected '${liveEvidence.correlationId}', observed '${integration.correlationId}'`,
          );
        }
      }

      // ERPNext receipt
      const erp = receipts.erpnext;
      if (!erp || typeof erp !== "object") {
        mismatchReasons.push("Missing realHostReceipts.erpnext");
      } else {
        if (erp.invoiceName !== docs?.salesInvoice?.id) {
          mismatchReasons.push(
            `realHostReceipts.erpnext.invoiceName mismatch: expected '${docs?.salesInvoice?.id}', observed '${erp.invoiceName}'`,
          );
        }
        if (erp.paymentName !== docs?.paymentEntry?.id) {
          mismatchReasons.push(
            `realHostReceipts.erpnext.paymentName mismatch: expected '${docs?.paymentEntry?.id}', observed '${erp.paymentName}'`,
          );
        }
        if (erp.stockEntryName !== docs?.stockEntry?.id) {
          mismatchReasons.push(
            `realHostReceipts.erpnext.stockEntryName mismatch: expected '${docs?.stockEntry?.id}', observed '${erp.stockEntryName}'`,
          );
        }
        if (isDummySha256(erp.rawResponseSha256)) {
          mismatchReasons.push(
            `realHostReceipts.erpnext.rawResponseSha256 must be a valid non-dummy 64-char hex SHA-256, observed '${erp.rawResponseSha256}'`,
          );
        }
        if (
          typeof erp.host !== "string" ||
          erp.host !== SECTION_13_1_03_CONTRACT.topology.operationsHost
        ) {
          mismatchReasons.push(
            `realHostReceipts.erpnext.host mismatch: expected '${SECTION_13_1_03_CONTRACT.topology.operationsHost}', observed '${erp.host}'`,
          );
        }
      }
    }
  }

  const correlationId = liveEvidence.correlationId ?? "UNKNOWN";
  const timestamp = liveEvidence.timestamp ?? "UNKNOWN";

  if (mismatchReasons.length > 0) {
    const isForgedClaim = mismatchReasons.some(
      (r) =>
        r.includes("Self-reported verifiedRealHostReceipt") ||
        r.includes("verifiedRealHostReceipt must be a boolean") ||
        r.includes("dummy 64-char hex SHA-256"),
    );
    return {
      workItemId: "ACI-0278",
      gateId: "§13.1-03",
      classification: "SYNTHETIC_TEST_ONLY",
      ok: false,
      gateStatus: isForgedClaim
        ? "UNVERIFIED_FORGED_RECEIPT_CLAIM"
        : "FAIL_RECONCILIATION_MISMATCH",
      goLiveStatus: "GO_LIVE_WITHHELD",
      correlationId,
      timestamp,
      mismatchReasons,
      deltas,
      remainingWithheldGates: REMAINING_WITHHELD_GATES,
    };
  }

  return {
    workItemId: "ACI-0278",
    gateId: "§13.1-03",
    classification: "SYNTHETIC_TEST_ONLY",
    ok: true,
    gateStatus: "SYNTHETIC_RECONCILIATION_PASS",
    goLiveStatus: "GO_LIVE_WITHHELD",
    correlationId,
    timestamp,
    topology: SECTION_13_1_03_CONTRACT.topology,
    credentialsVerified: creds,
    contractModelsVerified: {
      salesInvoice: {
        status: "PASS_VERIFIED",
        method: "ErpNextRestBillingWriter.postInvoice",
        mappingVersion: docs.salesInvoice.mappingVersion,
      },
      paymentEntry: {
        status: "PASS_VERIFIED",
        method: "ErpNextRestBillingWriter.postPayment",
        mappingVersion: docs.paymentEntry.mappingVersion,
      },
      materialIssue: {
        status: "PASS_VERIFIED",
        method: "ErpNextRestInventoryWriter.postMovement",
        mappingVersion: docs.stockEntry.mappingVersion,
      },
    },
    idempotencyVerified: idemp,
    failureHandlingVerified: failure,
    reconciliationEvidence: {
      baselineWatermarks: baseline,
      finalWatermarks: final,
      reconciliationDeltas: deltas,
      documents: docs,
      realHostReceipts: receipts ?? undefined,
    },
    remainingWithheldGates: REMAINING_WITHHELD_GATES,
  };
}

/**
 * Checks consistency of archived receipt files; it does not authenticate their host origin.
 * Fails closed on missing files, hash mismatches, invalid cross-references, or bad watermarks.
 */
export function verifyRawReceiptsDirectory(
  receiptsDir = DEFAULT_RAW_RECEIPTS_DIR,
) {
  const resolvedDir = path.resolve(receiptsDir);
  if (!existsSync(resolvedDir)) {
    return {
      workItemId: "ACI-0278",
      gateId: "§13.1-03",
      classification: "SYNTHETIC_TEST_ONLY",
      ok: false,
      gateStatus: "FAIL_RAW_RECEIPTS_DIR_NOT_FOUND",
      goLiveStatus: "GO_LIVE_WITHHELD",
      error: `Raw receipts directory not found: ${resolvedDir}`,
      remainingWithheldGates: REMAINING_WITHHELD_GATES,
    };
  }

  const manifestPath = path.join(resolvedDir, "manifest.json");
  if (!existsSync(manifestPath)) {
    return {
      workItemId: "ACI-0278",
      gateId: "§13.1-03",
      classification: "SYNTHETIC_TEST_ONLY",
      ok: false,
      gateStatus: "FAIL_RAW_RECEIPTS_MANIFEST_MISSING",
      goLiveStatus: "GO_LIVE_WITHHELD",
      error: `Raw receipts manifest.json not found at ${manifestPath}`,
      remainingWithheldGates: REMAINING_WITHHELD_GATES,
    };
  }

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (err) {
    return {
      workItemId: "ACI-0278",
      gateId: "§13.1-03",
      classification: "SYNTHETIC_TEST_ONLY",
      ok: false,
      gateStatus: "FAIL_RAW_RECEIPTS_MANIFEST_CORRUPT",
      goLiveStatus: "GO_LIVE_WITHHELD",
      error: `Failed to parse manifest.json: ${err.message}`,
      remainingWithheldGates: REMAINING_WITHHELD_GATES,
    };
  }

  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return {
      workItemId: "ACI-0278",
      gateId: "§13.1-03",
      classification: "SYNTHETIC_TEST_ONLY",
      ok: false,
      gateStatus: "FAIL_RAW_RECEIPTS_MANIFEST_CORRUPT",
      goLiveStatus: "GO_LIVE_WITHHELD",
      error: "manifest.json must contain an object",
      remainingWithheldGates: REMAINING_WITHHELD_GATES,
    };
  }

  const mismatchReasons = [];

  if (manifest.work_item_id !== "ACI-0278") {
    mismatchReasons.push(
      `manifest.work_item_id mismatch: expected 'ACI-0278', got '${manifest.work_item_id}'`,
    );
  }
  if (
    typeof manifest.correlationId !== "string" ||
    !manifest.correlationId.trim()
  ) {
    mismatchReasons.push("manifest.correlationId must be a non-empty string");
  }
  if (
    typeof manifest.timestamp !== "string" ||
    Number.isNaN(Date.parse(manifest.timestamp))
  ) {
    mismatchReasons.push("manifest.timestamp must be a valid ISO string");
  }
  if (!manifest.files || typeof manifest.files !== "object") {
    mismatchReasons.push("manifest.files must be an object");
  }

  const isDummySha256 = (h) =>
    typeof h !== "string" || !/^[0-9a-f]{64}$/.test(h) || /^(.)\1{63}$/.test(h);

  const fileHashes = {};
  for (const filename of REQUIRED_RECEIPT_FILES) {
    const expectedSha = manifest.files?.[filename];
    if (!expectedSha) {
      mismatchReasons.push(
        `Manifest missing hash entry for required file: ${filename}`,
      );
      continue;
    }
    if (isDummySha256(expectedSha)) {
      mismatchReasons.push(
        `Manifest hash for ${filename} is invalid or dummy: '${expectedSha}'`,
      );
    }

    const filePath = path.join(resolvedDir, filename);
    if (!existsSync(filePath)) {
      mismatchReasons.push(
        `Required receipt file missing on disk: ${filename}`,
      );
      continue;
    }

    const fileContent = readFileSync(filePath);
    const actualSha = computeSha256(fileContent);
    fileHashes[filename] = actualSha;

    if (actualSha !== expectedSha) {
      mismatchReasons.push(
        `SHA-256 hash mismatch for ${filename}: manifest says '${expectedSha}', actual disk content is '${actualSha}'`,
      );
    }
  }

  // Also check all additional files declared in manifest.files or manifest.additionalEvidenceHashes
  const extraExpectedFiles = new Map();
  if (manifest.files && typeof manifest.files === "object") {
    for (const [fn, hash] of Object.entries(manifest.files)) {
      if (!REQUIRED_RECEIPT_FILES.includes(fn)) {
        extraExpectedFiles.set(fn, hash);
      }
    }
  }
  if (
    manifest.additionalEvidenceHashes &&
    typeof manifest.additionalEvidenceHashes === "object"
  ) {
    for (const [fn, hash] of Object.entries(
      manifest.additionalEvidenceHashes,
    )) {
      extraExpectedFiles.set(fn, hash);
    }
  }

  const isHistorical =
    path.resolve(resolvedDir) ===
    path.resolve(HISTORICAL_FROZEN_RAW_RECEIPTS_DIR);

  // For non-historical directories, clinical, integration, failure probes, and replay receipts are mandatory
  if (!isHistorical) {
    for (const mandatoryExtra of [
      "medplum-document-reference.json",
      "integration-postgres-records.json",
      "08-failure-probe-over-deduction-blocked.json",
      "09-failure-probe-forged-batch-blocked.json",
      "10-idempotency-replay-summary.json",
    ]) {
      if (!extraExpectedFiles.has(mandatoryExtra)) {
        mismatchReasons.push(
          `Manifest missing required receipt hash: ${mandatoryExtra}`,
        );
      }
    }
  }

  for (const [filename, expectedSha] of extraExpectedFiles.entries()) {
    if (isDummySha256(expectedSha)) {
      mismatchReasons.push(
        `Manifest hash for additional receipt ${filename} is invalid or dummy: '${expectedSha}'`,
      );
    }

    const filePath = path.join(resolvedDir, filename);
    if (!existsSync(filePath)) {
      mismatchReasons.push(
        `Additional receipt file missing on disk: ${filename}`,
      );
      continue;
    }

    const fileContent = readFileSync(filePath);
    const actualSha = computeSha256(fileContent);
    fileHashes[filename] = actualSha;

    if (actualSha !== expectedSha) {
      mismatchReasons.push(
        `SHA-256 hash mismatch for additional receipt ${filename}: manifest says '${expectedSha}', actual disk content is '${actualSha}'`,
      );
    }
  }

  if (mismatchReasons.length > 0) {
    return {
      workItemId: "ACI-0278",
      gateId: "§13.1-03",
      classification: "SYNTHETIC_TEST_ONLY",
      ok: false,
      gateStatus: "FAIL_RAW_RECEIPTS_INVALID",
      goLiveStatus: "GO_LIVE_WITHHELD",
      correlationId: manifest?.correlationId ?? "UNKNOWN",
      timestamp: manifest?.timestamp ?? "UNKNOWN",
      mismatchReasons,
      remainingWithheldGates: REMAINING_WITHHELD_GATES,
    };
  }

  let enc, rx, disp, sinv, pay, ste, wmk;
  let docRef, intPg, probe08, probe09, summary10;
  try {
    enc = JSON.parse(
      readFileSync(path.join(resolvedDir, "01-medplum-encounter.json"), "utf8"),
    );
    rx = JSON.parse(
      readFileSync(
        path.join(resolvedDir, "02-medplum-medication-request.json"),
        "utf8",
      ),
    );
    disp = JSON.parse(
      readFileSync(
        path.join(resolvedDir, "03-medplum-medication-dispense.json"),
        "utf8",
      ),
    );
    sinv = JSON.parse(
      readFileSync(
        path.join(resolvedDir, "04-erpnext-sales-invoice.json"),
        "utf8",
      ),
    );
    pay = JSON.parse(
      readFileSync(
        path.join(resolvedDir, "05-erpnext-payment-entry.json"),
        "utf8",
      ),
    );
    ste = JSON.parse(
      readFileSync(
        path.join(resolvedDir, "06-erpnext-stock-entry.json"),
        "utf8",
      ),
    );
    wmk = JSON.parse(
      readFileSync(
        path.join(resolvedDir, "07-watermark-reconciliation.json"),
        "utf8",
      ),
    );

    if (!isHistorical) {
      if (
        existsSync(path.join(resolvedDir, "medplum-document-reference.json"))
      ) {
        docRef = JSON.parse(
          readFileSync(
            path.join(resolvedDir, "medplum-document-reference.json"),
            "utf8",
          ),
        );
      }
      if (
        existsSync(path.join(resolvedDir, "integration-postgres-records.json"))
      ) {
        intPg = JSON.parse(
          readFileSync(
            path.join(resolvedDir, "integration-postgres-records.json"),
            "utf8",
          ),
        );
      }
      if (
        existsSync(
          path.join(
            resolvedDir,
            "08-failure-probe-over-deduction-blocked.json",
          ),
        )
      ) {
        probe08 = JSON.parse(
          readFileSync(
            path.join(
              resolvedDir,
              "08-failure-probe-over-deduction-blocked.json",
            ),
            "utf8",
          ),
        );
      }
      if (
        existsSync(
          path.join(resolvedDir, "09-failure-probe-forged-batch-blocked.json"),
        )
      ) {
        probe09 = JSON.parse(
          readFileSync(
            path.join(
              resolvedDir,
              "09-failure-probe-forged-batch-blocked.json",
            ),
            "utf8",
          ),
        );
      }
      if (
        existsSync(path.join(resolvedDir, "10-idempotency-replay-summary.json"))
      ) {
        summary10 = JSON.parse(
          readFileSync(
            path.join(resolvedDir, "10-idempotency-replay-summary.json"),
            "utf8",
          ),
        );
      }
    }
  } catch (err) {
    return {
      workItemId: "ACI-0278",
      gateId: "§13.1-03",
      classification: "SYNTHETIC_TEST_ONLY",
      ok: false,
      gateStatus: "FAIL_RAW_RECEIPTS_CORRUPT_JSON",
      goLiveStatus: "GO_LIVE_WITHHELD",
      error: `Failed to parse receipt JSON file: ${err.message}`,
      remainingWithheldGates: REMAINING_WITHHELD_GATES,
    };
  }

  if (
    [enc, rx, disp, sinv, pay, ste, wmk].some(
      (receipt) =>
        !receipt || typeof receipt !== "object" || Array.isArray(receipt),
    )
  ) {
    return {
      workItemId: "ACI-0278",
      gateId: "§13.1-03",
      classification: "SYNTHETIC_TEST_ONLY",
      ok: false,
      gateStatus: "FAIL_RAW_RECEIPTS_CORRUPT_JSON",
      goLiveStatus: "GO_LIVE_WITHHELD",
      error: "Each receipt JSON file must contain an object",
      remainingWithheldGates: REMAINING_WITHHELD_GATES,
    };
  }

  // 1. Encounter
  if (
    enc.resourceType !== "Encounter" ||
    typeof enc.id !== "string" ||
    !enc.id
  ) {
    mismatchReasons.push(
      "01-medplum-encounter.json must be a valid Encounter resource with non-empty id",
    );
  }

  // 2. MedicationRequest
  if (
    rx.resourceType !== "MedicationRequest" ||
    typeof rx.id !== "string" ||
    !rx.id
  ) {
    mismatchReasons.push(
      "02-medplum-medication-request.json must be a valid MedicationRequest resource with non-empty id",
    );
  } else {
    if (rx.encounter?.reference !== `Encounter/${enc.id}`) {
      mismatchReasons.push(
        `Prescription encounter reference mismatch: expected 'Encounter/${enc.id}', got '${rx.encounter?.reference}'`,
      );
    }
    const instruction = rx.dosageInstruction?.[0];
    const dose = instruction?.doseAndRate?.[0]?.doseQuantity;
    const textDose =
      typeof instruction?.text === "string"
        ? instruction.text.match(/^\s*(\d+(?:\.\d+)?)\s*([^\d\s]+)/u)
        : null;
    const doseUnit = typeof dose?.unit === "string" ? dose.unit.trim() : "";
    const structuredDoseUnits = new Set([
      "mg",
      "g",
      "mcg",
      "ug",
      "µg",
      "ml",
      "mL",
      "IU",
    ]);
    if (
      !Array.isArray(rx.dosageInstruction) ||
      rx.dosageInstruction.length !== 1 ||
      !Array.isArray(instruction?.doseAndRate) ||
      instruction.doseAndRate.length !== 1 ||
      typeof dose?.value !== "number" ||
      !Number.isFinite(dose.value) ||
      dose.value <= 0 ||
      !structuredDoseUnits.has(doseUnit) ||
      !textDose ||
      Number(textDose[1]) !== dose.value ||
      textDose[2] !== doseUnit
    ) {
      mismatchReasons.push(
        "MedicationRequest dosage requires a positive structured doseQuantity in mg, g, mcg, ml, or IU matching the leading dose in dosageInstruction.text; package counts and clinician sign-off are not dose evidence",
      );
    }
  }

  // 3. MedicationDispense
  if (
    disp.resourceType !== "MedicationDispense" ||
    typeof disp.id !== "string" ||
    !disp.id
  ) {
    mismatchReasons.push(
      "03-medplum-medication-dispense.json must be a valid MedicationDispense resource with non-empty id",
    );
  } else {
    if (disp.status !== "completed") {
      mismatchReasons.push(
        `MedicationDispense status must be 'completed', got '${disp.status}'`,
      );
    }
    const hasRxRef = disp.authorizingPrescription?.some(
      (p) => p.reference === `MedicationRequest/${rx.id}`,
    );
    if (!hasRxRef) {
      mismatchReasons.push(
        `MedicationDispense authorizingPrescription does not reference 'MedicationRequest/${rx.id}'`,
      );
    }
    if (disp.context?.reference !== `Encounter/${enc.id}`) {
      mismatchReasons.push(
        `MedicationDispense context reference mismatch: expected 'Encounter/${enc.id}', got '${disp.context?.reference}'`,
      );
    }
  }

  // 4. Sales Invoice
  if (sinv.doctype !== "Sales Invoice" || !sinv.name?.startsWith("ACC-SINV-")) {
    mismatchReasons.push(
      `04-erpnext-sales-invoice.json must be Sales Invoice starting with ACC-SINV-, got '${sinv.name}'`,
    );
  } else {
    if (sinv.docstatus !== 1) {
      mismatchReasons.push(
        `Sales invoice docstatus must be 1 (Submitted), got ${sinv.docstatus}`,
      );
    }
    if (sinv.status !== "Paid") {
      mismatchReasons.push(
        `Sales invoice status must be 'Paid', got '${sinv.status}'`,
      );
    }
    if (sinv.outstanding_amount !== 0) {
      mismatchReasons.push(
        `Sales invoice outstanding_amount must be 0, got ${sinv.outstanding_amount}`,
      );
    }
    if (sinv.custom_ai_clinic_correlation_id !== manifest.correlationId) {
      mismatchReasons.push(
        `Sales invoice correlation ID mismatch: expected '${manifest.correlationId}', got '${sinv.custom_ai_clinic_correlation_id}'`,
      );
    }
  }

  // 5. Payment Entry
  if (pay.doctype !== "Payment Entry" || !pay.name?.startsWith("ACC-PAY-")) {
    mismatchReasons.push(
      `05-erpnext-payment-entry.json must be Payment Entry starting with ACC-PAY-, got '${pay.name}'`,
    );
  } else {
    if (pay.docstatus !== 1) {
      mismatchReasons.push(
        `Payment entry docstatus must be 1 (Submitted), got ${pay.docstatus}`,
      );
    }
    const settlesInvoice = pay.references?.some(
      (r) => r.reference_name === sinv.name,
    );
    if (!settlesInvoice) {
      mismatchReasons.push(
        `Payment entry does not reference sales invoice '${sinv.name}'`,
      );
    }
    if (pay.custom_ai_clinic_correlation_id !== manifest.correlationId) {
      mismatchReasons.push(
        `Payment entry correlation ID mismatch: expected '${manifest.correlationId}', got '${pay.custom_ai_clinic_correlation_id}'`,
      );
    }
  }

  // 6. Stock Entry
  if (ste.doctype !== "Stock Entry" || !ste.name?.startsWith("MAT-STE-")) {
    mismatchReasons.push(
      `06-erpnext-stock-entry.json must be Stock Entry starting with MAT-STE-, got '${ste.name}'`,
    );
  } else {
    if (ste.docstatus !== 1) {
      mismatchReasons.push(
        `Stock entry docstatus must be 1 (Submitted), got ${ste.docstatus}`,
      );
    }
    if (ste.purpose !== "Material Issue") {
      mismatchReasons.push(
        `Stock entry purpose must be 'Material Issue', got '${ste.purpose}'`,
      );
    }
    if (ste.custom_ai_clinic_correlation_id !== manifest.correlationId) {
      mismatchReasons.push(
        `Stock entry correlation ID mismatch: expected '${manifest.correlationId}', got '${ste.custom_ai_clinic_correlation_id}'`,
      );
    }
  }

  // Dispense -> Stock Entry Linkage
  if (ste.name) {
    const linksStockEntry =
      disp.identifier?.some((i) => i.value === ste.name) ||
      disp.note?.some((n) => n.text?.includes(ste.name));
    if (!linksStockEntry) {
      mismatchReasons.push(
        `MedicationDispense does not link to Stock Entry '${ste.name}' in identifier or note`,
      );
    }
  }

  // 7. Watermarks
  if (!wmk.watermarks || typeof wmk.watermarks !== "object") {
    mismatchReasons.push(
      "07-watermark-reconciliation.json missing watermarks object",
    );
  } else {
    const { baseline, final, deltas } = wmk.watermarks;
    const countKeys = ["salesInvoices", "payments", "stockEntries"];
    const amountKeys = ["binQty", "batchQty", "unpaidBalance"];
    const watermarkStart = mismatchReasons.length;
    for (const key of countKeys) {
      for (const [label, values] of [
        ["baseline", baseline],
        ["final", final],
      ]) {
        if (!Number.isInteger(values?.[key]) || values[key] < 0) {
          mismatchReasons.push(
            `Watermark ${label}.${key} must be a non-negative integer`,
          );
        }
      }
    }
    for (const key of amountKeys) {
      for (const [label, values] of [
        ["baseline", baseline],
        ["final", final],
      ]) {
        if (
          typeof values?.[key] !== "number" ||
          !Number.isFinite(values[key]) ||
          values[key] < 0
        ) {
          mismatchReasons.push(
            `Watermark ${label}.${key} must be a non-negative finite number`,
          );
        }
      }
    }
    if (mismatchReasons.length === watermarkStart) {
      const calculated = {
        salesInvoiceDelta: final.salesInvoices - baseline.salesInvoices,
        paymentEntryDelta: final.payments - baseline.payments,
        stockEntryDelta: final.stockEntries - baseline.stockEntries,
        binStockDeductionDelta: baseline.binQty - final.binQty,
        batchDeductionDelta: baseline.batchQty - final.batchQty,
        unpaidBalanceDelta: final.unpaidBalance - baseline.unpaidBalance,
      };
      for (const [key, expected] of Object.entries({
        salesInvoiceDelta: 1,
        paymentEntryDelta: 1,
        stockEntryDelta: 1,
        binStockDeductionDelta: 1,
        batchDeductionDelta: 1,
        unpaidBalanceDelta: 0,
      })) {
        if (
          Math.abs(calculated[key] - expected) > 1e-9 ||
          typeof deltas?.[key] !== "number" ||
          !Number.isFinite(deltas[key]) ||
          Math.abs(deltas[key] - calculated[key]) > 1e-9
        ) {
          mismatchReasons.push(
            `Watermark ${key} does not match baseline/final and expected ${expected}`,
          );
        }
      }
    }
    if (wmk.zeroNegativeStockAsserted !== true) {
      mismatchReasons.push(
        "zeroNegativeStockAsserted must be true in watermark reconciliation",
      );
    }
  }

  if (!isHistorical) {
    // 8. DocumentReference
    if (!docRef || typeof docRef !== "object" || Array.isArray(docRef)) {
      mismatchReasons.push(
        "medplum-document-reference.json must contain an object",
      );
    } else if (
      docRef.resourceType !== "DocumentReference" ||
      typeof docRef.id !== "string" ||
      !docRef.id
    ) {
      mismatchReasons.push(
        "medplum-document-reference.json must be a valid DocumentReference resource with non-empty id",
      );
    } else {
      if (docRef.status !== "current") {
        mismatchReasons.push(
          `DocumentReference status must be 'current', got '${docRef.status}'`,
        );
      }
      if (docRef.docStatus !== "final") {
        mismatchReasons.push(
          `DocumentReference docStatus must be 'final', got '${docRef.docStatus}'`,
        );
      }
      const encRef = docRef.context?.encounter?.[0]?.reference;
      if (encRef !== `Encounter/${enc.id}`) {
        mismatchReasons.push(
          `DocumentReference encounter reference mismatch: expected 'Encounter/${enc.id}', got '${encRef}'`,
        );
      }
      if (
        enc.subject?.reference &&
        docRef.subject?.reference !== enc.subject.reference
      ) {
        mismatchReasons.push(
          `DocumentReference subject mismatch: expected '${enc.subject.reference}', got '${docRef.subject?.reference}'`,
        );
      }
    }

    // 9. Integration Postgres Records
    if (!intPg || typeof intPg !== "object" || Array.isArray(intPg)) {
      mismatchReasons.push(
        "integration-postgres-records.json must contain an object",
      );
    } else {
      const requiredTables = [
        "encounter_note_draft",
        "encounter_note_revision",
        "prescription_draft",
        "prescription_safety_evaluation_audit",
        "dispense_verification",
        "stock_posting",
        "clinical_record_audit_event",
        "billing_charge",
      ];
      for (const tbl of requiredTables) {
        if (!Array.isArray(intPg[tbl]) || intPg[tbl].length === 0) {
          mismatchReasons.push(
            `integration-postgres-records.json missing or empty table: ${tbl}`,
          );
        }
      }
      const noteDraft = intPg.encounter_note_draft?.[0];
      if (
        noteDraft &&
        (noteDraft.encounter_id !== enc.id ||
          noteDraft.formal_state !== "CLINICIAN_CONFIRMED")
      ) {
        mismatchReasons.push(
          `Integration encounter_note_draft must belong to Encounter/${enc.id} with formal_state CLINICIAN_CONFIRMED`,
        );
      }
      const noteRev = intPg.encounter_note_revision?.[0];
      if (
        noteRev &&
        (noteRev.encounter_id !== enc.id || noteRev.revision_no !== 0)
      ) {
        mismatchReasons.push(
          `Integration encounter_note_revision must belong to Encounter/${enc.id} with revision_no 0`,
        );
      }
      const rxDraft = intPg.prescription_draft?.[0];
      if (
        rxDraft &&
        (rxDraft.encounter_id !== enc.id || rxDraft.status !== "SIGNED")
      ) {
        mismatchReasons.push(
          `Integration prescription_draft must belong to Encounter/${enc.id} with status SIGNED`,
        );
      }
      const safetyAudit = intPg.prescription_safety_evaluation_audit?.[0];
      if (
        safetyAudit &&
        (safetyAudit.encounter_id !== enc.id ||
          safetyAudit.overall_outcome !== "ABSTAINED")
      ) {
        mismatchReasons.push(
          `Integration prescription_safety_evaluation_audit must belong to Encounter/${enc.id} with overall_outcome ABSTAINED`,
        );
      }
      const dispVerif = intPg.dispense_verification?.[0];
      if (dispVerif) {
        if (dispVerif.encounter_id !== enc.id) {
          mismatchReasons.push(
            `Integration dispense_verification encounter_id mismatch: expected '${enc.id}', got '${dispVerif.encounter_id}'`,
          );
        }
        if (
          dispVerif.record_json?.verificationKind !== "SELF_DISPENSE_VERIFIED"
        ) {
          mismatchReasons.push(
            `Integration dispense_verification verificationKind must be 'SELF_DISPENSE_VERIFIED', got '${dispVerif.record_json?.verificationKind}'`,
          );
        }
      }
      const stockPost = intPg.stock_posting?.[0];
      if (stockPost) {
        if (stockPost.encounter_id !== enc.id) {
          mismatchReasons.push(
            `Integration stock_posting encounter_id mismatch: expected '${enc.id}', got '${stockPost.encounter_id}'`,
          );
        }
        if (stockPost.record_json?.erpDocumentId !== ste.name) {
          mismatchReasons.push(
            `Integration stock posting ERP document ID mismatch: expected '${ste.name}', got '${stockPost.record_json?.erpDocumentId}'`,
          );
        }
      }
      const billChg = intPg.billing_charge?.[0];
      if (billChg) {
        if (billChg.charge_json?.encounterId !== enc.id) {
          mismatchReasons.push(
            `Integration billing_charge encounterId mismatch: expected '${enc.id}', got '${billChg.charge_json?.encounterId}'`,
          );
        }
        if (
          sinv.name &&
          !billChg.charge_json?.providerReference?.includes(sinv.name)
        ) {
          mismatchReasons.push(
            `Integration billing_charge providerReference does not link to '${sinv.name}'`,
          );
        }
      }
      const auditEvents = intPg.clinical_record_audit_event ?? [];
      const terminalsByOperation = new Map();
      for (const event of auditEvents) {
        const eventType = event?.event_type;
        if (
          typeof event?.operation_id !== "string" ||
          typeof eventType !== "string" ||
          (!eventType.endsWith(":SUCCEEDED") && !eventType.endsWith(":FAILED"))
        ) {
          continue;
        }
        const kinds = terminalsByOperation.get(event.operation_id) ?? new Set();
        kinds.add(eventType.endsWith(":SUCCEEDED") ? "SUCCEEDED" : "FAILED");
        terminalsByOperation.set(event.operation_id, kinds);
      }
      for (const [operationId, kinds] of terminalsByOperation) {
        if (kinds.has("SUCCEEDED") && kinds.has("FAILED")) {
          mismatchReasons.push(
            `Clinical audit operation '${operationId}' cannot be both SUCCEEDED and FAILED`,
          );
        }
      }
      for (const action of ["NOTE_CONFIRM", "PRESCRIPTION_SIGN"]) {
        const succeeded = auditEvents.some(
          (event) =>
            event?.event_type === `${action}:SUCCEEDED` &&
            event?.encounter_id === enc.id,
        );
        if (!succeeded) {
          mismatchReasons.push(
            `Clinical audit must record ${action}:SUCCEEDED for Encounter/${enc.id}`,
          );
        }
      }
    }

    // 10. Failure Probes & Replay Summary
    if (probe08) {
      if (probe08.response?.httpStatus !== 409) {
        mismatchReasons.push(
          `Over-deduction failure probe must have httpStatus 409, got ${probe08.response?.httpStatus}`,
        );
      }
      if (
        probe08.response?.body?.error?.code !== "QUANTITY_EXCEEDS_REMAINING"
      ) {
        mismatchReasons.push(
          `Over-deduction failure probe error code mismatch: expected 'QUANTITY_EXCEEDS_REMAINING', got '${probe08.response?.body?.error?.code}'`,
        );
      }
      if (
        probe08.request?.body?.lines?.[0]?.selectedBatchId !==
        "SYN-BATCH-20260920"
      ) {
        mismatchReasons.push(
          `Over-deduction failure probe must target valid batch SYN-BATCH-20260920, got '${probe08.request?.body?.lines?.[0]?.selectedBatchId}'`,
        );
      }
      if (probe08.request?.body?.lines?.[0]?.actualBaseQuantity !== "99999") {
        mismatchReasons.push(
          `Over-deduction failure probe must request excessive quantity 99999, got '${probe08.request?.body?.lines?.[0]?.actualBaseQuantity}'`,
        );
      }
      if (probe08.encounterId !== enc.id) {
        mismatchReasons.push(
          `Over-deduction failure probe encounterId mismatch: expected '${enc.id}', got '${probe08.encounterId}'`,
        );
      }
      if (
        probe08.watermarkAudit?.delta !== 0 ||
        probe08.watermarkAudit?.negativeStockPrevented !== true
      ) {
        mismatchReasons.push(
          "Over-deduction failure probe must assert delta 0 and negativeStockPrevented true",
        );
      }
    }
    if (probe09) {
      if (probe09.response?.httpStatus !== 409) {
        mismatchReasons.push(
          `Forged-batch failure probe must have httpStatus 409, got ${probe09.response?.httpStatus}`,
        );
      }
      if (probe09.response?.body?.error?.code !== "BATCH_MISMATCH") {
        mismatchReasons.push(
          `Forged-batch failure probe error code mismatch: expected 'BATCH_MISMATCH', got '${probe09.response?.body?.error?.code}'`,
        );
      }
      if (
        probe09.request?.body?.lines?.[0]?.selectedBatchId !== "FORGED-BATCH"
      ) {
        mismatchReasons.push(
          `Forged-batch failure probe must target forged batch FORGED-BATCH, got '${probe09.request?.body?.lines?.[0]?.selectedBatchId}'`,
        );
      }
      if (probe09.request?.body?.lines?.[0]?.actualBaseQuantity !== "1") {
        mismatchReasons.push(
          `Forged-batch failure probe must request valid quantity 1, got '${probe09.request?.body?.lines?.[0]?.actualBaseQuantity}'`,
        );
      }
      if (probe09.encounterId !== enc.id) {
        mismatchReasons.push(
          `Forged-batch failure probe encounterId mismatch: expected '${enc.id}', got '${probe09.encounterId}'`,
        );
      }
      if (
        probe09.watermarkAudit?.delta !== 0 ||
        probe09.watermarkAudit?.forgedBatchRejected !== true
      ) {
        mismatchReasons.push(
          "Forged-batch failure probe must assert delta 0 and forgedBatchRejected true",
        );
      }
    }
    if (summary10) {
      if (summary10.encounterId !== enc.id) {
        mismatchReasons.push(
          `Idempotency replay summary encounterId mismatch: expected '${enc.id}', got '${summary10.encounterId}'`,
        );
      }
      const prefix = summary10.idempotencyPrefix;
      if (typeof prefix !== "string" || !prefix.startsWith("idemp-0278-")) {
        mismatchReasons.push(
          `Idempotency replay summary must have idempotencyPrefix starting with 'idemp-0278-', got '${prefix}'`,
        );
      }
      if (
        summary10.auditInvariants?.zeroNewErpDocuments !== true ||
        summary10.auditInvariants?.zeroSecondaryStockDeduction !== true
      ) {
        mismatchReasons.push(
          "Idempotency replay summary must assert zeroNewErpDocuments and zeroSecondaryStockDeduction true",
        );
      }
      if (
        summary10.auditInvariants?.totalSalesInvoicesAfterReplay !==
          wmk.watermarks?.final?.salesInvoices ||
        summary10.auditInvariants?.totalPaymentEntriesAfterReplay !==
          wmk.watermarks?.final?.payments ||
        summary10.auditInvariants?.totalStockEntriesAfterReplay !==
          wmk.watermarks?.final?.stockEntries ||
        summary10.auditInvariants?.finalBinStock !==
          wmk.watermarks?.final?.binQty ||
        summary10.auditInvariants?.finalBatchStock !==
          wmk.watermarks?.final?.batchQty
      ) {
        mismatchReasons.push(
          "Idempotency replay final watermarks must match reconciled source totals",
        );
      }
      if (!Array.isArray(summary10.replays) || summary10.replays.length !== 5) {
        mismatchReasons.push(
          "Idempotency replay summary must contain exactly 5 replay operations",
        );
      } else {
        const chargeId = intPg?.billing_charge?.[0]?.charge_id;
        const expectedOperations = {
          NOTE_CONFIRM_REPLAY: {
            suffix: "note-conf",
            path: `/v1/encounters/${enc.id}/note-confirm`,
          },
          PRESCRIPTION_SIGN_REPLAY: {
            suffix: "rx-sign",
            path: `/v1/encounters/${enc.id}/prescription-sign`,
          },
          BILLING_CHARGE_POST_REPLAY: {
            suffix: "chg-post",
            path: `/v1/billing/charges/${chargeId}/post`,
          },
          BILLING_PAYMENT_POST_REPLAY: {
            suffix: "chg-pay",
            path: `/v1/billing/charges/${chargeId}/payments`,
          },
          STOCK_POSTING_REPLAY: {
            suffix: "stock-post",
            path: `/v1/encounters/${enc.id}/stock-postings`,
          },
        };
        const observedOperations = new Set();
        const observedReadbackReceipts = new Set();
        for (const replay of summary10.replays) {
          if (!replay || typeof replay !== "object") {
            mismatchReasons.push("Replay entry must be an object");
            continue;
          }
          const expected = expectedOperations[replay.operation];
          if (!expected || observedOperations.has(replay.operation)) {
            mismatchReasons.push(
              `Idempotency replay unexpected or duplicate operation: '${replay.operation}'`,
            );
            continue;
          }
          observedOperations.add(replay.operation);
          const expectedKey = `${prefix}-${expected.suffix}`;
          if (
            replay.idempotencyKey !== expectedKey ||
            replay.request?.headers?.["idempotency-key"] !== expectedKey
          ) {
            mismatchReasons.push(
              `Idempotency replay key mismatch: expected '${expectedKey}', got '${replay.idempotencyKey}' and request header '${replay.request?.headers?.["idempotency-key"]}'`,
            );
          }
          if (
            replay.path !== expected.path ||
            replay.request?.path !== expected.path ||
            replay.request?.method !== "POST" ||
            replay.request?.headers?.["x-tenant-id"] !==
              intPg?.encounter_note_revision?.[0]?.tenant_id ||
            replay.request?.headers?.["x-clinic-id"] !==
              intPg?.encounter_note_revision?.[0]?.clinic_id
          ) {
            mismatchReasons.push(
              `Idempotency replay '${replay.operation}' request path, method or scope mismatch`,
            );
          }
          if (
            replay.httpStatus !== 200 ||
            replay.response?.httpStatus !== 200 ||
            replay.response?.body?.error ||
            replay.result !== "IDEMPOTENT_SUCCESS"
          ) {
            mismatchReasons.push(
              `Idempotency replay '${replay.operation}' must return HTTP 200 with successful original result`,
            );
          }
          if (!replay.request || typeof replay.request !== "object") {
            mismatchReasons.push(
              `Idempotency replay '${replay.operation}' missing request object`,
            );
          }
          if (!replay.response || typeof replay.response !== "object") {
            mismatchReasons.push(
              `Idempotency replay '${replay.operation}' missing response object`,
            );
          }
          if (
            !replay.originalRequest ||
            replay.originalRequest.method !== replay.request?.method ||
            replay.originalRequest.path !== replay.request?.path ||
            replay.originalRequest.headers?.["idempotency-key"] !==
              expectedKey ||
            replay.originalRequest.headers?.["x-tenant-id"] !==
              replay.request?.headers?.["x-tenant-id"] ||
            replay.originalRequest.headers?.["x-clinic-id"] !==
              replay.request?.headers?.["x-clinic-id"] ||
            JSON.stringify(replay.originalRequest.body) !==
              JSON.stringify(replay.request?.body)
          ) {
            mismatchReasons.push(
              `Idempotency replay '${replay.operation}' must match the captured original request including body`,
            );
          }
          if (
            replay.operation === "BILLING_PAYMENT_POST_REPLAY" &&
            (replay.request?.body?.amountMinor !==
              Math.round(pay.paid_amount * 100) ||
              replay.originalRequest?.body?.amountMinor !==
                Math.round(pay.paid_amount * 100) ||
              replay.request?.body?.method?.toLowerCase() !==
                pay.mode_of_payment?.toLowerCase())
          ) {
            mismatchReasons.push(
              "Payment replay amount or method differs from the submitted ERP payment",
            );
          }
          const data = replay.response?.body?.data;
          const finalReadback = {
            salesInvoices: wmk.watermarks?.final?.salesInvoices,
            payments: wmk.watermarks?.final?.payments,
            stockEntries: wmk.watermarks?.final?.stockEntries,
            binQty: wmk.watermarks?.final?.binQty,
            batchQty: wmk.watermarks?.final?.batchQty,
            noteRevisions: intPg?.encounter_note_revision?.length,
            signedPrescriptions: intPg?.prescription_draft?.filter(
              (draft) => draft.status === "SIGNED",
            ).length,
            stockPostings: intPg?.stock_posting?.length,
          };
          if (
            !replay.readback?.before ||
            !replay.readback?.after ||
            Object.entries(finalReadback).some(
              ([field, expectedValue]) =>
                replay.readback.before[field] !== expectedValue ||
                replay.readback.after[field] !== expectedValue,
            )
          ) {
            mismatchReasons.push(
              `Idempotency replay '${replay.operation}' requires equal pre/post source readback matching final reconciled totals`,
            );
          }
          const beforeEvidence = replay.readback?.before?.sourceEvidence;
          const afterEvidence = replay.readback?.after?.sourceEvidence;
          if (
            !beforeEvidence ||
            !afterEvidence ||
            !replay.request?.startedAt ||
            !replay.response?.completedAt ||
            !Number.isFinite(Date.parse(replay.request.startedAt)) ||
            !Number.isFinite(Date.parse(replay.response.completedAt)) ||
            ![beforeEvidence, afterEvidence].every((evidence) =>
              ["medplum", "integration", "erpnext"].every(
                (source) =>
                  typeof evidence[source]?.receiptId === "string" &&
                  evidence[source].receiptId.length > 0 &&
                  Number.isFinite(Date.parse(evidence[source]?.observedAt)),
              ),
            ) ||
            ["medplum", "integration", "erpnext"].some(
              (source) =>
                beforeEvidence[source].receiptId ===
                  afterEvidence[source].receiptId ||
                Date.parse(beforeEvidence[source].observedAt) >
                  Date.parse(replay.request.startedAt) ||
                Date.parse(afterEvidence[source].observedAt) <
                  Date.parse(replay.response.completedAt),
            )
          ) {
            mismatchReasons.push(
              `Idempotency replay '${replay.operation}' requires independently timed per-source pre/post readback receipts`,
            );
          } else {
            for (const evidence of [beforeEvidence, afterEvidence]) {
              for (const source of ["medplum", "integration", "erpnext"]) {
                const receiptId = evidence[source].receiptId;
                if (observedReadbackReceipts.has(receiptId)) {
                  mismatchReasons.push(
                    `Idempotency replay '${replay.operation}' reused source readback receipt '${receiptId}'`,
                  );
                }
                observedReadbackReceipts.add(receiptId);
              }
            }
          }
          if (replay.operation === "NOTE_CONFIRM_REPLAY") {
            if (
              data?.replayed !== true ||
              data?.revision?.id !== intPg?.encounter_note_revision?.[0]?.id ||
              data?.note?.id !== intPg?.encounter_note_draft?.[0]?.id ||
              replay.duplicateNoteCreated !== false
            ) {
              mismatchReasons.push(
                "Note replay must return original note and revision",
              );
            }
          } else if (replay.operation === "PRESCRIPTION_SIGN_REPLAY") {
            if (
              data?.replayed !== true ||
              data?.prescription?.id !== intPg?.prescription_draft?.[0]?.id ||
              data?.prescription?.status !== "SIGNED" ||
              !data?.prescription?.medicationRequestIds?.includes(rx.id) ||
              replay.duplicatePrescriptionCreated !== false
            ) {
              mismatchReasons.push(
                "Prescription replay must return original signed request",
              );
            }
          } else if (replay.operation === "BILLING_CHARGE_POST_REPLAY") {
            if (
              data?.charge?.id !== chargeId ||
              replay.returnedDocumentId !== sinv.name ||
              replay.duplicateInvoiceCreated !== false
            ) {
              mismatchReasons.push(
                "Charge replay must return original invoice",
              );
            }
          } else if (replay.operation === "BILLING_PAYMENT_POST_REPLAY") {
            if (
              data?.charge?.id !== chargeId ||
              replay.returnedDocumentId !== pay.name ||
              replay.duplicatePaymentCreated !== false
            ) {
              mismatchReasons.push(
                "Payment replay must return original payment",
              );
            }
          } else if (
            data?.replayed !== true ||
            data?.posting?.id !== intPg?.stock_posting?.[0]?.id ||
            data?.posting?.erpDocumentId !== ste.name ||
            replay.returnedDocumentId !== ste.name ||
            replay.duplicateStockEntryCreated !== false ||
            replay.secondaryDeductionPrevented !== true
          ) {
            mismatchReasons.push("Stock replay must return original posting");
          }
        }
        for (const op of Object.keys(expectedOperations)) {
          if (!observedOperations.has(op)) {
            mismatchReasons.push(
              `Idempotency replay summary missing expected operation: '${op}'`,
            );
          }
        }
      }
    }
  }

  if (mismatchReasons.length > 0) {
    return {
      workItemId: "ACI-0278",
      gateId: "§13.1-03",
      classification: "SYNTHETIC_TEST_ONLY",
      ok: false,
      gateStatus: "FAIL_RAW_RECEIPTS_INVALID",
      goLiveStatus: "GO_LIVE_WITHHELD",
      correlationId: manifest.correlationId,
      timestamp: manifest.timestamp,
      mismatchReasons,
      remainingWithheldGates: REMAINING_WITHHELD_GATES,
    };
  }

  return {
    workItemId: "ACI-0278",
    gateId: "§13.1-03",
    classification: "SYNTHETIC_TEST_ONLY",
    ok: true,
    gateStatus: "SYNTHETIC_RAW_RECEIPTS_CONSISTENT",
    goLiveStatus: "GO_LIVE_WITHHELD",
    sourceVerification: "UNVERIFIED",
    unverifiedItems: [
      "Clinical MFA walkthrough session authenticity (§13.1-02)",
      "Production doctor live chart and safety walkthrough (§13.1-04)",
      "Independent host readback and exact running service SHA",
    ],
    correlationId: manifest.correlationId,
    timestamp: manifest.timestamp,
    receiptsDirectory: path
      .relative(WORKSPACE_ROOT, resolvedDir)
      .replace(/\\/g, "/"),
    verifiedDocuments: {
      encounterId: enc.id,
      medicationRequestId: rx.id,
      medicationDispenseId: disp.id,
      ...(docRef?.id ? { documentReferenceId: docRef.id } : {}),
      salesInvoiceId: sinv.name,
      paymentEntryId: pay.name,
      stockEntryId: ste.name,
    },
    watermarks: wmk.watermarks,
    filesVerified: fileHashes,
    remainingWithheldGates: REMAINING_WITHHELD_GATES,
  };
}

export function selfTest() {
  invariant(
    SECTION_13_1_03_CONTRACT.gateId === "§13.1-03",
    "Gate ID must be §13.1-03",
  );
  invariant(
    SECTION_13_1_03_CONTRACT.goLiveStatus === "GO_LIVE_WITHHELD",
    "Must strictly enforce GO_LIVE_WITHHELD",
  );
  invariant(
    SECTION_13_1_03_CONTRACT.safeDefault === "STOP_NO_WRITE",
    "Safe default must be STOP_NO_WRITE",
  );
  invariant(
    SECTION_13_1_03_CONTRACT.topology.clinicalHost === "82.156.85.60",
    "Clinical host must match Beijing CVM topology",
  );
  invariant(
    SECTION_13_1_03_CONTRACT.topology.operationsHost === "154.8.237.187",
    "Operations host must match Beijing lightweight topology",
  );
  invariant(
    SECTION_13_1_03_CONTRACT.credentials.erpInventoryUser !==
      SECTION_13_1_03_CONTRACT.credentials.erpBillingUser,
    "ERP inventory and billing roles must use separated credentials",
  );

  // Validate that adapter source files exist
  const root = DEFAULT_ROOT;
  const billingAdapterPath = path.join(
    root,
    "services",
    "integration",
    "src",
    "adapters",
    "erpnext",
    "erpnext-rest-billing-writer.ts",
  );
  const inventoryAdapterPath = path.join(
    root,
    "services",
    "integration",
    "src",
    "adapters",
    "erpnext",
    "erpnext-rest-inventory-writer.ts",
  );
  invariant(
    existsSync(billingAdapterPath),
    "Billing writer adapter source must exist",
  );
  invariant(
    existsSync(inventoryAdapterPath),
    "Inventory writer adapter source must exist",
  );

  const billingSrc = readFileSync(billingAdapterPath, "utf8");
  const inventorySrc = readFileSync(inventoryAdapterPath, "utf8");

  invariant(
    billingSrc.includes(
      'const SALES_INVOICE_PATH = "/api/resource/Sales%20Invoice"',
    ),
    "Billing writer must target Sales Invoice path",
  );
  invariant(
    billingSrc.includes(
      'const PAYMENT_ENTRY_PATH = "/api/resource/Payment%20Entry"',
    ),
    "Billing writer must target Payment Entry path",
  );
  invariant(
    inventorySrc.includes(
      'const STOCK_ENTRY_PATH = "/api/resource/Stock%20Entry"',
    ),
    "Inventory writer must target Stock Entry path",
  );

  // --- Adversarial Negative Probes (Fail-Closed Verification) ---

  // Probe 1: Zero input must fail closed with UNVERIFIED_MISSING_LIVE_EVIDENCE
  const zeroReport = generateVerificationReport();
  invariant(
    zeroReport.ok === false,
    "Probe 1 failed: Zero input must yield ok === false",
  );
  invariant(
    zeroReport.gateStatus === "UNVERIFIED_MISSING_LIVE_EVIDENCE",
    "Probe 1 failed: Zero input must yield UNVERIFIED_MISSING_LIVE_EVIDENCE",
  );

  // Construct standard valid evidence template
  const validTemplate = {
    correlationId: "corr-aci0278-valid-test-01",
    timestamp: "2026-09-24T12:00:00Z",
    auditTrailAligned: true,
    credentialsVerified: {
      medplumOAuth2ClientCredentials: { status: "PASS_VERIFIED" },
      erpStockUser: { status: "PASS_VERIFIED" },
      erpBillingUser: { status: "PASS_VERIFIED" },
      unauthorizedTokenRejection: { status: "PASS_VERIFIED" },
    },
    idempotencyVerified: {
      salesInvoiceReplay: { status: "PASS_VERIFIED" },
      paymentEntryReplay: { status: "PASS_VERIFIED" },
      stockMovementReplay: { status: "PASS_VERIFIED" },
    },
    failureHandlingVerified: {
      invalidBatchRejected: { status: "PASS_VERIFIED" },
      overDeductionBlocked: { status: "PASS_VERIFIED" },
    },
    baselineWatermarks: {
      salesInvoices: 5,
      payments: 4,
      stockEntries: 5,
      binQty: 61,
      batchQty: 61,
      unpaidBalance: 0,
    },
    finalWatermarks: {
      salesInvoices: 6,
      payments: 5,
      stockEntries: 6,
      binQty: 60,
      batchQty: 60,
      unpaidBalance: 0,
    },
    documents: {
      salesInvoice: {
        id: "ACC-SINV-2026-00006",
        status: "Paid",
        outstanding: 0,
        docstatus: 1,
        mappingVersion: "aci0147-billing-posting-v1",
      },
      paymentEntry: {
        id: "ACC-PAY-2026-00005",
        status: "Submitted",
        docstatus: 1,
        mappingVersion: "aci0147-billing-posting-v1",
      },
      stockEntry: {
        id: "MAT-STE-2026-00006",
        purpose: "Material Issue",
        docstatus: 1,
        mappingVersion: "aci0127-stock-posting-v1",
      },
    },
  };

  // Probe 2: Contradictory invoice watermarks (e.g. 999 -> 0)
  const contradictoryInvoice = generateVerificationReport({
    ...validTemplate,
    baselineWatermarks: {
      ...validTemplate.baselineWatermarks,
      salesInvoices: 999,
    },
    finalWatermarks: { ...validTemplate.finalWatermarks, salesInvoices: 0 },
  });
  invariant(
    contradictoryInvoice.ok === false,
    "Probe 2 failed: Contradictory invoice watermarks must fail closed",
  );
  invariant(
    contradictoryInvoice.mismatchReasons.some((r) =>
      r.includes("Sales invoice delta mismatch"),
    ),
    "Probe 2 failed: Must specify sales invoice delta mismatch",
  );

  // Probe 3: Contradictory stock deduction (e.g. 0 -> 999)
  const contradictoryStock = generateVerificationReport({
    ...validTemplate,
    baselineWatermarks: { ...validTemplate.baselineWatermarks, binQty: 0 },
    finalWatermarks: { ...validTemplate.finalWatermarks, binQty: 999 },
  });
  invariant(
    contradictoryStock.ok === false,
    "Probe 3 failed: Contradictory stock watermarks must fail closed",
  );
  invariant(
    contradictoryStock.mismatchReasons.some((r) =>
      r.includes("Bin stock deduction delta mismatch"),
    ),
    "Probe 3 failed: Must specify bin stock deduction delta mismatch",
  );

  // Probe 4: Failed or unverified credential status
  const failedCred = generateVerificationReport({
    ...validTemplate,
    credentialsVerified: {
      ...validTemplate.credentialsVerified,
      erpStockUser: { status: "FAILED_CREDENTIAL" },
    },
  });
  invariant(
    failedCred.ok === false,
    "Probe 4 failed: Unverified credential must fail closed",
  );

  // Probe 5: Unpaid / non-zero outstanding invoice
  const unpaidInvoice = generateVerificationReport({
    ...validTemplate,
    documents: {
      ...validTemplate.documents,
      salesInvoice: {
        ...validTemplate.documents.salesInvoice,
        status: "Unpaid",
        outstanding: 100,
      },
    },
  });
  invariant(
    unpaidInvoice.ok === false,
    "Probe 5 failed: Unpaid invoice must fail closed",
  );

  // Probe 6 (VR-027802 negative probe): Negative stock (-5 -> -6)
  const negativeStockProbe = generateVerificationReport({
    ...validTemplate,
    baselineWatermarks: { ...validTemplate.baselineWatermarks, binQty: -5 },
    finalWatermarks: { ...validTemplate.finalWatermarks, binQty: -6 },
  });
  invariant(
    negativeStockProbe.ok === false,
    "Probe 6 failed: Negative stock must fail closed",
  );
  invariant(
    negativeStockProbe.mismatchReasons.some((r) =>
      r.includes("negative stock forbidden"),
    ),
    "Probe 6 failed: Must specify negative stock forbidden",
  );

  // Probe 7 (VR-027802 negative probe): Missing document IDs
  const missingDocIdProbe = generateVerificationReport({
    ...validTemplate,
    documents: {
      salesInvoice: { ...validTemplate.documents.salesInvoice, id: "" },
      paymentEntry: { ...validTemplate.documents.paymentEntry, id: "" },
      stockEntry: { ...validTemplate.documents.stockEntry, id: "" },
    },
  });
  invariant(
    missingDocIdProbe.ok === false,
    "Probe 7 failed: Missing document IDs must fail closed",
  );
  invariant(
    missingDocIdProbe.mismatchReasons.some((r) => r.includes("id is required")),
    "Probe 7 failed: Must specify document id is required",
  );

  // Probe 8 (VR-027802 negative probe): Explicitly FAILED idempotency input
  const failedIdempProbe = generateVerificationReport({
    ...validTemplate,
    idempotencyVerified: {
      ...validTemplate.idempotencyVerified,
      salesInvoiceReplay: { status: "FAILED" },
    },
  });
  invariant(
    failedIdempProbe.ok === false,
    "Probe 8 failed: Failed idempotency input must fail closed",
  );
  invariant(
    failedIdempProbe.mismatchReasons.some((r) =>
      r.includes("Idempotency salesInvoiceReplay is not PASS_VERIFIED"),
    ),
    "Probe 8 failed: Must reject non-pass idempotency status",
  );

  // Probe 9 (VR-027802 negative probe): Explicitly FAILED failureHandling input
  const failedFailureProbe = generateVerificationReport({
    ...validTemplate,
    failureHandlingVerified: {
      ...validTemplate.failureHandlingVerified,
      overDeductionBlocked: { status: "FAILED" },
    },
  });
  invariant(
    failedFailureProbe.ok === false,
    "Probe 9 failed: Failed failure handling input must fail closed",
  );
  invariant(
    failedFailureProbe.mismatchReasons.some((r) =>
      r.includes("Failure handling overDeductionBlocked is not PASS_VERIFIED"),
    ),
    "Probe 9 failed: Must reject non-pass failure handling status",
  );

  // Probe 10 (VR-027802 negative probe): auditTrailAligned === false
  const auditMisalignedProbe = generateVerificationReport({
    ...validTemplate,
    auditTrailAligned: false,
  });
  invariant(
    auditMisalignedProbe.ok === false,
    "Probe 10 failed: auditTrailAligned=false must fail closed",
  );
  invariant(
    auditMisalignedProbe.mismatchReasons.some((r) =>
      r.includes("Audit trail alignment is not confirmed"),
    ),
    "Probe 10 failed: Must specify audit trail alignment not confirmed",
  );

  // Probe 11: Missing caller-bound correlationId or timestamp
  const missingContextProbe = generateVerificationReport({
    ...validTemplate,
    correlationId: "",
  });
  invariant(
    missingContextProbe.ok === false,
    "Probe 11 failed: Missing correlationId must fail closed",
  );

  // Probe 12 (VR-027803 negative probe): string "false" for verifiedRealHostReceipt
  const stringFalseProbe = generateVerificationReport({
    ...validTemplate,
    verifiedRealHostReceipt: "false",
  });
  invariant(
    stringFalseProbe.ok === false,
    "Probe 12 failed: string 'false' for verifiedRealHostReceipt must fail closed",
  );
  invariant(
    stringFalseProbe.gateStatus === "UNVERIFIED_FORGED_RECEIPT_CLAIM",
    "Probe 12 failed: string 'false' must yield UNVERIFIED_FORGED_RECEIPT_CLAIM",
  );
  invariant(
    stringFalseProbe.mismatchReasons.some((r) =>
      r.includes("verifiedRealHostReceipt must be a boolean"),
    ),
    "Probe 12 failed: Must specify verifiedRealHostReceipt must be boolean",
  );

  // Probe 13 (VR-027803/VR-027804 negative probe): verifiedRealHostReceipt=true
  const forgedPassProbe = generateVerificationReport({
    ...validTemplate,
    verifiedRealHostReceipt: true,
  });
  invariant(
    forgedPassProbe.ok === false,
    "Probe 13 failed: verifiedRealHostReceipt=true must fail closed",
  );
  invariant(
    forgedPassProbe.gateStatus === "UNVERIFIED_FORGED_RECEIPT_CLAIM",
    "Probe 13 failed: verifiedRealHostReceipt=true must yield UNVERIFIED_FORGED_RECEIPT_CLAIM",
  );
  invariant(
    forgedPassProbe.mismatchReasons.some((r) =>
      r.includes("Self-reported verifiedRealHostReceipt=true is rejected"),
    ),
    "Probe 13 failed: Must specify self-reported pass is rejected",
  );

  // Probe 14 (VR-027804 negative probe): All-zero hash + fake doc IDs + missing ERP host
  const allZeroMissingHostProbe = generateVerificationReport({
    ...validTemplate,
    realHostReceipts: {
      medplum: {
        encounterId: "FAKE",
        medicationRequestId: "FAKE",
        rawResourceSha256: "0".repeat(64),
        host: SECTION_13_1_03_CONTRACT.topology.clinicalHost,
      },
      integration: {
        intentId: "FAKE",
        mappingAuditSha256: "0".repeat(64),
        correlationId: validTemplate.correlationId,
      },
      erpnext: {
        invoiceName: validTemplate.documents.salesInvoice.id,
        paymentName: validTemplate.documents.paymentEntry.id,
        stockEntryName: validTemplate.documents.stockEntry.id,
        rawResponseSha256: "0".repeat(64),
        // host is omitted!
      },
    },
  });
  invariant(
    allZeroMissingHostProbe.ok === false,
    "Probe 14 failed: All-zero hash and missing ERP host must fail closed",
  );
  invariant(
    allZeroMissingHostProbe.gateStatus !== "VERIFIED_PASS",
    "Probe 14 failed: All-zero hash probe must never yield VERIFIED_PASS",
  );
  invariant(
    allZeroMissingHostProbe.mismatchReasons.some((r) =>
      r.includes("realHostReceipts.erpnext.host mismatch"),
    ),
    "Probe 14 failed: Must reject missing ERP host",
  );
  invariant(
    allZeroMissingHostProbe.mismatchReasons.some((r) =>
      r.includes("dummy 64-char hex SHA-256"),
    ),
    "Probe 14 failed: Must reject all-zero dummy SHA-256",
  );

  // Probe 15 (VR-027804 probe): Filled correct operationsHost with well-formed receipts
  const correctOperationsHostProbe = generateVerificationReport({
    ...validTemplate,
    realHostReceipts: {
      medplum: {
        encounterId: "enc-sim-001",
        medicationRequestId: "med-sim-001",
        rawResourceSha256:
          "c1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f80",
        host: SECTION_13_1_03_CONTRACT.topology.clinicalHost,
      },
      integration: {
        intentId: "intent-sim-001",
        mappingAuditSha256:
          "d1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f80",
        correlationId: validTemplate.correlationId,
      },
      erpnext: {
        invoiceName: validTemplate.documents.salesInvoice.id,
        paymentName: validTemplate.documents.paymentEntry.id,
        stockEntryName: validTemplate.documents.stockEntry.id,
        rawResponseSha256:
          "e1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f80",
        host: SECTION_13_1_03_CONTRACT.topology.operationsHost,
      },
    },
  });
  invariant(
    correctOperationsHostProbe.ok === true,
    "Probe 15 failed: Correct operationsHost must not be rejected by topology mismatch",
  );
  invariant(
    correctOperationsHostProbe.gateStatus === "SYNTHETIC_RECONCILIATION_PASS",
    "Probe 15 failed: Even with correct host, self-reported receipts must yield SYNTHETIC_RECONCILIATION_PASS",
  );
  invariant(
    correctOperationsHostProbe.gateStatus !== "VERIFIED_PASS",
    "Probe 15 failed: Must never yield VERIFIED_PASS from self-reported receipts",
  );
  invariant(
    correctOperationsHostProbe.classification === "SYNTHETIC_TEST_ONLY",
    "Probe 15 failed: Must classify as SYNTHETIC_TEST_ONLY",
  );
  invariant(
    correctOperationsHostProbe.goLiveStatus === "GO_LIVE_WITHHELD",
    "Probe 15 failed: Must maintain GO_LIVE_WITHHELD",
  );

  // Probe 16: Positive synthetic reconciliation test yields SYNTHETIC_RECONCILIATION_PASS
  const validReport = generateVerificationReport(validTemplate);
  invariant(
    validReport.ok === true,
    "Probe 16 failed: Complete valid synthetic evidence must yield ok === true",
  );
  invariant(
    validReport.gateStatus === "SYNTHETIC_RECONCILIATION_PASS",
    "Probe 16 failed: Synthetic evidence without real host receipts must yield SYNTHETIC_RECONCILIATION_PASS",
  );
  invariant(
    validReport.classification === "SYNTHETIC_TEST_ONLY",
    "Probe 16 failed: Synthetic evidence must classify as SYNTHETIC_TEST_ONLY",
  );
  invariant(
    validReport.goLiveStatus === "GO_LIVE_WITHHELD",
    "Probe 16 failed: Synthetic evidence must maintain GO_LIVE_WITHHELD",
  );
  invariant(
    validReport.reconciliationEvidence.reconciliationDeltas
      .salesInvoiceDelta === 1,
    "Probe 16 failed: Invoice delta must be 1",
  );

  // Probe 17: Non-existent directory must fail closed
  const missingDirProbe = verifyRawReceiptsDirectory(
    "non-existent-receipts-dir-xyz",
  );
  invariant(
    missingDirProbe.ok === false,
    "Probe 17 failed: Non-existent receipts directory must fail closed",
  );
  invariant(
    missingDirProbe.gateStatus === "FAIL_RAW_RECEIPTS_DIR_NOT_FOUND",
    "Probe 17 failed: Gate status must be FAIL_RAW_RECEIPTS_DIR_NOT_FOUND",
  );

  // Probe 18: Missing manifest in directory must fail closed
  const missingManifestProbe = verifyRawReceiptsDirectory(WORKSPACE_ROOT);
  invariant(
    missingManifestProbe.ok === false,
    "Probe 18 failed: Directory missing manifest must fail closed",
  );
  invariant(
    missingManifestProbe.gateStatus === "FAIL_RAW_RECEIPTS_MANIFEST_MISSING",
    "Probe 18 failed: Gate status must be FAIL_RAW_RECEIPTS_MANIFEST_MISSING",
  );

  // Probe 19: Preserve the frozen, invalid source receipts rather than editing history.
  const frozenRawReport = verifyRawReceiptsDirectory(
    HISTORICAL_FROZEN_RAW_RECEIPTS_DIR,
  );
  invariant(
    frozenRawReport.ok === false &&
      frozenRawReport.gateStatus === "FAIL_RAW_RECEIPTS_INVALID" &&
      frozenRawReport.mismatchReasons.some((reason) =>
        reason.includes("dosage"),
      ) &&
      frozenRawReport.mismatchReasons.some((reason) =>
        reason.includes("unpaidBalance"),
      ),
    "Probe 19 failed: Frozen receipts with ambiguous dose and missing balance must fail closed",
  );

  const archivedReplayReport = verifyRawReceiptsDirectory(
    HISTORICAL_503_REPLAYS_DIR,
  );
  invariant(
    archivedReplayReport.ok === false &&
      archivedReplayReport.mismatchReasons.some(
        (reason) =>
          reason.includes("NOTE_CONFIRM_REPLAY") && reason.includes("HTTP 200"),
      ) &&
      archivedReplayReport.mismatchReasons.some(
        (reason) =>
          reason.includes("PRESCRIPTION_SIGN_REPLAY") &&
          reason.includes("HTTP 200"),
      ),
    "Archived 503 clinical replays must fail closed rather than become accepted evidence",
  );

  const liveReplayReport = verifyRawReceiptsDirectory(DEFAULT_RAW_RECEIPTS_DIR);
  invariant(
    liveReplayReport.ok === true &&
      liveReplayReport.gateStatus === "SYNTHETIC_RAW_RECEIPTS_CONSISTENT" &&
      liveReplayReport.sourceVerification === "UNVERIFIED" &&
      liveReplayReport.goLiveStatus === "GO_LIVE_WITHHELD",
    "Live synthetic receipts must pass local consistency checks",
  );

  // Probe 20: Only a repaired synthetic fixture may pass local consistency checks.
  const testDir = mkdtempSync(
    path.join(tmpdir(), "aci0278-receipts-selftest-"),
  );
  try {
    const allReceiptFiles = readdirSync(DEFAULT_RAW_RECEIPTS_DIR).filter((f) =>
      f.endsWith(".json"),
    );
    for (const filename of allReceiptFiles) {
      copyFileSync(
        path.join(DEFAULT_RAW_RECEIPTS_DIR, filename),
        path.join(testDir, filename),
      );
    }
    const testManifestPath = path.join(testDir, "manifest.json");
    const testManifest = JSON.parse(readFileSync(testManifestPath, "utf8"));
    const rewrite = (filename, mutate) => {
      const filePath = path.join(testDir, filename);
      const data = JSON.parse(readFileSync(filePath, "utf8"));
      mutate(data);
      const bytes = `${JSON.stringify(data, null, 2)}\n`;
      writeFileSync(filePath, bytes);
      const newHash = computeSha256(bytes);
      if (testManifest.files && filename in testManifest.files) {
        testManifest.files[filename] = newHash;
      }
      if (
        testManifest.additionalEvidenceHashes &&
        filename in testManifest.additionalEvidenceHashes
      ) {
        testManifest.additionalEvidenceHashes[filename] = newHash;
      }
      writeFileSync(
        testManifestPath,
        `${JSON.stringify(testManifest, null, 2)}\n`,
      );
    };
    rewrite("02-medplum-medication-request.json", (rx) => {
      rx.dosageInstruction[0].text = "500mg 口服 每日一次 共 1 天";
      rx.dosageInstruction[0].doseAndRate = [
        { doseQuantity: { value: 500, unit: "mg" } },
      ];
    });
    rewrite("07-watermark-reconciliation.json", (receipt) => {
      receipt.watermarks.baseline.unpaidBalance = 0;
      receipt.watermarks.final.unpaidBalance = 0;
    });
    // The archived live replays failed with 503. Repair only the isolated
    // self-test fixture so a valid future receipt shape has a positive control.
    const fixturePg = JSON.parse(
      readFileSync(
        path.join(testDir, "integration-postgres-records.json"),
        "utf8",
      ),
    );
    const fixtureRx = JSON.parse(
      readFileSync(
        path.join(testDir, "02-medplum-medication-request.json"),
        "utf8",
      ),
    );
    const fixtureInvoice = JSON.parse(
      readFileSync(path.join(testDir, "04-erpnext-sales-invoice.json"), "utf8"),
    );
    const fixtureWatermarks = JSON.parse(
      readFileSync(
        path.join(testDir, "07-watermark-reconciliation.json"),
        "utf8",
      ),
    );
    rewrite("10-idempotency-replay-summary.json", (summary) => {
      const note = summary.replays.find(
        (replay) => replay.operation === "NOTE_CONFIRM_REPLAY",
      );
      note.httpStatus = 200;
      note.response = {
        httpStatus: 200,
        body: {
          data: {
            replayed: true,
            note: { id: fixturePg.encounter_note_draft[0].id },
            revision: { id: fixturePg.encounter_note_revision[0].id },
          },
        },
      };
      note.result = "IDEMPOTENT_SUCCESS";
      const prescription = summary.replays.find(
        (replay) => replay.operation === "PRESCRIPTION_SIGN_REPLAY",
      );
      prescription.httpStatus = 200;
      prescription.response = {
        httpStatus: 200,
        body: {
          data: {
            replayed: true,
            prescription: {
              id: fixturePg.prescription_draft[0].id,
              status: "SIGNED",
              medicationRequestIds: [fixtureRx.id],
            },
          },
        },
      };
      prescription.result = "IDEMPOTENT_SUCCESS";
      const readback = {
        salesInvoices: fixtureWatermarks.watermarks.final.salesInvoices,
        payments: fixtureWatermarks.watermarks.final.payments,
        stockEntries: fixtureWatermarks.watermarks.final.stockEntries,
        binQty: fixtureWatermarks.watermarks.final.binQty,
        batchQty: fixtureWatermarks.watermarks.final.batchQty,
        noteRevisions: fixturePg.encounter_note_revision.length,
        signedPrescriptions: fixturePg.prescription_draft.filter(
          (draft) => draft.status === "SIGNED",
        ).length,
        stockPostings: fixturePg.stock_posting.length,
      };
      for (const replay of summary.replays) {
        replay.originalRequest = structuredClone(replay.request);
        replay.request.startedAt = "2026-09-25T01:00:00.000Z";
        replay.response.completedAt = "2026-09-25T01:00:02.000Z";
        const sourceEvidence = (phase, observedAt) => ({
          medplum: {
            receiptId: `${replay.operation}-medplum-${phase}`,
            observedAt,
          },
          integration: {
            receiptId: `${replay.operation}-integration-${phase}`,
            observedAt,
          },
          erpnext: {
            receiptId: `${replay.operation}-erpnext-${phase}`,
            observedAt,
          },
        });
        replay.readback = {
          before: {
            ...readback,
            sourceEvidence: sourceEvidence(
              "before",
              "2026-09-25T00:59:59.000Z",
            ),
          },
          after: {
            ...readback,
            sourceEvidence: sourceEvidence("after", "2026-09-25T01:00:03.000Z"),
          },
        };
      }
    });
    rewrite("integration-postgres-records.json", (records) => {
      const succeeded = new Set(
        records.clinical_record_audit_event
          .filter((event) => String(event.event_type).endsWith(":SUCCEEDED"))
          .map((event) => event.operation_id),
      );
      records.clinical_record_audit_event =
        records.clinical_record_audit_event.filter(
          (event) =>
            !String(event.event_type).endsWith(":FAILED") ||
            !succeeded.has(event.operation_id),
        );
    });
    const positiveRawReport = verifyRawReceiptsDirectory(testDir);
    invariant(
      positiveRawReport.ok === true &&
        positiveRawReport.gateStatus === "SYNTHETIC_RAW_RECEIPTS_CONSISTENT" &&
        positiveRawReport.sourceVerification === "UNVERIFIED" &&
        positiveRawReport.goLiveStatus === "GO_LIVE_WITHHELD",
      `Probe 20 failed: Repaired synthetic fixture must be locally consistent only: ${positiveRawReport.mismatchReasons?.join("; ")}`,
    );

    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[0].httpStatus = 503;
      summary.replays[0].response.httpStatus = 503;
    });
    invariant(
      verifyRawReceiptsDirectory(testDir).mismatchReasons.some(
        (reason) =>
          reason.includes("NOTE_CONFIRM_REPLAY") && reason.includes("HTTP 200"),
      ),
      "Rehashed 503 replay response must fail closed",
    );
    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[0].httpStatus = 200;
      summary.replays[0].response.httpStatus = 200;
    });

    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[0].request.headers["idempotency-key"] = "other-key";
    });
    invariant(
      verifyRawReceiptsDirectory(testDir).mismatchReasons.some((reason) =>
        reason.includes("Idempotency replay key mismatch"),
      ),
      "Rehashed request-header replay key must fail closed",
    );
    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[0].request.headers["idempotency-key"] =
        summary.replays[0].idempotencyKey;
    });

    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[2].returnedDocumentId = "WRONG-INVOICE";
    });
    invariant(
      verifyRawReceiptsDirectory(testDir).mismatchReasons.some((reason) =>
        reason.includes("Charge replay must return original invoice"),
      ),
      "Rehashed wrong replay document must fail closed",
    );
    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[2].returnedDocumentId = fixtureInvoice.name;
    });

    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[1].operation = "NOTE_CONFIRM_REPLAY";
    });
    invariant(
      verifyRawReceiptsDirectory(testDir).mismatchReasons.some((reason) =>
        reason.includes("duplicate operation"),
      ),
      "Rehashed duplicate replay operation must fail closed",
    );
    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[1].operation = "PRESCRIPTION_SIGN_REPLAY";
    });

    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[0].response.body.error = { code: "AUTH_DENIED" };
    });
    invariant(
      verifyRawReceiptsDirectory(testDir).mismatchReasons.some(
        (reason) =>
          reason.includes("NOTE_CONFIRM_REPLAY") && reason.includes("HTTP 200"),
      ),
      "Rehashed error body under HTTP 200 must fail closed",
    );
    rewrite("10-idempotency-replay-summary.json", (summary) => {
      delete summary.replays[0].response.body.error;
    });

    rewrite("10-idempotency-replay-summary.json", (summary) => {
      delete summary.replays[0].readback;
    });
    invariant(
      verifyRawReceiptsDirectory(testDir).mismatchReasons.some((reason) =>
        reason.includes("requires equal pre/post source readback"),
      ),
      "Rehashed missing per-operation readback must fail closed",
    );
    rewrite("10-idempotency-replay-summary.json", (summary) => {
      const original = summary.replays[1].readback;
      summary.replays[0].readback = original;
    });

    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[3].request.body.amountMinor = 9999;
    });
    invariant(
      verifyRawReceiptsDirectory(testDir).mismatchReasons.some((reason) =>
        reason.includes("Payment replay amount or method differs"),
      ),
      "Rehashed changed payment amount must fail closed",
    );
    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[3].request.body.amountMinor = 100;
      delete summary.replays[4].readback.before.sourceEvidence;
      delete summary.replays[4].readback.after.sourceEvidence;
    });
    invariant(
      verifyRawReceiptsDirectory(testDir).mismatchReasons.some((reason) =>
        reason.includes(
          "independently timed per-source pre/post readback receipts",
        ),
      ),
      "Rehashed final-watermark copies without source receipt evidence must fail closed",
    );
    rewrite("10-idempotency-replay-summary.json", (summary) => {
      const evidence = summary.replays[3].readback;
      summary.replays[4].readback.before.sourceEvidence = structuredClone(
        evidence.before.sourceEvidence,
      );
      summary.replays[4].readback.after.sourceEvidence = structuredClone(
        evidence.after.sourceEvidence,
      );
    });

    rewrite("integration-postgres-records.json", (records) => {
      const success = records.clinical_record_audit_event.find(
        (event) => event.event_type === "PRESCRIPTION_SIGN:SUCCEEDED",
      );
      records.clinical_record_audit_event.push({
        ...success,
        id: "contradictory-sign-failure",
        event_type: "PRESCRIPTION_SIGN:FAILED",
        failure_code: "PRESCRIPTION_AUDIT_FAILED",
        resource_id: null,
      });
    });
    invariant(
      verifyRawReceiptsDirectory(testDir).mismatchReasons.some((reason) =>
        reason.includes("cannot be both SUCCEEDED and FAILED"),
      ),
      "Rehashed contradictory prescription audit terminal must fail closed",
    );
    rewrite("integration-postgres-records.json", (records) => {
      records.clinical_record_audit_event =
        records.clinical_record_audit_event.filter(
          (event) => event.id !== "contradictory-sign-failure",
        );
    });

    // Probes 21–24 recompute manifest hashes to test semantics, not file tampering.
    rewrite("07-watermark-reconciliation.json", (receipt) => {
      receipt.watermarks.baseline.binQty = 0;
      receipt.watermarks.final.binQty = -1;
      receipt.watermarks.baseline.batchQty = 0;
      receipt.watermarks.final.batchQty = -1;
    });
    const negativeStock = verifyRawReceiptsDirectory(testDir);
    invariant(
      negativeStock.ok === false &&
        negativeStock.mismatchReasons.some((reason) =>
          reason.includes("final.binQty"),
        ) &&
        negativeStock.mismatchReasons.some((reason) =>
          reason.includes("final.batchQty"),
        ),
      "Probe 21 failed: Rehashed negative stock must fail closed",
    );
    rewrite("07-watermark-reconciliation.json", (receipt) => {
      receipt.watermarks.baseline.binQty = 60;
      receipt.watermarks.final.binQty = 59;
      receipt.watermarks.baseline.batchQty = 60;
      receipt.watermarks.final.batchQty = 59;
      receipt.watermarks.deltas.binStockDeductionDelta = 99;
    });
    const contradictoryDelta = verifyRawReceiptsDirectory(testDir);
    invariant(
      contradictoryDelta.ok === false &&
        contradictoryDelta.mismatchReasons.some((reason) =>
          reason.includes("binStockDeductionDelta"),
        ),
      "Probe 22 failed: Rehashed contradictory delta must fail closed",
    );
    rewrite("07-watermark-reconciliation.json", (receipt) => {
      receipt.watermarks.deltas.binStockDeductionDelta = 1;
    });
    rewrite("02-medplum-medication-request.json", (rx) => {
      rx.dosageInstruction[0].text = "500000片 口服 每日一次";
    });
    const anomalousDose = verifyRawReceiptsDirectory(testDir);
    invariant(
      anomalousDose.ok === false &&
        anomalousDose.mismatchReasons.some((reason) =>
          reason.includes("dosage"),
        ),
      "Probe 23 failed: Rehashed contradictory prescription dose must fail closed",
    );
    rewrite("02-medplum-medication-request.json", (rx) => {
      rx.dosageInstruction[0].text = "500000片 口服 每日一次";
      rx.dosageInstruction[0].doseAndRate = [
        { doseQuantity: { value: 500000, unit: "片" } },
      ];
    });
    const packageCountDose = verifyRawReceiptsDirectory(testDir);
    invariant(
      packageCountDose.ok === false &&
        packageCountDose.mismatchReasons.some((reason) =>
          reason.includes("dosage"),
        ),
      "Probe 24 failed: Self-consistent package-count dose must fail closed",
    );

    // Probe 25 (F1 negative probe): Byte tampering on medplum-document-reference.json fails closed
    const docRefPath = path.join(testDir, "medplum-document-reference.json");
    const docRefOriginalBytes = readFileSync(docRefPath);
    writeFileSync(
      docRefPath,
      Buffer.concat([docRefOriginalBytes, Buffer.from("\n")]),
    );
    const docRefTamperReport = verifyRawReceiptsDirectory(testDir);
    invariant(
      docRefTamperReport.ok === false &&
        docRefTamperReport.mismatchReasons.some((reason) =>
          reason.includes("medplum-document-reference.json"),
        ),
      "Probe 25 failed: Byte tampering on medplum-document-reference.json must fail closed",
    );
    writeFileSync(docRefPath, docRefOriginalBytes);

    // Probe 26 (F1 negative probe): Byte tampering on integration-postgres-records.json fails closed
    const intPgPath = path.join(testDir, "integration-postgres-records.json");
    const intPgOriginalBytes = readFileSync(intPgPath);
    writeFileSync(
      intPgPath,
      Buffer.concat([intPgOriginalBytes, Buffer.from("\n")]),
    );
    const intPgTamperReport = verifyRawReceiptsDirectory(testDir);
    invariant(
      intPgTamperReport.ok === false &&
        intPgTamperReport.mismatchReasons.some((reason) =>
          reason.includes("integration-postgres-records.json"),
        ),
      "Probe 26 failed: Byte tampering on integration-postgres-records.json must fail closed",
    );
    writeFileSync(intPgPath, intPgOriginalBytes);

    // Probe 27 (F1 semantic negative probe): Rehashed DocumentReference encounter link mismatch fails closed
    rewrite("medplum-document-reference.json", (doc) => {
      doc.context.encounter[0].reference = "Encounter/tampered-encounter-id";
    });
    const docRefSemanticTamper = verifyRawReceiptsDirectory(testDir);
    invariant(
      docRefSemanticTamper.ok === false &&
        docRefSemanticTamper.mismatchReasons.some((reason) =>
          reason.includes("DocumentReference encounter reference mismatch"),
        ),
      "Probe 27 failed: Rehashed semantic tampering on DocumentReference encounter link must fail closed",
    );
    const docRefOriginalJson = JSON.parse(docRefOriginalBytes.toString("utf8"));
    rewrite("medplum-document-reference.json", (doc) => {
      Object.assign(doc, docRefOriginalJson);
    });

    // Probe 28 (F1 semantic negative probe): Rehashed Integration stock posting ERP document ID mismatch fails closed
    rewrite("integration-postgres-records.json", (records) => {
      records.stock_posting[0].record_json.erpDocumentId =
        "MAT-STE-TAMPERED-00999";
    });
    const intPgSemanticTamper = verifyRawReceiptsDirectory(testDir);
    invariant(
      intPgSemanticTamper.ok === false &&
        intPgSemanticTamper.mismatchReasons.some((reason) =>
          reason.includes("Integration stock posting ERP document ID mismatch"),
        ),
      "Probe 28 failed: Rehashed semantic tampering on Integration stock posting ERP document ID must fail closed",
    );
    const intPgOriginalJson = JSON.parse(intPgOriginalBytes.toString("utf8"));
    rewrite("integration-postgres-records.json", (records) => {
      Object.assign(records, intPgOriginalJson);
    });

    // Probe 29 (F2 negative probe): Rehashed failure probe status tampered from 409 to 200 fails closed
    rewrite("08-failure-probe-over-deduction-blocked.json", (probe) => {
      probe.response.httpStatus = 200;
    });
    const probe08Tamper = verifyRawReceiptsDirectory(testDir);
    invariant(
      probe08Tamper.ok === false &&
        probe08Tamper.mismatchReasons.some((reason) =>
          reason.includes(
            "Over-deduction failure probe must have httpStatus 409",
          ),
        ),
      "Probe 29 failed: Rehashed semantic tampering on failure probe 08 status must fail closed",
    );
    rewrite("08-failure-probe-over-deduction-blocked.json", (probe) => {
      probe.response.httpStatus = 409;
    });

    // Probe 30 (F2 negative probe): Rehashed failure probe 08 error code tampered to AUTH_DENIED fails closed
    rewrite("08-failure-probe-over-deduction-blocked.json", (probe) => {
      probe.response.body.error.code = "AUTH_DENIED";
    });
    const probe08CodeTamper = verifyRawReceiptsDirectory(testDir);
    invariant(
      probe08CodeTamper.ok === false &&
        probe08CodeTamper.mismatchReasons.some((reason) =>
          reason.includes(
            "Over-deduction failure probe error code mismatch: expected 'QUANTITY_EXCEEDS_REMAINING'",
          ),
        ),
      "Probe 30 failed: Rehashed semantic tampering on failure probe 08 error code must fail closed",
    );
    rewrite("08-failure-probe-over-deduction-blocked.json", (probe) => {
      probe.response.body.error.code = "QUANTITY_EXCEEDS_REMAINING";
    });

    // Probe 31 (F2 negative probe): Rehashed failure probe 09 error code tampered to AUTH_DENIED fails closed
    rewrite("09-failure-probe-forged-batch-blocked.json", (probe) => {
      probe.response.body.error.code = "AUTH_DENIED";
    });
    const probe09CodeTamper = verifyRawReceiptsDirectory(testDir);
    invariant(
      probe09CodeTamper.ok === false &&
        probe09CodeTamper.mismatchReasons.some((reason) =>
          reason.includes(
            "Forged-batch failure probe error code mismatch: expected 'BATCH_MISMATCH'",
          ),
        ),
      "Probe 31 failed: Rehashed semantic tampering on failure probe 09 error code must fail closed",
    );
    rewrite("09-failure-probe-forged-batch-blocked.json", (probe) => {
      probe.response.body.error.code = "BATCH_MISMATCH";
    });

    // Probe 32 (F2 negative probe): Rehashed summary 10 replay idempotencyKey tampered to UNRELATED-KEY fails closed
    let originalReplayKey = "";
    rewrite("10-idempotency-replay-summary.json", (summary) => {
      originalReplayKey = summary.replays[0].idempotencyKey;
      summary.replays[0].idempotencyKey = "UNRELATED-KEY-12345";
    });
    const replayKeyTamper = verifyRawReceiptsDirectory(testDir);
    invariant(
      replayKeyTamper.ok === false &&
        replayKeyTamper.mismatchReasons.some((reason) =>
          reason.includes("Idempotency replay key mismatch: expected"),
        ),
      "Probe 32 failed: Rehashed semantic tampering on idempotency replay key must fail closed",
    );
    rewrite("10-idempotency-replay-summary.json", (summary) => {
      summary.replays[0].idempotencyKey = originalReplayKey;
    });
  } finally {
    const resolved = path.resolve(testDir);
    invariant(
      path.dirname(resolved) === path.resolve(tmpdir()) &&
        path.basename(resolved).startsWith("aci0278-receipts-selftest-"),
      "Unsafe self-test cleanup path",
    );
    rmSync(resolved, { recursive: true, force: true });
  }

  return {
    ok: true,
    selfTest: "PASS",
    negativeProbesPassed: 39,
    positiveProbesPassed: 3,
    classification: "SYNTHETIC_TEST_ONLY",
  };
}

const isDirect =
  path.normalize(process.argv[1] ?? "") ===
    path.normalize(fileURLToPath(import.meta.url)) ||
  process.argv[1]?.endsWith("verify-dual-host-integration-reconciliation.mjs");

if (isDirect) {
  if (process.argv.includes("--self-test")) {
    const result = selfTest();
    console.log("ACI-0278 dual-host integration self-test: PASS");
    console.log(JSON.stringify(result));
    process.exit(0);
  } else if (process.argv.includes("--verify-raw-receipts")) {
    const flagIdx = process.argv.indexOf("--verify-raw-receipts");
    const customDir =
      process.argv[flagIdx + 1] && !process.argv[flagIdx + 1].startsWith("--")
        ? path.resolve(process.argv[flagIdx + 1])
        : DEFAULT_RAW_RECEIPTS_DIR;
    const report = verifyRawReceiptsDirectory(customDir);
    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  } else {
    const report = generateVerificationReport();
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) {
      process.exit(1);
    }
  }
}
