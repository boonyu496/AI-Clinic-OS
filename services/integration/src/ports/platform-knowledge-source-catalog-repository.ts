import type { PlatformKnowledgeSourceCatalogView } from "../domain/platform-knowledge-source.js";

export interface PlatformKnowledgeSourceCatalogReadInput {
  tenantId: string;
  clinicId: string;
  actorId: string;
  correlationId: string;
  now?: Date;
}

export type PlatformKnowledgeSourceCatalogReadResult =
  | {
      ok: true;
      view: PlatformKnowledgeSourceCatalogView;
    }
  | {
      ok: false;
      view: PlatformKnowledgeSourceCatalogView;
      reason: "unavailable";
    };

/**
 * Durable PLATFORM provenance catalog. Production must use SQL + audit;
 * missing schema / audit failure is explicit unavailable, never silent empty success.
 */
export interface PlatformKnowledgeSourceCatalogRepository {
  listCatalog(
    input: PlatformKnowledgeSourceCatalogReadInput,
  ): Promise<PlatformKnowledgeSourceCatalogReadResult>;
}
