import type { DiagnosisCatalogPreview } from "../domain/diagnosis-catalog-preview.js";
import type { ResourceScope } from "../domain/authorization.js";
import type {
  CatalogActor,
  CatalogOperation,
  CatalogOperationResult,
  CatalogReview,
  DiagnosisCatalogRelease,
  SourceUseReceipt,
} from "../domain/diagnosis-catalog-release.js";

export interface SourceUseReceiptProvider {
  read(scope: ResourceScope, sourceSha256: string): Promise<unknown>;
}
export interface DiagnosisCatalogReleaseRepository {
  findOperation(
    operation: CatalogOperation,
  ): Promise<CatalogOperationResult | undefined>;
  stage(
    operation: CatalogOperation,
    preview: DiagnosisCatalogPreview,
  ): Promise<CatalogOperationResult>;
  list(actor: CatalogActor): Promise<DiagnosisCatalogRelease[]>;
  read(
    actor: CatalogActor,
    id: string,
  ): Promise<{
    release: DiagnosisCatalogRelease;
    preview: DiagnosisCatalogPreview;
    sourceUseReceipt?: SourceUseReceipt | null;
  }>;
  review(
    operation: CatalogOperation,
    id: string,
    review: CatalogReview,
    sourceUse: SourceUseReceipt | null,
  ): Promise<CatalogOperationResult>;
}

export interface PhysicianCatalogCosignProvider {
  read(scope: ResourceScope, releaseId: string): Promise<unknown>;
}
