import { describe, expect, it } from "vitest";
import {
  AppointmentRuleError,
  appointmentArrivalInputSchema,
  assertBookableStart,
  assertTransitionAllowed,
  clinicDateRange,
  scheduledEnd,
} from "./appointment.js";

describe("appointment domain", () => {
  it("computes the end time and Asia/Shanghai business-day bounds", () => {
    expect(scheduledEnd("2026-09-12T09:30:00+08:00", 30)).toBe(
      "2026-09-12T02:00:00.000Z",
    );
    expect(clinicDateRange("2026-09-12")).toEqual({
      start: "2026-09-11T16:00:00.000Z",
      end: "2026-09-12T16:00:00.000Z",
    });
  });

  it("rejects past or unreasonably distant bookings", () => {
    const now = new Date("2026-09-12T00:00:00.000Z");
    expect(() => assertBookableStart("2026-09-11T23:54:59Z", now)).toThrow(
      AppointmentRuleError,
    );
    expect(() => assertBookableStart("2027-09-14T00:00:00Z", now)).toThrow(
      "预约时间超出可安排范围",
    );
  });

  it("only transitions a booked appointment", () => {
    expect(() => assertTransitionAllowed("booked", "arrived")).not.toThrow();
    expect(() => assertTransitionAllowed("arrived", "arrived")).not.toThrow();
    expect(() => assertTransitionAllowed("arrived", "cancelled")).toThrow(
      "当前预约状态不允许",
    );
  });

  it("preserves safe opaque FHIR version tokens", () => {
    expect(
      appointmentArrivalInputSchema.parse({ expectedVersion: "v1.alpha-7" }),
    ).toEqual({ expectedVersion: "v1.alpha-7" });
    expect(() =>
      appointmentArrivalInputSchema.parse({ expectedVersion: 'W/"7"' }),
    ).toThrow();
  });
});
