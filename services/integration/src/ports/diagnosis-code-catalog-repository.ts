import type {
  DiagnosisCodeItem,
  DiagnosisCodeRelease,
} from "../domain/diagnosis-code-catalog.js";

export interface ImportDiagnosisCodeReleaseInput {
  id: string;
  publisher: string;
  title: string;
  versionLabel: string;
  codingSystem: string;
  codingVersion: string;
  sourceFilename: string;
  contentSha256: string;
  items: readonly DiagnosisCodeItem[];
  importedBy: string;
  importedAt: string;
  correlationId: string;
}

export interface DiagnosisCodeSearchView {
  availability: "READY" | "NOT_CONFIGURED";
  release: DiagnosisCodeRelease | null;
  items: DiagnosisCodeItem[];
}

export interface DiagnosisCodeCatalogRepository {
  importStaged(
    input: ImportDiagnosisCodeReleaseInput,
  ): Promise<DiagnosisCodeRelease>;
  listReleases(): Promise<DiagnosisCodeRelease[]>;
  activate(input: {
    releaseId: string;
    actorId: string;
    at: string;
    correlationId: string;
  }): Promise<DiagnosisCodeRelease>;
  revoke(input: {
    releaseId: string;
    actorId: string;
    at: string;
    correlationId: string;
  }): Promise<DiagnosisCodeRelease>;
  searchActive(query: string, limit?: number): Promise<DiagnosisCodeSearchView>;
  getActiveRelease(): Promise<DiagnosisCodeRelease | null>;
}
