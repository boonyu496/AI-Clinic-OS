import { describe, expect, it } from "vitest";
import {
  draftSyncReceipt,
  remainingDraftLines,
  visibleDraftCopy,
  visibleDraftLineCount,
} from "./visible-prescription-draft";

describe("visible prescription draft helpers", () => {
  it("does not invent a sync clock when the draft receipt is missing", () => {
    expect(draftSyncReceipt({ loadState: "loading" })).toEqual({
      label: visibleDraftCopy.loading,
      confirmed: false,
    });
    expect(draftSyncReceipt({ loadState: "ready" })).toEqual({
      label: visibleDraftCopy.unsynced,
      confirmed: false,
    });
    expect(draftSyncReceipt({ loadState: "error" })).toEqual({
      label: visibleDraftCopy.unsynced,
      confirmed: false,
    });
    expect(
      draftSyncReceipt({
        loadState: "ready",
        updatedAt: "2026-09-17 20:01",
      }),
    ).toEqual({
      label: "草稿已同步 2026-09-17 20:01",
      confirmed: true,
    });
    expect(draftSyncReceipt({ loadState: "ready" }).label).not.toContain(
      "14:12",
    );
  });

  it("counts draft lines and deletes through remaining lines", () => {
    expect(visibleDraftLineCount(null)).toBe(0);
    expect(
      remainingDraftLines(
        [
          {
            lineId: "a",
            catalogItemId: "c1",
            drugCode: "PARA",
            drugDisplayName: "对乙酰氨基酚",
            allergenCodes: [],
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "3",
            totalQuantity: "9",
            dispensingUnit: "tablet",
          },
          {
            lineId: "b",
            catalogItemId: "c2",
            drugCode: "IBU",
            drugDisplayName: "布洛芬",
            allergenCodes: [],
            doseAmount: "200",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "3",
            totalQuantity: "9",
            dispensingUnit: "tablet",
          },
        ],
        "a",
      ).map((line) => line.lineId),
    ).toEqual(["b"]);
  });
});
