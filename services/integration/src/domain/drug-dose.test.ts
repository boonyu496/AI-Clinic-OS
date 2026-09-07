import { describe, expect, it } from "vitest";
import { parseDrugDoseProfile } from "./drug-dose.js";

describe("drug dose profile", () => {
  it("accepts an explicit clinical strength per dispensing unit", () => {
    expect(
      parseDrugDoseProfile({
        strengthAmount: "500",
        strengthUnit: "mg",
        dispensingUnit: "capsule",
      }),
    ).toEqual({
      strengthAmount: "500",
      strengthUnit: "mg",
      dispensingUnit: "capsule",
    });
  });

  it("rejects binary-float style and non-positive amounts", () => {
    expect(() =>
      parseDrugDoseProfile({
        strengthAmount: "1e-3",
        strengthUnit: "mg",
        dispensingUnit: "tablet",
      }),
    ).toThrowError();
    expect(() =>
      parseDrugDoseProfile({
        strengthAmount: "0",
        strengthUnit: "mg",
        dispensingUnit: "tablet",
      }),
    ).toThrowError();
    expect(() =>
      parseDrugDoseProfile({
        strengthAmount: "-1",
        strengthUnit: "mg",
        dispensingUnit: "tablet",
      }),
    ).toThrowError();
  });

  it("canonicalizes NUMERIC trailing zeros without inventing a value", () => {
    expect(
      parseDrugDoseProfile({
        strengthAmount: "500.000000",
        strengthUnit: "mg",
        dispensingUnit: "capsule",
      }).strengthAmount,
    ).toBe("500");
  });

  it("rejects unknown units instead of guessing", () => {
    expect(() =>
      parseDrugDoseProfile({
        strengthAmount: "5",
        strengthUnit: "UNKNOWN_UNIT",
        dispensingUnit: "tablet",
      }),
    ).toThrowError();
  });

  it("rejects binary floating-point numbers", () => {
    expect(() =>
      parseDrugDoseProfile({
        strengthAmount: 500,
        strengthUnit: "mg",
        dispensingUnit: "capsule",
      }),
    ).toThrowError();
  });
});
