import { describe, expect, it } from "vitest";
import { ClinicApiError, type PrescriptionLineInput } from "../api/clinic-api";
import {
  canDeleteDraftLine,
  canPutDraftLines,
  draftDeleteOperationKey,
  draftSyncReceipt,
  isDefinitePrescriptionWriteRejection,
  remainingDraftLines,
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
    expect(
      draftSyncReceipt({
        loadState: "unverifiable",
        updatedAt: "2026-09-17 20:01",
      }),
    ).toEqual({
      label: visibleDraftCopy.outcomeUnknown,
      confirmed: false,
    });
    expect(draftSyncReceipt({ loadState: "ready" }).label).not.toContain(
      "14:12",
    );
  });

  it("counts draft lines and never treats an empty remainder as writable", () => {
    expect(visibleDraftLineCount(null)).toBe(0);
    expect(canPutDraftLines([])).toBe(false);
    expect(canPutDraftLines([sampleLine])).toBe(true);
    expect(
      remainingDraftLines(
        [
          sampleLine,
          {
            ...sampleLine,
            lineId: "b",
            catalogItemId: "c2",
            drugCode: "IBU",
            drugDisplayName: "布洛芬",
          },
        ],
        "a",
      ).map((line) => line.lineId),
    ).toEqual(["b"]);
    expect(canPutDraftLines(remainingDraftLines([sampleLine], "a"))).toBe(
      false,
    );
  });

  it("disables last-line, signed, declined and locked deletes", () => {
    expect(
      canDeleteDraftLine({ status: "DRAFT_AI_GENERATED", lineCount: 1 }),
    ).toEqual({
      allowed: false,
      reason: visibleDraftCopy.lastLineDeleteDisabled,
    });
    expect(canDeleteDraftLine({ status: "SIGNED", lineCount: 2 })).toEqual({
      allowed: false,
      reason: visibleDraftCopy.signedReadOnly,
    });
    expect(canDeleteDraftLine({ status: "DECLINED", lineCount: 2 })).toEqual({
      allowed: false,
      reason: visibleDraftCopy.signedReadOnly,
    });
    expect(
      canDeleteDraftLine({
        status: "DRAFT",
        lineCount: 2,
        writeLocked: true,
      }),
    ).toEqual({
      allowed: false,
      reason: visibleDraftCopy.outcomeUnknown,
    });
    expect(canDeleteDraftLine({ status: "DRAFT", lineCount: 2 })).toEqual({
      allowed: true,
    });
  });

  it("keeps a stable delete key and distinguishes 4xx from unknown outcomes", () => {
    expect(draftDeleteOperationKey("enc-7", "line-a", 3)).toBe(
      "rx-del:enc-7:line-a:v3",
    );
    expect(draftDeleteOperationKey("enc-7", "line-a", 3)).toBe(
      draftDeleteOperationKey("enc-7", "line-a", 3),
    );
    expect(
      isDefinitePrescriptionWriteRejection(
        new ClinicApiError("VALIDATION_ERROR", "至少一行"),
      ),
    ).toBe(true);
    expect(
      isDefinitePrescriptionWriteRejection(
        new ClinicApiError("PRESCRIPTION_VERSION_CONFLICT", "版本冲突"),
      ),
    ).toBe(true);
    expect(
      isDefinitePrescriptionWriteRejection(
        new ClinicApiError("REQUEST_FAILED", "超时"),
      ),
    ).toBe(false);
    expect(isDefinitePrescriptionWriteRejection(new TypeError("fetch"))).toBe(
      false,
    );
  });
});
