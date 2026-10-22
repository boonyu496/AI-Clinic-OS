import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { createClinicP0TcmCoreRulePack } from "../adapters/safety/clinic-p0-tcm-core-rule-pack.js";
import { KnowledgeBasedMedicationCandidateProposer } from "../adapters/medication-candidates/knowledge-based-medication-candidate-proposer.js";
import {
  loadClinicReviewedDrugInstructions,
  loadClinicReviewedHerbs,
  loadClinicReviewedFormulas,
} from "../adapters/medication-candidates/clinic-reviewed-drug-instructions.js";
import {
  applyWesternInstructionBindingToCandidate,
  bindWesternDrugCandidateToReviewedInstruction,
} from "../application/medication-candidate-instruction-binding.js";
import { evaluateMedicationCandidateClinicalGate } from "../application/medication-candidate-clinical-gate.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  applyClinicalGateDenialToCandidate,
  applyClinicalGateProofToCandidate,
  assembleMedicationCandidateResult,
  candidateIsSelectableForDraft,
  diagnosisQueryText,
  emptyMedicationCandidateResult,
  encounterConfirmedDiagnoses,
  medicationCandidateAbstention,
  recomputeMedicationCandidateOutputHash,
  type MedicationCandidateItem,
  type MedicationCandidateResult,
} from "../domain/medication-candidates.js";
import type { ClinicPlatformSourceAdoptionStore } from "../ports/clinic-platform-source-adoption-store.js";
import {
  assertCandidateKindAllowed,
  rxModeAllowsCandidateKind,
  toClinicMedicalProfileView,
  unconfiguredClinicMedicalProfileView,
  type ClinicMedicalProfileView,
} from "../domain/clinic-medical-profile.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
  type RequestContext,
} from "../domain/patient.js";
import {
  bindCatalogItemToPrescriptionLine,
  catalogPrefillFromDoseProfile,
  PrescriptionCatalogBindError,
  prescriptionFrequencyLabels,
  prescriptionRouteLabels,
  clinicalDispensingUnitLabels,
  clinicalStrengthUnitLabels,
} from "../domain/prescription-usage.js";
import {
  assembleWholePrescriptionSafetyLines,
  adultDosageAppliesToPatient,
  decideApplyWholePrescription,
  matchInstructionIndications,
} from "../domain/medication-candidate-applicability.js";
import { evaluatePrescriptionSafety } from "../domain/prescription-safety.js";
import { calculateExpectedLineQuantity } from "../domain/prescription.js";
import {
  applySafetyFactSnapshot,
  assembleSafetyFactSnapshot,
  type SafetyObservationDto,
} from "../domain/safety-fact-snapshot.js";
import { searchClinicPublishedKnowledge } from "../domain/knowledge-retrieval-entry.js";
import { collectBackgroundCrossFormularyIngredients } from "../domain/cross-formulary.js";
import { loadPublishedIngredientIndex } from "../domain/cross-formulary-catalog.js";
import { unsignedCrossCheckSafetyIdentity } from "../domain/cross-check-rule-pack-cosign.js";
import { listApprovedClinicHerbIdentities } from "../domain/knowledge-clinic-formula-entry.js";
import { bindPublishedTcmFormulaComposition } from "../domain/tcm-formula-catalog-bind.js";
import { tcmProcessingCatalogVersion } from "../domain/tcm-processing.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import type { ClinicMedicalProfileRepository } from "../ports/clinic-medical-profile-repository.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { KnowledgeEmbeddingProvider } from "../ports/knowledge-embedding-provider.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import type { KnowledgeRetrievalChunkRepository } from "../ports/knowledge-retrieval-chunk-repository.js";
import { medicationCandidateApplyPayloadHash } from "../domain/medication-candidate-apply.js";
import type {
  MedicationCandidateApplyReceiptRepository,
  MedicationCandidateApplyWriter,
  MedicationCandidateAuditRepository,
  MedicationCandidateRunRepository,
} from "../ports/medication-candidate-audit-repository.js";
import type { MedicationCandidateProposer } from "../ports/medication-candidate-proposer.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { SafetyRulePackProvider } from "../ports/safety-rule-pack-provider.js";

export interface MedicationCandidateRouteOptions {
  clinicalGateway?: ClinicalGateway;
  clinicalRecordGateway?: ClinicalRecordGateway;
  clinicProfileReadPort?: ClinicProfileReadPort;
  clinicMedicalProfileRepository?: ClinicMedicalProfileRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  safetyRulePackProvider?: SafetyRulePackProvider;
  knowledgeReferenceCatalogRepository?: KnowledgeReferenceCatalogRepository;
  knowledgeRetrievalChunkRepository?: KnowledgeRetrievalChunkRepository;
  knowledgeEmbeddingProvider?: KnowledgeEmbeddingProvider;
  medicationCandidateProposer?: MedicationCandidateProposer;
  medicationCandidateRunRepository?: MedicationCandidateRunRepository;
  medicationCandidateAuditRepository?: MedicationCandidateAuditRepository;
  medicationCandidateApplyReceiptRepository?: MedicationCandidateApplyReceiptRepository;
  medicationCandidateApplyWriter?: MedicationCandidateApplyWriter;
  prescriptionDraftRepository?: PrescriptionDraftRepository;
  drugCatalogReader?: DrugCatalogReader;
  /** C2: same adoption store as platform-source-adoptions (mapping+scope). */
  clinicPlatformSourceAdoptionStore?: ClinicPlatformSourceAdoptionStore;
  now?: () => Date;
}

