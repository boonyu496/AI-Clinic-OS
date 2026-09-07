import { describe, expect, it } from "vitest";
import { ScribeNoteDraftGeneratorError } from "../../ports/scribe-note-draft-generator.js";
import { RuntimeLockedScribeNoteDraftGenerator } from "./runtime-locked-scribe-note-draft-generator.js";
import { SyntheticFakeScribeNoteDraftGenerator } from "./synthetic-fake-scribe-note-draft-generator.js";

const input = {
  tenantId: "tenant-a",
  clinicId: "clinic-a",
  encounterId: "enc-1",
  transcriptId: "transcript-1",
  correlationId: "11111111-1111-4111-8111-111111111111",
  spans: [
    {
      id: "span-1",
      speaker: "PATIENT" as const,
      text: "患者陈述合成测试内容。",
      uncertainty: "NONE" as const,
    },
    {
      id: "span-2",
      speaker: "DOCTOR" as const,
      text: "听不清的药名。",
      uncertainty: "UNRECOGNIZED" as const,
    },
  ],
};

describe("ACI-0119 scribe note draft generator seam", () => {
  it("fails closed without a selected runtime generator", async () => {
    const generator = new RuntimeLockedScribeNoteDraftGenerator();

    await expect(generator.generate(input)).rejects.toMatchObject({
      name: "ScribeNoteDraftGeneratorError",
      code: "NOTE_DRAFT_GENERATOR_UNAVAILABLE",
      retryable: false,
      manualWorkflowRequired: true,
    });
  });

  it("keeps unrecognized spans out of synthetic working-layer facts", async () => {
    const generator = new SyntheticFakeScribeNoteDraftGenerator();
    const result = await generator.generate(input);

    expect(result).toMatchObject({
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      provider: "SYNTHETIC_TEST_ONLY",
    });
    expect(result.fields).toEqual([
      {
        field: "CHIEF_COMPLAINT",
        text: "患者陈述合成测试内容。",
        sourceSpanIds: ["span-1"],
        uncertaintyPreserved: false,
      },
    ]);
    expect(generator.classification).toBe("SYNTHETIC_TEST_ONLY");
    expect(result).not.toBeInstanceOf(ScribeNoteDraftGeneratorError);
  });
});
