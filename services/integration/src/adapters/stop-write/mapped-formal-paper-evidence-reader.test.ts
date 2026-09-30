import { describe, expect, it } from "vitest";
import type { ClinicalGateway } from "../../ports/clinical-gateway.js";
import { erpNextBillingMappingVersion } from "../../ports/erpnext-billing-writer.js";
import { DefaultAuthoritativeReconciliationVerifier } from "./default-authoritative-reconciliation-verifier.js";
import {
  CLINIC_SCOPE_TAG_SYSTEM,
  ERP_STOCK_ENTRY_IDENTIFIER_SYSTEM,
  MappedFormalPaperEvidenceReader,
  type FormalPaperDocumentSource,
} from "./mapped-formal-paper-evidence-reader.js";
import { createMedplumErpFormalPaperEvidenceReader } from "./medplum-erp-formal-paper-evidence-reader.js";

const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const scopeTag = {
  system: CLINIC_SCOPE_TAG_SYSTEM,
  code: "tenant-a:clinic-a",
};

function soap(complaint: string, objective: string): string {
  return Buffer.from(
    `[主诉与现病史]\n${complaint}\n\n[客观检查]\n${objective}`,
    "utf8",
  ).toString("base64");
}

function encounter() {
  return {
    resourceType: "Encounter",
    id: "enc-1",
    status: "finished",
    subject: { reference: "Patient/pat-1" },
    participant: [{ individual: { reference: "Practitioner/dr-1" } }],
    meta: { versionId: "7", tag: [scopeTag] },
  };
}

function note(complaint = "发热头痛2天", objective = "BP 120/80 mmHg") {
  return {
    resourceType: "DocumentReference",
    status: "current",
    docStatus: "final",
    subject: { reference: "Patient/pat-1" },
    meta: { tag: [scopeTag] },
    content: [
      {
        attachment: {
          contentType: "text/plain",
          data: soap(complaint, objective),
        },
      },
    ],
  };
}

function memorySource(
  resources: Record<string, unknown>,
  searches: Record<string, unknown[]> = {},
): FormalPaperDocumentSource {
  return {
    readFhir: async (type, id) => resources[`${type}/${id}`],
    searchFhir: async (type) => searches[type] ?? [],
    readErp: async (doctype, name) => resources[`${doctype}/${name}`],
  };
}

