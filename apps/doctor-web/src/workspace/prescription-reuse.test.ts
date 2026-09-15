import { describe, expect, it } from "vitest";
import {
  frequentCatalogPins,
  mergeCopiedHistoryLines,
  copiedFromTrace,
  MIXED_COPY_SOURCE_MESSAGE,
  toReuseLine,
} from "./prescription-reuse";

const amoxicillin = {
  lineId: "old-1",
  catalogItemId: "drug-amox",
  drugCode: "AMXL",
  drugDisplayName: "阿莫西林胶囊 0.25 g",
  allergenCodes: ["PENICILLIN"],
  doseAmount: "1",
  doseUnit: "unit" as const,
  route: "oral" as const,
  frequency: "tid" as const,
  durationDays: "5",
  totalQuantity: "15",
  dispensingUnit: "capsule" as const,
};

describe("prescription reuse", () => {
  it("copies usage into a new line id and does not keep the signed line id", () => {
    const copied = toReuseLine(amoxicillin, "new-1");
    expect(copied.lineId).toBe("new-1");
    expect(copied.lineId).not.toBe(amoxicillin.lineId);
    expect(copied.doseAmount).toBe("1");
    expect(copied.catalogItemId).toBe("drug-amox");
  });

  it("derives frequent catalog pins without repeating the same drug", () => {
    const pins = frequentCatalogPins([
      {
        encounterId: "enc-old",
        prescriptionId: "rx-1",
        version: 2,
        lines: [amoxicillin, { ...amoxicillin, lineId: "old-2" }],
      },
    ]);
    expect(pins).toEqual([
      {
        catalogItemId: "drug-amox",
        drugCode: "AMXL",
        drugDisplayName: "阿莫西林胶囊 0.25 g",
        allergenCodes: ["PENICILLIN"],
      },
    ]);
  });

  it("replaces a blank current row and refuses to exceed the draft line limit", () => {
    const merged = mergeCopiedHistoryLines(
      [{ catalogItemId: "", drugDisplayName: "" }],
      [{ catalogItemId: "drug-amox", drugDisplayName: "阿莫西林胶囊 0.25 g" }],
    );
    expect(merged).toEqual({
      ok: true,
      lines: [
        { catalogItemId: "drug-amox", drugDisplayName: "阿莫西林胶囊 0.25 g" },
      ],
    });
    const tooMany = mergeCopiedHistoryLines(
      Array.from({ length: 19 }, (_, index) => ({
        catalogItemId: `drug-${index}`,
        drugDisplayName: `药 ${index}`,
      })),
      [
        { catalogItemId: "a", drugDisplayName: "A" },
        { catalogItemId: "b", drugDisplayName: "B" },
      ],
    );
    expect(tooMany.ok).toBe(false);
  });

  it("summarizes the persisted copy source without calling it a signature", () => {
    expect(
      copiedFromTrace({
        encounterId: "encounter-old",
        prescriptionId: "rx-old",
        version: 4,
      }),
    ).toBe("来源就诊 encounter-old，处方 rx-old，版本 4");
  });

  it("keeps mixed-copy guidance as a traceability error, not a signature", () => {
    expect(MIXED_COPY_SOURCE_MESSAGE).toMatch(/来源无法追溯/);
  });
});
