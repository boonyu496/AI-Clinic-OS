import { createHash } from "node:crypto";
import {
  ageYearsFromBirthDate,
  bindImpressionToCatalog,
  detectDiagnosisRedFlags,
  diagnosisCandidateCopy,
  diagnosisCandidatePromptVersion,
  hasUsableDiagnosisNote,
  llmDiagnosisImpressionSchema,
  publicDiagnosisCandidateItem,
  sanitizeLlmImpressions,
  summarizeConfirmedVitals,
  usableClinicalText,
  type BoundDiagnosisCandidate,
  type DiagnosisCandidateOutcome,
} from "../domain/diagnosis-code-candidates.js";
import type { RequestContext } from "../domain/patient.js";
import { AppError } from "../errors.js";
import { aiRunProviderId } from "../domain/scribe-runtime-policy.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "../ports/clinical-record-gateway.js";
import type { DiagnosisCodeCatalogRepository } from "../ports/diagnosis-code-catalog-repository.js";
import {
  DiagnosisCandidateGeneratorError,
  type DiagnosisCodeCandidateGenerator,
} from "../ports/diagnosis-code-candidate-generator.js";
import type { DiagnosisCodeCandidateRunRepository } from "../ports/diagnosis-code-candidate-run-repository.js";
import { ProviderCredentialUnavailableError } from "../ports/provider-secret-custody.js";

export interface GenerateDiagnosisCandidatesCommand {
  context: RequestContext;
  encounterId: string;
  doctorId: string;
  idempotencyKey: string;
  correlationId: string;
  subjective?: string;
  objective?: string;
  now?: Date;
}

export interface DiagnosisCandidateView {
  draftOnly: true;
  formalState: "blocked";
  outcome: DiagnosisCandidateOutcome;
  message: string;
  runId: string;
  redFlagWarning?: string;
  catalogReleaseId?: string;
  catalogVersionLabel?: string;
  items: ReturnType<typeof publicDiagnosisCandidateItem>[];
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function toApplicationError(error: DiagnosisCandidateGeneratorError): AppError {
  if (error.code === "INVALID_OUTPUT") {
    return new AppError(
      422,
      "DIAGNOSIS_CANDIDATE_OUTPUT_BLOCKED",
      diagnosisCandidateCopy.allDropped,
      false,
    );
  }
  return new AppError(
    503,
    "DIAGNOSIS_CANDIDATE_UNAVAILABLE",
    diagnosisCandidateCopy.generatorUnavailable,
    error.retryable,
  );
}

export class DiagnosisCodeCandidateApplication {
  constructor(
    private readonly options: {
      catalog: DiagnosisCodeCatalogRepository;
      runs: DiagnosisCodeCandidateRunRepository;
      generator?: DiagnosisCodeCandidateGenerator;
      resolveGenerator?: (input: {
        context: RequestContext;
        actorId: string;
        correlationId: string;
      }) => Promise<DiagnosisCodeCandidateGenerator>;
      clinicalGateway?: ClinicalGateway;
      clinicalRecordGateway?: ClinicalRecordGateway;
    },
  ) {}

