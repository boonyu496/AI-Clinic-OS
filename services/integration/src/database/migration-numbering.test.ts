import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const migrationsDirectory = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../migrations",
);

describe("integration migration numbering", () => {
  it("keeps shared 0004/0005 as catalog and inventory snapshots", () => {
    const names = readdirSync(migrationsDirectory)
      .filter((name) => name.endsWith(".sql"))
      .sort();

    expect(names).toContain("0004_create_drug_catalog_item.sql");
    expect(names).toContain("0005_create_inventory_status_snapshot.sql");
    expect(names.filter((name) => name.startsWith("0004_"))).toEqual([
      "0004_create_drug_catalog_item.sql",
    ]);
    expect(names.filter((name) => name.startsWith("0005_"))).toEqual([
      "0005_create_inventory_status_snapshot.sql",
    ]);
    expect(names.some((name) => name.includes("diagnosis_draft"))).toBe(false);
    expect(names).toContain("0014_create_drug_dose_profile.sql");
    expect(names).toContain(
      "0015_create_prescription_safety_evaluation_audit.sql",
    );
    expect(names.filter((name) => name.includes("prescription_draft"))).toEqual(
      [
        "0016_create_prescription_draft.sql",
        "0041_prescription_draft_copied_from.sql",
      ],
    );
    expect(names).toContain("0017_create_ops_today_task_projection.sql");
    expect(names).toContain("0022_create_billing_charge_and_stock_posting.sql");
    expect(names).toContain("0023_create_dispense_verification.sql");
    expect(names).toContain("0024_create_patient_confirmation_receipt.sql");
    expect(names).toContain("0025_create_ops_today_task_board_audit.sql");
    expect(names).toContain("0026_add_patient_confirmation_encounter_id.sql");
    expect(names).toContain("0027_create_appointment_workflow_audit.sql");
    expect(names).toContain("0028_create_follow_up_audit.sql");
    expect(names).toContain("0029_create_ops_inventory_reminder_audit.sql");
    expect(names).toContain("0036_clinical_drug_erp_item_mapping.sql");
    expect(names).toContain("0037_knowledge_source_catalog.sql");
    expect(names).toContain("0048_knowledge_reference_catalog.sql");
    expect(names).toContain("0049_knowledge_release_review_audit.sql");
    expect(names).toContain("0050_knowledge_release_review_decision_audit.sql");
    expect(names).toContain("0051_knowledge_retrieval_chunk.sql");
    expect(names).toContain("0052_clinic_medical_profile.sql");
    expect(names).toContain(
      "0053_clinic_medical_profile_operation_receipt.sql",
    );
    expect(names).toContain("0054_clinic_medical_profile_write_intent.sql");
    expect(names).toContain("0055_knowledge_clinic_formula_author_audit.sql");
    expect(names).toContain("0056_knowledge_clinic_formula_operation.sql");
    expect(names).toContain("0057_knowledge_clinic_formula_catalog_lock.sql");
    expect(names).toContain(
      "0058_knowledge_official_public_notice_license.sql",
    );
    expect(names).toContain("0059_knowledge_reference_drug_instruction.sql");
  });
});
