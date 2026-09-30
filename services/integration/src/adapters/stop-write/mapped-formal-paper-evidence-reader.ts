import type { PaperBusinessDetails } from "../../domain/stop-write-latch.js";
import { erpAmountToMinorUnits } from "../erpnext/erpnext-rest-billing-writer.js";
import { erpNextBillingMappingVersion } from "../../ports/erpnext-billing-writer.js";
import type {
  FormalPaperEvidenceReader,
  FormalPaperFact,
} from "../../ports/formal-paper-evidence-reader.js";
import type { StopWriteScope } from "../../ports/stop-write-latch-repository.js";

/** Same clinic-scope tag the Medplum gateway writes. */
export const CLINIC_SCOPE_TAG_SYSTEM =
  "https://ai-clinic.local/fhir/tag/clinic-scope";
export const ERP_STOCK_ENTRY_IDENTIFIER_SYSTEM =
  "https://ai-clinic.local/erp/stock-entry";
const STOCK_POSTING_MAPPING_VERSION = "aci0127-stock-posting-v1";

export interface FormalPaperDocumentSource {
  readFhir?(resourceType: string, id: string): Promise<unknown | undefined>;
  searchFhir?(
    resourceType: string,
    query: Record<string, string>,
  ): Promise<readonly unknown[]>;
  readErp?(doctype: string, name: string): Promise<unknown | undefined>;
}

/**
 * Reads formal FHIR and ERP documents and maps only fields those documents
 * already store. Missing structured fields, wrong scope, or a non-final
 * status return no fact. Daily close has no POS Closing Entry write contract
 * here, so PAPER-RECONCILE never becomes a fact. Disposition proof is not
 * synthesized from a note.
 */
export class MappedFormalPaperEvidenceReader implements FormalPaperEvidenceReader {
  constructor(private readonly source: FormalPaperDocumentSource) {}

  async readPaperFact(input: {
    scope: StopWriteScope;
    paperDocType: FormalPaperFact["paperDocType"];
    electronicReferenceId: string;
    patientIdentifier: string;
  }): Promise<FormalPaperFact | undefined> {
    switch (input.paperDocType) {
      case "PAPER-VISIT":
        return this.readVisit(input);
      case "PAPER-RX":
        return this.readPrescription(input);
      case "PAPER-CHARGE":
        return this.readCharge(input);
      case "PAPER-DISPENSE":
        return this.readDispense(input);
      case "PAPER-RECONCILE":
        return undefined;
      default:
        return undefined;
    }
  }

  private async readVisit(input: {
    scope: StopWriteScope;
    electronicReferenceId: string;
    patientIdentifier: string;
  }): Promise<FormalPaperFact | undefined> {
    const encounterId = bareId(input.electronicReferenceId, "fhir:Encounter/");
    if (!encounterId || !this.source.readFhir || !this.source.searchFhir) {
      return undefined;
    }
    const encounter = asRecord(
      await this.source.readFhir("Encounter", encounterId),
    );
    if (
      !encounter ||
      encounter.status !== "finished" ||
      !versionOf(encounter) ||
      !scoped(encounter, input.scope) ||
      referenceId(encounter.subject) !== input.patientIdentifier
    ) {
      return undefined;
    }
    const notes = await this.source.searchFhir("DocumentReference", {
      encounter: `Encounter/${encounterId}`,
      subject: `Patient/${input.patientIdentifier}`,
      _tag: `${CLINIC_SCOPE_TAG_SYSTEM}|${scopeCode(input.scope)}`,
      _count: "5",
    });
    if (notes.length >= 5) return undefined;
    const current = notes.filter((item) => {
      const note = asRecord(item);
      return (
        note?.status === "current" &&
        (note.docStatus === "final" || note.docStatus === "amended") &&
        scoped(note, input.scope) &&
        referenceId(nested(note.subject)) === input.patientIdentifier
      );
    });
    if (current.length !== 1) return undefined;
    const note = asRecord(current[0]);
    const text = note ? soapText(note) : undefined;
    const chiefComplaint = text ? section(text, "主诉与现病史") : undefined;
    const vitalSignsSummary = text ? section(text, "客观检查") : undefined;
    const practitioner = solePractitioner(encounter, note);
    if (!chiefComplaint || !vitalSignsSummary || !practitioner)
      return undefined;
    return fact(
      input,
      "PAPER-VISIT",
      versionOf(encounter)!,
      {
        chiefComplaint,
        vitalSignsSummary,
        physicianSignature: practitioner,
      },
      `fhir:Encounter/${encounterId}`,
    );
  }

