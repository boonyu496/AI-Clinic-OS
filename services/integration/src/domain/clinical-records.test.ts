import { describe, expect, it } from "vitest";
import {
  allergyCorrectionInputSchema,
  allergyRecordInputSchema,
  allergyVerificationInputSchema,
  assertEffectiveTimeAllowed,
  careEncounterIdSchema,
  parseIfMatchWeakEtag,
  safetyObservationRecordInputSchema,
  vitalSignCorrectionInputSchema,
  vitalSignInputSchema,
} from "./clinical-records.js";

describe("ACI-0114 clinical record contract", () => {
  it("accepts a clinician-confirmed NKA alone and rejects an empty safety submission", () => {
    expect(
      safetyObservationRecordInputSchema.safeParse({
        facts: [],
        noKnownAllergy: true,
      }).success,
    ).toBe(true);
    expect(
      safetyObservationRecordInputSchema.safeParse({ facts: [] }).success,
    ).toBe(false);
  });
  it.each([
    ["9279-1", "/min"],
    ["8867-4", "/min"],
    ["2708-6", "%"],
    ["8310-5", "Cel"],
    ["8302-2", "cm"],
    ["29463-7", "kg"],
  ])("accepts the frozen LOINC %s / UCUM %s pair", (code, unit) => {
    expect(
      vitalSignInputSchema.parse({
        code,
        unit,
        value: 12.5,
        effectiveDateTime: "2026-09-05T10:00:00.000Z",
      }),
    ).toMatchObject({ code, unit, value: 12.5 });
  });

  it("rejects implicit conversion, free-text units, NaN and Infinity", () => {
    for (const candidate of [
      { code: "8310-5", unit: "F", value: 98.6 },
      { code: "29463-7", unit: "kilograms", value: 60 },
      { code: "8867-4", unit: "/min", value: Number.NaN },
      { code: "8867-4", unit: "/min", value: Number.POSITIVE_INFINITY },
    ]) {
      expect(
        vitalSignInputSchema.safeParse({
          ...candidate,
          effectiveDateTime: "2026-09-05T10:00:00.000Z",
        }).success,
      ).toBe(false);
    }
  });

  it("requires a complete and unique systolic/diastolic blood-pressure pair", () => {
    const valid = {
      code: "85354-9",
      effectiveDateTime: "2026-09-05T10:00:00.000Z",
      components: [
        { code: "8480-6", unit: "mm[Hg]", value: 120 },
        { code: "8462-4", unit: "mm[Hg]", value: 80 },
      ],
    };
    expect(vitalSignInputSchema.safeParse(valid).success).toBe(true);
    expect(
      vitalSignInputSchema.safeParse({
        ...valid,
        components: [valid.components[0]],
      }).success,
    ).toBe(false);
    expect(
      vitalSignInputSchema.safeParse({
        ...valid,
        components: [valid.components[0], valid.components[0]],
      }).success,
    ).toBe(false);
  });

  it("rejects measurements more than five minutes in the future", () => {
    expect(() =>
      assertEffectiveTimeAllowed(
        "2026-09-05T10:05:00.000Z",
        new Date("2026-09-05T10:00:00.000Z"),
      ),
    ).not.toThrow();
    expect(() =>
      assertEffectiveTimeAllowed(
        "2026-09-05T10:05:00.001Z",
        new Date("2026-09-05T10:00:00.000Z"),
      ),
    ).toThrow(/五分钟/);
  });

  it("accepts bounded controlled allergy coding and rejects caller-supplied recorder/state", () => {
    expect(
      allergyRecordInputSchema.safeParse({
        coding: [
          {
            system: "http://snomed.info/sct",
            code: "227493005",
            display: "Cashew nuts",
          },
        ],
        recorder: "PractitionerRole/forged",
        verificationStatus: "confirmed",
      }).success,
    ).toBe(false);
    expect(
      allergyRecordInputSchema.safeParse({
        coding: [{ system: "http://snomed.info/sct", code: "227493005" }],
        type: "allergy",
      }).success,
    ).toBe(true);
  });

  it("rejects a payload that mixes canonical NKA with a concrete allergy coding", () => {
    expect(
      allergyRecordInputSchema.safeParse({
        coding: [
          { system: "http://snomed.info/sct", code: "716186003" },
          { system: "http://snomed.info/sct", code: "227493005" },
        ],
      }).success,
    ).toBe(false);
    expect(
      allergyRecordInputSchema.safeParse({
        coding: [{ system: "http://snomed.info/sct", code: "716186003" }],
      }).success,
    ).toBe(true);
  });

  it("requires a version and correction reason for verification decisions", () => {
    expect(
      allergyVerificationInputSchema.safeParse({
        action: "refute",
        version: "4",
        reason: "患者复核后排除",
      }).success,
    ).toBe(true);
    expect(
      allergyVerificationInputSchema.safeParse({
        action: "refute",
        version: "4",
      }).success,
    ).toBe(false);
  });

  it.each([
    "",
    " ",
    "version_4",
    'version"4',
    "version\\4",
    "version\n4",
    "a".repeat(65),
  ])("rejects an unsafe allergy verification version token %j", (version) => {
    expect(
      allergyVerificationInputSchema.safeParse({
        action: "confirm",
        version,
        reason: "医生复核确认",
      }).success,
    ).toBe(false);
  });

  it("validates care encounter identifiers strictly", () => {
    expect(careEncounterIdSchema.safeParse("enc-101").success).toBe(true);
    expect(careEncounterIdSchema.safeParse("enc.123").success).toBe(true);
    expect(careEncounterIdSchema.safeParse("").success).toBe(false);
    expect(careEncounterIdSchema.safeParse("enc/101").success).toBe(false);
    expect(careEncounterIdSchema.safeParse("a".repeat(65)).success).toBe(false);
  });

  it("parses and validates weak ETag strictly", () => {
    expect(parseIfMatchWeakEtag('W/"1"')).toBe("1");
    expect(parseIfMatchWeakEtag('W/"version-42"')).toBe("version-42");
    expect(() => parseIfMatchWeakEtag(undefined)).toThrow(/必须携带 If-Match/);
    expect(() => parseIfMatchWeakEtag('"1"')).toThrow(/单一弱 ETag/);
    expect(() => parseIfMatchWeakEtag('W/""')).toThrow(/单一弱 ETag/);
  });

  it("validates vital sign correction payloads for AMEND and ENTERED_IN_ERROR", () => {
    const validAmend = {
      action: "AMEND",
      reasonCode: "DATA_ENTRY_ERROR",
      replacement: {
        code: "8310-5",
        unit: "Cel",
        value: 36.8,
        effectiveDateTime: "2026-09-05T10:00:00.000Z",
      },
    };
    expect(vitalSignCorrectionInputSchema.safeParse(validAmend).success).toBe(
      true,
    );

    const validEnteredInError = {
      action: "ENTERED_IN_ERROR",
      reasonCode: "DEVICE_ERROR",
      reasonText: "体温计未校准",
    };
    expect(
      vitalSignCorrectionInputSchema.safeParse(validEnteredInError).success,
    ).toBe(true);

    const otherWithoutReason = {
      action: "ENTERED_IN_ERROR",
      reasonCode: "OTHER",
    };
    expect(
      vitalSignCorrectionInputSchema.safeParse(otherWithoutReason).success,
    ).toBe(false);
  });

  it("validates allergy correction payloads and rejects NKA in correction replacement", () => {
    const validAmend = {
      action: "AMEND",
      reasonCode: "PATIENT_CLARIFICATION",
      replacement: {
        coding: [{ system: "http://snomed.info/sct", code: "227493005" }],
      },
    };
    expect(allergyCorrectionInputSchema.safeParse(validAmend).success).toBe(
      true,
    );

    const amendWithNka = {
      action: "AMEND",
      reasonCode: "PATIENT_CLARIFICATION",
      replacement: {
        coding: [{ system: "http://snomed.info/sct", code: "716186003" }],
      },
    };
    expect(allergyCorrectionInputSchema.safeParse(amendWithNka).success).toBe(
      false,
    );

    const validEnteredInError = {
      action: "ENTERED_IN_ERROR",
      reasonCode: "DUPLICATE_RECORD",
    };
    expect(
      allergyCorrectionInputSchema.safeParse(validEnteredInError).success,
    ).toBe(true);
  });
});
