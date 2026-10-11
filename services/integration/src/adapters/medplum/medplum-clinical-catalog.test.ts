import type { Condition } from "@medplum/fhirtypes";
import { expect, it, vi } from "vitest";
import {
  MedplumClinicalGateway,
  type MedplumTransport,
} from "./medplum-clinical-gateway.js";
import {
  formalFixture,
  scope,
  principal,
} from "../../application/diagnosis-catalog-formal.test-fixtures.js";
import { CONDITION_CATALOG_SELECTION_EXTENSION } from "../../domain/diagnosis-catalog-admission.js";

it.each([
  "valid",
  "missingVersion",
  "wrongVersion",
  "missingSelection",
  "wrongSelection",
  "wrongDisplay",
  "duplicateSelection",
])("FHIR contract preserves exact catalog provenance: %s", async (mode) => {
  const f = formalFixture();
  let submitted: Condition | undefined;
  const conditionalCreateCondition = vi
    .fn()
    .mockImplementation(async (input: Condition) => {
      submitted = structuredClone(input);
      const result = structuredClone(input);
      result.id = "fixture-condition";
      result.meta = { ...result.meta, versionId: "1" };
      if (mode === "missingVersion") delete result.code!.coding![0]!.version;
      if (mode === "wrongVersion") result.code!.coding![0]!.version = "old";
      if (mode === "missingSelection") delete result.extension;
      if (mode === "wrongSelection")
        result.extension![0]!.valueString = JSON.stringify({
          ...f.selection,
          sourceRow: f.selection.sourceRow + 1,
        });
      if (mode === "wrongDisplay") result.code!.coding![0]!.display = "changed";
      if (mode === "duplicateSelection")
        result.extension!.push(result.extension![0]!);
      return result;
    });
  const gateway = new MedplumClinicalGateway(
    { conditionalCreateCondition } as unknown as MedplumTransport,
    "urn:fixture:patient-number",
  );
  const result = gateway.createCondition({
    context: scope,
    patientId: "fixture-patient",
    actor: {
      id: principal.id,
      role: "DOCTOR",
      practitionerRoleReference: "PractitionerRole/SYNTHETIC-role",
    },
    condition: {
      encounterId: "fixture-encounter",
      code: f.code,
      clinicalStatus: "active",
      verificationStatus: "confirmed",
      catalogSelection: f.selection,
    },
    idempotencyReference: "a".repeat(64),
  });
  if (mode === "valid") {
    await expect(result).resolves.toMatchObject({
      catalogSelection: f.selection,
      code: [{ ...f.code[0], version: f.release.datasetVersion }],
    });
    expect(submitted!.extension![0]!.url).toBe(
      CONDITION_CATALOG_SELECTION_EXTENSION,
    );
    expect(JSON.parse(submitted!.extension![0]!.valueString!)).toEqual(
      f.selection,
    );
    expect(conditionalCreateCondition).toHaveBeenCalledOnce();
  } else
    await expect(result).rejects.toMatchObject({
      code: "CLINICAL_PLATFORM_INVALID_RESPONSE",
    });
});
