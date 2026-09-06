import type { ApprovedConsentMaterial } from "../domain/clinical-scribe.js";
import type { RequestContext } from "../domain/patient.js";

export interface ClinicalScribeConsentMaterialProvider {
  getApprovedMaterial(
    context: RequestContext,
  ): Promise<ApprovedConsentMaterial | undefined>;
}
