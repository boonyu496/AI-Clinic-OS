import { afterEach, expect, it, vi } from "vitest";
import {
  correctEncounterNote,
  getEncounterNoteRevisions,
} from "../api/clinic-api";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const input = {
  subjective: "受控合成更正",
  reasonCode: "SUPPLEMENTARY_INFO" as const,
  reasonDetail: "受控合成理由",
  expectedRevisionNo: 0,
};
function response(note: object) {
  return new Response(JSON.stringify({ data: { note } }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}
it("binds correction to the exact encounter, original key and approved revision contract", async () => {
  const note = {
    id: "note-1",
    version: 2,
    encounterId: "e-1",
    patientId: "p-1",
    formalState: "confirmed",
    confirmation: { currentRevisionNo: 1 },
  };
  const fetch = vi.fn().mockResolvedValue(response(note));
  vi.stubGlobal("fetch", fetch);
  await expect(
    correctEncounterNote("e-1", input, "original-operation-key"),
  ).resolves.toEqual(note);
  expect(fetch).toHaveBeenCalledWith(
    "/api/v1/encounters/e-1/note-corrections",
    expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({
        "Idempotency-Key": "original-operation-key",
      }),
      body: JSON.stringify(input),
    }),
  );
});

it("bounds a missing correction response and reports outcome unknown with the original operation intact", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockImplementation(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetch);
  const result = expect(
    correctEncounterNote("e-1", input, "original-key"),
  ).rejects.toMatchObject({ code: "CLINICAL_WRITE_OUTCOME_UNKNOWN" });
  await vi.advanceTimersByTimeAsync(30_000);
  await result;
  expect(fetch.mock.calls[0]?.[1].signal.aborted).toBe(true);
  expect(fetch.mock.calls[0]?.[1].headers["Idempotency-Key"]).toBe(
    "original-key",
  );
});
it.each([
  {
    encounterId: "e-other",
    formalState: "confirmed",
    confirmation: { currentRevisionNo: 1 },
  },
  {
    encounterId: "e-1",
    formalState: "blocked",
    confirmation: { currentRevisionNo: 1 },
  },
  {
    encounterId: "e-1",
    formalState: "confirmed",
    confirmation: { currentRevisionNo: 0 },
  },
])("rejects a mismatched or non-advancing correction receipt", async (note) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(note)));
  await expect(correctEncounterNote("e-1", input, "key")).rejects.toMatchObject(
    { code: "INVALID_CORRECTION_RESPONSE" },
  );
});
it("does not accept revision history for another encounter", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: { revisions: [{ encounterId: "other", revisionNo: 1 }] },
        }),
        { status: 200 },
      ),
    ),
  );
  await expect(getEncounterNoteRevisions("e-1")).rejects.toMatchObject({
    code: "INVALID_CORRECTION_RESPONSE",
  });
});
