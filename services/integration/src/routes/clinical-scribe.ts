import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { ClinicalScribeApplicationService } from "../application/clinical-scribe-application-service.js";
import {
  recordingConsentAttestationSchema,
  recordingSessionIdSchema,
  recordingTransitionInputSchema,
  type ClinicalScribeSession,
} from "../domain/clinical-scribe.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  idempotencyKeySchema,
  patientIdSchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import { ClinicalScribeTranscriptApplicationService } from "../application/clinical-scribe-transcript-application-service.js";
import { type ScribeTranscript } from "../domain/clinical-scribe-transcript.js";
import type { AsrBatchTranscriptionProvider } from "../ports/asr-batch-transcription-provider.js";
import type { ClinicalScribeAudioStorage } from "../ports/clinical-scribe-audio-storage.js";
import type { ClinicalScribeConsentMaterialProvider } from "../ports/clinical-scribe-consent-material.js";
import type { ProviderSecretCustody } from "../ports/provider-secret-custody.js";
import type {
  ClinicalScribeDoctorActor,
  ClinicalScribeRepository,
} from "../ports/clinical-scribe-repository.js";
import type { ClinicalScribeTranscriptRepository } from "../ports/clinical-scribe-transcript-repository.js";
import type { ScribeWorkingNoteDraft } from "../ports/clinical-scribe-transcript-repository.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { ScribeNoteDraftGenerator } from "../ports/scribe-note-draft-generator.js";
import type { ClinicalScribeProviderRuntime } from "../application/clinical-scribe-provider-runtime.js";

const encounterParamsSchema = z.object({ encounterId: patientIdSchema });
const sessionParamsSchema = z.object({
  encounterId: patientIdSchema,
  sessionId: recordingSessionIdSchema,
});
const startBodySchema = z.object({
  consent: recordingConsentAttestationSchema,
});
const transcribeBodySchema = z.object({
  durationMs: z.number().int().positive(),
  contentType: z
    .string()
    .trim()
    .regex(/^audio\/[A-Za-z0-9.+-]{1,64}$/),
});
const audioUploadBodySchema = z
  .object({
    contentType: z
      .string()
      .trim()
      .regex(/^audio\/[A-Za-z0-9.+-]{1,64}$/),
    fileName: z.string().trim().min(1).max(128),
    base64: z
      .string()
      .min(4)
      .max(21_000_000)
      .regex(
        /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u,
      ),
  })
  .strict();
const speakerBodySchema = z.object({
  speaker: z.enum(["DOCTOR", "PATIENT", "UNKNOWN"]),
  expectedVersion: z.number().int().positive(),
});
const revisionBodySchema = z.object({
  revisedText: z.string().trim().min(1).max(10_000),
  expectedVersion: z.number().int().positive(),
});
const spanParamsSchema = z.object({
  encounterId: patientIdSchema,
  sessionId: recordingSessionIdSchema,
  spanId: recordingSessionIdSchema,
});

export interface ClinicalScribeRouteOptions {
  clinicalGateway?: ClinicalGateway;
  clinicalScribeRepository?: ClinicalScribeRepository;
  clinicalScribeConsentMaterialProvider?: ClinicalScribeConsentMaterialProvider;
  providerSecretCustody?: ProviderSecretCustody;
  clinicalScribeAudioStorage?: ClinicalScribeAudioStorage;
  clinicalScribeTranscriptRepository?: ClinicalScribeTranscriptRepository;
  asrBatchTranscriptionProvider?: AsrBatchTranscriptionProvider;
  scribeNoteDraftGenerator?: ScribeNoteDraftGenerator;
  clinicalScribeProviderRuntime?: ClinicalScribeProviderRuntime;
  principalResolver?: PrincipalResolver;
  authorizationService: AuthorizationService;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function contextFrom(request: FastifyRequest) {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
}

function idempotencyKeyFrom(request: FastifyRequest): string {
  return idempotencyKeySchema.parse(
    firstHeader(request.headers["idempotency-key"]),
  );
}

function requireConfigured<T>(
  value: T | undefined,
  code: string,
  message: string,
): T {
  if (!value) throw new AppError(503, code, message, false);
  return value;
}

function requireAllowed(
  authorizationService: AuthorizationService,
  principal: AuthenticatedPrincipal,
  action: AuthorizationAction,
  resourceScope: ResourceScope,
): void {
  if (
    authorizationService.authorize({ principal, action, resourceScope })
      .outcome !== "ALLOW"
  ) {
    throw new AppError(
      403,
      "PERMISSION_DENIED",
      "无权读取或控制当前问诊录音。",
      false,
    );
  }
}

function actorFrom(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): ClinicalScribeDoctorActor {
  const doctor = principal.roleAssignments.some(
    (assignment) =>
      assignment.active &&
      assignment.role === "DOCTOR" &&
      assignment.tenantId === context.tenantId &&
      assignment.clinicId === context.clinicId,
  );
  const physician = principal.clinicalQualifications.some(
    (qualification) =>
      qualification.active &&
      qualification.type === "PHYSICIAN" &&
      qualification.tenantId === context.tenantId &&
      qualification.clinicId === context.clinicId,
  );
  if (!doctor || !physician) {
    throw new AppError(
      403,
      "PERMISSION_DENIED",
      "缺少当前诊所有效医生角色或执业资格。",
      false,
    );
  }
  return { id: principal.id, role: "DOCTOR" };
}

function serviceFrom(options: ClinicalScribeRouteOptions) {
  return new ClinicalScribeApplicationService({
    clinicalGateway: requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    ),
    ...(options.clinicalScribeRepository
      ? { repository: options.clinicalScribeRepository }
      : {}),
    ...(options.clinicalScribeConsentMaterialProvider
      ? {
          consentMaterialProvider:
            options.clinicalScribeConsentMaterialProvider,
        }
      : {}),
    ...(options.providerSecretCustody
      ? { providerSecretCustody: options.providerSecretCustody }
      : {}),
    ...(options.clinicalScribeAudioStorage
      ? { audioStorage: options.clinicalScribeAudioStorage }
      : {}),
    ...(options.clinicalScribeProviderRuntime
      ? { providerRuntime: options.clinicalScribeProviderRuntime }
      : {}),
  });
}

