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
import { ClinicalScribeCaptureCoordinator } from "../application/clinical-scribe-capture-coordinator.js";
import type { ClinicalScribeCaptureRepository } from "../ports/clinical-scribe-capture-repository.js";
import {
  CAPTURE_MAX_ACTIVE_MS,
  isSafeCapturePatientLabel,
} from "../domain/clinical-scribe-capture.js";

const encounterParamsSchema = z.object({ encounterId: patientIdSchema });
const sessionParamsSchema = z.object({
  encounterId: patientIdSchema,
  sessionId: recordingSessionIdSchema,
});
const startBodySchema = z.object({
  consent: recordingConsentAttestationSchema,
  captureDeviceId: z.string().uuid().optional(),
});
const captureDeviceParamsSchema = z.object({ deviceId: z.string().uuid() });
const captureChunkParamsSchema = z.object({
  encounterId: patientIdSchema,
  sessionId: recordingSessionIdSchema,
  sequence: z.coerce.number().int().nonnegative(),
});
const captureHeartbeatBodySchema = z
  .object({
    microphoneReady: z.boolean().optional(),
    acknowledgement: z
      .object({
        sessionId: recordingSessionIdSchema.optional(),
        encounterId: patientIdSchema.optional(),
        commandVersion: z.number().int().positive(),
        state: z.enum([
          "RECORDING",
          "PAUSED",
          "UPLOADING",
          "INTERRUPTED",
          "FAILED",
          "CONSENT_WITHDRAWN",
        ]),
        activeRecordingMs: z.number().int().min(0).max(1_800_000),
      })
      .optional(),
  })
  .strict();
const captureChunkBodySchema = z
  .object({
    deviceId: z.string().uuid(),
    durationMs: z.number().int().positive().max(20_000),
    contentSha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
    base64: z
      .string()
      .min(4)
      .max(1_500_000)
      .regex(
        /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u,
      ),
  })
  .strict();
const captureFinalizeBodySchema = z
  .object({ deviceId: z.string().uuid() })
  .strict();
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
  clinicalScribeCaptureRepository?: ClinicalScribeCaptureRepository;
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