  async generate(
    command: GenerateDiagnosisCandidatesCommand,
  ): Promise<DiagnosisCandidateView> {
    const subjective = usableClinicalText(command.subjective);
    const objective = usableClinicalText(command.objective);
    const encounter = this.options.clinicalGateway
      ? await this.options.clinicalGateway.getEncounter(
          command.context,
          command.encounterId,
        )
      : { id: command.encounterId, patientId: "unknown-patient" };
    const patientId = encounter.patientId;
    const requestHash = hash(
      JSON.stringify({
        purpose: diagnosisCandidatePromptVersion,
        subjective,
        objective,
      }),
    );

    if (!hasUsableDiagnosisNote(subjective, objective)) {
      return this.persistView({
        command,
        patientId,
        requestHash,
        outcome: "ABSTAINED",
        message: diagnosisCandidateCopy.emptyNote,
        items: [],
        recordAiRun: false,
      });
    }

    const catalogView = await this.options.catalog.getActiveRelease();
    if (!catalogView) {
      return this.persistView({
        command,
        patientId,
        requestHash,
        outcome: "UNAVAILABLE",
        message: diagnosisCandidateCopy.catalogUnavailable,
        items: [],
        recordAiRun: false,
      });
    }

    const redFlags = detectDiagnosisRedFlags(`${subjective}\n${objective}`);
    let facts = {
      vitals: [] as Array<{ code: string; value: number; unit?: string }>,
    };
    if (this.options.clinicalGateway?.getPatientCandidate) {
      try {
        const patient = await this.options.clinicalGateway.getPatientCandidate(
          command.context,
          patientId,
        );
        const ageYears = ageYearsFromBirthDate(
          patient.birthDate,
          command.now ?? new Date(),
        );
        facts = {
          ...facts,
          ...(patient.gender ? { gender: patient.gender } : {}),
          ...(ageYears !== undefined ? { ageYears } : {}),
        };
      } catch {
        /* Patient demographics stay optional; SOAP is the required input. */
      }
    }
    if (this.options.clinicalRecordGateway) {
      try {
        const vitals = await this.options.clinicalRecordGateway.listVitalSigns(
          command.context,
          patientId,
        );
        facts = { ...facts, vitals: summarizeConfirmedVitals(vitals) };
      } catch {
        /* Vitals stay optional working context. */
      }
    }

    let generator: DiagnosisCodeCandidateGenerator;
    let assignedProvider: string | undefined;
    try {
      generator = await this.resolveGenerator(command);
      assignedProvider = generator.runtimeProvider;
    } catch (error) {
      if (
        error instanceof AppError &&
        (error.code === "DIAGNOSIS_CANDIDATE_UNAVAILABLE" ||
          error.code === "AI_PROVIDER_UNCONFIGURED")
      ) {
        return this.persistView({
          command,
          patientId,
          requestHash,
          outcome: "UNAVAILABLE",
          message: diagnosisCandidateCopy.generatorUnavailable,
          items: [],
          recordAiRun: false,
          catalogReleaseId: catalogView.id,
          catalogVersionLabel: catalogView.versionLabel,
          redFlag: redFlags.length > 0,
        });
      }
      throw error;
    }

    let rawPayload: unknown;
    let model = "unknown";
    try {
      const generated = await generator.generate({
        correlationId: command.correlationId,
        subjective,
        objective,
        facts,
      });
      rawPayload = generated.payload;
      model = generated.model;
      assignedProvider = generated.provider || assignedProvider;
    } catch (error) {
      if (error instanceof DiagnosisCandidateGeneratorError) {
        const mapped = toApplicationError(error);
        if (error.code === "INVALID_OUTPUT") {
          return this.persistView({
            command,
            patientId,
            requestHash,
            outcome: "ABSTAINED",
            message: diagnosisCandidateCopy.allDropped,
            items: [],
            recordAiRun: true,
            model,
            ...(assignedProvider ? { provider: assignedProvider } : {}),
            ...(error.detailCode ? { errorCode: error.detailCode } : {}),
            catalogReleaseId: catalogView.id,
            catalogVersionLabel: catalogView.versionLabel,
            redFlag: redFlags.length > 0,
          });
        }
        return this.persistView({
          command,
          patientId,
          requestHash,
          outcome: "UNAVAILABLE",
          message: mapped.message,
          items: [],
          recordAiRun: true,
          model,
          ...(assignedProvider ? { provider: assignedProvider } : {}),
          ...(error.detailCode ? { errorCode: error.detailCode } : {}),
          catalogReleaseId: catalogView.id,
          catalogVersionLabel: catalogView.versionLabel,
          redFlag: redFlags.length > 0,
        });
      }
      throw error;
    }

    const parsed = llmDiagnosisImpressionSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return this.persistView({
        command,
        patientId,
        requestHash,
        outcome: "ABSTAINED",
        message: diagnosisCandidateCopy.allDropped,
        items: [],
        recordAiRun: true,
        model,
        ...(assignedProvider ? { provider: assignedProvider } : {}),
        responseHash: hash(JSON.stringify(rawPayload)),
        catalogReleaseId: catalogView.id,
        catalogVersionLabel: catalogView.versionLabel,
        redFlag: redFlags.length > 0,
      });
    }

    const sanitized = sanitizeLlmImpressions({
      payload: parsed.data,
      subjective,
      objective,
    });
    const bound: BoundDiagnosisCandidate[] = [];
    for (const impression of sanitized) {
      const catalogHits = await this.options.catalog.searchActive(
        impression.name,
        5,
      );
      bound.push({
        ...impression,
        ...bindImpressionToCatalog(impression.name, catalogHits.items),
      });
    }

    if (bound.length === 0) {
      return this.persistView({
        command,
        patientId,
        requestHash,
        outcome: "ABSTAINED",
        message: diagnosisCandidateCopy.allDropped,
        items: [],
        recordAiRun: true,
        model,
        ...(assignedProvider ? { provider: assignedProvider } : {}),
        responseHash: hash(JSON.stringify(parsed.data)),
        catalogReleaseId: catalogView.id,
        catalogVersionLabel: catalogView.versionLabel,
        redFlag: redFlags.length > 0,
      });
    }

