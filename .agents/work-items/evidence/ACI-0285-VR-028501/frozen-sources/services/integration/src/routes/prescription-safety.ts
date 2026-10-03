import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import { requestContextSchema } from "../domain/patient.js";
import {
  evaluatePrescriptionSafety,
  prescriptionSafetyHttpRequestSchema,
} from "../domain/prescription-safety.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { PrescriptionSafetyAuditRepository } from "../ports/prescription-safety-audit-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { SafetyRulePackProvider } from "../ports/safety-rule-pack-provider.js";

export interface PrescriptionSafetyRouteOptions {
  safetyRulePackProvider?: SafetyRulePackProvider;
  prescriptionSafetyAuditRepository?: PrescriptionSafetyAuditRepository;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
}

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
): void {
  const decision = authorizationService.authorize({
    principal,
    action,
    resourceScope,
  });
  if (decision.outcome === "DENY") {
    throw new AppError(
      403,
      "PRESCRIPTION_SAFETY_ACCESS_FORBIDDEN",
      "无权评估当前诊所的处方安全。",
      false,
    );
  }
}

function actorRole(
  principal: AuthenticatedPrincipal,
  scope: ResourceScope,
): string {
  return (
    principal.roleAssignments.find(
      (assignment) =>
        assignment.active &&
        assignment.tenantId === scope.tenantId &&
        assignment.clinicId === scope.clinicId,
    )?.role ?? "UNKNOWN"
  );
}

function actorQualification(
  principal: AuthenticatedPrincipal,
  scope: ResourceScope,
): "PHYSICIAN" | "NONE" {
  const qualified = principal.clinicalQualifications.some(
    (item) =>
      item.type === "PHYSICIAN" &&
      item.active &&
      item.tenantId === scope.tenantId &&
      item.clinicId === scope.clinicId,
  );
  return qualified ? "PHYSICIAN" : "NONE";
}

function sha(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function registerPrescriptionSafetyRoutes(
  app: FastifyInstance,
  options: PrescriptionSafetyRouteOptions,
): void {
  app.post("/v1/prescription-safety/evaluate", async (request) => {
    const scope = requestContext(request);
    const body = prescriptionSafetyHttpRequestSchema.parse(request.body);
    const resolver = requireConfigured(
      options.principalResolver,
      "PRESCRIPTION_SAFETY_IDENTITY_UNCONFIGURED",
      "处方安全评估身份校验尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "PRESCRIPTION_SAFETY_AUTHORIZATION_UNCONFIGURED",
      "处方安全评估授权服务尚未配置。",
    );
    const rulePackProvider = requireConfigured(
      options.safetyRulePackProvider,
      "PRESCRIPTION_SAFETY_RULE_PACK_UNCONFIGURED",
      "处方安全规则包尚未配置。",
    );
    const auditRepository = requireConfigured(
      options.prescriptionSafetyAuditRepository,
      "PRESCRIPTION_SAFETY_AUDIT_UNCONFIGURED",
      "处方安全评估审计尚未配置。",
    );

    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.PRESCRIPTION_SAFETY_EVALUATE,
      scope,
    );

    const pack = await rulePackProvider.getActivePack(scope);
    const evaluation = evaluatePrescriptionSafety(
      {
        ...body,
        actorQualification: actorQualification(principal, scope),
      },
      pack,
    );

    try {
      await auditRepository.recordEvaluation({
        tenantId: scope.tenantId,
        clinicId: scope.clinicId,
        patientId: body.patientId,
        ...(body.encounterId ? { encounterId: body.encounterId } : {}),
        actorId: principal.id,
        actorRole: actorRole(principal, scope),
        correlationId: request.id,
        rulePackId: evaluation.rulePackId,
        rulePackVersion: evaluation.rulePackVersion,
        rulePackContentHash: evaluation.rulePackContentHash,
        overallOutcome: evaluation.overallOutcome,
        requestHash: sha({
          patientId: body.patientId,
          encounterId: body.encounterId ?? "",
          drugCodes: body.lines.map((line) => line.drugCode).sort(),
        }),
        resultHash: sha({
          overallOutcome: evaluation.overallOutcome,
          findings: evaluation.findings.map(
            (item) => `${item.checkKind}:${item.outcome}:${item.code}`,
          ),
        }),
      });
    } catch {
      throw new AppError(
        503,
        "PRESCRIPTION_SAFETY_AUDIT_FAILED",
        "处方安全评估审计写入失败，结果未返回。",
        true,
      );
    }

    return {
      data: {
        evaluation,
        draftOnly: true,
        formalState: "blocked",
      },
      correlationId: request.id,
    };
  });
}
