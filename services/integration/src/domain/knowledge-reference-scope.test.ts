import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  evaluateKnowledgeChildScope,
  evaluateKnowledgeContentUniqueness,
  evaluateKnowledgeDatasetUniqueness,
  evaluateKnowledgeReleaseScope,
  PLATFORM_PUBLIC_CLINIC_ID,
  PLATFORM_PUBLIC_TENANT_ID,
} from "./knowledge-reference-scope.js";

const migrationPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../migrations/0048_knowledge_reference_catalog.sql",
);

describe("knowledge reference scope", () => {
  const sql = readFileSync(migrationPath, "utf8");

  it("binds release, children, and audit to tenant/clinic in 0048", () => {
    expect(sql).toContain("tenant_id VARCHAR(132) NOT NULL");
    expect(sql).toContain("clinic_id VARCHAR(132) NOT NULL");
    expect(sql).toContain(
      "UNIQUE (tenant_id, clinic_id, content_sha256)",
    );
    expect(sql).toContain(
      "ON knowledge_ingestion_release (tenant_id, clinic_id, dataset_id)",
    );
    expect(sql).toContain("knowledge_ingestion_audit_scope_idx");
    expect(sql).toContain("knowledge_tcm_formula_clinic_not_public_check");
    expect(sql).not.toMatch(
      /CREATE TABLE knowledge_ingestion_release \([\s\S]*tenant_id VARCHAR\(132\),/,
    );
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

  it("rejects missing scope, cross-scope child refs, and clinic/internal public rows", () => {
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
          visibility: "CLINIC_SCOPED",
        },
        tenantId: "ten_b",
        clinicId: "cli_b",
      }),
    ).toMatchObject({ ok: false, code: "KNOWLEDGE_CROSS_SCOPE_REFERENCE" });

    expect(
      evaluateKnowledgeReleaseScope({
        tenantId: PLATFORM_PUBLIC_TENANT_ID,
        clinicId: PLATFORM_PUBLIC_CLINIC_ID,
        visibility: "PLATFORM_PUBLIC_CANDIDATE",
        sourceKind: "INTERNAL",
      }),
    ).toMatchObject({ ok: false, code: "KNOWLEDGE_INTERNAL_NOT_PUBLIC" });

    expect(
      evaluateKnowledgeChildScope({
        release: {
          tenantId: PLATFORM_PUBLIC_TENANT_ID,
          clinicId: PLATFORM_PUBLIC_CLINIC_ID,
          visibility: "PLATFORM_PUBLIC_CANDIDATE",
        },
        tenantId: PLATFORM_PUBLIC_TENANT_ID,
        clinicId: PLATFORM_PUBLIC_CLINIC_ID,
        sourceType: "CLINIC",
      }),
    ).toMatchObject({ ok: false, code: "KNOWLEDGE_CLINIC_FORMULA_NOT_PUBLIC" });
  });
});
