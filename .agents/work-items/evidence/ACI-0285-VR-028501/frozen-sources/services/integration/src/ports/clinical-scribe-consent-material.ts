import type { ApprovedConsentMaterial } from "../domain/clinical-scribe.js";
import type { RequestContext } from "../domain/patient.js";

export interface ClinicalScribeConsentMaterialProvider {
  getApprovedMaterial(
    context: RequestContext,
  ): Promise<ApprovedConsentMaterial | undefined>;
}

export interface RegisterScribeConsentMaterialInput extends RequestContext {
  version: string;
  displayText: string;
  actorId: string;
  correlationId: string;
  at: Date;
}

export interface ScribeConsentMaterialStore extends ClinicalScribeConsentMaterialProvider {
  register(
    input: RegisterScribeConsentMaterialInput,
  ): Promise<ApprovedConsentMaterial>;
}