const DEFAULT_CLINIC_TIMEZONE = "Asia/Shanghai";
const defaultProposer = new KnowledgeBasedMedicationCandidateProposer();
const applyBodySchema = z.strictObject({
  expectedVersion: z.number().int().min(0).default(0),
});

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest) {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
}

function encounterId(request: FastifyRequest): string {
  const value = (request.params as { encounterId?: string }).encounterId;
  if (!value) {
    throw new AppError(400, "VALIDATION_ERROR", "缺少就诊标识。", false);
  }
  return value;
}

function candidateIdParam(request: FastifyRequest): string {
  const value = (request.params as { candidateId?: string }).candidateId;
  if (!value) {
    throw new AppError(400, "VALIDATION_ERROR", "缺少用药候选标识。", false);
  }
  return value;
}

function idempotencyKey(request: FastifyRequest): string {
  return idempotencyKeySchema.parse(
    firstHeader(request.headers["idempotency-key"]),
  );
}

function requireConfigured<T>(
  value: T | undefined,
  code: string,
  message: string,
): T {
  if (!value) {
    throw new AppError(503, code, message, false);
  }
  return value;
}

function requireAllowed(
  authorizationService: AuthorizationService,
  principal: AuthenticatedPrincipal,
  action: AuthorizationAction,
  resourceScope: ResourceScope,
): void {
  const decision = authorizationService.authorize({
    principal,
    action,
    resourceScope,
  });
  if (decision.outcome === "DENY") {
    throw new AppError(
      403,
      "MEDICATION_CANDIDATE_ACCESS_FORBIDDEN",
      "无权请求或点选用药候选。护士、管理员和 AI 不能绕过医师确认。",
      false,
    );
  }
}

async function clinicMedicalProfileView(
  options: MedicationCandidateRouteOptions,
  context: RequestContext,
): Promise<ClinicMedicalProfileView> {
  if (!options.clinicMedicalProfileRepository) {
    return unconfiguredClinicMedicalProfileView;
  }
  return toClinicMedicalProfileView(
    await options.clinicMedicalProfileRepository.find(context),
  );
}

function auditActor(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): { actorRole: string } {
  const assignment = principal.roleAssignments.find(
    (item) =>
      item.active &&
      item.tenantId === context.tenantId &&
      item.clinicId === context.clinicId,
  );
  return { actorRole: assignment?.role ?? "UNKNOWN" };
}

async function clinicTimeZone(
  port: ClinicProfileReadPort | undefined,
  context: RequestContext,
): Promise<string> {
  if (!port) {
    return DEFAULT_CLINIC_TIMEZONE;
  }
  const result = await port.read(context);
  return result.profile?.timezone || DEFAULT_CLINIC_TIMEZONE;
}

async function loadSafetyObservations(
  gateway: ClinicalRecordGateway,
  context: RequestContext,
  patientId: string,
): Promise<readonly SafetyObservationDto[] | null> {
  try {
    return await gateway.listSafetyObservations(context, patientId);
  } catch {
    return null;
  }
}

async function assembleCrossFormularyBackground(input: {
  snapshot: ReturnType<typeof assembleSafetyFactSnapshot>;
  context: RequestContext;
  encounterId: string;
  patientId: string;
  catalog: KnowledgeReferenceCatalogRepository;
  drafts: PrescriptionDraftRepository | undefined;
}): Promise<{
  ingredients: ReturnType<
    typeof collectBackgroundCrossFormularyIngredients
  >["ingredients"];
  unexpanded: boolean;
  currentMedicationNotEstablished: boolean;
  tcmPatentCodes: Set<string>;
}> {
  const currentMedicationConfirmed =
    input.snapshot.families.find((family) => family.id === "CURRENT_MEDICATION")
      ?.status === "CONFIRMED";
  const failClosed = (): {
    ingredients: ReturnType<
      typeof collectBackgroundCrossFormularyIngredients
    >["ingredients"];
    unexpanded: true;
    currentMedicationNotEstablished: false;
    tcmPatentCodes: Set<string>;
  } => ({
    ingredients: [],
    unexpanded: true,
    currentMedicationNotEstablished: false,
    tcmPatentCodes: new Set(),
  });
  if (!input.drafts) {
    return failClosed();
  }
  let draftDrugCodes: string[] = [];
  try {
    const draft = await input.drafts.findDraft({
      context: input.context,
      encounterId: input.encounterId,
      patientId: input.patientId,
    });
    if (
      draft &&
      (draft.patientId !== input.patientId ||
        draft.encounterId !== input.encounterId)
    ) {
      return failClosed();
    }
    draftDrugCodes = (draft?.lines ?? []).map((line) => line.drugCode);
  } catch {
    return failClosed();
  }
  const index = await loadPublishedIngredientIndex({
    tenantId: input.context.tenantId,
    clinicId: input.context.clinicId,
    repository: input.catalog,
  });
  const collected = collectBackgroundCrossFormularyIngredients({
    currentMedicationCodes:
      input.snapshot.patientContext.currentMedicationCodes,
    currentMedicationConfirmed,
    draftDrugCodes,
    herbCodes: index.herbCodes,
    westernDrugCodes: index.westernDrugCodes,
    tcmPatentCodes: index.tcmPatentCodes,
    formulaCodes: index.formulaCodes,
  });
  return { ...collected, tcmPatentCodes: index.tcmPatentCodes };
}

