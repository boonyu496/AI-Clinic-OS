import { describe, expect, it } from "vitest";
import type { ClinicalHistoryView } from "../api/clinic-api";
import {
  confirmedConditionsForEncounter,
  diagnosisWorkflowDisplayState,
} from "./ui-helpers";

function history(input?: {
  availability?: ClinicalHistoryView["conditions"]["availability"];
  encounterId?: string;
  factEncounterId?: string;
}): ClinicalHistoryView {
  return {
    patientId: "patient-1",
    encounterId: input?.encounterId ?? "encounter-current",
    overallAvailability: input?.availability ?? "NO_CONFIRMED_RECORD",
    allergies: { availability: "NO_CONFIRMED_RECORD", items: [] },
    conditions: {
      availability: input?.availability ?? "NO_CONFIRMED_RECORD",
      items: input?.factEncounterId
        ? [
            {
              id: "condition-1",
              encounterId: input.factEncounterId,
              summary: "合成诊断",
              statusLabel: "已确认",
              verificationStatus: "confirmed",
              clinicalStatus: "active",
              coding: [
                {
                  system: "http://hl7.org/fhir/sid/icd-10",
                  code: "I10",
                },
              ],
            },
          ]
        : [],
    },
    vitalSigns: { availability: "NO_CONFIRMED_RECORD", items: [] },
  };
}

describe("diagnosis workflow display state", () => {
  it("confirms only an exact current-Encounter condition fact", () => {
    expect(
      diagnosisWorkflowDisplayState({
        encounterId: "encounter-current",
        history: history({
          availability: "CONFIRMED_FACT",
          factEncounterId: "encounter-current",
        }),
        loadState: "ready",
      }),
    ).toBe("confirmed");
  });

  it("does not promote a historical or unbound condition", () => {
    expect(
      diagnosisWorkflowDisplayState({
        encounterId: "encounter-current",
        history: history({
          availability: "CONFIRMED_FACT",
          factEncounterId: "encounter-history",
        }),
        loadState: "ready",
      }),
    ).toBe("not-recorded");
    expect(
      diagnosisWorkflowDisplayState({
        encounterId: "encounter-current",
        history: history({ availability: "CONFIRMED_FACT" }),
        loadState: "ready",
      }),
    ).toBe("not-recorded");
  });

  it("preserves standard codes only for confirmed active current-Encounter conditions", () => {
    const current = history({
      availability: "CONFIRMED_FACT",
      factEncounterId: "encounter-current",
    });
    current.conditions.items.push({
      id: "condition-provisional",
      encounterId: "encounter-current",
      summary: "待确认诊断",
      statusLabel: "待确认",
      verificationStatus: "provisional",
      clinicalStatus: "active",
      coding: [{ system: "http://hl7.org/fhir/sid/icd-10", code: "J06.9" }],
    });

    expect(
      confirmedConditionsForEncounter(current, "encounter-current").flatMap(
        (item) => item.coding?.map((coding) => coding.code) ?? [],
      ),
    ).toEqual(["I10"]);
  });

  it("keeps partial, unavailable, and mismatched responses fail-closed", () => {
    expect(
      diagnosisWorkflowDisplayState({
        encounterId: "encounter-current",
        history: history({ availability: "PARTIAL_DATA" }),
        loadState: "ready",
      }),
    ).toBe("partial");
    expect(
      diagnosisWorkflowDisplayState({
        encounterId: "encounter-current",
        history: undefined,
        loadState: "error",
      }),
    ).toBe("unavailable");
    expect(
      diagnosisWorkflowDisplayState({
        encounterId: "encounter-current",
        history: history({ encounterId: "encounter-other" }),
        loadState: "ready",
      }),
    ).toBe("unavailable");
  });
});
