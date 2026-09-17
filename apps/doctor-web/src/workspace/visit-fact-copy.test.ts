import { describe, expect, it } from "vitest";
import {
  factSectionLines,
  lastHistoryEncounterLabel,
  visitFactCopy,
} from "./visit-fact-copy";

describe("visit fact copy", () => {
  it("keeps empty chronic and allergy sections as not established", () => {
    expect(
      factSectionLines(
        "ready",
        { availability: "NO_CONFIRMED_RECORD", items: [] },
        visitFactCopy.noCondition,
      ),
    ).toEqual([visitFactCopy.noCondition]);
    expect(
      factSectionLines(
        "ready",
        { availability: "NO_CONFIRMED_RECORD", items: [] },
        visitFactCopy.noAllergy,
      ),
    ).toEqual([visitFactCopy.noAllergy]);
    expect(
      factSectionLines("loading", undefined, visitFactCopy.noCondition),
    ).toEqual([visitFactCopy.loading]);
    expect(
      factSectionLines("error", undefined, visitFactCopy.noAllergy),
    ).toEqual([visitFactCopy.unavailable]);
  });

  it("renders confirmed facts instead of fixtures when they exist", () => {
    expect(
      factSectionLines(
        "ready",
        {
          availability: "CONFIRMED_FACT",
          items: [{ id: "c1", summary: "2型糖尿病", statusLabel: "已确认" }],
        },
        visitFactCopy.noCondition,
      ),
    ).toEqual(["2型糖尿病 (已确认)"]);
  });

  it("disables history copy even when a prior encounter exists", () => {
    expect(lastHistoryEncounterLabel([])).toEqual({
      dateLabel: null,
      copyEnabled: false,
      copyReason: visitFactCopy.copyDisabled,
    });
    expect(visitFactCopy.noSafetyPassFromEmpty).toContain("不能解释为未见禁忌");
    expect(visitFactCopy.noSafetyPassFromEmpty).not.toBe(
      "依据已确认事实，未见禁忌用药与重复用药阻断。",
    );
    expect(
      lastHistoryEncounterLabel([
        {
          id: "enc-old",
          status: "finished",
          startedAt: "2026-08-15T00:00:00.000Z",
          draftStatus: "no-working-draft",
        },
      ]),
    ).toEqual({
      dateLabel: null,
      copyEnabled: false,
      copyReason: visitFactCopy.copyDisabled,
    });
    expect(
      lastHistoryEncounterLabel(
        [
          {
            id: "enc-old",
            status: "finished",
            startedAt: "2026-08-15T00:00:00.000Z",
            draftStatus: "no-working-draft",
          },
        ],
        { signedAt: "2026-08-16T00:00:00.000Z" },
      ).dateLabel,
    ).toBe("2026-08-16T00:00:00.000Z");
  });
});
