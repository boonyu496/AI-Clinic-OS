import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  billingChargeCreateSchema,
  billingChargeVoidSchema,
  dailySummaryQuerySchema,
  serviceItemSearchSchema,
} from "../domain/billing.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type {
  BillingOperationContext,
  BillingProvider,
} from "../ports/billing-provider.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

export interface BillingRouteOptions {
  billingProvider?: BillingProvider;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

const billingChargeIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);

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
      "BILLING_ACCESS_FORBIDDEN",
      "无权访问当前诊所的经营收费信息。",
      false,
    );
  }
}

function billingChargeId(request: FastifyRequest): string {
  return billingChargeIdSchema.parse(
    (request.params as { chargeId?: unknown }).chargeId,
  );
}

function writeContext(
  request: FastifyRequest,
  context: ResourceScope,
): BillingOperationContext {
  const idempotencyKey = idempotencyKeySchema.parse(
    firstHeader(request.headers["idempotency-key"]),
  );
  return {
    ...context,
    correlationId: request.id,
    sourceOperationId: `billing:${request.id}`,
    idempotencyKey,
  };
}

async function resolveAuthorizedProvider(
  request: FastifyRequest,
  options: BillingRouteOptions,
  action: AuthorizationAction,
): Promise<{ context: ResourceScope; provider: BillingProvider }> {
  const context = requestContext(request);
  const principalResolver = requireConfigured(
    options.principalResolver,
    "BILLING_IDENTITY_UNCONFIGURED",
    "经营收费身份校验尚未配置，系统不会访问经营收费来源。",
  );
  const authorizationService = requireConfigured(
    options.authorizationService,
    "BILLING_AUTHORIZATION_UNCONFIGURED",
    "经营收费授权服务尚未配置，系统不会访问经营收费来源。",
  );
  const principal = await principalResolver.resolve(request);
  requireAllowed(authorizationService, principal, action, context);
  const provider = requireConfigured(
    options.billingProvider,
    "BILLING_PROVIDER_UNCONFIGURED",
    "经营收费来源尚未配置。",
  );
  return { context, provider };
}

export function registerBillingRoutes(
  app: FastifyInstance,
  options: BillingRouteOptions,
): void {
  app.get("/v1/billing/service-items", async (request) => {
    const { context, provider } = await resolveAuthorizedProvider(
      request,
      options,
      authorizationActionIds.BILLING_SERVICE_ITEM_READ,
    );
    const search = serviceItemSearchSchema.parse(request.query);
    const serviceItems = await provider.searchServiceItems(context, search);
    return { data: { serviceItems }, correlationId: request.id };
  });

  app.post("/v1/billing/charges", async (request) => {
    const { context, provider } = await resolveAuthorizedProvider(
      request,
      options,
      authorizationActionIds.BILLING_CHARGE_CREATE,
    );
    const input = billingChargeCreateSchema.parse(request.body);
    const charge = await provider.createCharge(
      writeContext(request, context),
      input,
    );
    return { data: { charge }, correlationId: request.id };
  });

  app.get("/v1/billing/charges/:chargeId", async (request) => {
    const { context, provider } = await resolveAuthorizedProvider(
      request,
      options,
      authorizationActionIds.BILLING_CHARGE_READ,
    );
    const charge = await provider.getCharge(context, billingChargeId(request));
    if (!charge) {
      throw new AppError(
        404,
        "BILLING_CHARGE_NOT_FOUND",
        "当前诊所未找到该收费记录。",
        false,
      );
    }
    return { data: { charge }, correlationId: request.id };
  });

  app.post("/v1/billing/charges/:chargeId/post", async (request) => {
    const { context, provider } = await resolveAuthorizedProvider(
      request,
      options,
      authorizationActionIds.BILLING_CHARGE_POST,
    );
    const charge = await provider.postCharge(
      writeContext(request, context),
      billingChargeId(request),
    );
    return { data: { charge }, correlationId: request.id };
  });

  app.post("/v1/billing/charges/:chargeId/void", async (request) => {
    const { context, provider } = await resolveAuthorizedProvider(
      request,
      options,
      authorizationActionIds.BILLING_CHARGE_VOID,
    );
    const input = billingChargeVoidSchema.parse(request.body);
    const charge = await provider.voidCharge(
      writeContext(request, context),
      billingChargeId(request),
      input,
    );
    return { data: { charge }, correlationId: request.id };
  });

  app.get("/v1/billing/daily-summary", async (request) => {
    const { context, provider } = await resolveAuthorizedProvider(
      request,
      options,
      authorizationActionIds.BILLING_DAILY_SUMMARY_READ,
    );
    const query = dailySummaryQuerySchema.parse(request.query);
    const dailySummary = await provider.getDailySummary(context, query);
    return { data: { dailySummary }, correlationId: request.id };
  });
}
