import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());
describe("original Quick Visit operation recovery", () => {
  it("retains original receipt/key after lost response, blocks other writes and recovers read-only", async () => {
    const api = await import("./clinic-api");
    const gate = await import("./encounter-start-recovery");
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("connection lost"))
      .mockResolvedValueOnce(
        response({
          data: {
            status: "SUCCEEDED",
            encounter: {
              id: "e1",
              patientId: "p1",
              status: "in-progress",
              startedAt: "2026-09-27T00:00:00Z",
            },
          },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    await expect(
      api.startEncounter(
        "p1",
        "123e4567-e89b-42d3-a456-426614174000",
        "original-key-01",
      ),
    ).rejects.toThrow("connection lost");
    expect(gate.readPendingEncounterStart()).toMatchObject({
      patientId: "p1",
      idempotencyKey: "original-key-01",
      state: "OUTCOME_UNKNOWN",
    });
    await expect(
      api.startEncounter(
        "p2",
        "123e4567-e89b-42d3-a456-426614174001",
        "new-key-02",
      ),
    ).rejects.toMatchObject({ code: "ENCOUNTER_START_OUTCOME_UNKNOWN" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await api.reconcilePendingEncounterStart()).toMatchObject({
      status: "SUCCEEDED",
      encounter: { patientId: "p1" },
    });
    expect(fetch.mock.calls[1]![0]).toBe("/api/v1/encounters/start/reconcile");
    expect(fetch.mock.calls[1]![1].headers["Idempotency-Key"]).toBe(
      "original-key-01",
    );
    expect(gate.readPendingEncounterStart()).toBeUndefined();
  });
  it("absence permits only exact original retry, never a new UUID", async () => {
    const api = await import("./clinic-api");
    const gate = await import("./encounter-start-recovery");
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(Error("lost"))
      .mockResolvedValueOnce(response({ data: { status: "CONFIRMED_ABSENT" } }))
      .mockResolvedValueOnce(
        response({
          data: {
            encounter: {
              id: "e1",
              patientId: "p1",
              status: "in-progress",
              startedAt: "2026-09-27T00:00:00Z",
            },
          },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    await expect(
      api.startEncounter(
        "p1",
        "123e4567-e89b-42d3-a456-426614174000",
        "original-key-03",
      ),
    ).rejects.toThrow();
    await api.reconcilePendingEncounterStart();
    expect(gate.readPendingEncounterStart()?.state).toBe("RETRY_ORIGINAL");
    await expect(
      api.startEncounter(
        "p1",
        "123e4567-e89b-42d3-a456-426614174000",
        "changed-key-04",
      ),
    ).rejects.toThrow();
    await api.retryPendingEncounterStart();
    expect(fetch.mock.calls[2]![1].headers["Idempotency-Key"]).toBe(
      "original-key-03",
    );
    expect(gate.readPendingEncounterStart()).toBeUndefined();
  });
  it("commit-unknown confirmation retains its original key and recovers the original receipt", async () => {
    const api = await import("./clinic-api");
    const gate = await import("./encounter-start-recovery");
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        response(
          {
            error: {
              code: "PATIENT_CONFIRMATION_OUTCOME_UNKNOWN",
              message: "unknown",
            },
          },
          503,
        ),
      )
      .mockResolvedValueOnce(
        response({
          data: {
            status: "SUCCEEDED",
            confirmation: {
              id: "123e4567-e89b-42d3-a456-426614174000",
              patientId: "p1",
              expiresAt: "2026-09-27T23:59:59Z",
            },
          },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    await expect(
      api.confirmPatient("p1", "confirmation-key-05"),
    ).rejects.toMatchObject({ code: "PATIENT_CONFIRMATION_OUTCOME_UNKNOWN" });
    expect(gate.readPendingEncounterStart()).toMatchObject({
      phase: "PATIENT_CONFIRM",
      idempotencyKey: "confirmation-key-05",
    });
    await expect(
      api.registerPatient({ name: "Synthetic" }, "register-key-06"),
    ).rejects.toThrow();
    await api.reconcilePendingEncounterStart();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(gate.readPendingEncounterStart()).toBeUndefined();
  });
  it("definite binding audit rollback clears the UI gate", async () => {
    const api = await import("./clinic-api");
    const gate = await import("./encounter-start-recovery");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        response(
          {
            error: {
              code: "PATIENT_CONFIRMATION_BINDING_AUDIT_FAILED",
              message: "audit failed",
            },
          },
          503,
        ),
      ),
    );
    await expect(
      api.startEncounter(
        "p1",
        "123e4567-e89b-42d3-a456-426614174000",
        "audit-key-07",
      ),
    ).rejects.toThrow();
    expect(gate.readPendingEncounterStart()).toBeUndefined();
  });
  it("invalid success or reconciliation payload never clears uncertainty", async () => {
    const api = await import("./clinic-api");
    const gate = await import("./encounter-start-recovery");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        response({
          data: {
            encounter: {
              id: "e1",
              patientId: "p2",
              status: "in-progress",
              startedAt: "2026-09-27T00:00:00Z",
            },
          },
        }),
      ),
    );
    await expect(
      api.startEncounter(
        "p1",
        "123e4567-e89b-42d3-a456-426614174000",
        "invalid-key-08",
      ),
    ).rejects.toMatchObject({ code: "ENCOUNTER_START_OUTCOME_UNKNOWN" });
    expect(gate.readPendingEncounterStart()?.state).toBe("OUTCOME_UNKNOWN");
  });
});
