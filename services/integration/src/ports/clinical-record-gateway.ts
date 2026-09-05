import type {
  AllergyDto,
  AllergyRecordInput,
  AllergyVerificationInput,
  ClinicalActor,
  VitalSignDto,
  VitalSignInput,
} from "../domain/clinical-records.js";
import type { RequestContext } from "../domain/patient.js";

export interface ClinicalRecordGateway {
  assertPatientScope(context: RequestContext, patientId: string): Promise<void>;
  assertEncounterScope(
    context: RequestContext,
    encounterId: string,
  ): Promise<{ patientId: string }>;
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
  listAllergies(
    context: RequestContext,
    patientId: string,
  ): Promise<AllergyDto[]>;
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
  findVitalSignByIdempotencyReference(
    context: RequestContext,
    patientId: string,
    idempotencyReference: string,
  ): Promise<VitalSignDto | undefined>;
  findAllergyByIdempotencyReference(
    context: RequestContext,
    patientId: string,
    idempotencyReference: string,
  ): Promise<AllergyDto | undefined>;
}
