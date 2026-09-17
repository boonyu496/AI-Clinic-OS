import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { DiagnosisCodeCandidateApplication } from "../application/diagnosis-code-candidate-application.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import { diagnosisCandidateInputSchema } from "../domain/diagnosis-code-candidates.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import { authorizeProtectedRequest } from "./authorization-guard.js";

export interface DiagnosisCandidateRouteOptions {
  diagnosisCodeCandidateApplication?: DiagnosisCodeCandidateApplication;
  clinicalGateway?: ClinicalGateway;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

const reviewSchema = z.strictObject({
  action: z.enum(["ACCEPTED", "IGNORED"]),
  candidateIndex: z.number().int().min(0).max(3),
});

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function encounterId(request: FastifyRequest): string {
  const value = (request.params as { encounterId?: unknown }).encounterId;
  if (typeof value !== "string" || !/^[A-Za-z0-9.-]{1,64}$/.test(value)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Encounter 标识不正确。",
      false,
    );
  }
  return value;
}

function runId(request: FastifyRequest): string {
  const value = (request.params as { runId?: unknown }).runId;
  if (typeof value !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(value)) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "编码候选记录标识不正确。",
      false,
    );
  }
  return value;
}

export function registerDiagnosisCandidateRoutes(
  app: FastifyInstance,
  options: DiagnosisCandidateRouteOptions,
): void {
  app.post(
    "/v1/encounters/:encounterId/diagnosis-candidates",
    async (request) => {
      const { principal, scope } = await authorizeProtectedRequest(
        request,
        options,
        {
          action: authorizationActionIds.DIAGNOSIS_CANDIDATE_GENERATE,
          identityUnconfiguredCode: "DIAGNOSIS_CANDIDATE_IDENTITY_UNCONFIGURED",
          identityUnconfiguredMessage: "编码候选身份校验尚未配置。",
          authorizationUnconfiguredCode:
            "DIAGNOSIS_CANDIDATE_AUTHORIZATION_UNCONFIGURED",
          authorizationUnconfiguredMessage: "编码候选授权服务尚未配置。",
          forbiddenCode: "DIAGNOSIS_CANDIDATE_ACCESS_FORBIDDEN",
          forbiddenMessage: "无权生成诊断编码候选。",
        },
      );
      requestContextSchema.parse(scope);
      const application = options.diagnosisCodeCandidateApplication;
      if (!application) {
        throw new AppError(
          503,
          "DIAGNOSIS_CANDIDATE_UNAVAILABLE",
          "编码候选暂时不可用。可继续检索或手写诊断并签署。",
          false,
        );
      }
      if (options.clinicalGateway) {
        await options.clinicalGateway.getEncounter(scope, encounterId(request));
      }
      const body = diagnosisCandidateInputSchema.parse(request.body ?? {});
      const candidates = await application.generate({
        context: scope,
        encounterId: encounterId(request),
        doctorId: principal.id,
        idempotencyKey: idempotencyKeySchema.parse(
          firstHeader(request.headers["idempotency-key"]),
        ),
        correlationId: request.id,
        subjective: body.subjective,
        objective: body.objective,
      });
      return { data: { candidates }, correlationId: request.id };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/diagnosis-candidates/:runId/review",
    async (request) => {
      const { principal, scope } = await authorizeProtectedRequest(
        request,
        options,
        {
          action: authorizationActionIds.DIAGNOSIS_CANDIDATE_GENERATE,
          identityUnconfiguredCode: "DIAGNOSIS_CANDIDATE_IDENTITY_UNCONFIGURED",
          identityUnconfiguredMessage: "编码候选身份校验尚未配置。",
          authorizationUnconfiguredCode:
            "DIAGNOSIS_CANDIDATE_AUTHORIZATION_UNCONFIGURED",
          authorizationUnconfiguredMessage: "编码候选授权服务尚未配置。",
          forbiddenCode: "DIAGNOSIS_CANDIDATE_ACCESS_FORBIDDEN",
          forbiddenMessage: "无权记录诊断编码候选选用。",
        },
      );
      const application = options.diagnosisCodeCandidateApplication;
      if (!application) {
        throw new AppError(
          503,
          "DIAGNOSIS_CANDIDATE_UNAVAILABLE",
          "编码候选暂时不可用。可继续检索或手写诊断并签署。",
          false,
        );
      }
      const body = reviewSchema.parse(request.body);
      await application.review({
        context: scope,
        encounterId: encounterId(request),
        runId: runId(request),
        actorId: principal.id,
        action: body.action,
        candidateIndex: body.candidateIndex,
        idempotencyKey: idempotencyKeySchema.parse(
          firstHeader(request.headers["idempotency-key"]),
        ),
        correlationId: request.id,
      });
      return {
        data: { recorded: true, draftOnly: true, formalState: "blocked" },
        correlationId: request.id,
      };
    },
  );
}
