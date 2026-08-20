import { AppError } from "../../errors.js";
import type { DoctorWorkspace } from "../../domain/doctor-workspace.js";
import type {
  EncounterSummary,
  MinimalPatientInput,
  PatientCandidate,
  PatientSearchCriteria,
  RequestContext,
} from "../../domain/patient.js";
import type { ClinicalGateway } from "../../ports/clinical-gateway.js";

/** TEST ONLY / LOCAL DEVELOPMENT ONLY / RUNTIME VERIFICATION ONLY. */
export class LocalTestClinicalGateway implements ClinicalGateway {
  constructor(
    private readonly tenantId: string,
    private readonly clinicId: string,
    private readonly patientId = "patient-test",
    private readonly encounterId = "encounter-test",
  ) {}

  private assertScope(context: RequestContext): void {
    if (context.tenantId !== this.tenantId || context.clinicId !== this.clinicId) {
      throw new AppError(404, "CLINICAL_RESOURCE_NOT_FOUND", "测试临床资源不存在。", false);
    }
  }

  private patient(): PatientCandidate {
    return {
      id: this.patientId,
      displayName: "测试患者（合成数据）",
      gender: "unknown",
      patientNumber: "patient-number-test",
      matchedBy: ["patientNumber"],
      requiresHumanConfirmation: true,
    };
  }

  private encounter(): EncounterSummary {
    return {
      id: this.encounterId,
      patientId: this.patientId,
      status: "in-progress",
      startedAt: "2026-08-20T00:00:00.000Z",
    };
  }

  async checkReady(): Promise<void> {}

  async searchPatientCandidates(
    context: RequestContext,
    criteria: PatientSearchCriteria,
  ): Promise<PatientCandidate[]> {
    this.assertScope(context);
    const matches =
      criteria.patientNumber === "patient-number-test" ||
      criteria.name?.includes("测试患者") ||
      criteria.phone === "00000000000";
    return matches ? [this.patient()] : [];
  }

  async registerPatient(
    context: RequestContext,
    input: MinimalPatientInput,
    idempotencyKey: string,
  ): Promise<PatientCandidate> {
    this.assertScope(context);
    void input;
    void idempotencyKey;
    return this.patient();
  }

  async startEncounter(
    context: RequestContext,
    patientId: string,
    idempotencyKey: string,
  ): Promise<EncounterSummary> {
    this.assertScope(context);
    void idempotencyKey;
    if (patientId !== this.patientId) {
      throw new AppError(404, "CLINICAL_RESOURCE_NOT_FOUND", "测试患者不存在。", false);
    }
    return this.encounter();
  }

  async getEncounter(
    context: RequestContext,
    encounterId: string,
  ): Promise<EncounterSummary> {
    this.assertScope(context);
    if (encounterId !== this.encounterId) {
      throw new AppError(404, "CLINICAL_RESOURCE_NOT_FOUND", "测试 Encounter 不存在。", false);
    }
    return this.encounter();
  }

  async getDoctorWorkspace(
    context: RequestContext,
    encounterId: string,
  ): Promise<DoctorWorkspace> {
    const currentEncounter = await this.getEncounter(context, encounterId);
    return {
      patient: {
        id: this.patientId,
        displayName: "测试患者（合成数据）",
        gender: "unknown",
        patientNumber: "patient-number-test",
        identityConfirmation: "not-recorded",
      },
      currentEncounter,
      clinicId: this.clinicId,
      history: [
        {
          id: this.encounterId,
          status: currentEncounter.status,
          startedAt: currentEncounter.startedAt,
          encounterType: "test",
          clinicianDisplay: "clinician-test",
        },
      ],
    };
  }
}