function captureCoordinatorFrom(options: ClinicalScribeRouteOptions) {
  const repository = requireConfigured(
    options.clinicalScribeCaptureRepository,
    "CLINICAL_SCRIBE_CAPTURE_UNCONFIGURED",
    "远程采音协调尚未配置。",
  );
  return new ClinicalScribeCaptureCoordinator({
    repository,
    ...(options.clinicalScribeRepository
      ? { sessionRepository: options.clinicalScribeRepository }
      : {}),
    ...(options.clinicalScribeAudioStorage
      ? { audioStorage: options.clinicalScribeAudioStorage }
      : {}),
    ...(options.clinicalGateway &&
    options.clinicalScribeRepository &&
    options.clinicalScribeTranscriptRepository
      ? { transcriptService: transcriptServiceFrom(options) }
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

function publicCaptureRun(
  run: Awaited<ReturnType<ClinicalScribeCaptureCoordinator["readRun"]>>,
) {
  if (!run) return null;
  return {
    sessionId: run.sessionId,
    encounterId: run.encounterId,
    deviceId: run.deviceId,
    state: run.state,
    activeRecordingMs: run.activeRecordingMs,
    lastHeartbeatAt: run.lastHeartbeatAt,
    commandVersion: run.commandVersion,
    acknowledgedCommandVersion: run.acknowledgedCommandVersion,
    commandIssuedAt: run.commandIssuedAt,
    ...(run.failureCode ? { failureCode: run.failureCode } : {}),
  };
}

export function registerClinicalScribeRoutes(
  app: FastifyInstance,
  options: ClinicalScribeRouteOptions,
): void {
  app.post("/v1/clinical-scribe/capture-devices/arm", async (request) => {
    const body = captureDeviceParamsSchema.parse(request.body);
    const authorized = await authorizedRequest(
      request,
      options,
      authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
    );
    const device = await captureCoordinatorFrom(options).armDevice({
      context: authorized.context,
      actor: authorized.actor,
      correlationId: request.id,
      deviceId: body.deviceId,
    });
    return { data: { device }, correlationId: request.id };
  });

  app.get("/v1/clinical-scribe/capture-devices/current", async (request) => {
    const authorized = await authorizedRequest(
      request,
      options,
      authorizationActionIds.CLINICAL_SCRIBE_READ,
    );
    const device = await captureCoordinatorFrom(options).readDevice({
      context: authorized.context,
      actor: authorized.actor,
      correlationId: request.id,
    });
    return { data: { device: device ?? null }, correlationId: request.id };
  });

  app.get("/v1/clinical-scribe/capture-runs/current", async (request) => {
    z.object({}).strict().parse(request.query);
    const authorized = await authorizedRequest(
      request,
      options,
      authorizationActionIds.CLINICAL_SCRIBE_READ,
    );
    const capture = await captureCoordinatorFrom(options).readActiveRun({
      context: authorized.context,
      actor: authorized.actor,
      correlationId: request.id,
    });
    return {
      data: { capture: publicCaptureRun(capture) },
      correlationId: request.id,
    };
  });

  app.post(
    "/v1/clinical-scribe/capture-runs/stale-empty/release",
    async (request) => {
      const body = z
        .object({ sessionId: recordingSessionIdSchema })
        .strict()
        .parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const capture = await captureCoordinatorFrom(
        options,
      ).releaseStaleEmptyRun({
        context: authorized.context,
        actor: authorized.actor,
        correlationId: request.id,
        sessionId: body.sessionId,
      });
      return {
        data: { capture: publicCaptureRun(capture) },
        correlationId: request.id,
      };
    },
  );

  const captureActiveEncounterBodySchema = z
    .object({
      deviceId: z.string().uuid(),
      expectedBindingVersion: z.number().int().nonnegative(),
      encounterId: patientIdSchema.optional(),
      patientLabel: z
        .string()
        .max(128)
        .refine(isSafeCapturePatientLabel)
        .optional(),
    })
    .strict()
    .refine((body) => Boolean(body.encounterId) === Boolean(body.patientLabel));

  app.post(
    "/v1/clinical-scribe/capture-devices/active-encounter",
    async (request) => {
      const body = captureActiveEncounterBodySchema.parse(request.body ?? {});
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const coordinator = captureCoordinatorFrom(options);
      if (body.encounterId) {
        const encounter = await requireConfigured(
          options.clinicalGateway,
          "CLINICAL_GATEWAY_UNCONFIGURED",
          "临床网关未配置。",
        ).getEncounter(authorized.context, body.encounterId);
        if (!encounter || encounter.id !== body.encounterId) {
          throw new AppError(
            404,
            "ENCOUNTER_NOT_FOUND",
            "未找到当前诊所的就诊。",
            false,
          );
        }
        if (encounter.status !== "in-progress") {
          throw new AppError(
            409,
            "ENCOUNTER_NOT_IN_PROGRESS",
            "就诊已结束，不能绑定采音。",
            false,
          );
        }
      }
      const device = await coordinator.setActiveEncounter({
        deviceId: body.deviceId,
        expectedBindingVersion: body.expectedBindingVersion,
        context: authorized.context,
        actor: authorized.actor,
        correlationId: request.id,
        ...(body.encounterId !== undefined
          ? { encounterId: body.encounterId }
          : {}),
        ...(body.patientLabel !== undefined
          ? { patientLabel: body.patientLabel }
          : {}),
      });
      return { data: { device: device ?? null }, correlationId: request.id };
    },
  );

  app.post(
    "/v1/clinical-scribe/capture-devices/:deviceId/heartbeat",
    async (request) => {
      const params = captureDeviceParamsSchema.parse(request.params);
      const body = captureHeartbeatBodySchema.parse(request.body ?? {});
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const coordinator = captureCoordinatorFrom(options);
      const result = await coordinator.heartbeat({
        context: authorized.context,
        actor: authorized.actor,
        correlationId: request.id,
        deviceId: params.deviceId,
        microphoneReady: body.microphoneReady === true,
        ...(body.acknowledgement
          ? { acknowledgement: body.acknowledgement }
          : {}),
      });
      if (
        result.run?.state === "RECORDING" &&
        result.run.activeRecordingMs >= CAPTURE_MAX_ACTIVE_MS
      ) {
        const session = await authorized.service.readCurrentSession({
          context: authorized.context,
          encounterId: result.run.encounterId,
          actor: authorized.actor,
          correlationId: request.id,
        });
        if (
          session?.id === result.run.sessionId &&
          session.status === "RECORDING"
        ) {
          await authorized.service.transitionSession({
            context: authorized.context,
            encounterId: result.run.encounterId,
            sessionId: result.run.sessionId,
            actor: authorized.actor,
            correlationId: request.id,
            idempotencyKey: `capture-limit:${result.run.sessionId}`,
            action: "STOP",
            expectedVersion: session.version,
          });
          result.run = (
            await coordinator.queueCommand({
              context: authorized.context,
              actor: authorized.actor,
              correlationId: request.id,
              encounterId: result.run.encounterId,
              sessionId: result.run.sessionId,
              action: "STOP",
              idempotencyKey: `capture-limit:${result.run.sessionId}`,
            })
          ).run;
        }
      }
      return { data: result, correlationId: request.id };
    },
  );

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
      const capture =
        session && options.clinicalScribeCaptureRepository
          ? await captureCoordinatorFrom(options).readRun({
              context: authorized.context,
              encounterId: params.encounterId,
              sessionId: session.id,
              actor: authorized.actor,
              correlationId: request.id,
            })
          : undefined;
      return {
        data: {
          session: session ? publicSession(session) : null,
          capture: publicCaptureRun(capture),
        },
        correlationId: request.id,
      };
    },
  );

  app.get(
    "/v1/encounters/:encounterId/clinical-scribe/sessions",
    async (request) => {
      const params = encounterParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_READ,
      );
      const sessions = await authorized.service.readSessionHistory({
        context: authorized.context,
        encounterId: params.encounterId,
        actor: authorized.actor,
        correlationId: request.id,
      });
      return {
        data: { sessions: sessions.map(publicSession) },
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
      if (options.clinicalScribeCaptureRepository && !body.captureDeviceId) {
        throw new AppError(
          400,
          "CAPTURE_DEVICE_REQUIRED",
          "请先在手机端启用采音设备。",
          false,
        );
      }
      if (body.captureDeviceId) {
        const device = await captureCoordinatorFrom(options).readDevice({
          context: authorized.context,
          actor: authorized.actor,
          correlationId: request.id,
          deviceId: body.captureDeviceId,
        });
        if (!device || device.state !== "READY")
          throw new AppError(
            409,
            "CAPTURE_DEVICE_OFFLINE",
            "采音设备未就绪。",
            false,
          );
        if (device.microphoneReady !== true)
          throw new AppError(
            409,
            "CAPTURE_MICROPHONE_NOT_READY",
            "请在手机启用麦克风并保持采音页在前台。",
            false,
          );
      }
      const startIdempotencyKey = idempotencyKeyFrom(request);
      const result = await authorized.service.startSession({
        context: authorized.context,
        encounterId: params.encounterId,
        actor: authorized.actor,
        correlationId: request.id,
        idempotencyKey: startIdempotencyKey,
        consent: body.consent,
      });
      let capture;
      if (body.captureDeviceId) {
        try {
          capture = await captureCoordinatorFrom(options).bindRun({
            context: authorized.context,
            actor: authorized.actor,
            correlationId: request.id,
            encounterId: params.encounterId,
            sessionId: result.session.id,
            deviceId: body.captureDeviceId,
          });
        } catch (error) {
          await authorized.service.transitionSession({
            context: authorized.context,
            encounterId: params.encounterId,
            sessionId: result.session.id,
            actor: authorized.actor,
            correlationId: request.id,
            idempotencyKey: `capture-bind-compensate:${startIdempotencyKey}`,
            action: "STOP",
            expectedVersion: result.session.version,
          });
          throw error;
        }
      }
      return {
        data: {
          session: publicSession(result.session),
          capture: capture ? publicCaptureRun(capture) : null,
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

  app.get(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/capture",
    async (request) => {
      const params = sessionParamsSchema.parse(request.params);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_READ,
      );
      const capture = await captureCoordinatorFrom(options).readRun({
        context: authorized.context,
        actor: authorized.actor,
        correlationId: request.id,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
      });
      return {
        data: { capture: publicCaptureRun(capture) },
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
      const actionIdempotencyKey = idempotencyKeyFrom(request);
      const currentCapture = options.clinicalScribeCaptureRepository
        ? await captureCoordinatorFrom(options).readRun({
            context: authorized.context,
            actor: authorized.actor,
            correlationId: request.id,
            encounterId: params.encounterId,
            sessionId: params.sessionId,
          })
        : undefined;
      if (
        currentCapture?.failureCode === "CAPTURE_ENCOUNTER_CHANGED" &&
        body.action !== "WITHDRAW_CONSENT"
      ) {
        throw new AppError(
          409,
          "CAPTURE_ENCOUNTER_CHANGED",
          "就诊已切换，旧采音会话不能继续。",
          false,
        );
      }
      const interruptedResume =
        body.action === "RESUME" && currentCapture?.state === "INTERRUPTED";
      let recoveringSession;
      if (interruptedResume) {
        recoveringSession = await authorized.service.readCurrentSession({
          context: authorized.context,
          encounterId: params.encounterId,
          actor: authorized.actor,
          correlationId: request.id,
        });
        if (
          !recoveringSession ||
          recoveringSession.id !== params.sessionId ||
          !["RECORDING", "PAUSED"].includes(recoveringSession.status) ||
          recoveringSession.version !== body.expectedVersion
        ) {
          throw new AppError(
            409,
            "CLINICAL_SCRIBE_VERSION_CONFLICT",
            "录音状态已变化，请重新核对本次问诊。",
            false,
          );
        }
        const device = await captureCoordinatorFrom(options).readDevice({
          context: authorized.context,
          actor: authorized.actor,
          correlationId: request.id,
          deviceId: currentCapture!.deviceId,
        });
        if (
          !device ||
          device.state === "OFFLINE" ||
          device.state === "REVOKED" ||
          device.microphoneReady !== true ||
          ((device.bindingVersion ?? 0) > 0 &&
            device.activeEncounterId !== params.encounterId)
        ) {
          throw new AppError(
            409,
            "CAPTURE_MICROPHONE_NOT_READY",
            "请在手机上启用麦克风并保持采音页在前台。",
            false,
          );
        }
      }
      const result =
        recoveringSession?.status === "RECORDING"
          ? { session: recoveringSession, replayed: false }
          : await authorized.service.transitionSession({
              context: authorized.context,
              encounterId: params.encounterId,
              sessionId: params.sessionId,
              actor: authorized.actor,
              correlationId: request.id,
              idempotencyKey: actionIdempotencyKey,
              action: body.action,
              expectedVersion: body.expectedVersion,
            });
      if (!result.session || result.session.id !== params.sessionId) {
        throw new AppError(
          404,
          "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
          "未找到当前录音会话。",
          false,
        );
      }
      const capture = options.clinicalScribeCaptureRepository
        ? await captureCoordinatorFrom(options).queueCommand({
            context: authorized.context,
            actor: authorized.actor,
            correlationId: request.id,
            encounterId: params.encounterId,
            sessionId: params.sessionId,
            action: body.action,
            idempotencyKey: actionIdempotencyKey,
          })
        : undefined;
      return {
        data: {
          session: publicSession(result.session),
          capture: capture ? publicCaptureRun(capture.run) : null,
          replayed: result.replayed,
        },
        correlationId: request.id,
      };
    },
  );

  app.put(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/audio-chunks/:sequence",
    async (request) => {
      const params = captureChunkParamsSchema.parse(request.params);
      const body = captureChunkBodySchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const bytes = Buffer.from(body.base64, "base64");
      const result = await captureCoordinatorFrom(options).writeChunk({
        context: authorized.context,
        actor: authorized.actor,
        correlationId: request.id,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        deviceId: body.deviceId,
        sequence: params.sequence,
        durationMs: body.durationMs,
        contentSha256: body.contentSha256,
        bytes,
      });
      return {
        data: { uploaded: true, replayed: result.replayed },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/clinical-scribe/sessions/:sessionId/audio/finalize",
    async (request) => {
      const params = sessionParamsSchema.parse(request.params);
      const body = captureFinalizeBodySchema.parse(request.body);
      const authorized = await authorizedRequest(
        request,
        options,
        authorizationActionIds.CLINICAL_SCRIBE_CONTROL,
      );
      const result = await captureCoordinatorFrom(options).finalize({
        context: authorized.context,
        actor: authorized.actor,
        correlationId: request.id,
        encounterId: params.encounterId,
        sessionId: params.sessionId,
        deviceId: body.deviceId,
      });
      return {
        data: {
          capture: publicCaptureRun(result.run),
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
