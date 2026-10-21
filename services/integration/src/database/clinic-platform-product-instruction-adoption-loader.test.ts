import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { SqlExecutor } from "./encounter-note-repository.js";
import {
  evaluateProductGateFromLoad,
  isMissingProductPlatformRelationError,
  listProductInstructionVersionSnapshots,
  tryLoadProductInstructionSnapshot,
} from "./clinic-platform-product-instruction-adoption-loader.js";

const BODY = "ACI0484_LOADER_FIXTURE_BODY";
const SHA = createHash("sha256").update(BODY, "utf8").digest("hex");
const NOW_ISO = "2026-10-21T12:00:00.000Z";

describe("clinic-platform-product-instruction-adoption-loader", () => {
  it("SAVEPOINT recovers missing product tables without aborting", async () => {
    const statements: string[] = [];
    const sql: SqlExecutor = {
      query: async <Row>(text: string) => {
        statements.push(text);
        if (text.startsWith("SAVEPOINT") || text.startsWith("RELEASE")) {
          return { rows: [] as Row[] };
        }
        if (text.startsWith("ROLLBACK TO SAVEPOINT")) {
          return { rows: [] as Row[] };
        }
        if (text.includes("platform_drug_instruction_version")) {
          throw Object.assign(
            new Error(
              'relation "platform_drug_instruction_version" does not exist',
            ),
            { code: "42P01" },
          );
        }
        return { rows: [] as Row[] };
      },
    };
    const load = await tryLoadProductInstructionSnapshot(sql, {
      versionId: "ver-1",
      nowIso: NOW_ISO,
    });
    expect(load.unavailable).toBe(true);
    expect(statements.some((item) => item.startsWith("SAVEPOINT"))).toBe(true);
    expect(
      statements.some((item) => item.startsWith("ROLLBACK TO SAVEPOINT")),
    ).toBe(true);
    expect(isMissingProductPlatformRelationError({ code: "42P01" })).toBe(true);
  });

  it("loads snapshot with nullable identity hash covered by version hash", async () => {
    const sql: SqlExecutor = {
      query: async <Row>(text: string) => {
        if (text.startsWith("SAVEPOINT") || text.startsWith("RELEASE")) {
          return { rows: [] as Row[] };
        }
        if (
          text.includes("FROM platform_drug_instruction_version") &&
          text.includes("WHERE version_id")
        ) {
          return {
            rows: [
              {
                version_id: "ver-product-1",
                reference_id: "ref-product-1",
                version_label: "v1",
                source_kind: "PRODUCT_INSTRUCTION",
                instruction_text: BODY,
                content_sha256: SHA,
                source_uri: "https://example.invalid/docs/product-v1",
                source_locator: "p.1",
                license_kind: "FIRST_PARTY_LICENSED",
                license_scope: "PLATFORM_SHARED",
                license_reference: "license://assumed/v1",
                license_status: "AUTHORIZED",
                valid_until: "2027-01-01T00:00:00.000Z",
                review_status: "APPROVED",
                publication_status: "ACTIVE",
                reviewed_by: "reviewer",
                reviewed_at: "2026-09-01T00:00:00.000Z",
                imported_by: "importer",
              },
            ] as Row[],
          };
        }
        if (text.includes("FROM platform_drug_reference")) {
          return {
            rows: [
              {
                reference_id: "ref-product-1",
                approval_number: "国药准字H1",
                generic_name: "假设药",
                dosage_form: "片剂",
                strength: "10mg",
                manufacturer: "假设厂",
                content_sha256: null,
              },
            ] as Row[],
          };
        }
        if (text.includes("platform_drug_instruction_eligibility_event")) {
          return { rows: [] as Row[] };
        }
        return { rows: [] as Row[] };
      },
    };
    const load = await tryLoadProductInstructionSnapshot(sql, {
      versionId: "ver-product-1",
      nowIso: NOW_ISO,
    });
    expect(load.unavailable).toBe(false);
    expect(load.snapshot?.identityContentSha256).toBeNull();
    expect(load.snapshot?.contentSha256).toBe(SHA);
    const gate = evaluateProductGateFromLoad({
      sourceId: "ref-product-1",
      versionId: "ver-product-1",
      contentSha256: SHA,
      load,
      now: new Date(NOW_ISO),
    });
    expect(gate.currentlyEligible).toBe(true);
    expect(gate.ready).toBe(false);
  });

  it("refuses silent truncate when catalog exceeds limit", async () => {
    const sql: SqlExecutor = {
      query: async <Row>(text: string) => {
        if (text.startsWith("SAVEPOINT") || text.startsWith("RELEASE")) {
          return { rows: [] as Row[] };
        }
        if (text.includes("FROM platform_drug_instruction_version v")) {
          const rows = Array.from({ length: 101 }, (_, index) => ({
            version_id: `ver-${index}`,
            reference_id: `ref-${index}`,
            version_label: `v${index}`,
            source_kind: "PRODUCT_INSTRUCTION",
            instruction_text: BODY,
            content_sha256: SHA,
            source_uri: "https://example.invalid/docs/product-v1",
            source_locator: "p.1",
            license_kind: "FIRST_PARTY_LICENSED",
            license_scope: "PLATFORM_SHARED",
            license_reference: "license://assumed/v1",
            license_status: "AUTHORIZED",
            valid_until: "2027-01-01T00:00:00.000Z",
            review_status: "APPROVED",
            publication_status: "ACTIVE",
            reviewed_by: "reviewer",
            reviewed_at: "2026-09-01T00:00:00.000Z",
            imported_by: "importer",
            approval_number: `H${index}`,
            generic_name: `药${index}`,
            dosage_form: "片剂",
            strength: "10mg",
            manufacturer: "厂",
            identity_content_sha256: null,
          }));
          return { rows: rows as Row[] };
        }
        return { rows: [] as Row[] };
      },
    };
    const listed = await listProductInstructionVersionSnapshots(sql, {
      nowIso: NOW_ISO,
    });
    expect(listed).toMatchObject({
      ok: false,
      code: "PLATFORM_PRODUCT_INSTRUCTION_CATALOG_UNAVAILABLE",
    });
  });
});