function transcriptServiceFrom(options: ClinicalScribeRouteOptions) {
  return new ClinicalScribeTranscriptApplicationService({
    clinicalGateway: requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    ),
    sessionRepository: requireConfigured(
      options.clinicalScribeRepository,
      "CLINICAL_SCRIBE_REPOSITORY_UNCONFIGURED",
      "录音会话仓储尚未配置。",
    ),
    transcriptRepository: requireConfigured(
      options.clinicalScribeTranscriptRepository,
      "CLINICAL_SCRIBE_TRANSCRIPT_UNCONFIGURED",
      "转写仓储尚未配置。",
    ),
    ...(options.asrBatchTranscriptionProvider
      ? { asrProvider: options.asrBatchTranscriptionProvider }
      : {}),
    ...(options.scribeNoteDraftGenerator
      ? { noteDraftGenerator: options.scribeNoteDraftGenerator }
      : {}),
    ...(options.clinicalScribeAudioStorage
      ? { audioStorage: options.clinicalScribeAudioStorage }
      : {}),
    ...(options.clinicalScribeProviderRuntime
      ? { providerRuntime: options.clinicalScribeProviderRuntime }
      : {}),
  });
}

async function authorizedRequest(
  request: FastifyRequest,
  options: ClinicalScribeRouteOptions,
  action: AuthorizationAction,
) {
  const context = contextFrom(request);
  const resolver = requireConfigured(
    options.principalResolver,
    "CLINICAL_IDENTITY_UNCONFIGURED",
    "临床身份校验尚未配置。",
  );
  const principal = await resolver.resolve(request);
  requireAllowed(options.authorizationService, principal, action, context);
  return {
    context,
    actor: actorFrom(principal, context),
    service: serviceFrom(options),
  };
}

function publicSession(session: ClinicalScribeSession) {
  return {
    id: session.id,
    encounterId: session.encounterId,
    status: session.status,
    storageState: session.storageState,
    version: session.version,
    startedAt: session.startedAt,
    updatedAt: session.updatedAt,
    ...(session.stoppedAt ? { stoppedAt: session.stoppedAt } : {}),
    ...(session.consentWithdrawnAt
      ? { consentWithdrawnAt: session.consentWithdrawnAt }
      : {}),
    expiresAt: session.expiresAt,
    consent: {
      materialVersion: session.consent.materialVersion,
      subject: session.consent.subject,
      method: session.consent.method,
      confirmedAt: session.consent.confirmedAt,
    },
  };
}

function publicTranscript(transcript: ScribeTranscript) {
  return {
    id: transcript.id,
    sessionId: transcript.sessionId,
    encounterId: transcript.encounterId,
    version: transcript.version,
    language: transcript.language,
    spans: transcript.spans.map((span) => ({
      id: span.id,
      startMs: span.startMs,
      endMs: span.endMs,
      originalText: span.originalText,
      revisedText: span.revisedText,
      speaker: span.speaker,
      speakerLabeledByClinician: span.speakerLabeledByClinician,
      asrConfidence: span.asrConfidence,
      uncertainty: span.uncertainty,
      reviewStatus: span.reviewStatus,
    })),
  };
}

function publicDraft(draft: ScribeWorkingNoteDraft) {
  return {
    id: draft.id,
    sessionId: draft.sessionId,
    encounterId: draft.encounterId,
    formalState: draft.formalState,
    draftOnly: draft.draftOnly,
    fields: draft.fields,
    version: draft.version,
    createdAt: draft.createdAt,
  };
}

