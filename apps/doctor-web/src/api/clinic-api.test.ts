import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getClinicalHistory,
  searchDiagnosisCodes,
  generateDiagnosisCodeCandidates,
} from "./clinic-api";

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
                      version: "7",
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
      version: "7",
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

describe("diagnosis catalog API mapping", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps active catalog hits without inventing codes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: {
              catalog: {
                availability: "READY",
                message: "检索现行启用版本的编码与名称。",
                items: [
                  {
                    system: "urn:ai-clinic:nhc-icd10-clinical:2.0",
                    version: "2022-summary",
                    code: "I25.103",
                    display: "冠状动脉粥样硬化性心脏病",
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    await expect(searchDiagnosisCodes("心脏病")).resolves.toMatchObject({
      availability: "READY",
      items: [
        {
          code: "I25.103",
          display: "冠状动脉粥样硬化性心脏病",
        },
      ],
    });
  });
});

describe("diagnosis coding candidate API mapping", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps L3 candidates as draft-only blocked results", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: {
              candidates: {
                draftOnly: true,
                formalState: "blocked",
                outcome: "READY",
                message: "编码候选",
                runId: "run-1",
                items: [
                  {
                    id: "0",
                    name: "急性上呼吸道感染",
                    evidenceQuote: "咳嗽3天",
                    evidenceField: "subjective",
                    catalogBound: true,
                    code: "J06.900",
                    display: "急性上呼吸道感染",
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    await expect(
      generateDiagnosisCodeCandidates("encounter-1", {
        subjective: "咳嗽3天",
      }),
    ).resolves.toMatchObject({
      draftOnly: true,
      formalState: "blocked",
      items: [{ code: "J06.900", catalogBound: true }],
    });
  });
});
