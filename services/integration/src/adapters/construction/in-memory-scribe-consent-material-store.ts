import {
  consentMaterialContentHash,
  validateApprovedConsentMaterial,
  type ApprovedConsentMaterial,
} from "../../domain/clinical-scribe.js";
import type { RequestContext } from "../../domain/patient.js";
import type {
  RegisterScribeConsentMaterialInput,
  ScribeConsentMaterialStore,
} from "../../ports/clinical-scribe-consent-material.js";

/**
 * Test/construction consent store. Production notice text is never seeded.
 */
export class InMemoryScribeConsentMaterialStore implements ScribeConsentMaterialStore {
  readonly materials = new Map<string, ApprovedConsentMaterial>();

  private key(tenantId: string, clinicId: string): string {
    return `${tenantId}\u0000${clinicId}`;
  }

  async getApprovedMaterial(
    context: RequestContext,
  ): Promise<ApprovedConsentMaterial | undefined> {
    return this.materials.get(this.key(context.tenantId, context.clinicId));
  }

  async register(
    input: RegisterScribeConsentMaterialInput,
  ): Promise<ApprovedConsentMaterial> {
    const contentSha256 = consentMaterialContentHash(input.displayText);
    const material = validateApprovedConsentMaterial(
      {
        version: input.version,
        displayText: input.displayText,
        contentSha256,
        approvedAt: input.at.toISOString(),
        status: "APPROVED",
        syntheticTestOnly: false,
      },
      input.at,
    );
    this.materials.set(this.key(input.tenantId, input.clinicId), material);
    return material;
  }
}
