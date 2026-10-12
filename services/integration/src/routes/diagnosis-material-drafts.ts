import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  authorizeProtectedRequest,
  type AuthorizationGuardOptions,
} from "./authorization-guard.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type { DiagnosisMaterialDraftRepository } from "../ports/diagnosis-material-draft-repository.js";
import { DiagnosisMaterialDraftService } from "../application/diagnosis-material-draft-service.js";
import { AppError } from "../errors.js";
export function registerDiagnosisMaterialDraftRoutes(
  app: FastifyInstance,
  options: AuthorizationGuardOptions & {
    diagnosisMaterialDraftRepository?: DiagnosisMaterialDraftRepository;
  },
) {
  const auth = (request: Parameters<typeof authorizeProtectedRequest>[0]) =>
    authorizeProtectedRequest(request, options, {
      action: authorizationActionIds.DIAGNOSIS_CATALOG_STAGE,
      identityUnconfiguredCode: "IDENTITY_UNCONFIGURED",
      identityUnconfiguredMessage: "身份服务尚未配置。",
      authorizationUnconfiguredCode: "AUTHORIZATION_UNCONFIGURED",
      authorizationUnconfiguredMessage: "授权服务尚未配置。",
      forbiddenCode: "DIAGNOSIS_MATERIAL_FORBIDDEN",
      forbiddenMessage: "无权在此诊所填写目录资料。",
    });
  const service = () => {
    if (!options.diagnosisMaterialDraftRepository)
      throw new AppError(
        503,
        "DIAGNOSIS_MATERIAL_UNCONFIGURED",
        "目录资料收集尚未配置，当前填写未提交。请联系负责人。",
      );
    return new DiagnosisMaterialDraftService(
      options.diagnosisMaterialDraftRepository,
    );
  };
  app.get("/v1/diagnosis-catalog/material-drafts", async (request) => {
    const { principal, scope } = await auth(request);
    z.object({}).strict().parse(request.query);
    return service().context(principal, scope, request.id);
  });
  app.post("/v1/diagnosis-catalog/material-drafts", async (request) => {
    const { principal, scope } = await auth(request);
    if (
      request.headers["x-expected-tenant-id"] !== scope.tenantId ||
      request.headers["x-expected-clinic-id"] !== scope.clinicId
    )
      throw new AppError(
        409,
        "DIAGNOSIS_MATERIAL_SCOPE_CHANGED",
        "诊所范围已变化，请重新打开资料页面后填写。",
      );
    if (
      z
        .string()
        .min(1)
        .max(128)
        .parse(request.headers["x-expected-actor-id"]) !== principal.id
    )
      throw new AppError(
        409,
        "DIAGNOSIS_MATERIAL_ACCOUNT_CHANGED",
        "登录账户已变化，请重新打开资料页面后填写。",
      );
    return service().submit(
      principal,
      scope,
      request.id,
      z.string().parse(request.headers["idempotency-key"]),
      request.body,
    );
  });
}
