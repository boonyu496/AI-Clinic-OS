import { randomUUID } from "node:crypto";
import {
  diagnosisCodeCatalogLicenseKind,
  rankDiagnosisCodeMatches,
  type DiagnosisCodeItem,
  type DiagnosisCodeRelease,
} from "../../domain/diagnosis-code-catalog.js";
import { AppError } from "../../errors.js";
import type {
  DiagnosisCodeCatalogRepository,
  DiagnosisCodeSearchView,
  ImportDiagnosisCodeReleaseInput,
} from "../../ports/diagnosis-code-catalog-repository.js";

export class InMemoryDiagnosisCodeCatalogRepository
  implements DiagnosisCodeCatalogRepository
{
  private readonly releases = new Map<string, DiagnosisCodeRelease>();
  private readonly items = new Map<string, DiagnosisCodeItem[]>();
  readonly audit: Array<{ eventType: string; releaseId: string }> = [];

  async importStaged(
    input: ImportDiagnosisCodeReleaseInput,
  ): Promise<DiagnosisCodeRelease> {
    for (const existing of this.releases.values()) {
      if (existing.contentSha256 === input.contentSha256) {
        throw new AppError(
          409,
          "DIAGNOSIS_CODE_RELEASE_DUPLICATE",
          "相同校验和的诊断编码包已经导入。",
          false,
        );
      }
    }
    const release: DiagnosisCodeRelease = {
      id: input.id,
      publisher: input.publisher,
      title: input.title,
      versionLabel: input.versionLabel,
      codingSystem: input.codingSystem,
      codingVersion: input.codingVersion,
      sourceFilename: input.sourceFilename,
      contentSha256: input.contentSha256,
      rowCount: input.items.length,
      status: "STAGED",
      licenseKind: diagnosisCodeCatalogLicenseKind,
      importedBy: input.importedBy,
      importedAt: input.importedAt,
      activatedBy: null,
      activatedAt: null,
    };
    this.releases.set(release.id, release);
    this.items.set(release.id, [...input.items]);
    this.audit.push({
      eventType: "DIAGNOSIS_CODE_RELEASE_IMPORTED",
      releaseId: release.id,
    });
    return release;
  }

  async listReleases(): Promise<DiagnosisCodeRelease[]> {
    return [...this.releases.values()].sort((left, right) =>
      right.importedAt.localeCompare(left.importedAt),
    );
  }

  async activate(input: {
    releaseId: string;
    actorId: string;
    at: string;
    correlationId: string;
  }): Promise<DiagnosisCodeRelease> {
    const release = this.require(input.releaseId);
    if (release.status === "REVOKED") {
      throw new AppError(
        409,
        "DIAGNOSIS_CODE_RELEASE_REVOKED",
        "已废止的编码版本不能启用。",
        false,
      );
    }
    for (const [id, current] of this.releases) {
      if (current.status === "ACTIVE" && id !== release.id) {
        this.releases.set(id, { ...current, status: "SUPERSEDED" });
        this.audit.push({
          eventType: "DIAGNOSIS_CODE_RELEASE_SUPERSEDED",
          releaseId: id,
        });
      }
    }
    const activated = {
      ...release,
      status: "ACTIVE" as const,
      activatedBy: input.actorId,
      activatedAt: input.at,
    };
    this.releases.set(release.id, activated);
    this.audit.push({
      eventType: "DIAGNOSIS_CODE_RELEASE_ACTIVATED",
      releaseId: release.id,
    });
    return activated;
  }

  async revoke(input: {
    releaseId: string;
    actorId: string;
    at: string;
    correlationId: string;
  }): Promise<DiagnosisCodeRelease> {
    const release = this.require(input.releaseId);
    const revoked = { ...release, status: "REVOKED" as const };
    this.releases.set(release.id, revoked);
    this.audit.push({
      eventType: "DIAGNOSIS_CODE_RELEASE_REVOKED",
      releaseId: release.id,
    });
    return revoked;
  }

  async searchActive(
    query: string,
    limit = 20,
  ): Promise<DiagnosisCodeSearchView> {
    const active = await this.getActiveRelease();
    if (!active) {
      return { availability: "NOT_CONFIGURED", release: null, items: [] };
    }
    return {
      availability: "READY",
      release: active,
      items: rankDiagnosisCodeMatches(this.items.get(active.id) ?? [], query, limit),
    };
  }

  async getActiveRelease(): Promise<DiagnosisCodeRelease | null> {
    return (
      [...this.releases.values()].find(
        (release) => release.status === "ACTIVE",
      ) ?? null
    );
  }

  seedActive(items: DiagnosisCodeItem[], id = randomUUID()): DiagnosisCodeRelease {
    const release: DiagnosisCodeRelease = {
      id,
      publisher: "国家卫生健康委统计信息中心",
      title: "合成临床版",
      versionLabel: "synthetic",
      codingSystem: "urn:ai-clinic:nhc-icd10-clinical:2.0",
      codingVersion: "2022-summary",
      sourceFilename: "synthetic.xlsx",
      contentSha256: "a".repeat(64),
      rowCount: items.length,
      status: "ACTIVE",
      licenseKind: diagnosisCodeCatalogLicenseKind,
      importedBy: "tester",
      importedAt: "2026-09-16T00:00:00.000Z",
      activatedBy: "tester",
      activatedAt: "2026-09-16T00:00:00.000Z",
    };
    this.releases.set(id, release);
    this.items.set(id, items);
    return release;
  }

  private require(releaseId: string): DiagnosisCodeRelease {
    const release = this.releases.get(releaseId);
    if (!release) {
      throw new AppError(
        404,
        "DIAGNOSIS_CODE_RELEASE_NOT_FOUND",
        "未找到该诊断编码版本。",
        false,
      );
    }
    return release;
  }
}