describe("MappedFormalPaperEvidenceReader", () => {
  it("maps one finished encounter and its final consultation note", async () => {
    const reader = new MappedFormalPaperEvidenceReader(
      memorySource(
        { "Encounter/enc-1": encounter() },
        { DocumentReference: [note()] },
      ),
    );
    const fact = await reader.readPaperFact({
      scope,
      paperDocType: "PAPER-VISIT",
      electronicReferenceId: "fhir:Encounter/enc-1",
      patientIdentifier: "pat-1",
    });
    expect(fact?.officialReceiptId).toBe("fhir:Encounter/enc-1");
    expect(fact?.businessDetails).toMatchObject({
      chiefComplaint: "发热头痛2天",
      vitalSignsSummary: "BP 120/80 mmHg",
      physicianSignature: "Practitioner/dr-1",
    });
  });

  it("keeps the visit open when notes conflict or the practitioner is absent", async () => {
    const conflicting = new MappedFormalPaperEvidenceReader(
      memorySource(
        { "Encounter/enc-1": encounter() },
        { DocumentReference: [note(), note("另一主诉", "BP 90/60")] },
      ),
    );
    const unsigned = new MappedFormalPaperEvidenceReader(
      memorySource(
        {
          "Encounter/enc-1": { ...encounter(), participant: [] },
        },
        { DocumentReference: [note()] },
      ),
    );
    for (const reader of [conflicting, unsigned]) {
      await expect(
        reader.readPaperFact({
          scope,
          paperDocType: "PAPER-VISIT",
          electronicReferenceId: "enc-1",
          patientIdentifier: "pat-1",
        }),
      ).resolves.toBeUndefined();
    }
  });

  it("requires a structured integer prescription quantity", async () => {
    const request = {
      resourceType: "MedicationRequest",
      status: "active",
      intent: "order",
      subject: { reference: "Patient/pat-1" },
      requester: { reference: "Practitioner/dr-1" },
      medicationCodeableConcept: { coding: [{ code: "DRUG-AMOX" }] },
      dosageInstruction: [{ text: "0.5g tid po" }],
      meta: { versionId: "2", tag: [scopeTag] },
    };
    const missing = new MappedFormalPaperEvidenceReader(
      memorySource({ "MedicationRequest/rx-1": request }),
    );
    const fractional = new MappedFormalPaperEvidenceReader(
      memorySource({
        "MedicationRequest/rx-1": {
          ...request,
          dispenseRequest: { quantity: { value: 1.9 } },
        },
      }),
    );
    const exact = new MappedFormalPaperEvidenceReader(
      memorySource({
        "MedicationRequest/rx-1": {
          ...request,
          dispenseRequest: { quantity: { value: 2 } },
        },
      }),
    );
    const input = {
      scope,
      paperDocType: "PAPER-RX" as const,
      electronicReferenceId: "rx-1",
      patientIdentifier: "pat-1",
    };
    await expect(missing.readPaperFact(input)).resolves.toBeUndefined();
    await expect(fractional.readPaperFact(input)).resolves.toBeUndefined();
    const fact = await exact.readPaperFact(input);
    expect(fact?.officialReceiptId).toBe("fhir:MedicationRequest/rx-1");
    expect(fact?.businessDetails).toMatchObject({
      lines: [
        {
          drugCode: "DRUG-AMOX",
          quantity: 2,
          dosageInstruction: "0.5g tid po",
        },
      ],
    });
  });

  it("maps a submitted scoped sales invoice and rejects a fractional quantity", async () => {
    const invoice = {
      name: "ACC-SINV-1",
      docstatus: 1,
      currency: "CNY",
      modified: "2026-09-30 09:00:00.000000",
      custom_ai_clinic_tenant_id: scope.tenantId,
      custom_ai_clinic_clinic_id: scope.clinicId,
      custom_ai_clinic_mapping_version: erpNextBillingMappingVersion,
      grand_total: "12.50",
      outstanding_amount: "0.00",
      items: [{ item_code: "SVC-1", qty: 1, amount: "12.50" }],
    };
    const reader = new MappedFormalPaperEvidenceReader(
      memorySource({ "Sales Invoice/ACC-SINV-1": invoice }),
    );
    const fact = await reader.readPaperFact({
      scope,
      paperDocType: "PAPER-CHARGE",
      electronicReferenceId: "ACC-SINV-1",
      patientIdentifier: "pat-1",
    });
    expect(fact).toMatchObject({
      officialReceiptId: "erp:SalesInvoice/ACC-SINV-1",
      businessDetails: {
        totalAmountCents: 1250,
        settledAmountCents: 1250,
        items: [{ itemId: "SVC-1", quantity: 1, amountCents: 1250 }],
      },
    });
    const fractional = new MappedFormalPaperEvidenceReader(
      memorySource({
        "Sales Invoice/ACC-SINV-1": {
          ...invoice,
          items: [{ item_code: "SVC-1", qty: "1.5", amount: "12.50" }],
        },
      }),
    );
    await expect(
      fractional.readPaperFact({
        scope,
        paperDocType: "PAPER-CHARGE",
        electronicReferenceId: "ACC-SINV-1",
        patientIdentifier: "pat-1",
      }),
    ).resolves.toBeUndefined();
  });

  it("maps dispense lines from the linked submitted stock entry", async () => {
    const reader = new MappedFormalPaperEvidenceReader(
      memorySource({
        "MedicationDispense/disp-1": {
          id: "disp-1",
          status: "completed",
          subject: { reference: "Patient/pat-1" },
          whenHandedOver: "2026-09-30T09:30:00.000Z",
          identifier: [
            { system: ERP_STOCK_ENTRY_IDENTIFIER_SYSTEM, value: "STE-1" },
          ],
          meta: { versionId: "4", tag: [scopeTag] },
        },
        "Stock Entry/STE-1": {
          docstatus: 1,
          purpose: "Material Issue",
          custom_ai_clinic_tenant_id: scope.tenantId,
          custom_ai_clinic_clinic_id: scope.clinicId,
          custom_ai_clinic_mapping_version: "aci0127-stock-posting-v1",
          items: [{ item_code: "DRUG-AMOX", batch_no: "B-1", qty: 2 }],
        },
      }),
    );
    const fact = await reader.readPaperFact({
      scope,
      paperDocType: "PAPER-DISPENSE",
      electronicReferenceId: "disp-1",
      patientIdentifier: "pat-1",
    });
    expect(fact?.officialReceiptId).toBe("erp:StockEntry/STE-1");
    expect(fact?.businessDetails).toMatchObject({
      dispensedAt: "2026-09-30T09:30:00.000Z",
      lines: [{ drugCode: "DRUG-AMOX", batchNumber: "B-1", quantity: 2 }],
    });
  });

  it("does not invent a daily-close voucher or a disposition receipt", async () => {
    const reader = new MappedFormalPaperEvidenceReader(memorySource({}));
    await expect(
      reader.readPaperFact({
        scope,
        paperDocType: "PAPER-RECONCILE",
        electronicReferenceId: "2026-09-30",
        patientIdentifier: "pat-1",
      }),
    ).resolves.toBeUndefined();
    expect(reader.readResolutionFact).toBeUndefined();
  });

  it("lets the verifier match only the formal visit text and fail closed on transport errors", async () => {
    const gateway = {
      getEncounter: async () => ({
        id: "enc-1",
        patientId: "pat-1",
        status: "finished",
        startedAt: "2026-09-30T09:00:00.000Z",
      }),
    } as unknown as ClinicalGateway;
    const details = {
      chiefComplaint: "发热头痛2天",
      vitalSignsSummary: "BP 120/80 mmHg",
      physicianSignature: "DR-ZHANG",
    };
    const matched = new DefaultAuthoritativeReconciliationVerifier({
      clinicalGateway: gateway,
      formalEvidenceReader: new MappedFormalPaperEvidenceReader(
        memorySource(
          { "Encounter/enc-1": encounter() },
          { DocumentReference: [note()] },
        ),
      ),
    });
    await expect(
      matched.verify({
        scope,
        paperDocType: "PAPER-VISIT",
        electronicReferenceId: "enc-1",
        patientIdentifier: "pat-1",
        businessDetails: details,
      }),
    ).resolves.toMatchObject({
      matched: true,
      officialReceiptId: "fhir:Encounter/enc-1",
    });
    const wrongVitals = new DefaultAuthoritativeReconciliationVerifier({
      clinicalGateway: gateway,
      formalEvidenceReader: new MappedFormalPaperEvidenceReader(
        memorySource(
          { "Encounter/enc-1": encounter() },
          { DocumentReference: [note("发热头痛2天", "BP 200/120")] },
        ),
      ),
    });
    await expect(
      wrongVitals.verify({
        scope,
        paperDocType: "PAPER-VISIT",
        electronicReferenceId: "enc-1",
        patientIdentifier: "pat-1",
        businessDetails: details,
      }),
    ).resolves.toMatchObject({
      discrepancyNote: "FORMAL_SOURCE_FACT_MISMATCH",
    });
    const unavailable = new DefaultAuthoritativeReconciliationVerifier({
      clinicalGateway: gateway,
      formalEvidenceReader: new MappedFormalPaperEvidenceReader({
        readFhir: async () => {
          throw new Error("medplum unavailable");
        },
        searchFhir: async () => [],
      }),
    });
    await expect(
      unavailable.verify({
        scope,
        paperDocType: "PAPER-VISIT",
        electronicReferenceId: "enc-1",
        patientIdentifier: "pat-1",
        businessDetails: details,
      }),
    ).resolves.toMatchObject({
      discrepancyNote: "FORMAL_SOURCE_READBACK_UNKNOWN",
    });
  });
});

