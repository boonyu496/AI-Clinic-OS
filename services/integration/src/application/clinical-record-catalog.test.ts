import { expect, it, vi } from "vitest";
import {
  formalFixture,
  scope,
  principal,
} from "./diagnosis-catalog-formal.test-fixtures.js";
import { ClinicalRecordApplicationService } from "./clinical-record-application-service.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { ConditionDto } from "../domain/clinical-history.js";
import type { ClinicalWriteIntentRepository } from "../ports/clinical-write-intent-repository.js";

function conditionFixture() {
  const f = formalFixture();
  const actor = {
    id: principal.id,
    role: "DOCTOR" as const,
    practitionerRoleReference: "PractitionerRole/SYNTHETIC-role" as const,
  };
  const condition = {
    encounterId: "fixture-encounter",
    code: f.code,
    clinicalStatus: "active" as const,
    verificationStatus: "confirmed" as const,
    catalogSelection: f.selection,
  };
  const dto: ConditionDto = {
    id: "fixture-condition",
    version: "1",
    ...condition,
    code: f.code.map((c) => ({ ...c, version: f.selection.datasetVersion })),
  };
  const intents = {
    begin: vi.fn().mockResolvedValue({
      id: "fixture-intent",
      idempotencyReference: "a".repeat(64),
      isReplay: false,
      status: "PENDING",
    }),
    recordSuccess: vi.fn(),
    recordFailure: vi.fn(),
    markOutcomeUnknown: vi.fn(),
    listOutstanding: vi.fn(),
  } satisfies ClinicalWriteIntentRepository;
  const gateway = {
    assertEncounterScope: vi
      .fn()
      .mockResolvedValue({ patientId: "fixture-patient" }),
    createCondition: vi.fn().mockResolvedValue(dto),
    findConditionByIdempotencyReference: vi.fn().mockResolvedValue(dto),
  };
  const audit = { recordRead: vi.fn() };
  const service = new ClinicalRecordApplicationService({
    gateway: gateway as unknown as ClinicalRecordGateway,
    accessAuditRepository: audit,
    writeIntentRepository: intents,
    clinicMedicalProfileRepository: f.profiles,
    diagnosisCatalogFormalService: f.service,
  });
  const input = {
    context: scope,
    encounterId: condition.encounterId,
    principal,
    actor,
    correlationId: "fixture-corr",
    idempotencyKey: "fixture-condition-key",
    condition,
  };
  return {
    ...f,
    actor,
    condition,
    dto,
    intents,
    gateway,
    audit,
    clinicalService: service,
    input,
  };
}
it("confirms the selected official non-legacy code through the existing audited intent", async () => {
  const f = conditionFixture();
  expect(await f.clinicalService.confirmCondition(f.input)).toEqual(f.dto);
  expect(f.gateway.createCondition).toHaveBeenCalledWith(
    expect.objectContaining({ condition: f.condition }),
  );
  expect(f.intents.recordSuccess).toHaveBeenCalledWith(
    expect.objectContaining({
      eventType: "CONDITION_CONFIRMED",
      resourceId: "fixture-condition",
    }),
  );
});
it.each(["differentRole", "future"])(
  "blocks %s cosign before opening a clinical intent or writing FHIR",
  async (mode) => {
    const f = conditionFixture();
    f.cosigns.read.mockResolvedValue({
      ...f.cosign,
      ...(mode === "differentRole"
        ? { practitionerRoleReference: "PractitionerRole/SYNTHETIC-other" }
        : { reviewedAt: new Date(f.now.getTime() + 60000).toISOString() }),
    });
    await expect(
      f.clinicalService.confirmCondition(f.input),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED" });
    expect(f.intents.begin).not.toHaveBeenCalled();
    expect(f.gateway.createCondition).not.toHaveBeenCalled();
  },
);
it("rechecks the cosign role after encounter/intent I/O before writing FHIR", async () => {
  const f = conditionFixture();
  f.cosigns.read.mockResolvedValueOnce(f.cosign).mockResolvedValueOnce({
    ...f.cosign,
    practitionerRoleReference: "PractitionerRole/SYNTHETIC-other",
  });
  await expect(
    f.clinicalService.confirmCondition(f.input),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED" });
  expect(f.intents.begin).toHaveBeenCalledOnce();
  expect(f.gateway.createCondition).not.toHaveBeenCalled();
  expect(f.intents.recordFailure).toHaveBeenCalledWith(
    expect.objectContaining({
      errorCode: "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED",
    }),
  );
});
it.each([
  "missingCosign",
  "differentCode",
  "differentVersion",
  "differentActor",
  "missingPrincipal",
])("rejects %s before the clinical intent or FHIR write", async (mode) => {
  const f = conditionFixture(),
    input = structuredClone(f.input);
  if (mode === "missingCosign") f.cosigns.read.mockResolvedValue(undefined);
  if (mode === "differentCode") input.condition.code[0]!.code = "K04.0";
  if (mode === "differentVersion")
    input.condition.catalogSelection.releaseVersion = 1;
  if (mode === "differentActor") input.actor.id = "another";
  if (mode === "missingPrincipal")
    delete (input as Partial<typeof input>).principal;
  await expect(f.clinicalService.confirmCondition(input)).rejects.toMatchObject(
    {
      statusCode:
        mode.includes("Principal") || mode.includes("Actor") ? 403 : 409,
    },
  );
  expect(f.intents.begin).not.toHaveBeenCalled();
  expect(f.gateway.createCondition).not.toHaveBeenCalled();
});
it("readbacks the exact succeeded Condition and never creates it again", async () => {
  const f = conditionFixture();
  f.intents.begin.mockResolvedValue({
    id: "fixture-intent",
    idempotencyReference: "a".repeat(64),
    isReplay: true,
    status: "SUCCEEDED",
    resourceType: "Condition",
    resourceId: f.dto.id,
    resourceVersion: f.dto.version,
  });
  await expect(f.clinicalService.confirmCondition(f.input)).resolves.toEqual(
    f.dto,
  );
  expect(f.gateway.createCondition).not.toHaveBeenCalled();
  expect(f.audit.recordRead).toHaveBeenCalledOnce();
});
it.each(["selection", "codingVersion", "display"])(
  "does not trust succeeded replay with altered %s",
  async (mode) => {
    const f = conditionFixture();
    f.intents.begin.mockResolvedValue({
      id: "fixture-intent",
      idempotencyReference: "a".repeat(64),
      isReplay: true,
      status: "SUCCEEDED",
      resourceType: "Condition",
      resourceId: f.dto.id,
      resourceVersion: f.dto.version,
    });
    const wrong = structuredClone(f.dto);
    if (mode === "selection") wrong.catalogSelection!.sourceRow++;
    if (mode === "codingVersion") wrong.code[0]!.version = "wrong";
    if (mode === "display") wrong.code[0]!.display = "wrong";
    f.gateway.findConditionByIdempotencyReference.mockResolvedValue(wrong);
    await expect(
      f.clinicalService.confirmCondition(f.input),
    ).rejects.toMatchObject({ code: "CLINICAL_WRITE_REPLAY_UNAVAILABLE" });
    expect(f.gateway.createCondition).not.toHaveBeenCalled();
    expect(f.intents.recordFailure).not.toHaveBeenCalled();
  },
);
it("keeps an unknown original intent reconcilable without another FHIR write", async () => {
  const f = conditionFixture();
  f.intents.begin.mockResolvedValue({
    id: "fixture-intent",
    idempotencyReference: "a".repeat(64),
    isReplay: true,
    status: "OUTCOME_UNKNOWN",
  });
  await expect(
    f.clinicalService.confirmCondition(f.input),
  ).rejects.toMatchObject({ code: "CLINICAL_WRITE_OUTCOME_UNKNOWN" });
  expect(f.gateway.createCondition).not.toHaveBeenCalled();
});
it("fails closed on clinical success audit failure, preserving original-key recovery", async () => {
  const f = conditionFixture();
  f.intents.recordSuccess.mockRejectedValue(Error("SYNTHETIC audit outage"));
  await expect(
    f.clinicalService.confirmCondition(f.input),
  ).rejects.toMatchObject({ code: "CLINICAL_WRITE_OUTCOME_UNKNOWN" });
  expect(f.intents.markOutcomeUnknown).toHaveBeenCalledOnce();
});
it("blocks a cosign removed after encounter/intent I/O before any FHIR write", async () => {
  const f = conditionFixture();
  f.cosigns.read
    .mockResolvedValueOnce(f.cosign)
    .mockResolvedValueOnce(undefined);
  await expect(
    f.clinicalService.confirmCondition(f.input),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED" });
  expect(f.intents.begin).toHaveBeenCalledOnce();
  expect(f.gateway.createCondition).not.toHaveBeenCalled();
  expect(f.intents.recordFailure).toHaveBeenCalledWith(
    expect.objectContaining({
      errorCode: "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED",
    }),
  );
});
it("blocks source-use expiry between selection and the actual FHIR boundary", async () => {
  const f = conditionFixture();
  f.uses.read.mockResolvedValueOnce(f.sourceUse).mockResolvedValueOnce({
    ...f.sourceUse,
    validUntil: "2000-01-01T00:00:00.000Z",
  });
  await expect(
    f.clinicalService.confirmCondition(f.input),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_SOURCE_USE_REQUIRED" });
  expect(f.gateway.createCondition).not.toHaveBeenCalled();
  expect(f.intents.recordFailure).toHaveBeenCalledOnce();
});
