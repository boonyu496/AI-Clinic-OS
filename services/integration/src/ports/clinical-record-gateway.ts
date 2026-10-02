import type {
  ConditionDto,
  ConditionRecordInput,
} from "../domain/clinical-history.js";
import type {
  AllergyCorrectionInput,
  AllergyDto,
  AllergyRecordInput,
  AllergyVerificationInput,
  ClinicalActor,
  SafetyFactCode,
  VitalSignCorrectionInput,
  VitalSignDto,
  VitalSignInput,
} from "../domain/clinical-records.js";
import type { MedicationRequestDto } from "../domain/medication-record.js";
import type { RequestContext } from "../domain/patient.js";
import type { SafetyObservationDto } from "../domain/safety-fact-snapshot.js";

export interface ClinicalRecordGateway {
  assertPatientScope(context: RequestContext, patientId: string): Promise<void>;
  assertEncounterScope(
    context: RequestContext,
    encounterId: string,
  ): Promise<{ patientId: string }>;
  assertCareRelationship(
    context: RequestContext,
    careEncounterId: string,
    patientId: string,
  ): Promise<void>;
  listVitalSigns(
    context: RequestContext,
    patientId: string,
  ): Promise<VitalSignDto[]>;
  readVitalSign(
    context: RequestContext,
    patientId: string,
    resourceId: string,
  ): Promise<VitalSignDto>;
  createVitalSign(input: {
    context: RequestContext;
    patientId: string;
    encounterId: string;
    actor: ClinicalActor;
    vitalSign: VitalSignInput;
    idempotencyReference: string;
  }): Promise<VitalSignDto>;
  correctVitalSign(input: {
    context: RequestContext;
    patientId: string;
    observationId: string;
    careEncounterId: string;
    actor: ClinicalActor;
    correction: VitalSignCorrectionInput;
    idempotencyReference: string;
    expectedVersion: string;
  }): Promise<VitalSignDto>;
  listAllergies(
    context: RequestContext,
    patientId: string,
  ): Promise<AllergyDto[]>;
  listConditions(
    context: RequestContext,
    patientId: string,
  ): Promise<ConditionDto[]>;
  listMedicationRequests(
    context: RequestContext,
    patientId: string,
  ): Promise<MedicationRequestDto[]>;
  listSafetyObservations(
    context: RequestContext,
    patientId: string,
  ): Promise<SafetyObservationDto[]>;
  createCondition(input: {
    context: RequestContext;
    patientId: string;
    actor: ClinicalActor;
    condition: ConditionRecordInput;
    idempotencyReference: string;
  }): Promise<ConditionDto>;
  readAllergy(
    context: RequestContext,
    patientId: string,
    resourceId: string,
  ): Promise<AllergyDto>;
  createAllergy(input: {
    context: RequestContext;
    patientId: string;
    actor: ClinicalActor;
    allergy: AllergyRecordInput;
    idempotencyReference: string;
  }): Promise<AllergyDto>;
  verifyAllergy(input: {
    context: RequestContext;
    patientId: string;
    allergyId: string;
    actor: ClinicalActor;
    verification: AllergyVerificationInput;
    idempotencyReference: string;
  }): Promise<AllergyDto>;
  correctAllergy(input: {
    context: RequestContext;
    patientId: string;
    allergyId: string;
    careEncounterId: string;
    actor: ClinicalActor;
    correction: AllergyCorrectionInput;
    idempotencyReference: string;
    expectedVersion: string;
  }): Promise<AllergyDto>;
  findVitalSignByIdempotencyReference(
    context: RequestContext,
    patientId: string,
    idempotencyReference: string,
  ): Promise<VitalSignDto | undefined>;
  findConditionByIdempotencyReference(
    context: RequestContext,
    patientId: string,
    encounterId: string,
    idempotencyReference: string,
  ): Promise<ConditionDto | undefined>;
  findAllergyByIdempotencyReference(
    context: RequestContext,
    patientId: string,
    idempotencyReference: string,
  ): Promise<AllergyDto | undefined>;
  createSafetyObservation(input: {
    context: RequestContext;
    patientId: string;
    encounterId: string;
    actor: ClinicalActor;
    fact: SafetyFactCode;
    idempotencyReference: string;
    effectiveDateTime?: string | undefined;
  }): Promise<SafetyObservationDto>;
  confirmNoKnownAllergy(input: {
    context: RequestContext;
    patientId: string;
    actor: ClinicalActor;
    idempotencyReference: string;
  }): Promise<AllergyDto>;
}
