import { describe, expect, it } from "vitest";
import {
  bindImpressionToCatalog,
  detectDiagnosisRedFlags,
  hasUsableDiagnosisNote,
  llmDiagnosisImpressionSchema,
  sanitizeLlmImpressions,
  usableClinicalText,
} from "./diagnosis-code-candidates.js";

describe("diagnosis code candidate domain", () => {
  it("treats empty or placeholder notes as unusable", () => {
    expect(hasUsableDiagnosisNote("", "")).toBe(false);
    expect(hasUsableDiagnosisNote("未提及", "未提供")).toBe(false);
    expect(usableClinicalText("咳嗽3天。")).toBe("咳嗽3天。");
    expect(hasUsableDiagnosisNote("咳嗽3天", "")).toBe(true);
  });

  it("keeps impressions only when evidence is a substring of the stated field", () => {
    const payload = llmDiagnosisImpressionSchema.parse({
      impressions: [
        {
          name: "急性上呼吸道感染",
          evidenceQuote: "咳嗽3天",
          field: "subjective",
        },
        {
          name: "急性扁桃体炎",
          evidenceQuote: "双侧扁桃体II度肿大",
          field: "objective",
        },
        {
          name: "心肌梗死",
          evidenceQuote: "压榨性胸痛",
          field: "subjective",
        },
        {
          name: "J06.900",
          evidenceQuote: "咳嗽3天",
          field: "subjective",
        },
      ],
    });
    expect(
      sanitizeLlmImpressions({
        payload,
        subjective: "咳嗽3天，低热",
        objective: "咽充血，双侧扁桃体II度肿大，未见脓点",
      }).map((item) => item.name),
    ).toEqual(["急性上呼吸道感染", "急性扁桃体炎"]);
  });

  it("rejects extra LLM keys such as invented codes", () => {
    expect(() =>
      llmDiagnosisImpressionSchema.parse({
        impressions: [
          {
            name: "急性上呼吸道感染",
            evidenceQuote: "咳嗽3天",
            field: "subjective",
            code: "FAKE.999",
          },
        ],
      }),
    ).toThrow();
  });

  it("binds catalog names and leaves unmatched names unbound", () => {
    const catalog = [
      { code: "J06.900", display: "急性上呼吸道感染" },
      { code: "J03.900", display: "急性扁桃体炎" },
    ];
    expect(bindImpressionToCatalog("急性上呼吸道感染", catalog)).toEqual({
      catalogBound: true,
      code: "J06.900",
      display: "急性上呼吸道感染",
    });
    expect(bindImpressionToCatalog("不明热", catalog)).toMatchObject({
      catalogBound: false,
    });
  });

  it("flags emergency phrases without turning them into a diagnosis", () => {
    expect(detectDiagnosisRedFlags("咳嗽伴呼吸困难")).toEqual(["呼吸困难"]);
    expect(detectDiagnosisRedFlags("咽痛三天")).toEqual([]);
  });
});
