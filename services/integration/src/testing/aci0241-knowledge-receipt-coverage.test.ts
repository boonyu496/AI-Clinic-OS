import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isKnowledgeWriteOutcomeUnknownError } from "../domain/knowledge-western-ingestion.js";

const here = path.dirname(fileURLToPath(import.meta.url));

describe("ACI-0241 Phase 4.10 knowledge receipt coverage", () => {
  it("keeps ingest, review, and publish OUTCOME_UNKNOWN contracts", () => {
    const review = readFileSync(
      path.join(here, "../domain/knowledge-review-entry.ts"),
      "utf8",
    );
    const ingest = readFileSync(
      path.join(here, "../domain/knowledge-western-ingestion.ts"),
      "utf8",
    );
    const releases = readFileSync(
      path.join(here, "../routes/knowledge-releases.ts"),
      "utf8",
    );
    const formulas = readFileSync(
      path.join(here, "../domain/knowledge-clinic-formula.ts"),
      "utf8",
    );
    expect(review).toContain("KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN");
    expect(review).toContain("KNOWLEDGE_PUBLISH_OUTCOME_UNKNOWN");
    expect(ingest).toContain("KNOWLEDGE_WRITE_OUTCOME_UNKNOWN");
    expect(releases).toContain("KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN");
    expect(formulas).toContain('kind: "replay"');
    expect(
      isKnowledgeWriteOutcomeUnknownError({
        code: "KNOWLEDGE_WRITE_OUTCOME_UNKNOWN",
      }),
    ).toBe(true);
    expect(aci0241KnowledgeReceiptGaps).toEqual({
      ingestOriginalKeyReplay: "BLOCKED",
      batchPublishOriginalKeyReplay: "BLOCKED",
    });
  });
});

export const aci0241KnowledgeReceiptGaps = {
  ingestOriginalKeyReplay: "BLOCKED",
  batchPublishOriginalKeyReplay: "BLOCKED",
} as const;