  private async readPrescription(input: {
    scope: StopWriteScope;
    electronicReferenceId: string;
    patientIdentifier: string;
  }): Promise<FormalPaperFact | undefined> {
    const id = bareId(input.electronicReferenceId, "fhir:MedicationRequest/");
    if (!id || !this.source.readFhir) return undefined;
    const request = asRecord(
      await this.source.readFhir("MedicationRequest", id),
    );
    if (
      !request ||
      request.status !== "active" ||
      request.intent !== "order" ||
      !versionOf(request) ||
      !scoped(request, input.scope) ||
      referenceId(request.subject) !== input.patientIdentifier ||
      !referenceValue(request.requester)?.startsWith("Practitioner/")
    ) {
      return undefined;
    }
    const drugCode = codingCode(request.medicationCodeableConcept);
    const dosage = asRecord(first(request.dosageInstruction));
    const dosageInstruction =
      typeof dosage?.text === "string" ? dosage.text.trim() : "";
    const quantity = positiveInteger(
      nested(nested(request.dispenseRequest)?.quantity)?.value,
    );
    if (!drugCode || !dosageInstruction || quantity === undefined) {
      return undefined;
    }
    return fact(
      input,
      "PAPER-RX",
      versionOf(request)!,
      {
        lines: [{ drugCode, quantity, dosageInstruction }],
        physicianSignature: referenceValue(request.requester),
      },
      `fhir:MedicationRequest/${id}`,
    );
  }

  private async readCharge(input: {
    scope: StopWriteScope;
    electronicReferenceId: string;
    patientIdentifier: string;
  }): Promise<FormalPaperFact | undefined> {
    const name = bareId(input.electronicReferenceId, "erp:SalesInvoice/");
    if (!name || !this.source.readErp) return undefined;
    const invoice = asRecord(await this.source.readErp("Sales Invoice", name));
    if (
      !invoice ||
      !erpOwned(invoice, input.scope, erpNextBillingMappingVersion)
    ) {
      return undefined;
    }
    if (invoice.docstatus !== 1 || invoice.currency !== "CNY") return undefined;
    const rows = Array.isArray(invoice.items) ? invoice.items : [];
    if (rows.length === 0) return undefined;
    const items = [];
    for (const raw of rows) {
      const row = asRecord(raw);
      const itemId =
        typeof row?.item_code === "string" ? row.item_code.trim() : "";
      const quantity = positiveInteger(row?.qty);
      const amountCents = erpAmountToMinorUnits(row?.amount);
      if (!itemId || quantity === undefined || amountCents === undefined) {
        return undefined;
      }
      items.push({ itemId, quantity, amountCents });
    }
    const totalAmountCents = erpAmountToMinorUnits(invoice.grand_total);
    const outstanding = erpAmountToMinorUnits(invoice.outstanding_amount);
    if (
      totalAmountCents === undefined ||
      outstanding === undefined ||
      outstanding > totalAmountCents
    ) {
      return undefined;
    }
    const version =
      typeof invoice.modified === "string" ? invoice.modified.trim() : "";
    if (!version) return undefined;
    return fact(
      input,
      "PAPER-CHARGE",
      version,
      {
        items,
        totalAmountCents,
        settledAmountCents: totalAmountCents - outstanding,
      },
      `erp:SalesInvoice/${name}`,
    );
  }

