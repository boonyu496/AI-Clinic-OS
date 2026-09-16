import { describe, expect, it } from "vitest";
import { parseStageWesternKnowledgeArgs } from "./stage-western-knowledge.js";

describe("parseStageWesternKnowledgeArgs", () => {
  it("refuses live or clone flags before any persist", () => {
    expect(() =>
      parseStageWesternKnowledgeArgs(["--live-nmpa", "--payload", "x.json"]),
    ).toThrow(/KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED/);
    expect(() =>
      parseStageWesternKnowledgeArgs(["--clone-yuanyanyao"]),
    ).toThrow(/KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED/);
  });

  it("requires clinic-scoped persist metadata", () => {
    expect(() => parseStageWesternKnowledgeArgs([])).toThrow(/缺少 --payload/);
    expect(
      parseStageWesternKnowledgeArgs([
        "--payload",
        "western.json",
        "--tenant-id",
        "ten_a",
        "--clinic-id",
        "cli_a",
        "--actor-id",
        "importer@host",
        "--actor-role",
        "PLATFORM_ADMIN",
        "--correlation-id",
        "corr-wp21",
        "--release-id",
        "rel-1",
        "--audit-id",
        "aud-1",
      ]),
    ).toMatchObject({
      payload: "western.json",
      tenantId: "ten_a",
      clinicId: "cli_a",
      correlationId: "corr-wp21",
    });
  });
});
