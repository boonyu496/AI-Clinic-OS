import { describe, expect, it } from "vitest";
import {
  draftDockLabel,
  summarizeVisitSafety,
  vitalPillsFromHistory,
} from "./visit-v4-status";

describe("visit V4 status wiring", () => {
  it("does not invent vital-sign numbers when none are confirmed", () => {
    expect(
      vitalPillsFromHistory("ready", {
        availability: "NO_CONFIRMED_RECORD",
        items: [],
      }),
    ).toEqual({
      kind: "status",
      message: "未建立已确认生命体征",
    });
  });

  it("surfaces confirmed vital summaries instead of demo pills", () => {
    const result = vitalPillsFromHistory("ready", {
      availability: "CONFIRMED_FACT",
      items: [
        {
          id: "bp-1",
          summary: "血压 120mm[Hg] / 80mm[Hg]",
          statusLabel: "final",
        },
        {
          id: "hr-1",
          summary: "8867-4 78/min",
          statusLabel: "final",
        },
      ],
    });
    expect(result).toEqual({
      kind: "pills",
      pills: [
        {
          id: "bp-1",
          text: "血压 120mm[Hg] / 80mm[Hg]",
          highlight: true,
        },
        {
          id: "hr-1",
          text: "8867-4 78/min",
          highlight: false,
        },
      ],
    });
  });

  it("never reports a 3/3 safety pass before evaluation", () => {
    const summary = summarizeVisitSafety({
      historyState: "ready",
      allergies: { availability: "NO_CONFIRMED_RECORD", items: [] },
      dispenseState: "not-ready",
    });
    expect(summary.overallLabel).toContain("不会显示安全通过");
    expect(summary.overallTone).not.toBe("success");
    expect(summary.structuredClearance).toBeUndefined();
    expect(summary.dimensions.map((item) => item.statusLabel)).toEqual([
      "未评估",
      "未评估",
      "待发药核验",
    ]);
  });

  it("keeps inventory out of a clinical pass even when safety engine passes", () => {
    const summary = summarizeVisitSafety({
      historyState: "ready",
      allergies: {
        availability: "CONFIRMED_FACT",
        items: [{ id: "alg-1", summary: "青霉素", statusLabel: "已确认" }],
      },
      safety: {
        dirty: false,
        unavailable: false,
        evaluation: { overallOutcome: "PASS", findings: [] },
        snapshot: {
          capturedAt: "2026-09-15T00:00:00.000Z",
          timeZone: "Asia/Shanghai",
          families: [],
          incompleteFamilies: [],
          coverageComplete: true,
          inputHash: "hash",
        },
      },
      dispenseState: "not-ready",
    });
    expect(summary.overallLabel).toBe("确定性安全检查通过。库存仍待发药核验。");
    expect(summary.structuredClearance).toBe(
      "适用规则已覆盖，没有阻断，没有弃答。",
    );
    expect(summary.overallLabel).not.toMatch(/全部检测通过|3\/3/);
    expect(summary.dimensions[2]?.statusLabel).toBe("待发药核验");
    expect(summary.dimensions[2]?.detail).toContain("库存不参与临床建议");
  });

  it("labels unsaved drafts without claiming live cloud sync", () => {
    expect(draftDockLabel("unsaved", true)).toBe("有未保存的病历或处方草稿");
    expect(draftDockLabel("saved", false)).toBe("病历草稿已保存");
  });
});
