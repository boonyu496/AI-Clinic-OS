import { describe, expect, it } from "vitest";
import { scribeArtifactIdempotencyKey } from "./artifact-idempotency";

describe("scribeArtifactIdempotencyKey", () => {
  it("derives a stable key from session identity rather than a fresh random token", () => {
    expect(scribeArtifactIdempotencyKey("session-1", "note-draft")).toBe(
      "clinical-scribe-note-draft:session-1",
    );
    expect(scribeArtifactIdempotencyKey("session-1", "note-draft")).toBe(
      scribeArtifactIdempotencyKey("session-1", "note-draft"),
    );
    expect(scribeArtifactIdempotencyKey("session-2", "note-draft")).not.toBe(
      scribeArtifactIdempotencyKey("session-1", "note-draft"),
    );
    expect(scribeArtifactIdempotencyKey("session-1", "transcribe")).toBe(
      "clinical-scribe-transcribe:session-1",
    );
  });
});