export function registerClinicalScribeRoutes(
  app: FastifyInstance,
  options: ClinicalScribeRouteOptions,
): void {
  app.get(
    "/v1/encounters/:encounterId/clinical-scribe/capability",
    async (request) => {
      const params = encounterParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_READ,
      );
      const capability = await authorized.service.getCapability({
        context: authorized.context,
        encounterId: params.encounterId,
      });
      return { data: { capability }, correlationId: request.id };
    },
  );

  app.get(
    "/v1/encounters/:encounterId/clinical-scribe/session",
    async (request) => {
      const params = encounterParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_READ,
      );
      const session = await authorized.service.readCurrentSession({
        context: authorized.context,
        encounterId: params.encounterId,
        actor: authorized.actor,
        correlationId: request.id,
      });
      return {
        data: { session: session ? publicSession(session) : null },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/clinical-scribe/sessions",
    async (request) => {
      const params = encounterParamsSchema.parse(request.params);
      const body = startBodySchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const result = await authorized.service.startSession({
        context: authorized.context,
        encounterId: params.encounterId,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey: idempotencyKeyFrom(request),
        consent: body.consent,
      });
      return {
        data: {
          session: publicSession(result.session),
          replayed: result.replayed,
        },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/audio",
    async (request) => {
      const params = sessionParamsSchema.parse(request.params);
      const body = audioUploadBodySchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const bytes = Buffer.from(body.base64, "base64");
      if (bytes.length === 0 || bytes.length > 15_000_000) {
        throw new AppError(
          413,
          "CLINICAL_SCRIBE_AUDIO_SIZE_INVALID",
          "录音文件为空或超过 15MB 限制。",
          false,
        );
      }
      const result = await authorized.service.uploadSessionAudio({
        context: authorized.context,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey: idempotencyKeyFrom(request),
        bytes,
        contentType: body.contentType,
        fileName: body.fileName,
      });
      return {
        data: {
          uploaded: true,
          byteLength: bytes.length,
          replayed: result.replayed,
        },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/actions",
    async (request) => {
      const params = sessionParamsSchema.parse(request.params);
      const body = recordingTransitionInputSchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const result = await authorized.service.transitionSession({
        context: authorized.context,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey: idempotencyKeyFrom(request),
        action: body.action,
        expectedVersion: body.expectedVersion,
      });
      return {
        data: {
          session: publicSession(result.session),
          replayed: result.replayed,
        },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/delete-audio",
    async (request) => {
      const params = sessionParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const session = await authorized.service.deleteSessionAudio({
        context: authorized.context,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        actor: authorized.actor,
        correlationId: request.id,
      });
      return {
        data: { session: publicSession(session) },
        correlationId: request.id,
      };
    },
  );

  app.get(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/transcript",
    async (request) => {
      const params = sessionParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_READ,
      );
      const transcript = await transcriptServiceFrom(options).readTranscript({
        context: authorized.context,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        actor: authorized.actor,
        correlationId: request.id,
      });
      return {
        data: { transcript: transcript ? publicTranscript(transcript) : null },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/transcript",
    async (request) => {
      const params = sessionParamsSchema.parse(request.params);
      const body = transcribeBodySchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const result = await transcriptServiceFrom(
        options,
      ).transcribeStoppedSession({
        context: authorized.context,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey: idempotencyKeyFrom(request),
        durationMs: body.durationMs,
        contentType: body.contentType,
      });
      return {
        data: {
          transcript: publicTranscript(result.transcript),
          replayed: result.replayed,
        },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/transcript/spans/:spanId/speaker",
    async (request) => {
      const params = spanParamsSchema.parse(request.params);
      const body = speakerBodySchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const transcript = await transcriptServiceFrom(options).labelSpeaker({
        context: authorized.context,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        actor: authorized.actor,
        correlationId: request.id,
        spanId: params.spanId,
        speaker: body.speaker,
        expectedVersion: body.expectedVersion,
      });
      return {
        data: { transcript: publicTranscript(transcript) },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/transcript/spans/:spanId/revision",
    async (request) => {
      const params = spanParamsSchema.parse(request.params);
      const body = revisionBodySchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const transcript = await transcriptServiceFrom(options).reviseSpan({
        context: authorized.context,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        actor: authorized.actor,
        correlationId: request.id,
        spanId: params.spanId,
        revisedText: body.revisedText,
        expectedVersion: body.expectedVersion,
      });
      return {
        data: { transcript: publicTranscript(transcript) },
        correlationId: request.id,
      };
    },
  );

  app.get(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/note-draft",
    async (request) => {
      const params = sessionParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_READ,
      );
      const draft = await transcriptServiceFrom(options).readNoteDraft({
        context: authorized.context,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        actor: authorized.actor,
        correlationId: request.id,
      });
      return {
        data: { noteDraft: draft ? publicDraft(draft) : null },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/note-draft",
    async (request) => {
      const params = sessionParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const result = await transcriptServiceFrom(options).generateNoteDraft({
        context: authorized.context,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey: idempotencyKeyFrom(request),
      });
      return {
        data: {
          noteDraft: publicDraft(result.draft),
          replayed: result.replayed,
        },
        correlationId: request.id,
      };
    },
  );
}
