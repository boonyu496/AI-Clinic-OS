import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

describe("W01 accepted integration composition", () => {
  it("wires the real proposer in both actual assembly entries", () => {
    for (const file of [
      "services/integration/src/server.ts",
      "services/integration/src/routes/medication-candidates.ts",
    ]) {
      expect(read(file)).toContain(
        "new KnowledgeBasedMedicationCandidateProposer()",
      );
      expect(read(file)).not.toContain(
        "new SyntheticMedicationCandidateProposer()",
      );
    }
  });
  it("retains scope, CAS, interruption and explicit PostgreSQL types in phone binding", () => {
    const text = read(
      "services/integration/src/database/clinical-scribe-capture-repository.ts",
    );
    for (const token of [
      "active_encounter_id=$4::varchar",
      "active_patient_label=$5::varchar",
      "binding_version=binding_version+1",
      "CAPTURE_ENCOUNTER_BOUND",
      "CAPTURE_INTERRUPTED",
      "FOR UPDATE",
    ])
      expect(text).toContain(token);
  });
  it("includes both accepted CSS blocks instead of replacing one with the other", () => {
    const css = read("apps/doctor-web/src/styles.css");
    for (const token of [
      ".drug-dialog-footer",
      ".drug-intake-ocr-dialog__body",
      ".h5-scribe-page",
      ".h5-safety-notice",
      ".medical-prescription-pad",
    ])
      expect(css).toContain(token);
  });
  it("keeps knowledge migration additive and preserves the expense migration", () => {
    expect(
      read("services/integration/migrations/0064_create_billing_expense.sql"),
    ).toContain("CREATE TABLE");
    expect(
      read(
        "services/integration/migrations/0076_knowledge_tcm_clinical_evidence.sql",
      ),
    ).toContain("ALTER TABLE knowledge_reference_drug");
    expect(
      read(
        "services/integration/migrations/0075_clinical_scribe_binding_safety.sql",
      ),
    ).toContain("binding_version");
  });
  it("does not regress candidate quantity back to a fixed one or remove formal print totals", () => {
    const candidates = read(
      "services/integration/src/routes/medication-candidates.ts",
    );
    expect(candidates).toContain("calculateExpectedLineQuantity(");
    expect(candidates).not.toContain('totalQuantity: "1"');
    const print = read("services/integration/src/domain/prescription-print.ts");
    expect(print).toContain("line.totalQuantity");
    expect(print).toContain("line.dispensingUnitLabel");
    expect(print).toContain("large_font");
  });
});