export function registerMedicationCandidateRoutes(
  app: FastifyInstance,
  options: MedicationCandidateRouteOptions,
): void {
  const proposer = options.medicationCandidateProposer ?? defaultProposer;

  app.post(
    "/v1/encounters/:encounterId/medication-candidates",
    async (request) => {
      const context = requestContext(request);
      const currentEncounterId = encounterId(request);
      const gateway = requireConfigured(
        options.clinicalGateway,
        "CLINICAL_PLATFORM_UNCONFIGURED",
        "临床数据平台尚未配置。手工开方仍可用。",
      );
      const clinicalRecordGateway = requireConfigured(
        options.clinicalRecordGateway,
        "CLINICAL_HISTORY_UNCONFIGURED",
        "临床事实读取尚未配置，不能生成用药候选。手工开方仍可用。",
      );
      const resolver = requireConfigured(
        options.principalResolver,
        "MEDICATION_CANDIDATE_IDENTITY_UNCONFIGURED",
        "用药候选身份校验尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "MEDICATION_CANDIDATE_AUTHORIZATION_UNCONFIGURED",
        "用药候选授权服务尚未配置。",
      );
      const audit = requireConfigured(
        options.medicationCandidateAuditRepository,
        "L4_MEDICATION_CANDIDATE_AUDIT_UNCONFIGURED",
        "L4 用药候选审计尚未配置，系统不会生成候选。",
      );
      const runs = requireConfigured(
        options.medicationCandidateRunRepository,
        "L4_MEDICATION_CANDIDATE_RUN_UNCONFIGURED",
        "L4 用药候选运行仓储尚未配置。手工开方仍可用。",
      );
      const principal = await resolver.resolve(request);
      requireAllowed(
        authorizationService,
        principal,
        authorizationActionIds.MEDICATION_CANDIDATE_REQUEST,
        context,
      );
      const encounter = await gateway.getEncounter(context, currentEncounterId);
      const capturedAt = options.now?.() ?? new Date();
      const [
        workspace,
        allergies,
        conditions,
        medications,
        timeZone,
        observations,
      ] = await Promise.all([
        gateway.getDoctorWorkspace(context, encounter.id),
        clinicalRecordGateway.listAllergies(context, encounter.patientId),
        clinicalRecordGateway.listConditions(context, encounter.patientId),
        clinicalRecordGateway.listMedicationRequests(
          context,
          encounter.patientId,
        ),
        clinicTimeZone(options.clinicProfileReadPort, context),
        loadSafetyObservations(
          clinicalRecordGateway,
          context,
          encounter.patientId,
        ),
      ]);
      if (workspace.patient.id !== encounter.patientId) {
        throw new AppError(
          409,
          "MEDICATION_CANDIDATE_PATIENT_SCOPE_MISMATCH",
          "工作台患者与当前接诊患者不一致，不能生成用药候选。",
          false,
        );
      }
      const snapshot = assembleSafetyFactSnapshot({
        capturedAt: capturedAt.toISOString(),
        timeZone,
        patientId: encounter.patientId,
        encounterId: encounter.id,
        allergies,
        conditions,
        medications,
        observations,
        ...(workspace.patient.birthDate
          ? { birthDate: workspace.patient.birthDate }
          : {}),
      });
      const diagnoses = encounterConfirmedDiagnoses(conditions, encounter.id);

      let result: MedicationCandidateResult;
      if (diagnoses.length === 0) {
        result = emptyMedicationCandidateResult({
          snapshotHash: snapshot.inputHash,
          inputHash: snapshot.inputHash,
          abstention: medicationCandidateAbstention("NO_CONFIRMED_DIAGNOSIS"),
          proposerId: proposer.id,
          proposerVersion: proposer.version,
        });
      } else if (!options.safetyRulePackProvider) {
        result = emptyMedicationCandidateResult({
          snapshotHash: snapshot.inputHash,
          inputHash: snapshot.inputHash,
          abstention: medicationCandidateAbstention(
            "SAFETY_ENGINE_UNAVAILABLE",
          ),
          proposerId: proposer.id,
          proposerVersion: proposer.version,
        });
      } else if (!options.knowledgeReferenceCatalogRepository) {
        result = emptyMedicationCandidateResult({
          snapshotHash: snapshot.inputHash,
          inputHash: snapshot.inputHash,
          abstention: medicationCandidateAbstention("KNOWLEDGE_UNAVAILABLE"),
          knowledgeDegraded: true,
          proposerId: proposer.id,
          proposerVersion: proposer.version,
        });
      } else {
        try {
          const evidence = await searchClinicPublishedKnowledge({
            tenantId: context.tenantId,
            clinicId: context.clinicId,
            query: diagnosisQueryText(diagnoses) || "用药",
            catalog: options.knowledgeReferenceCatalogRepository,
            ...(options.knowledgeRetrievalChunkRepository
              ? {
                  chunkRepository: options.knowledgeRetrievalChunkRepository,
                }
              : {}),
            ...(options.knowledgeEmbeddingProvider
              ? { embeddingProvider: options.knowledgeEmbeddingProvider }
              : {}),
          });
          const catalogItems = options.drugCatalogReader
            ? await options.drugCatalogReader.search({ scope: context })
            : [];
          const [reviewedInstructions, reviewedHerbs, reviewedFormulas] =
            options.knowledgeReferenceCatalogRepository
              ? await Promise.all([
                  loadClinicReviewedDrugInstructions({
                    repository: options.knowledgeReferenceCatalogRepository,
                    tenantId: context.tenantId,
                    clinicId: context.clinicId,
                  }),
                  loadClinicReviewedHerbs({
                    repository: options.knowledgeReferenceCatalogRepository,
                    tenantId: context.tenantId,
                    clinicId: context.clinicId,
                  }),
                  loadClinicReviewedFormulas({
                    repository: options.knowledgeReferenceCatalogRepository,
                    tenantId: context.tenantId,
                    clinicId: context.clinicId,
                  }),
                ])
              : [[], [], []];
          const proposed = await proposer.propose({
            tenantId: context.tenantId,
            clinicId: context.clinicId,
            encounterId: encounter.id,
            diagnoses,
            evidence,
            catalogItems,
            reviewedInstructions,
            reviewedHerbs,
            reviewedFormulas,
          });
          const enrichedProposed = await Promise.all(
            proposed.map(async (cand) => {
              if (
                cand.kind === "TCM_FORMULA" &&
                options.knowledgeReferenceCatalogRepository
              ) {
                const formulaEvidence = cand.evidence.find(
                  (item) =>
                    item.identityKind === "formula" && item.code === cand.code,
                );
                if (!formulaEvidence) {
                  return {
                    ...cand,
                    tcmCatalogBindFailure:
                      "TCM_FORMULA_COMPOSITION_UNEXPANDED" as const,
                  };
                }
                const [release, formulas, herbIdentities] = await Promise.all([
                  options.knowledgeReferenceCatalogRepository.getRelease({
                    tenantId: context.tenantId,
                    clinicId: context.clinicId,
                    releaseId: formulaEvidence.releaseId,
                  }),
                  options.knowledgeReferenceCatalogRepository.listFormulas({
                    tenantId: context.tenantId,
                    clinicId: context.clinicId,
                    releaseId: formulaEvidence.releaseId,
                  }),
                  listApprovedClinicHerbIdentities({
                    tenantId: context.tenantId,
                    clinicId: context.clinicId,
                    repository: options.knowledgeReferenceCatalogRepository,
                  }),
                ]);
                const bound = bindPublishedTcmFormulaComposition({
                  kind: cand.kind,
                  code: cand.code,
                  evidence: cand.evidence,
                  release,
                  formulas,
                  herbIdentities,
                  processingCatalogVersion: tcmProcessingCatalogVersion,
                });
                if (!bound.ok) {
                  return {
                    ...cand,
                    tcmCatalogBindFailure: bound.code,
                  };
                }
                return {
                  ...cand,
                  formulaComposition: bound.formulaComposition,
                };
              }
              if (cand.kind === "WESTERN_DRUG") {
                const binding = bindWesternDrugCandidateToReviewedInstruction({
                  tenantId: context.tenantId,
                  clinicId: context.clinicId,
                  candidate: cand,
                  reviewedInstructions,
                });
                return applyWesternInstructionBindingToCandidate(cand, binding);
              }
              return cand;
            }),
          );
          const westernPack =
            await options.safetyRulePackProvider.getActivePack(context);
          const tcmPack = createClinicP0TcmCoreRulePack();
          const background = await assembleCrossFormularyBackground({
            snapshot,
            context,
            encounterId: encounter.id,
            patientId: encounter.patientId,
            catalog: options.knowledgeReferenceCatalogRepository,
            drafts: options.prescriptionDraftRepository,
          });
          const proposedWithPatentIdentity = enrichedProposed.map((cand) =>
            cand.kind === "WESTERN_DRUG" &&
            background.tcmPatentCodes.has(cand.code)
              ? { ...cand, knowledgeDrugType: "TCM_PATENT" as const }
              : cand,
          );
          result = assembleMedicationCandidateResult({
            snapshot,
            diagnoses,
            proposed: proposedWithPatentIdentity,
            westernPack,
            tcmPack,
            patientId: encounter.patientId,
            encounterId: encounter.id,
            proposerId: proposer.id,
            proposerVersion: proposer.version,
            backgroundIngredients: background.ingredients,
            ...(background.unexpanded ? { backgroundUnexpanded: true } : {}),
            ...(background.currentMedicationNotEstablished
              ? { currentMedicationNotEstablished: true }
              : {}),
            crossCheckPack: unsignedCrossCheckSafetyIdentity(),
          });
        } catch {
          result = emptyMedicationCandidateResult({
            snapshotHash: snapshot.inputHash,
            inputHash: snapshot.inputHash,
            abstention: medicationCandidateAbstention("KNOWLEDGE_UNAVAILABLE"),
            knowledgeDegraded: true,
            proposerId: proposer.id,
            proposerVersion: proposer.version,
          });
        }
      }

      const medicalProfile = await clinicMedicalProfileView(options, context);
      result = {
        ...result,
        candidates: result.candidates.filter((candidate) =>
          rxModeAllowsCandidateKind(medicalProfile, candidate.kind),
        ),
      };

      // C2: after 0480 + Safety assemble, sticky origin/adoption/scope gate.
      if (
        options.knowledgeReferenceCatalogRepository &&
        result.candidates.some((c) => c.kind === "WESTERN_DRUG")
      ) {
        const reviewedForGate = await loadClinicReviewedDrugInstructions({
          repository: options.knowledgeReferenceCatalogRepository,
          tenantId: context.tenantId,
          clinicId: context.clinicId,
        });
        const diagnosisCodings = diagnoses.flatMap((item) => item.code);
        const gated: MedicationCandidateItem[] = [];
        for (const candidate of result.candidates) {
          if (
            candidate.kind !== "WESTERN_DRUG" ||
            candidate.instructionStatus !== "CONFIRMED"
          ) {
            gated.push(candidate);
            continue;
          }
          if (!options.clinicPlatformSourceAdoptionStore) {
            gated.push(
              applyClinicalGateDenialToCandidate(candidate, {
                code: "PLATFORM_SOURCE_ADOPTION_STORE_UNCONFIGURED",
                message:
                  "诊所平台来源纳入/适用范围尚未配置，不能点选平台候选。手工开方仍可用。",
              }),
            );
            continue;
          }
          const binding = bindWesternDrugCandidateToReviewedInstruction({
            tenantId: context.tenantId,
            clinicId: context.clinicId,
            candidate: {
              kind: candidate.kind,
              code: candidate.code,
              evidence: candidate.evidence,
            },
            reviewedInstructions: reviewedForGate,
          });
          if (binding.status !== "CONFIRMED") {
            gated.push(
              applyClinicalGateDenialToCandidate(candidate, {
                code: "INSTRUCTION_BINDING_NOT_ESTABLISHED",
                message: "说明书绑定未确认，不能点选平台候选。",
              }),
            );
            continue;
          }
          const gate = await evaluateMedicationCandidateClinicalGate({
            adoptionStore: options.clinicPlatformSourceAdoptionStore,
            tenantId: context.tenantId,
            clinicId: context.clinicId,
            actorId: principal.id,
            correlationId: request.id,
            instruction: binding.instruction,
            confirmedDiagnoses: diagnosisCodings,
            ...(snapshot.patientContext.ageYears !== undefined
              ? { ageYears: snapshot.patientContext.ageYears }
              : {}),
            now: capturedAt,
          });
          if (!gate.ok) {
            gated.push(
              applyClinicalGateDenialToCandidate(candidate, {
                code: gate.code,
                message: gate.message,
              }),
            );
            continue;
          }
          gated.push(applyClinicalGateProofToCandidate(candidate, gate.proof));
        }
        result = recomputeMedicationCandidateOutputHash({
          ...result,
          candidates: gated,
        });
      }

      try {
        await audit.recordGeneration({
          event: "L4_MEDICATION_CANDIDATE_GENERATED",
          tenantId: context.tenantId,
          clinicId: context.clinicId,
          patientId: encounter.patientId,
          encounterId: encounter.id,
          actorId: principal.id,
          actorRole: auditActor(principal, context).actorRole,
          correlationId: request.id,
          proposerId: result.proposer.id,
          proposerVersion: result.proposer.version,
          promptVersion: result.promptVersion,
          snapshotHash: result.snapshotHash,
          inputHash: result.inputHash,
          outputHash: result.outputHash,
          candidateCount: result.candidates.length,
          abstentionCode: result.abstention?.code ?? null,
          knowledgeDegraded: result.knowledgeDegraded,
        });
      } catch {
        throw new AppError(
          503,
          "L4_MEDICATION_CANDIDATE_AUDIT_FAILED",
          "L4 用药候选审计写入失败，未返回候选。手工开方仍可用。",
          true,
        );
      }

      await runs.save({
        runId: randomUUID(),
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        createdAt: capturedAt.toISOString(),
        candidates: result.candidates,
      });

      return { data: result!, correlationId: request.id };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/medication-candidates/:candidateId/apply",
    async (request) => {
      const context = requestContext(request);
      const currentEncounterId = encounterId(request);
      const candidateId = candidateIdParam(request);
      const gateway = requireConfigured(
        options.clinicalGateway,
        "CLINICAL_PLATFORM_UNCONFIGURED",
        "临床数据平台尚未配置。",
      );
      const repository = requireConfigured(
        options.prescriptionDraftRepository,
        "PRESCRIPTION_WORKFLOW_UNCONFIGURED",
        "处方草稿工作流尚未配置。",
      );
      const catalogReader = requireConfigured(
        options.drugCatalogReader,
        "DRUG_CATALOG_UNCONFIGURED",
        "药品目录尚未配置，不能把候选写入处方草稿。",
      );
      const resolver = requireConfigured(
        options.principalResolver,
        "MEDICATION_CANDIDATE_IDENTITY_UNCONFIGURED",
        "用药候选身份校验尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "MEDICATION_CANDIDATE_AUTHORIZATION_UNCONFIGURED",
        "用药候选授权服务尚未配置。",
      );
      const runs = requireConfigured(
        options.medicationCandidateRunRepository,
        "L4_MEDICATION_CANDIDATE_RUN_UNCONFIGURED",
        "L4 用药候选运行仓储尚未配置。请重新显式请求。",
      );
      const applyWriter = requireConfigured(
        options.medicationCandidateApplyWriter,
        "L4_MEDICATION_CANDIDATE_APPLY_UNCONFIGURED",
        "L4 点选回执尚未配置，不能写入处方草稿。",
      );
      const receipts = requireConfigured(
        options.medicationCandidateApplyReceiptRepository,
        "L4_MEDICATION_CANDIDATE_APPLY_UNCONFIGURED",
        "L4 点选回执尚未配置，不能写入处方草稿。",
      );
      const principal = await resolver.resolve(request);
      requireAllowed(
        authorizationService,
        principal,
        authorizationActionIds.MEDICATION_CANDIDATE_REQUEST,
        context,
      );
      const applyBody = applyBodySchema.parse(request.body ?? {});
      const key = idempotencyKey(request);
      const encounter = await gateway.getEncounter(context, currentEncounterId);
      const candidate = await runs.findCandidate({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        encounterId: encounter.id,
        candidateId,
      });
      if (!candidate) {
        throw new AppError(
          404,
          "MEDICATION_CANDIDATE_NOT_FOUND",
          "未找到可点选的用药候选。请重新显式请求。",
          false,
        );
      }
      assertCandidateKindAllowed({
        view: await clinicMedicalProfileView(options, context),
        kind: candidate.kind,
      });
      if (!candidateIsSelectableForDraft(candidate)) {
        throw new AppError(
          409,
          "MEDICATION_CANDIDATE_BLOCKED",
          "安全检查已阻断，不能把该候选写入处方草稿。",
          false,
        );
      }
      if (!candidate.catalogItemId) {
        throw new AppError(
          409,
          "MEDICATION_CANDIDATE_CATALOG_UNBOUND",
          "该候选尚未绑定本诊所药品目录，不能写入处方草稿。请手工开方。",
          false,
        );
      }
      const clinicalRecordGateway = requireConfigured(
        options.clinicalRecordGateway,
        "CLINICAL_HISTORY_UNCONFIGURED",
        "临床事实读取尚未配置，不能点选用药候选。",
      );
      const capturedAt = options.now?.() ?? new Date();
      const [
        workspace,
        allergies,
        conditions,
        medications,
        timeZone,
        observations,
        catalog,
      ] = await Promise.all([
        gateway.getDoctorWorkspace(context, encounter.id),
        clinicalRecordGateway.listAllergies(context, encounter.patientId),
        clinicalRecordGateway.listConditions(context, encounter.patientId),
        clinicalRecordGateway.listMedicationRequests(
          context,
          encounter.patientId,
        ),
        clinicTimeZone(options.clinicProfileReadPort, context),
        loadSafetyObservations(
          clinicalRecordGateway,
          context,
          encounter.patientId,
        ),
        catalogReader.findById(context, candidate.catalogItemId),
      ]);
      if (workspace.patient.id !== encounter.patientId) {
        throw new AppError(
          409,
          "MEDICATION_CANDIDATE_PATIENT_SCOPE_MISMATCH",
          "工作台患者与当前接诊患者不一致，不能点选用药候选。",
          false,
        );
      }
      const snapshot = assembleSafetyFactSnapshot({
        capturedAt: capturedAt.toISOString(),
        timeZone,
        patientId: encounter.patientId,
        encounterId: encounter.id,
        allergies,
        conditions,
        medications,
        observations,
        ...(workspace.patient.birthDate
          ? { birthDate: workspace.patient.birthDate }
          : {}),
      });
      const diagnoses = encounterConfirmedDiagnoses(conditions, encounter.id);
      const diagnosisCodings = diagnoses.flatMap((item) => item.code);
      const prefill = catalog ? catalogPrefillFromDoseProfile(catalog) : {};

      let usageFromInstruction: {
        doseAmount?: string;
        doseUnit?: string;
        route?: "oral" | "iv" | "im" | "sc" | "topical" | "inhale" | "rectal";
        frequency?: "once" | "bid" | "tid" | "qid" | "qhs" | "prn" | "q8h";
        durationDays?: string;
      } = {};
      if (
        options.knowledgeReferenceCatalogRepository &&
        candidate.kind === "WESTERN_DRUG"
      ) {
        if (!candidate.clinicalGateProof) {
          throw new AppError(
            409,
            "CLINICAL_GATE_PROOF_MISSING",
            "旧运行缺少临床门禁证明，不能点选；请重新生成用药候选。手工开方仍可用。",
            false,
          );
        }
        if (!options.clinicPlatformSourceAdoptionStore) {
          throw new AppError(
            503,
            "PLATFORM_SOURCE_ADOPTION_STORE_UNCONFIGURED",
            "诊所平台来源纳入/适用范围尚未配置，不能点选平台候选。手工开方仍可用。",
            false,
          );
        }
        const reviewedInstructions = await loadClinicReviewedDrugInstructions({
          repository: options.knowledgeReferenceCatalogRepository,
          tenantId: context.tenantId,
          clinicId: context.clinicId,
        });
        const binding = bindWesternDrugCandidateToReviewedInstruction({
          tenantId: context.tenantId,
          clinicId: context.clinicId,
          candidate: {
            kind: candidate.kind,
            code: candidate.code,
            evidence: candidate.evidence,
          },
          reviewedInstructions,
        });
        if (binding.status !== "CONFIRMED") {
          throw new AppError(
            409,
            "INSTRUCTION_BINDING_NOT_ESTABLISHED",
            "说明书绑定未确认，不能点选平台候选。",
            false,
          );
        }
        const indication = matchInstructionIndications({
          confirmedDiagnoses: diagnosisCodings,
          indications: binding.instruction.indications,
        });
        if (indication.outcome === "ABSTAIN") {
          throw new AppError(409, indication.code, indication.message, false);
        }
        const dosage = adultDosageAppliesToPatient({
          ...(snapshot.patientContext.ageYears !== undefined
            ? { ageYears: snapshot.patientContext.ageYears }
            : {}),
        });
        if (dosage.outcome === "ABSTAIN") {
          throw new AppError(409, dosage.code, dosage.message, false);
        }
        const gate = await evaluateMedicationCandidateClinicalGate({
          adoptionStore: options.clinicPlatformSourceAdoptionStore,
          tenantId: context.tenantId,
          clinicId: context.clinicId,
          actorId: principal.id,
          correlationId: request.id,
          instruction: binding.instruction,
          confirmedDiagnoses: diagnosisCodings,
          ...(snapshot.patientContext.ageYears !== undefined
            ? { ageYears: snapshot.patientContext.ageYears }
            : {}),
          pinnedProof: candidate.clinicalGateProof,
          now: capturedAt,
        });
        if (!gate.ok) {
          throw new AppError(409, gate.code, gate.message, false);
        }
        usageFromInstruction = {
          doseAmount: binding.catalogBoundUsage.doseAmount,
          doseUnit: binding.catalogBoundUsage.doseUnit,
          route: binding.catalogBoundUsage.route,
          frequency: binding.catalogBoundUsage.frequency,
          ...(binding.catalogBoundUsage.durationDays !== undefined
            ? { durationDays: binding.catalogBoundUsage.durationDays }
            : {}),
        };
      }

      const doseUnit = (usageFromInstruction.doseUnit ??
        prefill.doseUnit ??
        "mg") as "mg" | "mcg" | "g" | "mL" | "IU" | "unit";
      const dispensingUnit = prefill.dispensingUnit ?? "tablet";
      const route = usageFromInstruction.route ?? "oral";
      const frequency = usageFromInstruction.frequency ?? "bid";
      const durationDays = usageFromInstruction.durationDays;
      if (!durationDays) {
        throw new AppError(
          409,
          "MEDICATION_CANDIDATE_DURATION_NOT_ESTABLISHED",
          "用药候选缺疗程天数，禁止伪造疗程写入处方草稿。请医生手工指定疗程。",
          false,
        );
      }
      const doseAmount =
        usageFromInstruction.doseAmount ??
        catalog?.doseProfile?.strengthAmount ??
        "1";

      const totalQuantity = calculateExpectedLineQuantity(
        { doseAmount, doseUnit, dispensingUnit, frequency, durationDays },
        catalog?.doseProfile,
      );
      if (!totalQuantity) {
        throw new AppError(
          409,
          "MEDICATION_CANDIDATE_QUANTITY_UNVERIFIED",
          "药品规格或用量不足以核验发药总量，请医生手工建草稿并确认单位换算。",
          false,
        );
      }

      const draftLine = {
        lineId: `l4-${candidate.candidateId}`.slice(0, 64),
        catalogItemId: candidate.catalogItemId,
        drugCode: catalog?.clinicalCode ?? candidate.code,
        drugDisplayName: catalog?.name ?? candidate.displayName,
        allergenCodes: [] as string[],
        doseAmount,
        doseUnit,
        route,
        frequency,
        durationDays,
        totalQuantity,
        dispensingUnit,
        doseUnitLabel: clinicalStrengthUnitLabels[doseUnit],
        routeLabel: prescriptionRouteLabels[route],
        frequencyLabel: prescriptionFrequencyLabels[frequency],
        dispensingUnitLabel: clinicalDispensingUnitLabels[dispensingUnit],
      };
      try {
        bindCatalogItemToPrescriptionLine({
          line: draftLine,
          catalog,
        });
      } catch (error) {
        if (error instanceof PrescriptionCatalogBindError) {
          throw new AppError(409, error.code, error.message, false);
        }
        throw error;
      }
      const existing = await repository.findDraft({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
      });
      const payloadHash = medicationCandidateApplyPayloadHash({
        encounterId: encounter.id,
        candidateId,
        expectedVersion: applyBody.expectedVersion,
      });
      const existingReceipt = await receipts.find({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        actorId: principal.id,
        idempotencyKey: key,
      });
      if (!existingReceipt) {
        if (existing) {
          if (applyBody.expectedVersion !== existing.version) {
            throw new AppError(
              409,
              "PRESCRIPTION_VERSION_CONFLICT",
              "处方草稿版本冲突，请刷新后重试。",
              false,
            );
          }
        } else if (applyBody.expectedVersion !== 0) {
          throw new AppError(
            409,
            "PRESCRIPTION_VERSION_CONFLICT",
            "处方草稿版本冲突，请刷新后重试。",
            false,
          );
        }
      }
      if (!existingReceipt && candidate.kind === "WESTERN_DRUG") {
        const packProvider = requireConfigured(
          options.safetyRulePackProvider,
          "SAFETY_ENGINE_UNAVAILABLE",
          "安全规则包尚未配置，不能点选用药候选。",
        );
        const safetyLines = assembleWholePrescriptionSafetyLines({
          draftLines: existing?.lines ?? [],
          candidateLine: {
            lineId: draftLine.lineId,
            drugCode: draftLine.drugCode,
            allergenCodes: draftLine.allergenCodes,
            doseAmount: draftLine.doseAmount,
            doseUnit: draftLine.doseUnit,
            route: draftLine.route,
            frequency: draftLine.frequency,
            durationDays: draftLine.durationDays,
          },
        });
        const evaluation = evaluatePrescriptionSafety(
          {
            patientId: encounter.patientId,
            encounterId: encounter.id,
            actorQualification: "PHYSICIAN",
            patientContext: snapshot.patientContext,
            lines: safetyLines,
          },
          await packProvider.getActivePack(context),
        );
        const bound = applySafetyFactSnapshot(evaluation, snapshot);
        const decision = decideApplyWholePrescription(bound);
        if (!decision.allowWrite) {
          const blocked = bound.findings.filter(
            (item) => item.outcome === "BLOCK",
          );
          throw new AppError(
            409,
            decision.code,
            blocked.length > 0
              ? `${decision.message} ${blocked.map((item) => item.message).join(" ")}`
              : decision.message,
            false,
          );
        }
      }
      const lines = [
        ...(existing?.lines ?? []).filter(
          (line) => line.lineId !== draftLine.lineId,
        ),
        draftLine,
      ];
      let committed;
      try {
        committed = await applyWriter.commitApply({
          tenantId: context.tenantId,
          clinicId: context.clinicId,
          actorId: principal.id,
          idempotencyKey: key,
          payloadHash,
          encounterId: encounter.id,
          patientId: encounter.patientId,
          candidateId,
          correlationId: request.id,
          draftSave: {
            context,
            encounterId: encounter.id,
            patientId: encounter.patientId,
            authorId: principal.id,
            idempotencyKey: key,
            draft: {
              lines,
              sourceType: "AI_GENERATED",
              ...(existing
                ? { expectedVersion: applyBody.expectedVersion }
                : {}),
            },
            correlationId: request.id,
          },
          applyAudit: {
            event: "L4_MEDICATION_CANDIDATE_APPLIED",
            tenantId: context.tenantId,
            clinicId: context.clinicId,
            patientId: encounter.patientId,
            encounterId: encounter.id,
            actorId: principal.id,
            actorRole: auditActor(principal, context).actorRole,
            correlationId: request.id,
            candidateId,
            idempotencyKey: key,
            payloadHash,
            draftVersion: existing?.version ?? 0,
          },
        });
      } catch (error) {
        if (error instanceof AppError) {
          throw error;
        }
        throw new AppError(
          503,
          "L4_MEDICATION_CANDIDATE_APPLY_AUDIT_FAILED",
          "L4 点选审计写入失败，未确认处方草稿。请按原操作键对账。",
          true,
        );
      }
      const saved =
        committed.kind === "replay" ? committed.receipt.draft : committed.draft;
      if (!saved) {
        throw new AppError(
          503,
          "MEDICATION_CANDIDATE_APPLY_OUTCOME_UNKNOWN",
          "点选结果尚未核实，请按原操作键对账，不要换新键重试。",
          true,
        );
      }
      return {
        data: {
          prescription: saved,
          draftOnly: true,
          formalState: "blocked" as const,
          signed: false,
        },
        correlationId: request.id,
      };
    },
  );

  app.get(
    "/v1/encounters/:encounterId/medication-candidate-apply-operations/:idempotencyKey",
    async (request) => {
      const context = requestContext(request);
      const currentEncounterId = encounterId(request);
      const resolver = requireConfigured(
        options.principalResolver,
        "MEDICATION_CANDIDATE_IDENTITY_UNCONFIGURED",
        "用药候选身份校验尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "MEDICATION_CANDIDATE_AUTHORIZATION_UNCONFIGURED",
        "用药候选授权服务尚未配置。",
      );
      const receipts = requireConfigured(
        options.medicationCandidateApplyReceiptRepository,
        "L4_MEDICATION_CANDIDATE_APPLY_UNCONFIGURED",
        "L4 点选回执尚未配置。",
      );
      const principal = await resolver.resolve(request);
      requireAllowed(
        authorizationService,
        principal,
        authorizationActionIds.MEDICATION_CANDIDATE_REQUEST,
        context,
      );
      const idempotencyKeyParam = (
        request.params as { idempotencyKey?: string }
      ).idempotencyKey;
      const key = idempotencyKeySchema.parse(idempotencyKeyParam);
      const receipt = await receipts.find({
        tenantId: context.tenantId,
        clinicId: context.clinicId,
        actorId: principal.id,
        idempotencyKey: key,
      });
      if (!receipt || receipt.encounterId !== currentEncounterId) {
        throw new AppError(
          404,
          "MEDICATION_CANDIDATE_APPLY_OPERATION_NOT_FOUND",
          "未找到该操作键的点选回执。",
          false,
        );
      }
      return {
        data: {
          receipt: {
            idempotencyKey: receipt.idempotencyKey,
            payloadHash: receipt.payloadHash,
            status: receipt.status,
            candidateId: receipt.candidateId,
            draftVersion: receipt.draftVersion,
            createdAt: receipt.createdAt,
          },
          prescription: receipt.status === "SUCCEEDED" ? receipt.draft : null,
        },
        correlationId: request.id,
      };
    },
  );
}
