import { describe, expect, it, vi } from "vitest";
import { InMemoryDiagnosisCodeCandidateRunRepository } from "../adapters/construction/in-memory-diagnosis-code-candidate-run-repository.js";
import { InMemoryDiagnosisCodeCatalogRepository } from "../adapters/construction/in-memory-diagnosis-code-catalog-repository.js";
import { DiagnosisCandidateGeneratorError } from "../ports/diagnosis-code-candidate-generator.js";
import { DiagnosisCodeCandidateApplication } from "./diagnosis-code-candidate-application.js";

const context = { tenantId: "tenant-a", clinicId: "clinic-a" };

function catalogWithUri() {
  const catalog = new InMemoryDiagnosisCodeCatalogRepository();
  catalog.seedActive([
    { code: "J06.900", display: "急性上呼吸道感染" },
    { code: "J03.900", display: "急性扁桃体炎" },
    { code: "J02.900", display: "急性咽炎" },
  ]);
  return catalog;
}

describe("DiagnosisCodeCandidateApplication", () => {
  it("abstains without calling the model when the note is empty", async () => {
    const generator = { generate: vi.fn() };
    const runs = new InMemoryDiagnosisCodeCandidateRunRepository();
    const app = new DiagnosisCodeCandidateApplication({
      catalog: catalogWithUri(),
      runs,
      generator,
    });
    const result = await app.generate({
      context,
      encounterId: "enc-1",
      doctorId: "doc-1",
      idempotencyKey: "idem-empty",
      correlationId: "c-1",
      subjective: "未提及",
      objective: "",
    });
    expect(result).toMatchObject({
      draftOnly: true,
      formalState: "blocked",
      outcome: "ABSTAINED",
      items: [],
    });
    expect(generator.generate).not.toHaveBeenCalled();
    expect(runs.runs).toHaveLength(1);
  });

  it("does not invent codes when no active catalog exists", async () => {
    const generator = { generate: vi.fn() };
    const app = new DiagnosisCodeCandidateApplication({
      catalog: new InMemoryDiagnosisCodeCatalogRepository(),
      runs: new InMemoryDiagnosisCodeCandidateRunRepository(),
      generator,
    });
    const result = await app.generate({
      context,
      encounterId: "enc-1",
      doctorId: "doc-1",
      idempotencyKey: "idem-catalog",
      correlationId: "c-1",
      subjective: "咳嗽3天",
      objective: "咽充血",
    });
    expect(result.outcome).toBe("UNAVAILABLE");
    expect(result.items).toEqual([]);
    expect(generator.generate).not.toHaveBeenCalled();
  });

  it("binds catalog codes and discards model-supplied codes and unsupported quotes", async () => {
    const generator = {
      generate: vi.fn().mockResolvedValue({
        provider: "DEEPSEEK",
        model: "deepseek-chat",
        promptVersion: "diagnosis-code-candidate-v1",
        payload: {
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
              name: "J99.999",
              evidenceQuote: "咳嗽3天",
              field: "subjective",
            },
            {
              name: "心肌梗死",
              evidenceQuote: "压榨性胸痛",
              field: "subjective",
            },
          ],
        },
      }),
    };
    const app = new DiagnosisCodeCandidateApplication({
      catalog: catalogWithUri(),
      runs: new InMemoryDiagnosisCodeCandidateRunRepository(),
      generator,
    });
    const result = await app.generate({
      context,
      encounterId: "enc-1",
      doctorId: "doc-1",
      idempotencyKey: "idem-bind",
      correlationId: "c-1",
      subjective: "咳嗽3天，发热",
      objective: "咽充血，双侧扁桃体II度肿大",
    });
    expect(result.outcome).toBe("READY");
    expect(result.items.map((item) => item.code)).toEqual([
      "J06.900",
      "J03.900",
    ]);
    expect(result.items.every((item) => item.catalogBound)).toBe(true);
  });

  it("keeps the manual workflow available when the model is down", async () => {
    const app = new DiagnosisCodeCandidateApplication({
      catalog: catalogWithUri(),
      runs: new InMemoryDiagnosisCodeCandidateRunRepository(),
      generator: {
        generate: vi
          .fn()
          .mockRejectedValue(
            new DiagnosisCandidateGeneratorError("GENERATOR_UNAVAILABLE", true),
          ),
      },
    });
    const result = await app.generate({
      context,
      encounterId: "enc-1",
      doctorId: "doc-1",
      idempotencyKey: "idem-down",
      correlationId: "c-1",
      subjective: "咳嗽3天",
    });
    expect(result.outcome).toBe("UNAVAILABLE");
    expect(result.items).toEqual([]);
  });

  it("adds a red-flag banner without turning it into a diagnosis", async () => {
    const app = new DiagnosisCodeCandidateApplication({
      catalog: catalogWithUri(),
      runs: new InMemoryDiagnosisCodeCandidateRunRepository(),
      generator: {
        generate: vi.fn().mockResolvedValue({
          provider: "DEEPSEEK",
          model: "deepseek-chat",
          promptVersion: "diagnosis-code-candidate-v1",
          payload: {
            impressions: [
              {
                name: "急性上呼吸道感染",
                evidenceQuote: "咳嗽3天",
                field: "subjective",
              },
            ],
          },
        }),
      },
    });
    const result = await app.generate({
      context,
      encounterId: "enc-1",
      doctorId: "doc-1",
      idempotencyKey: "idem-flag",
      correlationId: "c-1",
      subjective: "咳嗽3天，呼吸困难",
    });
    expect(result.redFlagWarning).toMatch(/急症/);
    expect(result.items[0]?.code).toBe("J06.900");
  });
});