  private async readDispense(input: {
    scope: StopWriteScope;
    electronicReferenceId: string;
    patientIdentifier: string;
  }): Promise<FormalPaperFact | undefined> {
    if (!this.source.readFhir || !this.source.readErp) return undefined;
    const dispense = await this.findDispense(input);
    const stockName = stockEntryName(dispense);
    if (!dispense || !stockName) return undefined;
    if (
      dispense.status !== "completed" ||
      !versionOf(dispense) ||
      !scoped(dispense, input.scope) ||
      referenceId(dispense.subject) !== input.patientIdentifier ||
      typeof dispense.whenHandedOver !== "string" ||
      Number.isNaN(Date.parse(dispense.whenHandedOver))
    ) {
      return undefined;
    }
    const stock = asRecord(await this.source.readErp("Stock Entry", stockName));
    if (
      !stock ||
      !erpOwned(stock, input.scope, STOCK_POSTING_MAPPING_VERSION) ||
      stock.docstatus !== 1 ||
      stock.purpose !== "Material Issue"
    ) {
      return undefined;
    }
    const rows = Array.isArray(stock.items) ? stock.items : [];
    if (rows.length === 0) return undefined;
    const lines = [];
    for (const raw of rows) {
      const row = asRecord(raw);
      const drugCode =
        typeof row?.item_code === "string" ? row.item_code.trim() : "";
      const batchNumber =
        typeof row?.batch_no === "string" ? row.batch_no.trim() : "";
      const quantity = positiveInteger(row?.qty);
      if (!drugCode || !batchNumber || quantity === undefined) return undefined;
      lines.push({ drugCode, batchNumber, quantity });
    }
    return fact(
      input,
      "PAPER-DISPENSE",
      versionOf(dispense)!,
      {
        lines,
        dispensedAt: new Date(dispense.whenHandedOver).toISOString(),
      },
      `erp:StockEntry/${stockName}`,
    );
  }

  private async findDispense(input: {
    scope: StopWriteScope;
    electronicReferenceId: string;
    patientIdentifier: string;
  }): Promise<Record<string, unknown> | undefined> {
    const raw = input.electronicReferenceId.trim();
    if (raw.startsWith("erp:StockEntry/")) {
      const stockName = bareId(raw, "erp:StockEntry/");
      if (!stockName || !this.source.searchFhir) return undefined;
      const found = await this.source.searchFhir("MedicationDispense", {
        identifier: `${ERP_STOCK_ENTRY_IDENTIFIER_SYSTEM}|${stockName}`,
        subject: `Patient/${input.patientIdentifier}`,
        _tag: `${CLINIC_SCOPE_TAG_SYSTEM}|${scopeCode(input.scope)}`,
        _count: "5",
      });
      if (found.length !== 1) return undefined;
      return asRecord(found[0]);
    }
    const id = bareId(raw, "fhir:MedicationDispense/");
    if (!id || !this.source.readFhir) return undefined;
    return asRecord(await this.source.readFhir("MedicationDispense", id));
  }
}

function fact(
  input: {
    scope: StopWriteScope;
    electronicReferenceId: string;
    patientIdentifier: string;
  },
  paperDocType: FormalPaperFact["paperDocType"],
  sourceVersion: string,
  businessDetails: PaperBusinessDetails,
  officialReceiptId: string,
): FormalPaperFact {
  return {
    scope: input.scope,
    paperDocType,
    electronicReferenceId: input.electronicReferenceId,
    patientIdentifier: input.patientIdentifier,
    sourceVersion,
    status: "FINAL",
    officialReceiptId,
    businessDetails,
  };
}

function scopeCode(scope: StopWriteScope): string {
  return `${scope.tenantId}:${scope.clinicId}`;
}

function bareId(raw: string, prefix: string): string | undefined {
  const trimmed = raw.trim();
  const id = trimmed.startsWith(prefix)
    ? trimmed.slice(prefix.length)
    : trimmed;
  if (!id || /\s|\//.test(id)) return undefined;
  return id;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  return value as Record<string, unknown>;
}

function nested(value: unknown): Record<string, unknown> | undefined {
  return asRecord(value);
}

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : undefined;
}

