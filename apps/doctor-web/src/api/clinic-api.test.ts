import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyMedicationCandidate,
  ClinicApiError,
  getClinicalHistory,
  confirmEncounterCondition,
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

describe("W04 original diagnosis confirmation key and response identity", () => {
  afterEach(() => vi.unstubAllGlobals());
  const input = {
    code: [{ system: "http://hl7.org/fhir/sid/icd-10", code: "I10" }],
  };
  const item = () => ({
    id: "condition-original",
    version: "7",
    encounterId: "enc-1",
    verificationStatus: "confirmed",
    clinicalStatus: "active",
    code: input.code,
  });
  it("passes the retained original key rather than generating a replacement", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { item: item() } }), {
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await confirmEncounterCondition(
      "enc-1",
      input,
      "condition-original-operation",
    );
    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          "Idempotency-Key": "condition-original-operation",
        }),
      }),
    );
  });
  it.each(["encounter", "namespace", "state", "version", "coding"])(
    "cannot label an unverifiable response as confirmed: %s",
    async (field) => {
      const result = item();
      if (field === "encounter") result.encounterId = "enc-2";
      if (field === "namespace")
        result.code = [{ system: "unverified-system", code: "I10" }];
      if (field === "state") result.verificationStatus = "provisional";
      if (field === "version") result.version = "";
      if (field === "coding") result.code = [];
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ data: { item: result } }), {
            status: 200,
          }),
        ),
      );
      await expect(
        confirmEncounterCondition(
          "enc-1",
          input,
          "condition-original-operation",
        ),
      ).rejects.toMatchObject({
        code: "CLINICAL_CONFIRMATION_RESPONSE_UNVERIFIED",
      });
    },
  );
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

  function applySuccess(encounterId = "encounter-7") {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          signed: false,
          draftOnly: true,
          formalState: "blocked",
          prescription: {
            id: "rx-1",
            encounterId,
            version: 1,
          },
        },
      }),
    };
  }

  function putSuccess(encounterId = "encounter-7") {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          prescription: {
            id: "rx-1",
            encounterId,
            version: 1,
            lines: [sampleLine],
          },
        },
      }),
    };
  }

  it("keeps the original apply key after 503 REQUEST_FAILED and refuses a new key", async () => {
    const keys: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/apply")) {
        keys.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
        return {
          ok: false,
          status: 503,
          json: async () => ({
            error: { code: "REQUEST_FAILED", message: "upstream unavailable" },
          }),
        };
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const originalKey = "l4-apply:encounter-7:l4-ok:nonce-503";
    await expect(
      applyMedicationCandidate("encounter-7", "l4-ok", originalKey),
    ).rejects.toMatchObject({
      name: "ClinicApiError",
      code: "REQUEST_FAILED",
      status: 503,
    });
    expect(getEncounterDraftWriteGate("encounter-7")).toMatchObject({
      operationKey: originalKey,
      phase: "unverifiable",
    });
    await expect(
      applyMedicationCandidate(
        "encounter-7",
        "l4-ok",
        "l4-apply:encounter-7:l4-ok:nonce-new",
      ),
    ).rejects.toMatchObject({
      name: "ClinicApiError",
      code: DRAFT_WRITE_OUTCOME_UNKNOWN,
    });
    expect(keys).toEqual([originalKey]);
  });

  it("treats a fuzzy 409 as unknown and does not clear the lock", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/apply")) {
        return {
          ok: false,
          status: 409,
          json: async () => ({
            error: {
              code: "PRESCRIPTION_VERSION_CONFLICT",
              message: "version conflict",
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
        "l4-ok",
        "l4-apply:encounter-7:l4-ok:nonce-fuzzy",
      ),
    ).rejects.toMatchObject({
      name: "ClinicApiError",
      code: "PRESCRIPTION_VERSION_CONFLICT",
      status: 409,
    });
    expect(getEncounterDraftWriteGate("encounter-7")?.phase).toBe(
      "unverifiable",
    );
  });

  it("sends client expectedVersion in the apply JSON body", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/apply")) {
        expect(init?.body).toBe(JSON.stringify({ expectedVersion: 3 }));
        return applySuccess();
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    await applyMedicationCandidate(
      "encounter-7",
      "l4-ok",
      "l4-apply:encounter-7:l4-ok:nonce-version",
      3,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clears the lock after definite unbound and forbidden pre-write rejections", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/l4-unbound/apply")) {
        return {
          ok: false,
          status: 409,
          json: async () => ({
            error: {
              code: "MEDICATION_CANDIDATE_CATALOG_UNBOUND",
              message: "未绑定",
            },
          }),
        };
      }
      if (String(url).includes("/l4-forbidden/apply")) {
        return {
          ok: false,
          status: 403,
          json: async () => ({
            error: {
              code: "MEDICATION_CANDIDATE_ACCESS_FORBIDDEN",
              message: "越权",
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
        "l4-unbound",
        "l4-apply:encounter-7:l4-unbound:nonce",
      ),
    ).rejects.toMatchObject({
      code: "MEDICATION_CANDIDATE_CATALOG_UNBOUND",
    });
    expect(getEncounterDraftWriteGate("encounter-7")).toBeNull();
    await expect(
      applyMedicationCandidate(
        "encounter-7",
        "l4-forbidden",
        "l4-apply:encounter-7:l4-forbidden:nonce",
      ),
    ).rejects.toMatchObject({
      code: "MEDICATION_CANDIDATE_ACCESS_FORBIDDEN",
    });
    expect(getEncounterDraftWriteGate("encounter-7")).toBeNull();
  });

  it("does not treat 200 {data:null} as apply success or clear the lock", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/apply")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: null }),
        };
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      applyMedicationCandidate(
        "encounter-7",
        "l4-ok",
        "l4-apply:encounter-7:l4-ok:nonce-null",
      ),
    ).rejects.toMatchObject({
      name: "ClinicApiError",
      code: DRAFT_WRITE_OUTCOME_UNKNOWN,
    });
    expect(getEncounterDraftWriteGate("encounter-7")?.operationKey).toBe(
      "l4-apply:encounter-7:l4-ok:nonce-null",
    );
  });

  it("does not treat signed:true apply JSON as success", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/apply")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              signed: true,
              draftOnly: true,
              formalState: "blocked",
              prescription: {
                id: "rx-1",
                encounterId: "encounter-7",
                version: 1,
              },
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
        "l4-ok",
        "l4-apply:encounter-7:l4-ok:nonce-signed",
      ),
    ).rejects.toMatchObject({ code: DRAFT_WRITE_OUTCOME_UNKNOWN });
    expect(getEncounterDraftWriteGate("encounter-7")?.phase).toBe(
      "unverifiable",
    );
  });

  it("occupies the encounter before a draft PUT so a delayed PUT cannot interleave with apply", async () => {
    let releasePut: (() => void) | undefined;
    let resolvePutStarted: (() => void) | undefined;
    const putStarted = new Promise<void>((resolve) => {
      resolvePutStarted = resolve;
    });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (
        String(url).includes("/prescription-draft") &&
        init?.method === "PUT"
      ) {
        resolvePutStarted?.();
        await new Promise<void>((resolve) => {
          releasePut = resolve;
        });
        return putSuccess();
      }
      if (String(url).includes("/apply")) {
        throw new Error("apply must not run while PUT is in flight");
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const putPromise = savePrescriptionDraft(
      "encounter-7",
      [sampleLine],
      "rx-draft-inflight",
    );
    await putStarted;
    await expect(
      applyMedicationCandidate(
        "encounter-7",
        "l4-ok",
        "l4-apply:encounter-7:l4-ok:nonce-interleave",
      ),
    ).rejects.toMatchObject({ code: DRAFT_WRITE_OUTCOME_UNKNOWN });
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes("/apply")),
    ).toBe(false);
    releasePut?.();
    await expect(putPromise).resolves.toMatchObject({ id: "rx-1" });
    expect(getEncounterDraftWriteGate("encounter-7")).toBeNull();
  });

  it("blocks a draft PUT while apply is in flight", async () => {
    let releaseApply: (() => void) | undefined;
    let resolveApplyStarted: (() => void) | undefined;
    const applyStarted = new Promise<void>((resolve) => {
      resolveApplyStarted = resolve;
    });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/apply")) {
        resolveApplyStarted?.();
        await new Promise<void>((resolve) => {
          releaseApply = resolve;
        });
        return applySuccess();
      }
      if (
        String(url).includes("/prescription-draft") &&
        init?.method === "PUT"
      ) {
        throw new Error("PUT must not run while apply is in flight");
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const applyPromise = applyMedicationCandidate(
      "encounter-7",
      "l4-ok",
      "l4-apply:encounter-7:l4-ok:nonce-hold",
    );
    await applyStarted;
    await expect(
      savePrescriptionDraft("encounter-7", [sampleLine], "rx-draft-blocked"),
    ).rejects.toMatchObject({ code: DRAFT_WRITE_OUTCOME_UNKNOWN });
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes("/prescription-draft"),
      ),
    ).toBe(false);
    releaseApply?.();
    await expect(applyPromise).resolves.toMatchObject({
      signed: false,
      draftOnly: true,
      formalState: "blocked",
    });
  });

  it("refuses a second apply while the first is in flight", async () => {
    let releaseFirst: (() => void) | undefined;
    let resolveFirstStarted: (() => void) | undefined;
    const firstStarted = new Promise<void>((resolve) => {
      resolveFirstStarted = resolve;
    });
    const keys: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/apply")) {
        keys.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
        resolveFirstStarted?.();
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
        return applySuccess();
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const first = applyMedicationCandidate(
      "encounter-7",
      "l4-ok",
      "l4-apply:encounter-7:l4-ok:nonce-a",
    );
    await firstStarted;
    await expect(
      applyMedicationCandidate(
        "encounter-7",
        "l4-ok",
        "l4-apply:encounter-7:l4-ok:nonce-b",
      ),
    ).rejects.toMatchObject({ code: DRAFT_WRITE_OUTCOME_UNKNOWN });
    expect(keys).toEqual(["l4-apply:encounter-7:l4-ok:nonce-a"]);
    releaseFirst?.();
    await first;
    expect(getEncounterDraftWriteGate("encounter-7")).toBeNull();
  });

  it("keeps a lost PUT receipt unverifiable and blocks later apply", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (
        String(url).includes("/prescription-draft") &&
        init?.method === "PUT"
      ) {
        throw new TypeError("Failed to fetch");
      }
      if (String(url).includes("/apply")) {
        throw new Error("locked encounter must not apply");
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      savePrescriptionDraft("encounter-7", [sampleLine], "rx-draft-lost"),
    ).rejects.toBeInstanceOf(TypeError);
    expect(getEncounterDraftWriteGate("encounter-7")).toMatchObject({
      kind: "rx-draft",
      operationKey: "rx-draft-lost",
      phase: "unverifiable",
    });
    await expect(
      applyMedicationCandidate(
        "encounter-7",
        "l4-ok",
        "l4-apply:encounter-7:l4-ok:nonce-after-put",
      ),
    ).rejects.toMatchObject({ code: DRAFT_WRITE_OUTCOME_UNKNOWN });
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes("/apply")),
    ).toBe(false);
  });
});

