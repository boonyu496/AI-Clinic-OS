import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import { drugCatalogSearchSchema } from "../domain/drug-catalog.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import {
  clinicalDrugErpMappingUiCopy,
  publicClinicalDrugErpMapping,
  resolveClinicalDrugErpMapping,
} from "../domain/clinical-drug-erp-mapping.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicalDrugErpMappingRepository } from "../ports/clinical-drug-erp-mapping-repository.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

import type { DrugCatalogWriter } from "../ports/drug-catalog-writer.js";

export interface DrugCatalogRouteOptions {
  drugCatalogReader?: DrugCatalogReader;
  drugCatalogWriter?: DrugCatalogWriter;
  clinicalDrugErpMappingRepository?: ClinicalDrugErpMappingRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

const drugIdSchema = z.string().uuid();

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest) {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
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
  denial: { code: string; message: string } = {
    code: "DRUG_CATALOG_ACCESS_FORBIDDEN",
    message: "无权读取当前诊所的药品目录。",
  },
): void {
  const decision = authorizationService.authorize({
    principal,
    action,
    resourceScope,
  });

  if (decision.outcome === "DENY") {
    throw new AppError(403, denial.code, denial.message, false);
  }
}

function drugId(request: FastifyRequest): string {
  const value = (request.params as { drugId?: unknown }).drugId;
  return drugIdSchema.parse(value);
}

function resolveAuthorizedDependencies(options: DrugCatalogRouteOptions) {
  const reader = requireConfigured(
    options.drugCatalogReader,
    "DRUG_CATALOG_UNCONFIGURED",
    "药品目录读取服务尚未配置。",
  );
  const resolver = requireConfigured(
    options.principalResolver,
    "DRUG_CATALOG_IDENTITY_UNCONFIGURED",
    "药品目录身份校验尚未配置。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "DRUG_CATALOG_AUTHORIZATION_UNCONFIGURED",
    "药品目录授权服务尚未配置。",
  );

  return { reader, resolver, authorizationService };
}

export function registerDrugCatalogRoutes(
  app: FastifyInstance,
  options: DrugCatalogRouteOptions,
): void {
  app.get("/v1/drugs", async (request) => {
    const context = requestContext(request);
    const query = drugCatalogSearchSchema.parse(request.query);
    const { reader, resolver, authorizationService } =
      resolveAuthorizedDependencies(options);
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.DRUG_CATALOG_READ,
      context,
    );

    const drugs = await reader.search({
      scope: context,
      ...(query.q ? { query: query.q } : {}),
    });
    return { data: { drugs }, correlationId: request.id };
  });

  app.get("/v1/drugs/:drugId", async (request) => {
    const context = requestContext(request);
    const currentDrugId = drugId(request);
    const { reader, resolver, authorizationService } =
      resolveAuthorizedDependencies(options);
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.DRUG_CATALOG_READ,
      context,
    );

    const drug = await reader.findById(context, currentDrugId);
    if (!drug) {
      throw new AppError(
        404,
        "DRUG_NOT_FOUND",
        "当前诊所未找到该药品。",
        false,
      );
    }

    return { data: { drug }, correlationId: request.id };
  });

  app.get("/v1/drugs/:drugId/erp-item-mapping", async (request) => {
    const context = requestContext(request);
    const currentDrugId = drugId(request);
    const resolver = requireConfigured(
      options.principalResolver,
      "DRUG_ERP_MAPPING_IDENTITY_UNCONFIGURED",
      "药品映射身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "DRUG_ERP_MAPPING_AUTHORIZATION_UNCONFIGURED",
      "药品映射授权服务尚未配置。",
    );
    const mappingRepository = requireConfigured(
      options.clinicalDrugErpMappingRepository,
      "DRUG_ERP_MAPPING_UNCONFIGURED",
      "临床药品与 ERP 商品映射尚未配置。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.CLINICAL_DRUG_ERP_MAPPING_READ,
      context,
      {
        code: "DRUG_ERP_MAPPING_ACCESS_FORBIDDEN",
        message: "无权读取当前诊所的药品映射。",
      },
    );
    const rows = await mappingRepository.listForCatalogItem(
      context,
      currentDrugId,
    );
    const resolution = resolveClinicalDrugErpMapping({
      catalogItemId: currentDrugId,
      rows,
    });
    return {
      data: {
        outcome: resolution.outcome,
        mapping:
          resolution.outcome === "UNIQUE" && resolution.mapping
            ? publicClinicalDrugErpMapping(resolution.mapping)
            : null,
        uiCopy: clinicalDrugErpMappingUiCopy,
        message: resolution.message,
      },
      correlationId: request.id,
    };
  });

  app.get("/v1/drugs/:drugId/shelf-location", async (request) => {
    const context = requestContext(request);
    const currentDrugId = drugId(request);
    const { resolver, authorizationService } =
      resolveAuthorizedDependencies(options);
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.DRUG_CATALOG_READ,
      context,
    );

    const drug = await requireConfigured(
      options.drugCatalogReader,
      "DRUG_CATALOG_UNCONFIGURED",
      "药品目录读取服务尚未配置。",
    ).findById(context, currentDrugId);
    if (!drug) {
      throw new AppError(
        404,
        "DRUG_NOT_FOUND",
        "当前诊所未找到该药品。",
        false,
      );
    }
    const writer = requireConfigured(
      options.drugCatalogWriter,
      "DRUG_SHELF_LOCATION_UNCONFIGURED",
      "药品货位读取服务尚未配置。",
    );
    const record = await writer.getShelfLocation(context, currentDrugId);
    return { data: { record }, correlationId: request.id };
  });
}
