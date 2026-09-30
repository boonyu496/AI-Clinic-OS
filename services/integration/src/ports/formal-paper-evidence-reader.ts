import type {
  DiscrepancyDispositionAction,
  PaperBusinessDetails,
  PaperDocType,
  PaperReconciliationRecord,
} from "../domain/stop-write-latch.js";
import type { StopWriteScope } from "./stop-write-latch-repository.js";

/** A fresh, scoped read from the formal FHIR or ERP source, not an Integration projection. */
export interface FormalPaperFact {
  scope: StopWriteScope;
  paperDocType: PaperDocType;
  electronicReferenceId: string;
  patientIdentifier: string;
  sourceVersion: string;
  status: "FINAL";
  officialReceiptId: string;
  businessDetails: PaperBusinessDetails;
}

export interface FormalResolutionFact {
  scope: StopWriteScope;
  recordId: string;
  paperDocType: PaperDocType;
  paperSerialNo: string;
  patientIdentifier: string;
  originalReferenceId: string;
  dispositionAction: DiscrepancyDispositionAction;
  correctionReferenceId?: string;
  originalOperationId?: string;
  beforeVersion?: string;
  afterVersion?: string;
  qualifiedDecisionActorId: string;
  paperControlEventId?: string;
  auditEventId: string;
  officialReceiptId: string;
  status: "COMMITTED";
}

export interface FormalPaperEvidenceReader {
  readPaperFact(input: {
    scope: StopWriteScope;
    paperDocType: PaperDocType;
    electronicReferenceId: string;
    patientIdentifier: string;
  }): Promise<FormalPaperFact | undefined>;
  readResolutionFact?(input: {
    scope: StopWriteScope;
    record: PaperReconciliationRecord;
    dispositionAction: DiscrepancyDispositionAction;
    correctionReferenceId?: string;
  }): Promise<FormalResolutionFact | undefined>;
}
