import { describe, expect, it } from "vitest";
import {
  assertFollowUpDueAt,
  assertFollowUpTransitionAllowed,
  followUpCompleteInputSchema,
  followUpCreateInputSchema,
} from "./follow-up.js";

describe("follow-up domain", () => {
  it("accepts only offset due times and bounded coded reasons", () => {
    expect(
      followUpCreateInputSchema.parse({
        patientId: "patient-1",
        encounterId: "encounter-1",
        dueAt: "2026-09-13T09:00:00+08:00",
        reasonCode: "RESULT_REVIEW",
      }).reasonCode,
    ).toBe("RESULT_REVIEW");
    expect(() =>
      followUpCreateInputSchema.parse({
        patientId: "patient-1",
        encounterId: "encounter-1",
        dueAt: "2026-09-13T09:00:00",
        reasonCode: "FREE_TEXT",
      }),
    ).toThrow();
  });

  it("rejects past or unreasonably distant follow-up times", () => {
    const now = new Date("2026-09-12T02:00:00.000Z");
    expect(() => assertFollowUpDueAt("2026-09-12T01:54:59.000Z", now)).toThrow(
      "不能早于",
    );
    expect(() => assertFollowUpDueAt("2027-09-14T02:00:00.000Z", now)).toThrow(
      "超出",
    );
  });

  it("only transitions requested tasks while allowing exact replay", () => {
    expect(() =>
      assertFollowUpTransitionAllowed("requested", "completed"),
    ).not.toThrow();
    expect(() =>
      assertFollowUpTransitionAllowed("completed", "completed"),
    ).not.toThrow();
    expect(() =>
      assertFollowUpTransitionAllowed("completed", "cancelled"),
    ).toThrow("当前随访状态");
  });

  it("accepts opaque FHIR version tokens but not weak ETags", () => {
    expect(
      followUpCompleteInputSchema.parse({ expectedVersion: "v1.alpha-7" }),
    ).toEqual({
      expectedVersion: "v1.alpha-7",
    });
    expect(() =>
      followUpCompleteInputSchema.parse({ expectedVersion: 'W/"7"' }),
    ).toThrow();
  });
});
