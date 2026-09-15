export type ScribeArtifactKind = "transcribe" | "note-draft";

export function scribeArtifactIdempotencyKey(
  sessionId: string,
  kind: ScribeArtifactKind,
): string {
  return `clinical-scribe-${kind}:${sessionId}`;
}