describe("createMedplumErpFormalPaperEvidenceReader", () => {
  it("stays unwired when neither formal client is configured", () => {
    expect(createMedplumErpFormalPaperEvidenceReader({})).toBeUndefined();
  });

  it("treats ERP 404 as absent and any other HTTP failure as unknown", async () => {
    const fetchImpl = (async (url: string) => {
      if (String(url).includes("MISSING")) {
        return new Response("", { status: 404 });
      }
      return new Response("upstream", { status: 503 });
    }) as typeof fetch;
    const reader = createMedplumErpFormalPaperEvidenceReader({
      erp: {
        baseUrl: "https://erp.example",
        siteHost: "erp.example",
        billingAuthorization: "token billing:secret",
        inventoryAuthorization: "token inventory:secret",
        fetchImpl,
      },
    });
    await expect(
      reader?.readPaperFact({
        scope,
        paperDocType: "PAPER-CHARGE",
        electronicReferenceId: "MISSING",
        patientIdentifier: "pat-1",
      }),
    ).resolves.toBeUndefined();
    await expect(
      reader?.readPaperFact({
        scope,
        paperDocType: "PAPER-CHARGE",
        electronicReferenceId: "ACC-SINV-1",
        patientIdentifier: "pat-1",
      }),
    ).rejects.toThrow("ERP_FORMAL_DOCUMENT_HTTP_503");
  });
});
