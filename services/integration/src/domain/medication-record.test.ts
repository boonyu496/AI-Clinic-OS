import { describe, expect, it } from "vitest";
import {
  isConfirmedActiveMedicationFact,
  isUncodedActiveMedicationFact,
  type MedicationRequestDto,
} from "./medication-record.js";

describe("isConfirmedActiveMedicationFact", () => {
  it("returns true for active medication request with valid drugCode", () => {
    const med: MedicationRequestDto = {
      id: "mr-1",
      status: "active",
      drugCode: "SYN.AMOX",
      drugDisplayName: "阿莫西林胶囊",
    };
    expect(isConfirmedActiveMedicationFact(med)).toBe(true);
  });

  it("returns false when status is not active", () => {
    const statuses = [
      "completed",
      "cancelled",
      "entered-in-error",
      "stopped",
      "draft",
      "on-hold",
      "unknown",
    ];
    for (const status of statuses) {
      expect(
        isConfirmedActiveMedicationFact({
          id: `mr-${status}`,
          status,
          drugCode: "SYN.AMOX",
        }),
      ).toBe(false);
    }
  });

  it("returns false when drugCode is empty or whitespace", () => {
    expect(
      isConfirmedActiveMedicationFact({
        id: "mr-empty",
        status: "active",
        drugCode: "",
      }),
    ).toBe(false);
    expect(
      isConfirmedActiveMedicationFact({
        id: "mr-space",
        status: "active",
        drugCode: "   ",
      }),
    ).toBe(false);
  });
});

describe("isUncodedActiveMedicationFact", () => {
  it("returns true for active medication with empty or missing drugCode", () => {
    expect(
      isUncodedActiveMedicationFact({
        id: "mr-1",
        status: "active",
        drugCode: "",
      }),
    ).toBe(true);
    expect(
      isUncodedActiveMedicationFact({
        id: "mr-2",
        status: "active",
        drugCode: "   ",
      }),
    ).toBe(true);
  });

  it("returns false for active medication with valid drugCode", () => {
    expect(
      isUncodedActiveMedicationFact({
        id: "mr-3",
        status: "active",
        drugCode: "AMOX",
      }),
    ).toBe(false);
  });

  it("returns false for non-active medication even if uncoded", () => {
    expect(
      isUncodedActiveMedicationFact({
        id: "mr-4",
        status: "completed",
        drugCode: "",
      }),
    ).toBe(false);
  });
});