describe("patient name masking and capture device synchronization", () => {
  it("desensitizes Chinese patient names correctly", async () => {
    const { maskPatientName, maskPatientLabel } = await import("./clinic-api");
    expect(maskPatientName("王")).toBe("王*");
    expect(maskPatientName("张三")).toBe("张*");
    expect(maskPatientName("李小明")).toBe("李*明");
    expect(maskPatientName("欧阳修远")).toBe("欧**远");
    expect(maskPatientName("已脱敏*")).toBe("已***");
    expect(maskPatientName("")).toBe("");

    expect(maskPatientLabel("张三")).toBe("张*");
    expect(maskPatientLabel("李小明 · 男 38岁")).toBe("李*明 · 男 38岁");
    expect(maskPatientLabel("欧阳修远 · 门诊")).toBe("欧**远 · 门诊");
  });

  it("sends active encounter and desensitized label to backend", async () => {
    const { setActiveClinicalScribeEncounter } = await import("./clinic-api");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            device: {
              id: "device-1",
              state: "READY",
              activeEncounterId: "enc-1",
              activePatientLabel: "张*",
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const device = await setActiveClinicalScribeEncounter({
      deviceId: "device-1",
      expectedBindingVersion: 0,
      encounterId: "enc-1",
      patientLabel: "张*",
    });

    expect(device).toMatchObject({
      id: "device-1",
      activeEncounterId: "enc-1",
      activePatientLabel: "张*",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(
        "/v1/clinical-scribe/capture-devices/active-encounter",
      ),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          deviceId: "device-1",
          expectedBindingVersion: 0,
          encounterId: "enc-1",
          patientLabel: "张*",
        }),
      }),
    );
  });
});

it("masks the entire Unicode name and drops narrative suffixes", async () => {
  const { maskPatientName, maskPatientLabel } = await import("./clinic-api");
  expect(maskPatientName("张 强")).toBe("张*");
  expect(maskPatientName("𠮷三")).toBe("𠮷*");
  expect(maskPatientLabel("John Smith")).toBe("J*******h");
  expect(maskPatientLabel("张强 · 李明身份证123")).toBe("张*");
  expect(maskPatientLabel("张强*")).toBe("张**");
});
