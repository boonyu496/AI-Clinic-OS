import { z } from "zod";
import registry from "./diagnosis-source-registry-2022.json" with { type: "json" };
import type { CatalogActor } from "./diagnosis-catalog-release.js";

export const diagnosisMaterialKinds = [
  "QUALIFICATION",
  "PHYSICIAN_SUITABILITY",
  "SOURCE_USE",
] as const;
export const diagnosisMaterialDraftInputSchema = z
  .object({
    kind: z.enum(diagnosisMaterialKinds),
    statement: z.string().trim().min(1).max(2000),
    limitations: z.string().trim().max(1000),
    evidenceLocation: z.string().trim().min(1).max(1000),
    recheckAt: z.iso.datetime(),
  })
  .strict();
export type DiagnosisMaterialDraftInput = z.infer<
  typeof diagnosisMaterialDraftInputSchema
>;
export const diagnosisMaterialSource = {
  registryId: registry.registryId,
  datasetVersion: registry.datasetVersion,
  sourceSha256: registry.sourceSha256,
  previewSha256: registry.expectedPreviewContentSha256,
};
export interface DiagnosisMaterialActor extends CatalogActor {
  practitionerRoleReference: string | null;
}
export interface DiagnosisMaterialDraft {
  id: string;
  scope: CatalogActor["scope"];
  actorId: string;
  actorRole: CatalogActor["role"];
  practitionerRoleReference: string | null;
  source: typeof diagnosisMaterialSource;
  input: DiagnosisMaterialDraftInput;
  state: "DRAFT_ONLY";
  usableForFormalDiagnosis: false;
  submittedAt: string;
}
export interface DiagnosisMaterialOperation extends DiagnosisMaterialActor {
  key: string;
  fingerprint: string;
}
export interface DiagnosisMaterialDraftResult {
  draft: DiagnosisMaterialDraft;
  replayed: boolean;
}
