import type { ApprovedConsentMaterial } from "../../domain/clinical-scribe.js";
import type { ClinicalScribeConsentMaterialProvider } from "../../ports/clinical-scribe-consent-material.js";

/** Test/construction-only provider. Never treat its material as clinic policy. */
export class FixedClinicalScribeConsentMaterialProvider implements ClinicalScribeConsentMaterialProvider {
  constructor(private readonly material?: ApprovedConsentMaterial) {}

  async getApprovedMaterial(): Promise<ApprovedConsentMaterial | undefined> {
    return this.material;
  }
}
