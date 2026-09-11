import { describe, expect, it } from "vitest";
import type { AllergyDto, VitalSignDto } from "./clinical-records.js";
import {
  conditionRecordInputSchema,
  projectClinicalHistory,
  projectHistorySection,
  isConfirmedAllergyFact,
  isConfirmedConditionFact,
  type ConditionDto,
} from "./clinical-history.js";

const confirmedAllergy: AllergyDto = {
  id: "allergy-1",
  version: "1",
  clinicalStatus: "active",
  verificationStatus: "confirmed",
  code: [{ system: "http://snomed.info/sct", code: "227493005" }],
  recordedDate: "2026-09-05T09:00:00.000Z",
  recorderReference: "PractitionerRole/role-1",
  noKnownAllergy: false,
};

const unconfirmedAllergy: AllergyDto = {
  ...confirmedAllergy,
  id: "allergy-2",
  verificationStatus: "unconfirmed",
};

const nka: AllergyDto = {
  ...confirmedAllergy,
  id: "nka-1",
  noKnownAllergy: true,
  code: [{ system: "http://snomed.info/sct", code: "716186003" }],
};

const finalVital: VitalSignDto = {
  id: "obs-1",
  version: "1",
  status: "final",
  code: "8310-5",
  value: 36.5,
  unit: "Cel",
  effectiveDateTime: "2026-09-05T10:00:00.000Z",
  performerReference: "PractitionerRole/role-1",
};

describe("clinical history projection", () => {
  it.each([
    { clinicalStatus: "inactive", verificationStatus: "confirmed" },
    { clinicalStatus: "active", verificationStatus: "provisional" },
    { clinicalStatus: "recurrence", verificationStatus: "differential" },
  ])("rejects non-final condition confirmation input %#", (statuses) => {
    expect(
      conditionRecordInputSchema.safeParse({
        encounterId: "encounter-1",
        code: [{ system: "http://hl7.org/fhir/sid/icd-10", code: "I10" }],
        ...statuses,
      }).success,
    ).toBe(false);
  });

  it("never treats an empty allergy set as no-known-allergy", () => {
    const view = projectClinicalHistory({
      patientId: "patient-1",
      encounterId: "encounter-1",
      allergies: { items: [] },
      conditions: { items: [] },
      vitalSigns: { items: [] },
    });
    expect(view.allergies).toEqual({
      availability: "NO_CONFIRMED_RECORD",
      items: [],
    });
    expect(view.allergies.items.some((item) => item.noKnownAllergy)).toBe(
      false,
    );
    expect(view.overallAvailability).toBe("NO_CONFIRMED_RECORD");
  });

  it("keeps confirmed NKA distinct from an empty history", () => {
    expect(isConfirmedAllergyFact(nka)).toBe(true);
    const view = projectClinicalHistory({
      patientId: "patient-1",
      encounterId: "encounter-1",
      allergies: { items: [nka] },
      conditions: { items: [] },
      vitalSigns: { items: [] },
    });
    expect(view.allergies.availability).toBe("CONFIRMED_FACT");
    expect(view.allergies.items).toEqual([nka]);
  });

  it("marks unconfirmed-only allergies as partial data without promoting them", () => {
    const section = projectHistorySection({
      items: [unconfirmedAllergy],
      isConfirmed: isConfirmedAllergyFact,
    });
    expect(section).toEqual({ availability: "PARTIAL_DATA", items: [] });
  });

  it("returns confirmed facts and partial data when unconfirmed records also exist", () => {
    const view = projectClinicalHistory({
      patientId: "patient-1",
      encounterId: "encounter-1",
      allergies: { items: [confirmedAllergy, unconfirmedAllergy] },
      conditions: { items: [] },
      vitalSigns: { items: [finalVital] },
    });
    expect(view.allergies.availability).toBe("PARTIAL_DATA");
    expect(view.allergies.items).toEqual([confirmedAllergy]);
    expect(view.vitalSigns.availability).toBe("CONFIRMED_FACT");
    expect(view.overallAvailability).toBe("PARTIAL_DATA");
  });

  it("never treats an empty or inactive condition set as disease-free", () => {
    const inactive: ConditionDto = {
      id: "condition-inactive",
      version: "1",
      clinicalStatus: "inactive",
      verificationStatus: "confirmed",
      code: [{ system: "http://snomed.info/sct", code: "38341003" }],
    };
    const unconfirmed: ConditionDto = {
      id: "condition-unconfirmed",
      version: "1",
      clinicalStatus: "active",
      verificationStatus: "unconfirmed",
      code: [{ system: "http://snomed.info/sct", code: "38341003" }],
    };
    expect(isConfirmedConditionFact(inactive)).toBe(false);
    expect(isConfirmedConditionFact(unconfirmed)).toBe(false);
    const empty = projectClinicalHistory({
      patientId: "patient-1",
      encounterId: "encounter-1",
      allergies: { items: [] },
      conditions: { items: [] },
      vitalSigns: { items: [] },
    });
    expect(empty.conditions).toEqual({
      availability: "NO_CONFIRMED_RECORD",
      items: [],
    });
    const inactiveOnly = projectClinicalHistory({
      patientId: "patient-1",
      encounterId: "encounter-1",
      allergies: { items: [] },
      conditions: { items: [inactive, unconfirmed] },
      vitalSigns: { items: [] },
    });
    expect(inactiveOnly.conditions).toEqual({
      availability: "PARTIAL_DATA",
      items: [],
    });
    expect(JSON.stringify(inactiveOnly)).not.toMatch(/无疾病|disease-free/);
  });

  it("does not invent UNKNOWN and marks failed sections unavailable", () => {
    const view = projectClinicalHistory({
      patientId: "patient-1",
      encounterId: "encounter-1",
      allergies: { unavailable: true, items: [confirmedAllergy] },
      conditions: { items: [] },
      vitalSigns: { items: [] },
    });
    expect(view.allergies).toEqual({
      availability: "NOT_AVAILABLE",
      items: [],
    });
    expect(view.overallAvailability).toBe("PARTIAL_DATA");
    expect(JSON.stringify(view)).not.toContain("UNKNOWN");
  });
});
