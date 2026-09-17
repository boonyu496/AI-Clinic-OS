import { describe, expect, it } from "vitest";
import { parseStageTcmKnowledgeArgs } from "./stage-tcm-knowledge.js";

const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const AUDIT_ID = "22222222-2222-4222-8222-222222222222";

describe("parseStageTcmKnowledgeArgs", () => {
  it("refuses live clone flags and CLI roles", () => {
    expect(() =>
      parseStageTcmKnowledgeArgs(["--clone-tcm-db", "--payload", "x.json"]),
    ).toThrow(/KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED/);
    expect(() =>
      parseStageTcmKnowledgeArgs(["--actor-role", "PLATFORM_ADMIN"]),
    ).toThrow(/KNOWLEDGE_ACTOR_NOT_AUTHORIZED/);
  });

  it("accepts UUID persist metadata", () => {
    expect(
      parseStageTcmKnowledgeArgs([
        "--payload",
        "tcm.json",
        "--correlation-id",
        "corr-wp22",
        "--release-id",
        RELEASE_ID,
        "--audit-id",
        AUDIT_ID,
      ]),
    ).toMatchObject({
      payload: "tcm.json",
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
    });
  });
});
