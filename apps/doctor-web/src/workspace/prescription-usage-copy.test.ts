import { describe, expect, it } from "vitest";
import {
  fixedDailyAdministrations,
  suggestedDispenseTotal,
} from "./prescription-usage-copy";

describe("suggestedDispenseTotal", () => {
  it("multiplies a confirmed count by a fixed daily frequency and days", () => {
    expect(
      suggestedDispenseTotal({
        doseAmount: "1",
        doseUnit: "mL",
        frequency: "bid",
        durationDays: "5",
        dispensingUnit: "mL",
      }),
    ).toEqual({ quantity: "10", unitLabel: "毫升" });
  });

  it("keeps decimal scale without inventing a pack size", () => {
    expect(
      suggestedDispenseTotal({
        doseAmount: "0.5",
        doseUnit: "mL",
        frequency: "tid",
        durationDays: "4",
        dispensingUnit: "mL",
      }),
    ).toEqual({ quantity: "6", unitLabel: "毫升" });
  });

  it("does not guess when dose and dispensing units differ", () => {
    expect(
      suggestedDispenseTotal({
        doseAmount: "500",
        doseUnit: "mg",
        frequency: "tid",
        durationDays: "5",
        dispensingUnit: "capsule",
      }),
    ).toBeUndefined();
  });

  it("does not guess as-needed frequencies", () => {
    expect(fixedDailyAdministrations("prn")).toBeUndefined();
    expect(
      suggestedDispenseTotal({
        doseAmount: "1",
        doseUnit: "mL",
        frequency: "prn",
        durationDays: "5",
        dispensingUnit: "mL",
      }),
    ).toBeUndefined();
  });
});
