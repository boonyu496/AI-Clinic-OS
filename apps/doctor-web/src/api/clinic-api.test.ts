import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyMedicationCandidate,
  ClinicApiError,
  getClinicalHistory,
  savePrescriptionDraft,
} from "./clinic-api";
import {
  DRAFT_WRITE_OUTCOME_UNKNOWN,
  getEncounterDraftWriteGate,
  resetEncounterDraftWriteGateForTests,
} from "./encounter-draft-write-gate";

describe("clinical history API mapping", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("preserves confirmed Condition status and standard coding for RX safety", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: {
              history: {
                patientId: "patient-1",
                encounterId: "encounter-1",
                overallAvailability: "CONFIRMED_FACT",
                allergies: { availability: "NO_CONFIRMED_RECORD", items: [] },
                conditions: {
                  availability: "CONFIRMED_FACT",
                  items: [
                    {
                      id: "condition-1",
                      encounterId: "encounter-1",
                      verificationStatus: "confirmed",
                      clinicalStatus: "active",
                      code: [
                        {
                          system: "http://hl7.org/fhir/sid/icd-10",
                          code: "I10",
                          display: "原发性高血压",
                        },
                      ],
                    },
                  ],
                },
                vitalSigns: { availability: "NO_CONFIRMED_RECORD", items: [] },
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const history = await getClinicalHistory("encounter-1");

    expect(history.conditions.items[0]).toMatchObject({
      encounterId: "encounter-1",
      statusLabel: "已确认",
      verificationStatus: "confirmed",
      clinicalStatus: "active",
      coding: [
        {
          system: "http://hl7.org/fhir/sid/icd-10",
          code: "I10",
          display: "原发性高血压",
        },
      ],
    });
  });
});

describe("encounter draft write API gate", () => {
  afterEach(() => {
    resetEncounterDraftWriteGateForTests();
    vi.unstubAllGlobals();
  });

  const sampleLine: Parameters<typeof savePrescriptionDraft>[1][number] = {
    lineId: "keep",
    catalogItemId: "c1",
    drugCode: "PARA",
    drugDisplayName: "对乙酰氨基酚",
    allergenCodes: [],
    doseAmount: "500",
    doseUnit: "mg",
    route: "oral",
    frequency: "tid",
    durationDays: "3",
    totalQuantity: "9",
    dispensingUnit: "tablet",
  };

  it("locks the encounter after a lost apply receipt and refuses a new key or draft PUT", async () => {
    const keys: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/apply")) {
        keys.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
        throw new TypeError("Failed to fetch");
      }
      if (
        String(url).includes("/prescription-draft") &&
        (init?.method === "PUT" || init?.method === "POST")
      ) {
        throw new Error("locked encounter must not PUT a draft");
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      applyMedicationCandidate(
        "encounter-7",
        "l4-ok",
        "l4-apply:encounter-7:l4-ok:nonce-a",
      ),
    ).rejects.toBeInstanceOf(TypeError);

    expect(getEncounterDraftWriteGate("encounter-7")?.phase).toBe(
      "unverifiable",
    );
    expect(keys).toEqual(["l4-apply:encounter-7:l4-ok:nonce-a"]);

    await expect(
      applyMedicationCandidate(
        "encounter-7",
        "l4-ok",
        "l4-apply:encounter-7:l4-ok:nonce-b",
      ),
    ).rejects.toMatchObject({
      name: "ClinicApiError",
      code: DRAFT_WRITE_OUTCOME_UNKNOWN,
    });
    await expect(
      savePrescriptionDraft("encounter-7", [sampleLine], "rx-draft-new"),
    ).rejects.toMatchObject({
      name: "ClinicApiError",
      code: DRAFT_WRITE_OUTCOME_UNKNOWN,
    });
    expect(keys).toEqual(["l4-apply:encounter-7:l4-ok:nonce-a"]);
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes("/prescription-draft"),
      ),
    ).toBe(false);
  });

  it("clears the lock after a definite 409 so a later operation may start", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/apply")) {
        return {
          ok: false,
          status: 409,
          json: async () => ({
            error: {
              code: "MEDICATION_CANDIDATE_BLOCKED",
              message: "已阻断，不可点选",
            },
          }),
        };
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      applyMedicationCandidate(
        "encounter-7",
        "l4-blocked",
        "l4-apply:encounter-7:l4-blocked:nonce-c",
      ),
    ).rejects.toBeInstanceOf(ClinicApiError);
    expect(getEncounterDraftWriteGate("encounter-7")).toBeNull();
  });
});
