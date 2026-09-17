import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  evaluateKnowledgeChildScope,
  evaluateKnowledgeContentUniqueness,
  evaluateKnowledgeDatasetUniqueness,
  evaluateKnowledgeReleaseScope,
} from "./knowledge-reference-scope.js";

const migrationPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../migrations/0048_knowledge_reference_catalog.sql",
);

describe("knowledge reference scope", () => {
  const sql = readFileSync(migrationPath, "utf8");

  it("binds release, children, and audit to tenant/clinic and has no public tenant branch", () => {
    expect(sql).toContain("tenant_id VARCHAR(132) NOT NULL");
    expect(sql).toContain("clinic_id VARCHAR(132) NOT NULL");
    expect(sql).toContain("UNIQUE (tenant_id, clinic_id, content_sha256)");
    expect(sql).toContain(
      "ON knowledge_ingestion_release (tenant_id, clinic_id, dataset_id)",
    );
    expect(sql).toContain("knowledge_ingestion_audit_scope_idx");
    expect(sql).not.toContain("PLATFORM_PUBLIC_CANDIDATE");
    expect(sql).not.toContain("ten_platform_public");
    expect(sql).not.toContain("cli_platform_public");
    expect(sql).not.toContain("visibility VARCHAR");
  });

  it("allows two clinics to publish the same dataset and content hash", () => {
    const dataset = evaluateKnowledgeDatasetUniqueness({
      existing: [
        {
          tenantId: "ten_a",
          clinicId: "cli_a",
          datasetId: "nedl-2026",
          status: "ACTIVE",
        },
      ],
      next: {
        tenantId: "ten_b",
        clinicId: "cli_b",
        datasetId: "nedl-2026",
        status: "ACTIVE",
      },
    });
    expect(dataset).toEqual({ ok: true });

    const content = evaluateKnowledgeContentUniqueness({
      existing: [
        {
          tenantId: "ten_a",
          clinicId: "cli_a",
          contentSha256: "a".repeat(64),
        },
      ],
      next: {
        tenantId: "ten_b",
        clinicId: "cli_b",
        contentSha256: "a".repeat(64),
      },
    });
    expect(content).toEqual({ ok: true });
  });

  it("rejects missing scope, cross-scope child refs, and unauthorized public visibility", () => {
    expect(
      evaluateKnowledgeReleaseScope({
        visibility: "CLINIC_SCOPED",
        sourceKind: "OFFICIAL",
      }).ok,
    ).toBe(false);

    expect(
      evaluateKnowledgeChildScope({
        release: {
          tenantId: "ten_a",
          clinicId: "cli_a",
        },
        tenantId: "ten_b",
        clinicId: "cli_b",
      }),
    ).toMatchObject({ ok: false, code: "KNOWLEDGE_CROSS_SCOPE_REFERENCE" });

    expect(
      evaluateKnowledgeReleaseScope({
        tenantId: "ten_platform_public",
        clinicId: "cli_platform_public",
        visibility: "PLATFORM_PUBLIC_CANDIDATE",
        sourceKind: "OFFICIAL",
      }),
    ).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_PUBLIC_MODEL_NOT_AUTHORIZED",
    });

    expect(
      evaluateKnowledgeReleaseScope({
        tenantId: "ten_a",
        clinicId: "cli_a",
        visibility: "CLINIC_SCOPED",
        sourceKind: "OFFICIAL",
      }),
    ).toEqual({ ok: true });
  });
});
