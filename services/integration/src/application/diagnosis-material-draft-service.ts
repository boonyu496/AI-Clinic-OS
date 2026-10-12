import { z } from "zod";
import {
  evaluateAuthorization,
  type AuthenticatedPrincipal,
  type ResourceScope,
} from "../domain/authorization.js";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import { requestContextSchema } from "../domain/patient.js";
import { hashCanonicalJson } from "../domain/canonical-json-hash.js";
import {
  diagnosisMaterialDraftInputSchema,
  diagnosisMaterialSource,
  diagnosisMaterialKinds,
  type DiagnosisMaterialActor,
} from "../domain/diagnosis-material-draft.js";
import type { DiagnosisMaterialDraftRepository } from "../ports/diagnosis-material-draft-repository.js";
import { AppError } from "../errors.js";

export class DiagnosisMaterialDraftService {
  constructor(
    private readonly repository: DiagnosisMaterialDraftRepository,
    private readonly now = () => new Date(),
  ) {}
  private actor(
    principal: AuthenticatedPrincipal,
    input: ResourceScope,
    correlationId: string,
  ): DiagnosisMaterialActor {
    const scope = requestContextSchema.parse(input);
    if (
      evaluateAuthorization({
        principal,
        resourceScope: scope,
        action: authorizationActionIds.DIAGNOSIS_CATALOG_STAGE,
      }).outcome !== "ALLOW"
    )
      throw new AppError(
        403,
        "DIAGNOSIS_MATERIAL_FORBIDDEN",
        "无权在当前诊所填写目录资料。",
      );
    const role = principal.roleAssignments.some(
      (a) =>
        a.active &&
        a.tenantId === scope.tenantId &&
        a.clinicId === scope.clinicId &&
        a.role === "DOCTOR",
    )
      ? "DOCTOR"
      : "CLINIC_ADMIN";
    const q = principal.clinicalQualifications.find(
      (q) =>
        q.active &&
        q.type === "PHYSICIAN" &&
        q.tenantId === scope.tenantId &&
        q.clinicId === scope.clinicId &&
        /^PractitionerRole\/[A-Za-z0-9.-]{1,64}$/.test(
          q.practitionerReference ?? "",
        ),
    );
    return {
      id: z.string().min(1).max(128).parse(principal.id),
      role,
      scope,
      correlationId: z.string().min(1).max(128).parse(correlationId),
      practitionerRoleReference: q?.practitionerReference ?? null,
    };
  }
  private physicianAllowed(
    principal: AuthenticatedPrincipal,
    actor: DiagnosisMaterialActor,
  ) {
    return (
      actor.role === "DOCTOR" &&
      !!actor.practitionerRoleReference &&
      evaluateAuthorization({
        principal,
        resourceScope: actor.scope,
        action: authorizationActionIds.DIAGNOSIS_CATALOG_REVIEW,
      }).outcome === "ALLOW"
    );
  }
  async context(
    principal: AuthenticatedPrincipal,
    scope: ResourceScope,
    correlationId: string,
  ) {
    const actor = this.actor(principal, scope, correlationId);
    const allowedKinds = diagnosisMaterialKinds.filter(
      (k) =>
        k !== "PHYSICIAN_SUITABILITY" ||
        this.physicianAllowed(principal, actor),
    );
    return {
      actorId: actor.id,
      actorDisplayName: principal.displayName ?? "当前登录账户",
      actorRole: actor.role,
      scope: actor.scope,
      source: diagnosisMaterialSource,
      allowedKinds,
      drafts: await this.repository.list(actor),
      state: "DRAFT_ONLY" as const,
      usableForFormalDiagnosis: false as const,
    };
  }
  async submit(
    principal: AuthenticatedPrincipal,
    scope: ResourceScope,
    correlationId: string,
    key: string,
    body: unknown,
  ) {
    const actor = this.actor(principal, scope, correlationId);
    const input = diagnosisMaterialDraftInputSchema.parse(body);
    if (
      input.kind === "PHYSICIAN_SUITABILITY" &&
      !this.physicianAllowed(principal, actor)
    )
      throw new AppError(
        403,
        "DIAGNOSIS_MATERIAL_PHYSICIAN_REQUIRED",
        "医师适用性说明须由当前诊所有效医师本人登录提交。",
      );
    z.string()
      .regex(/^[A-Za-z0-9._:-]{8,128}$/)
      .parse(key);
    const operation = {
      ...actor,
      key,
      fingerprint: hashCanonicalJson({
        actorId: actor.id,
        source: diagnosisMaterialSource,
        input,
      }),
    };
    const prior = await this.repository.findOperation(operation);
    if (prior) return prior;
    if (Date.parse(input.recheckAt) <= this.now().getTime())
      throw new AppError(
        422,
        "DIAGNOSIS_MATERIAL_RECHECK_REQUIRED",
        "请填写未来的建议复核日期。",
      );
    return this.repository.submit(operation, input);
  }
}
