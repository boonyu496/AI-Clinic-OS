import { randomUUID } from "node:crypto";
import Fastify, {
  LogController,
  type FastifyRequest,
  type FastifyServerOptions,
} from "fastify";

import { ZodError } from "zod";
import { AppError } from "./errors.js";
import {
  emitOperationalLog,
  enterRequestTrace,
  type OperationalLogFields,
} from "./observability/operational-logger.js";

import type { ClinicalGateway } from "./ports/clinical-gateway.js";
import type { DiagnosisDraftRepository } from "./ports/diagnosis-draft-repository.js";
import type { EncounterNoteRepository } from "./ports/encounter-note-repository.js";
import type { PrincipalResolver } from "./ports/principal-resolver.js";
import type { PrescriptionDraftRepository } from "./ports/prescription-draft-repository.js";

import type { WorkspaceAccessAuditRepository } from "./ports/workspace-access-audit-repository.js";
import { registerClinicalNoteRoutes } from "./routes/clinical-notes.js";
import { registerDiagnosisDraftRoutes } from "./routes/diagnosis-drafts.js";
import { registerDoctorWorkspaceRoutes } from "./routes/doctor-workspace.js";
import { registerPatientRoutes } from "./routes/patients.js";
import { registerPrescriptionDraftRoutes } from "./routes/prescription-drafts.js";

const SERVICE_NAME = "clinic-integration";
const SERVICE_VERSION = "0.2.0";
const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export const OPERATIONAL_LOG_REDACTION_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers['x-api-key']",
  "req.headers['idempotency-key']",
  "req.headers.access_token",
  "req.headers.refresh_token",
  "req.headers.client_secret",
  "req.headers.password",
  "req.headers.DATABASE_URL",
  "res.headers.set-cookie",
  "headers.authorization",
  "headers.cookie",
  "authorization",
  "cookie",
  "access_token",
  "refresh_token",
  "client_secret",
  "password",
  "DATABASE_URL",
] as const;

export interface BuildAppOptions {
  logger?: FastifyServerOptions["logger"];
  environment?: string;

  clinicalGateway?: ClinicalGateway;
  encounterNoteRepository?: EncounterNoteRepository;
  diagnosisDraftRepository?: DiagnosisDraftRepository;
  prescriptionDraftRepository?: PrescriptionDraftRepository;
  principalResolver?: PrincipalResolver;

  workspaceAccessAuditRepository?: WorkspaceAccessAuditRepository;
}

function requestIdFromHeader(header: string | string[] | undefined): string {
  if (typeof header === "string" && CORRELATION_ID_PATTERN.test(header)) {
    return header;
  }

  return randomUUID();
}

