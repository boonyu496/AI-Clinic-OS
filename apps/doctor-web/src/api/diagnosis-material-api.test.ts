import { afterEach, expect, it, vi } from "vitest";
import {
  getDiagnosisMaterialContext,
  submitDiagnosisMaterialDraft,
  type DiagnosisMaterialContext,
  type DiagnosisMaterialInput,
} from "./clinic-api";
const context: DiagnosisMaterialContext = {
  actorId: "SYNTHETIC-actor",
  actorDisplayName: "合成医师",
  actorRole: "DOCTOR",
  scope: { tenantId: "SYNTHETIC-t", clinicId: "SYNTHETIC-c" },
  source: {
    registryId: "SYNTHETIC-source",
    datasetVersion: "2.0-2022-summary",
    sourceSha256: "a".repeat(64),
    previewSha256: "b".repeat(64),
  },
  allowedKinds: ["QUALIFICATION", "PHYSICIAN_SUITABILITY", "SOURCE_USE"],
  drafts: [],
  state: "DRAFT_ONLY",
  usableForFormalDiagnosis: false,
};
const input: DiagnosisMaterialInput = {
  kind: "PHYSICIAN_SUITABILITY",
  statement: "合成内科说明",
  limitations: "尚需核验",
  evidenceLocation: "secure://synthetic/evidence",
  recheckAt: "2099-01-01T00:00:00.000Z",
};
const draft = () => ({
  id: "SYNTHETIC-draft",
  scope: context.scope,
  actorId: context.actorId,
  actorRole: "DOCTOR",
  source: context.source,
  input: { ...input },
  state: "DRAFT_ONLY",
  usableForFormalDiagnosis: false,
  submittedAt: "2026-10-12T00:00:00.000Z",
});
function respond(x: unknown) {
  const f = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify(x), { status: 200 }));
  vi.stubGlobal("fetch", f);
  return f;
}
afterEach(() => vi.unstubAllGlobals());
it("reads account scope and sends only draft fields with account-match header/original key", async () => {
  respond(context);
  expect(await getDiagnosisMaterialContext()).toEqual(context);
  const f = respond({ draft: draft(), replayed: false });
  await submitDiagnosisMaterialDraft(context, input, "original-key");
  const init = f.mock.calls[0]![1];
  expect(JSON.parse(init.body)).toEqual(input);
  expect(init.headers).toMatchObject({
    "Idempotency-Key": "original-key",
    "x-expected-actor-id": context.actorId,
  });
  expect(init.body).not.toContain("APPROVED");
});
it.each(["approved", "actor", "scope", "source", "body"])(
  "refuses unverifiable %s submission response",
  async (mode) => {
    const d = structuredClone(draft());
    if (mode === "approved") d.state = "APPROVED";
    if (mode === "actor") d.actorId = "another";
    if (mode === "scope") d.scope.clinicId = "other";
    if (mode === "source") d.source.sourceSha256 = "c".repeat(64);
    if (mode === "body") d.input.statement = "altered";
    respond({ draft: d, replayed: true });
    await expect(
      submitDiagnosisMaterialDraft(context, input, "original-key"),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_MATERIAL_RESPONSE_UNVERIFIED" });
  },
);
it("does not trust approved state or unknown role in account context", async () => {
  respond({ ...context, state: "APPROVED" });
  await expect(getDiagnosisMaterialContext()).rejects.toMatchObject({
    code: "DIAGNOSIS_MATERIAL_RESPONSE_UNVERIFIED",
  });
  respond({ ...context, actorRole: "NURSE" });
  await expect(getDiagnosisMaterialContext()).rejects.toMatchObject({
    code: "DIAGNOSIS_MATERIAL_RESPONSE_UNVERIFIED",
  });
});
