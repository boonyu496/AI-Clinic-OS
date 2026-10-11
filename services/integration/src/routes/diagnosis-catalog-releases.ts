import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { DiagnosisCatalogFormalService } from "../application/diagnosis-catalog-formal-service.js";
import { DiagnosisCatalogReleaseService } from "../application/diagnosis-catalog-release-service.js";
import {
  authorizationActionIds,
  type AuthorizationAction,
} from "../domain/authorization-actions.js";
import { catalogReviewSchema } from "../domain/diagnosis-catalog-release.js";
import { AppError } from "../errors.js";
import type {
  DiagnosisCatalogReleaseRepository,
  SourceUseReceiptProvider,
} from "../ports/diagnosis-catalog-release-repository.js";
import {
  authorizeProtectedRequest,
  type AuthorizationGuardOptions,
} from "./authorization-guard.js";

export interface DiagnosisCatalogReleaseRouteOptions extends AuthorizationGuardOptions {
  diagnosisCatalogReleaseRepository?: DiagnosisCatalogReleaseRepository;
  diagnosisSourceUseReceiptProvider?: SourceUseReceiptProvider;
  diagnosisCatalogFormalService?: DiagnosisCatalogFormalService;
}
export function registerDiagnosisCatalogReleaseRoutes(
  app: FastifyInstance,
  options: DiagnosisCatalogReleaseRouteOptions,
) {
  const service = () => {
    if (!options.diagnosisCatalogReleaseRepository)
      throw new AppError(
        503,
        "DIAGNOSIS_CATALOG_UNCONFIGURED",
        "诊断目录暂存与审核尚未配置。",
      );
    return new DiagnosisCatalogReleaseService(
      options.diagnosisCatalogReleaseRepository,
      options.diagnosisSourceUseReceiptProvider,
    );
  };
  const authorize = (
    request: Parameters<typeof authorizeProtectedRequest>[0],
    action: AuthorizationAction,
  ) =>
    authorizeProtectedRequest(request, options, {
      action,
      identityUnconfiguredCode: "IDENTITY_UNCONFIGURED",
      identityUnconfiguredMessage: "身份服务尚未配置。",
      authorizationUnconfiguredCode: "AUTHORIZATION_UNCONFIGURED",
      authorizationUnconfiguredMessage: "授权服务尚未配置。",
      forbiddenCode: "DIAGNOSIS_CATALOG_FORBIDDEN",
      forbiddenMessage: "无权在此诊所操作诊断目录。",
    });
  const key = (value: unknown) =>
    z
      .string()
      .regex(/^[A-Za-z0-9._:-]{8,128}$/)
      .parse(value);
  const params = z.object({ releaseId: z.uuid() }).strict();
  app.post(
    "/v1/diagnosis-catalog/releases",
    { bodyLimit: 24 * 1024 * 1024 },
    async (request) => {
      const { principal, scope } = await authorize(
        request,
        authorizationActionIds.DIAGNOSIS_CATALOG_STAGE,
      );
      const body = z
        .object({
          workbookBase64: z
            .string()
            .min(4)
            .max(24 * 1024 * 1024)
            .regex(
              /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/,
            ),
        })
        .strict()
        .parse(request.body);
      return service().stage(
        principal,
        scope,
        request.id,
        key(request.headers["idempotency-key"]),
        Buffer.from(body.workbookBase64, "base64"),
      );
    },
  );
  app.get("/v1/diagnosis-catalog/releases", async (request) => {
    const { principal, scope } = await authorize(
      request,
      authorizationActionIds.DIAGNOSIS_CATALOG_READ,
    );
    z.object({}).strict().parse(request.query);
    return {
      releases: await service().list(principal, scope, request.id),
      usableForFormalDiagnosis: false,
    };
  });
  app.get(
    "/v1/diagnosis-catalog/releases/:releaseId/preview",
    async (request) => {
      const { principal, scope } = await authorize(
        request,
        authorizationActionIds.DIAGNOSIS_CATALOG_READ,
      );
      const { releaseId } = params.parse(request.params);
      const { q } = z
        .object({ q: z.string().trim().min(1).max(100) })
        .strict()
        .parse(request.query);
      return service().preview(principal, scope, request.id, releaseId, q);
    },
  );
  app.get(
    "/v1/diagnosis-catalog/releases/:releaseId/formal-codes",
    async (request) => {
      const { principal, scope } = await authorize(
        request,
        authorizationActionIds.CONDITION_CONFIRM,
      );
      const { releaseId } = params.parse(request.params);
      const { q } = z
        .object({ q: z.string().trim().min(1).max(100) })
        .strict()
        .parse(request.query);
      if (!options.diagnosisCatalogFormalService)
        throw new AppError(
          503,
          "DIAGNOSIS_CATALOG_UNCONFIGURED",
          "正式诊断目录尚未配置。",
        );
      return options.diagnosisCatalogFormalService.search(
        principal,
        scope,
        request.id,
        releaseId,
        q,
      );
    },
  );
  app.post(
    "/v1/diagnosis-catalog/releases/:releaseId/review",
    async (request) => {
      const { principal, scope } = await authorize(
        request,
        authorizationActionIds.DIAGNOSIS_CATALOG_REVIEW,
      );
      const { releaseId } = params.parse(request.params);
      const review = catalogReviewSchema.parse(request.body);
      return service().review(
        principal,
        scope,
        request.id,
        key(request.headers["idempotency-key"]),
        releaseId,
        review,
      );
    },
  );
}