    return this.persistView({
      command,
      patientId,
      requestHash,
      outcome: "READY",
      message: diagnosisCandidateCopy.ready,
      items: bound,
      recordAiRun: true,
      model,
      ...(assignedProvider ? { provider: assignedProvider } : {}),
      responseHash: hash(JSON.stringify(parsed.data)),
      catalogReleaseId: catalogView.id,
      catalogVersionLabel: catalogView.versionLabel,
      codingSystem: catalogView.codingSystem,
      codingVersion: catalogView.codingVersion,
      redFlag: redFlags.length > 0,
    });
  }

  async review(input: {
    context: RequestContext;
    encounterId: string;
    patientId?: string;
    runId: string;
    actorId: string;
    action: "ACCEPTED" | "IGNORED";
    candidateIndex: number;
    idempotencyKey: string;
    correlationId: string;
  }): Promise<void> {
    const encounter = this.options.clinicalGateway
      ? await this.options.clinicalGateway.getEncounter(
          input.context,
          input.encounterId,
        )
      : {
          id: input.encounterId,
          patientId: input.patientId ?? "unknown-patient",
        };
    await this.options.runs.reviewRun({
      context: input.context,
      encounterId: input.encounterId,
      patientId: encounter.patientId,
      runId: input.runId,
      actorId: input.actorId,
      action: input.action,
      candidateIndex: input.candidateIndex,
      idempotencyKey: input.idempotencyKey,
      correlationId: input.correlationId,
    });
  }

  private async resolveGenerator(
    command: GenerateDiagnosisCandidatesCommand,
  ): Promise<DiagnosisCodeCandidateGenerator> {
    if (this.options.resolveGenerator) {
      try {
        return await this.options.resolveGenerator({
          context: command.context,
          actorId: command.doctorId,
          correlationId: command.correlationId,
        });
      } catch (error) {
        if (error instanceof ProviderCredentialUnavailableError) {
          throw new AppError(
            503,
            "DIAGNOSIS_CANDIDATE_UNAVAILABLE",
            diagnosisCandidateCopy.generatorUnavailable,
            false,
          );
        }
        throw error;
      }
    }
    if (!this.options.generator) {
      throw new AppError(
        503,
        "DIAGNOSIS_CANDIDATE_UNAVAILABLE",
        diagnosisCandidateCopy.generatorUnavailable,
        false,
      );
    }
    return this.options.generator;
  }

  private async persistView(input: {
    command: GenerateDiagnosisCandidatesCommand;
    patientId: string;
    requestHash: string;
    outcome: DiagnosisCandidateOutcome;
    message: string;
    items: BoundDiagnosisCandidate[];
    recordAiRun: boolean;
    model?: string;
    provider?: string;
    errorCode?: string;
    responseHash?: string;
    catalogReleaseId?: string;
    catalogVersionLabel?: string;
    codingSystem?: string;
    codingVersion?: string;
    redFlag?: boolean;
  }): Promise<DiagnosisCandidateView> {
    const run = await this.options.runs.saveRun({
      context: input.command.context,
      encounterId: input.command.encounterId,
      patientId: input.patientId,
      doctorId: input.command.doctorId,
      idempotencyKey: input.command.idempotencyKey,
      correlationId: input.command.correlationId,
      requestHash: input.requestHash,
      promptVersion: diagnosisCandidatePromptVersion,
      outcome: input.outcome,
      redFlag: Boolean(input.redFlag),
      items: input.items,
      recordAiRun: input.recordAiRun,
      ...(input.model ? { model: input.model } : {}),
      ...(input.provider
        ? { provider: aiRunProviderId(input.provider) }
        : {}),
      ...(input.errorCode ? { errorCode: input.errorCode } : {}),
      ...(input.responseHash ? { responseHash: input.responseHash } : {}),
      ...(input.catalogReleaseId
        ? { catalogReleaseId: input.catalogReleaseId }
        : {}),
      ...(input.catalogVersionLabel
        ? { catalogVersionLabel: input.catalogVersionLabel }
        : {}),
    });
    const catalogMeta =
      input.codingSystem && input.codingVersion
        ? {
            codingSystem: input.codingSystem,
            codingVersion: input.codingVersion,
          }
        : undefined;
    return {
      draftOnly: true,
      formalState: "blocked",
      outcome: input.outcome,
      message: input.message,
      runId: run.id,
      items: input.items.map((item, index) =>
        publicDiagnosisCandidateItem(item, index, catalogMeta),
      ),
      ...(input.redFlag
        ? { redFlagWarning: diagnosisCandidateCopy.redFlag }
        : {}),
      ...(input.catalogReleaseId
        ? { catalogReleaseId: input.catalogReleaseId }
        : {}),
      ...(input.catalogVersionLabel
        ? { catalogVersionLabel: input.catalogVersionLabel }
        : {}),
    };
  }
}
