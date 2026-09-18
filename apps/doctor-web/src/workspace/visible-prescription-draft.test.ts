import { describe, expect, it } from "vitest";
import type { PrescriptionLineInput } from "../api/clinic-api";
import { encounterDraftWriteCopy } from "../api/encounter-draft-write-gate";
import {
  canPutDraftLines,
  draftSyncReceipt,
  visibleDraftCopy,
  visibleDraftLineCount,
} from "./visible-prescription-draft";

const sampleLine: PrescriptionLineInput = {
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
};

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

  it("does not restore a confirmed green receipt from an old GET while writes are locked", () => {
    expect(
      draftSyncReceipt({
        loadState: "ready",
        updatedAt: "2026-09-17 20:01",
        writeLocked: true,
      }),
    ).toEqual({
      label: encounterDraftWriteCopy.blocked,
      confirmed: false,
    });
    expect(
      draftSyncReceipt({
        loadState: "unverifiable",
        updatedAt: "2026-09-17 20:01",
      }),
    ).toEqual({
      label: encounterDraftWriteCopy.blocked,
      confirmed: false,
    });
  });

  it("counts draft lines and never treats an empty remainder as writable", () => {
    expect(visibleDraftLineCount(null)).toBe(0);
    expect(canPutDraftLines([])).toBe(false);
    expect(canPutDraftLines([sampleLine])).toBe(true);
  });
});