export function buildApp(options: BuildAppOptions = {}) {
  const environment =
    options.environment ?? process.env.NODE_ENV ?? "development";
  const requestStartedAt = new WeakMap<object, number>();
  const responseErrorCodes = new WeakMap<object, string>();
  const app = Fastify({
    logger: options.logger ?? {
      level: "info",

      redact: {
        paths: [...OPERATIONAL_LOG_REDACTION_PATHS],
        remove: true,
      },
    },
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: (request) =>
      requestIdFromHeader(request.headers["x-correlation-id"]),
  });

  const loggerAwareGateway = options.clinicalGateway as
    | (ClinicalGateway & {
        setOperationalLogger?: (logger: typeof app.log) => void;
      })
    | undefined;
  loggerAwareGateway?.setOperationalLogger?.(app.log);

  function routeFor(request: FastifyRequest): string {
    return request.routeOptions?.url ?? "unmatched";
  }

  function requestLogFields(
    request: FastifyRequest,
    fields: OperationalLogFields = {},
  ): OperationalLogFields {
    return {
      service: SERVICE_NAME,
      environment,
      correlation_id: request.id,
      request_id: request.id,
      method: request.method,
      route: routeFor(request),
      ...fields,
    };
  }

  app.addHook("onRequest", async (request) => {
    const route = routeFor(request);
    requestStartedAt.set(request, performance.now());
    enterRequestTrace({
      correlationId: request.id,
      environment,
      method: request.method,
      route,
    });
    emitOperationalLog(
      request.log,
      "info",
      "http.request.started",
      requestLogFields(request),
    );
  });

  app.addHook("onResponse", async (request, reply) => {
    const startedAt = requestStartedAt.get(request) ?? performance.now();
    const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
    const errorCode = responseErrorCodes.get(request);
    const level = reply.statusCode >= 500 ? "error" : "info";
    const event =
      reply.statusCode >= 500
        ? "http.request.failed"
        : "http.request.completed";
    emitOperationalLog(
      request.log,
      level,
      event,
      requestLogFields(request, {
        status_code: reply.statusCode,
        duration_ms: durationMs,
        ...(errorCode ? { error_code: errorCode } : {}),
      }),
    );
  });

  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("x-correlation-id", request.id);
    return payload;
  });

  app.setNotFoundHandler(async (request, reply) => {
    responseErrorCodes.set(request, "ROUTE_NOT_FOUND");
    await reply.status(404).send({
      error: {
        code: "ROUTE_NOT_FOUND",
        message: "未找到请求的服务路径。",
        correlationId: request.id,
        retryable: false,
      },
    });
  });

  app.setErrorHandler(async (error, request, reply) => {
    if (error instanceof ZodError) {
      responseErrorCodes.set(request, "VALIDATION_ERROR");
      await reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: error.issues[0]?.message ?? "请求参数不正确。",
          correlationId: request.id,
          retryable: false,
        },
      });
      return;
    }

    if (error instanceof AppError) {
      responseErrorCodes.set(request, error.code);
      emitOperationalLog(
        request.log,
        error.statusCode >= 500 ? "error" : "warn",
        "http.request.handled_error",
        requestLogFields(request, {
          status_code: error.statusCode,
          error_code: error.code,
        }),
      );

      await reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          correlationId: request.id,
          retryable: error.retryable,
        },
      });
      return;
    }

    const unexpectedError =
      error instanceof Error ? error : new Error("Unknown request error");
    responseErrorCodes.set(request, "INTERNAL_ERROR");
    emitOperationalLog(
      request.log,
      "error",
      "http.request.unexpected_error",
      requestLogFields(request, {
        status_code: 500,
        error_code: "INTERNAL_ERROR",
        operation: unexpectedError.name,
      }),
    );

    await reply.status(500).send({
      error: {
        code: "INTERNAL_ERROR",
        message: "服务暂时无法完成请求。",
        correlationId: request.id,
        retryable: false,
      },
    });
  });

  app.get("/health/live", async (request) => ({
    service: SERVICE_NAME,
    status: "ok" as const,
    version: SERVICE_VERSION,
    timestamp: new Date().toISOString(),
    correlationId: request.id,
  }));

  app.get("/health/ready", async (request, reply) => {
    if (!options.clinicalGateway) {
      return reply.status(503).send({
        service: SERVICE_NAME,
        status: "not_ready",
        version: SERVICE_VERSION,
        timestamp: new Date().toISOString(),
        correlationId: request.id,
        checks: { clinicalPlatform: "unconfigured" },
      });
    }

    try {
      await options.clinicalGateway.checkReady();
      return {
        service: SERVICE_NAME,
        status: "ok" as const,
        version: SERVICE_VERSION,
        timestamp: new Date().toISOString(),
        correlationId: request.id,
        checks: { clinicalPlatform: "ok" as const },
      };
    } catch {
      return reply.status(503).send({
        service: SERVICE_NAME,
        status: "not_ready",
        version: SERVICE_VERSION,
        timestamp: new Date().toISOString(),
        correlationId: request.id,
        checks: { clinicalPlatform: "unavailable" },
      });
    }
  });

  registerPatientRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
  });
  registerClinicalNoteRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.encounterNoteRepository
      ? { encounterNoteRepository: options.encounterNoteRepository }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
  });
  registerDiagnosisDraftRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.diagnosisDraftRepository
      ? { diagnosisDraftRepository: options.diagnosisDraftRepository }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
  });
  registerPrescriptionDraftRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.prescriptionDraftRepository
      ? { prescriptionDraftRepository: options.prescriptionDraftRepository }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
  });
  registerDoctorWorkspaceRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.encounterNoteRepository
      ? { encounterNoteRepository: options.encounterNoteRepository }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.workspaceAccessAuditRepository
      ? {
          workspaceAccessAuditRepository:
            options.workspaceAccessAuditRepository,
        }
      : {}),
  });

  return app;
}