function versionOf(resource: Record<string, unknown>): string | undefined {
  const meta = asRecord(resource.meta);
  const version = meta?.versionId;
  return typeof version === "string" && version.trim()
    ? version.trim()
    : undefined;
}

function scoped(
  resource: Record<string, unknown>,
  scope: StopWriteScope,
): boolean {
  const meta = asRecord(resource.meta);
  const tags = Array.isArray(meta?.tag) ? meta.tag : [];
  return tags.some((tag) => {
    const row = asRecord(tag);
    return (
      row?.system === CLINIC_SCOPE_TAG_SYSTEM && row.code === scopeCode(scope)
    );
  });
}

function referenceValue(value: unknown): string | undefined {
  const reference = asRecord(value)?.reference;
  return typeof reference === "string" && reference.trim()
    ? reference.trim()
    : undefined;
}

function referenceId(value: unknown): string | undefined {
  const reference = referenceValue(value);
  if (!reference) return undefined;
  const slash = reference.lastIndexOf("/");
  return slash >= 0 ? reference.slice(slash + 1) : reference;
}

function codingCode(value: unknown): string | undefined {
  const coding = first(asRecord(value)?.coding);
  const code = asRecord(coding)?.code;
  return typeof code === "string" && code.trim() ? code.trim() : undefined;
}

function positiveInteger(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : undefined;
  }
  if (typeof value === "string" && /^[1-9]\d*$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) ? parsed : undefined;
  }
  return undefined;
}

function soapText(note: Record<string, unknown>): string | undefined {
  const content = first(note.content);
  const attachment = asRecord(asRecord(content)?.attachment);
  if (attachment?.contentType !== "text/plain") return undefined;
  if (typeof attachment.data !== "string" || !attachment.data.trim()) {
    return undefined;
  }
  try {
    const text = Buffer.from(attachment.data, "base64").toString("utf8");
    if (Buffer.from(text, "utf8").toString("base64") !== attachment.data) {
      return undefined;
    }
    return text;
  } catch {
    return undefined;
  }
}

function section(text: string, label: string): string | undefined {
  const marker = `[${label}]\n`;
  const start = text.indexOf(marker);
  if (start < 0 || text.indexOf(marker, start + marker.length) >= 0) {
    return undefined;
  }
  const from = start + marker.length;
  const next = text.indexOf("\n\n[", from);
  const body = (next < 0 ? text.slice(from) : text.slice(from, next)).trim();
  return body || undefined;
}

function solePractitioner(
  encounter: Record<string, unknown>,
  note: Record<string, unknown> | undefined,
): string | undefined {
  const refs = new Set<string>();
  const participants = Array.isArray(encounter.participant)
    ? encounter.participant
    : [];
  for (const participant of participants) {
    const reference = referenceValue(asRecord(participant)?.individual);
    if (reference?.startsWith("Practitioner/")) refs.add(reference);
  }
  const authors = Array.isArray(note?.author) ? note.author : [];
  for (const author of authors) {
    const reference = referenceValue(author);
    if (reference?.startsWith("Practitioner/")) refs.add(reference);
  }
  if (refs.size !== 1) return undefined;
  return [...refs][0];
}

function erpOwned(
  document: Record<string, unknown>,
  scope: StopWriteScope,
  mappingVersion: string,
): boolean {
  return (
    document.custom_ai_clinic_tenant_id === scope.tenantId &&
    document.custom_ai_clinic_clinic_id === scope.clinicId &&
    document.custom_ai_clinic_mapping_version === mappingVersion
  );
}

function stockEntryName(
  dispense: Record<string, unknown> | undefined,
): string | undefined {
  const identifiers = Array.isArray(dispense?.identifier)
    ? dispense.identifier
    : [];
  const matches = identifiers.filter((item) => {
    const row = asRecord(item);
    return row?.system === ERP_STOCK_ENTRY_IDENTIFIER_SYSTEM;
  });
  if (matches.length !== 1) return undefined;
  const value = asRecord(matches[0])?.value;
  return typeof value === "string" && value.trim() && !/\s|\//.test(value)
    ? value.trim()
    : undefined;
}
