import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { evaluateKnowledgeSourceCatalog } from "./knowledge-source-catalog.js";

const cloudWorkflow = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "../../../../apps/doctor-web/e2e/cloud-full-workflow.spec.ts",
  ),
  "utf8",
);

describe("R8 synthetic P0 verification contracts", () => {
  it("keeps the cloud workflow covering the full visit path without auto-confirming formal acts", () => {
    for (const token of [
      "直接接诊",
      "确认正式病历",
      "确认签署当前诊断",
      "运行安全检查",
      "签署正式处方",
      "确认发药核验",
      "确认库存扣减",
      "创建收费单",
      "过账收费单",
      "全额现金结清",
      "完成接诊",
    ]) {
      expect(cloudWorkflow).toContain(token);
    }
    expect(cloudWorkflow).not.toMatch(/自动确认正式病历|auto-confirm note/i);
  });

  it("does not invent knowledge sources for an empty clinic catalog", () => {
    const view = evaluateKnowledgeSourceCatalog([]);
    expect(view.state).toBe("not-configured");
    expect(view.sources).toEqual([]);
    expect(view.abstention?.code).toBe("KNOWLEDGE_SOURCE_NOT_CONFIGURED");
  });
});
