import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import { requestContextSchema } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { DrugCatalogReader } from "../ports/drug-catalog-reader.js";
import type { InventoryStatusReader } from "../ports/inventory-status-reader.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface InventoryStatusRouteOptions {
  drugCatalogReader?: DrugCatalogReader;
  inventoryStatusReader?: InventoryStatusReader;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

const drugIdSchema = z.string().uuid();

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest): ResourceScope {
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
): void {
  const decision = authorizationService.authorize({
    principal,
    action,
    resourceScope,
  });

  if (decision.outcome === "DENY") {
    throw new AppError(
      403,
      "INVENTORY_STATUS_ACCESS_FORBIDDEN",
      "无权读取当前诊所的库存状态。",
      false,
    );
  }
}

function drugId(request: FastifyRequest): string {
  const value = (request.params as { drugId?: unknown }).drugId;
  return drugIdSchema.parse(value);
}

export function registerInventoryStatusRoutes(
  app: FastifyInstance,
  options: InventoryStatusRouteOptions,
): void {
  app.get("/v1/drugs/:drugId/inventory-status", async (request) => {
    const context = requestContext(request);
    const currentDrugId = drugId(request);
    const drugCatalogReader = requireConfigured(
      options.drugCatalogReader,
      "DRUG_CATALOG_UNCONFIGURED",
      "药品目录读取服务尚未配置。",
    );
    const inventoryStatusReader = requireConfigured(
      options.inventoryStatusReader,
      "INVENTORY_STATUS_UNCONFIGURED",
      "库存状态读取服务尚未配置。",
    );
    const principalResolver = requireConfigured(
      options.principalResolver,
      "INVENTORY_STATUS_IDENTITY_UNCONFIGURED",
      "库存状态身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "INVENTORY_STATUS_AUTHORIZATION_UNCONFIGURED",
      "库存状态授权服务尚未配置。",
    );
    const principal = await principalResolver.resolve(request);

    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.INVENTORY_STATUS_READ,
      context,
    );

    const drug = await drugCatalogReader.findById(context, currentDrugId);
    if (!drug) {
      throw new AppError(
        404,
        "DRUG_NOT_FOUND",
        "当前诊所未找到该药品。",
        false,
      );
    }

    const inventoryStatus = await inventoryStatusReader.findByDrugId(
      context,
      currentDrugId,
    );
    return { data: { inventoryStatus }, correlationId: request.id };
  });
}
