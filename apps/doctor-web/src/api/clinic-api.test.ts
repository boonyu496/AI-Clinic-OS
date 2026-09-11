import { afterEach, describe, expect, it, vi } from "vitest";
import { getClinicalHistory } from "./clinic-api";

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
