import {
  FollowUpRuleError,
  assertFollowUpDueAt,
  assertFollowUpTransitionAllowed,
  type FollowUpCreateInput,
  type FollowUpListQuery,
  type FollowUpSummary,
} from "../domain/follow-up.js";
import type { ClinicRole } from "../domain/authorization-actions.js";
import type { RequestContext } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { FollowUpAuditRepository } from "../ports/follow-up-audit-repository.js";

interface ActorContext {
  context: RequestContext;
  actorId: string;
  actorRole: ClinicRole;
  correlationId: string;
}

export class FollowUpApplicationService {
  constructor(
    private readonly dependencies: {
      clinicalGateway: ClinicalGateway;
      auditRepository: FollowUpAuditRepository;
      now?: () => Date;
    },
  ) {}

  async list(
    actor: ActorContext,
    query: FollowUpListQuery,
  ): Promise<FollowUpSummary[]> {
    await this.audit({
      ...actor,
      action: "FOLLOW_UP_LIST",
      outcome: "ATTEMPTED",
    });
    try {
      const list = this.requireGateway("listFollowUps");
      const followUps = await list(actor.context, query);
      await this.audit({
        ...actor,
        action: "FOLLOW_UP_LIST",
        outcome: "SUCCEEDED",
      });
      return followUps;
    } catch (error) {
      await this.auditFailure(actor, "FOLLOW_UP_LIST", error, {});
      throw error;
    }
  }

  async create(
    actor: ActorContext,
    input: FollowUpCreateInput,
    idempotencyKey: string,
  ): Promise<FollowUpSummary> {
    const now = (this.dependencies.now ?? (() => new Date()))();
    try {
      assertFollowUpDueAt(input.dueAt, now);
    } catch (error) {
      throw this.mapRuleError(error);
    }

    await this.audit({
      ...actor,
      action: "FOLLOW_UP_CREATE",
      outcome: "ATTEMPTED",
      patientId: input.patientId,
      encounterId: input.encounterId,
      idempotencyKey,
    });
    try {
      const encounter = await this.dependencies.clinicalGateway.getEncounter(
        actor.context,
        input.encounterId,
      );
      if (encounter.patientId !== input.patientId) {
        throw new AppError(
          409,
          "FOLLOW_UP_PATIENT_MISMATCH",
          "随访患者与当前接诊不一致。",
          false,
        );
      }
      const create = this.requireGateway("createFollowUp");
      const followUp = await create({
        context: actor.context,
        patientId: input.patientId,
        encounterId: input.encounterId,
        dueAt: input.dueAt,
        reasonCode: input.reasonCode,
        authoredAt: now.toISOString(),
        idempotencyKey,
      });
      await this.audit({
        ...actor,
        action: "FOLLOW_UP_CREATE",
        outcome: "SUCCEEDED",
        patientId: input.patientId,
        encounterId: input.encounterId,
        followUpId: followUp.id,
        idempotencyKey,
      });
      return followUp;
    } catch (error) {
      await this.auditFailure(actor, "FOLLOW_UP_CREATE", error, {
        patientId: input.patientId,
        encounterId: input.encounterId,
        idempotencyKey,
      });
      throw error;
    }
  }

  async transition(
    actor: ActorContext,
    followUpId: string,
    input:
      | { targetStatus: "completed"; expectedVersion: string }
      | {
          targetStatus: "cancelled";
          expectedVersion: string;
          cancellationCode:
            "NO_LONGER_NEEDED" | "DUPLICATE" | "ENTERED_IN_ERROR";
        },
    idempotencyKey: string,
  ): Promise<FollowUpSummary> {
    const action =
      input.targetStatus === "completed"
        ? ("FOLLOW_UP_COMPLETE" as const)
        : ("FOLLOW_UP_CANCEL" as const);
    await this.audit({
      ...actor,
      action,
      outcome: "ATTEMPTED",
      followUpId,
      idempotencyKey,
    });
    let current: FollowUpSummary | undefined;
    try {
      const get = this.requireGateway("getFollowUp");
      current = await get(actor.context, followUpId);
      try {
        assertFollowUpTransitionAllowed(current.status, input.targetStatus);
      } catch (error) {
        throw this.mapRuleError(error);
      }
      const transition = this.requireGateway("transitionFollowUp");
      const followUp = await transition({
        context: actor.context,
        followUpId,
        expectedVersion: input.expectedVersion,
        idempotencyKey,
        targetStatus: input.targetStatus,
        occurredAt: (
          this.dependencies.now ?? (() => new Date())
        )().toISOString(),
        ...(input.targetStatus === "cancelled"
          ? { cancellationCode: input.cancellationCode }
          : {}),
      });
      await this.audit({
        ...actor,
        action,
        outcome: "SUCCEEDED",
        patientId: followUp.patient.id,
        encounterId: followUp.encounterId,
        followUpId,
        idempotencyKey,
      });
      return followUp;
    } catch (error) {
      await this.auditFailure(actor, action, error, {
        ...(current ? { patientId: current.patient.id } : {}),
        ...(current ? { encounterId: current.encounterId } : {}),
        followUpId,
        idempotencyKey,
      });
      throw error;
    }
  }

  private requireGateway<
    K extends
      "listFollowUps" | "createFollowUp" | "getFollowUp" | "transitionFollowUp",
  >(key: K): NonNullable<ClinicalGateway[K]> {
    const method = this.dependencies.clinicalGateway[key];
    if (!method) {
      throw new AppError(
        503,
        "FOLLOW_UP_GATEWAY_UNCONFIGURED",
        "随访临床平台能力尚未配置。",
        false,
      );
    }
    return method.bind(this.dependencies.clinicalGateway) as NonNullable<
      ClinicalGateway[K]
    >;
  }

  private async audit(
    input: Parameters<FollowUpAuditRepository["append"]>[0],
  ): Promise<void> {
    try {
      await this.dependencies.auditRepository.append(input);
    } catch {
      throw new AppError(
        503,
        "FOLLOW_UP_AUDIT_FAILED",
        "随访审计暂时不可用，系统未返回成功。",
        true,
      );
    }
  }

  private async auditFailure(
    actor: ActorContext,
    action:
      | "FOLLOW_UP_LIST"
      | "FOLLOW_UP_CREATE"
      | "FOLLOW_UP_COMPLETE"
      | "FOLLOW_UP_CANCEL",
    error: unknown,
    references: {
      patientId?: string;
      encounterId?: string;
      followUpId?: string;
      idempotencyKey?: string;
    },
  ): Promise<void> {
    await this.audit({
      ...actor,
      ...references,
      action,
      outcome: "FAILED",
      failureCode:
        error instanceof AppError ? error.code : "FOLLOW_UP_OPERATION_FAILED",
    });
  }

  private mapRuleError(error: unknown): AppError {
    if (error instanceof FollowUpRuleError) {
      return new AppError(error.statusCode, error.code, error.message, false);
    }
    return error as AppError;
  }
}
