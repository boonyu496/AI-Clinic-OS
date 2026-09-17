import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import {
  diagnosisCodeCatalogCopy,
  publicDiagnosisCodeRelease,
} from "../domain/diagnosis-code-catalog.js";
import { requestContextSchema } from "../domain/patient.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { DiagnosisCodeCatalogRepository } from "../ports/diagnosis-code-catalog-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import { authorizeProtectedRequest } from "./authorization-guard.js";

export interface DiagnosisCodeCatalogRouteOptions {
  diagnosisCodeCatalogRepository?: DiagnosisCodeCatalogRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(64),
});

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function registerDiagnosisCodeCatalogRoutes(
  app: FastifyInstance,
  options: DiagnosisCodeCatalogRouteOptions,
): void {
  app.get("/v1/diagnosis-codes", async (request) => {
    const query = searchQuerySchema.parse(request.query);
    await authorizeProtectedRequest(request, options, {
      action: authorizationActionIds.DIAGNOSIS_CATALOG_READ,
      identityUnconfiguredCode: "DIAGNOSIS_CATALOG_IDENTITY_UNCONFIGURED",
      identityUnconfiguredMessage: "诊断编码目录身份校验尚未配置。",
      authorizationUnconfiguredCode:
        "DIAGNOSIS_CATALOG_AUTHORIZATION_UNCONFIGURED",
      authorizationUnconfiguredMessage: "诊断编码目录授权服务尚未配置。",
      forbiddenCode: "DIAGNOSIS_CATALOG_ACCESS_FORBIDDEN",
      forbiddenMessage: "无权检索诊断编码目录。",
    });
    requestContextSchema.parse({
      tenantId: firstHeader(request.headers["x-tenant-id"]),
      clinicId: firstHeader(request.headers["x-clinic-id"]),
    });
    const repository = options.diagnosisCodeCatalogRepository;
    if (!repository) {
      return {
        data: {
          catalog: {
            availability: "UNAVAILABLE",
            message: diagnosisCodeCatalogCopy.unavailable,
            release: null,
            items: [],
          },
        },
        correlationId: request.id,
      };
    }
    const result = await repository.searchActive(query.q);
    return {
      data: {
        catalog: {
          availability: result.availability,
          message:
            result.availability === "NOT_CONFIGURED"
              ? diagnosisCodeCatalogCopy.notConfigured
              : diagnosisCodeCatalogCopy.searchHint,
          release: result.release
            ? publicDiagnosisCodeRelease(result.release)
            : null,
          items: result.items.map((item) => ({
            code: item.code,
            display: item.display,
            system: result.release?.codingSystem,
            version: result.release?.codingVersion,
          })),
        },
      },
      correlationId: request.id,
    };
  });
}
