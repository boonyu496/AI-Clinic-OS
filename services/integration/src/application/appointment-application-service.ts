import {
  AppointmentRuleError,
  assertBookableStart,
  assertTransitionAllowed,
  scheduledEnd,
  type AppointmentBookingInput,
  type AppointmentListQuery,
  type AppointmentSummary,
} from "../domain/appointment.js";
import type { ClinicRole } from "../domain/authorization-actions.js";
import type { RequestContext } from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AppointmentAuditRepository } from "../ports/appointment-audit-repository.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PatientConfirmationAuditRepository } from "../ports/patient-confirmation-audit-repository.js";
import type { PatientConfirmationGate } from "../ports/patient-confirmation-gate.js";

interface ActorContext {
  context: RequestContext;
  actorId: string;
  actorRole: ClinicRole;
  correlationId: string;
}

export class AppointmentApplicationService {
  constructor(
    private readonly dependencies: {
      clinicalGateway: ClinicalGateway;
      patientConfirmationGate: PatientConfirmationGate;
      patientConfirmationAuditRepository: PatientConfirmationAuditRepository;
      appointmentAuditRepository: AppointmentAuditRepository;
      now?: () => Date;
    },
  ) {}

  async list(
    actor: ActorContext,
    query: AppointmentListQuery,
  ): Promise<AppointmentSummary[]> {
    const list = this.requireGateway("listAppointments");
    const appointments = await list(actor.context, query);
    await this.audit({
      ...actor,
      action: "APPOINTMENT_LIST",
      outcome: "SUCCEEDED",
    });
    return appointments;
  }

  async create(
    actor: ActorContext,
    input: AppointmentBookingInput,
    idempotencyKey: string,
  ): Promise<AppointmentSummary> {
    try {
      assertBookableStart(
        input.scheduledStart,
        (this.dependencies.now ?? (() => new Date()))(),
      );
    } catch (error) {
      throw this.mapRuleError(error);
    }
    const bind = this.dependencies.patientConfirmationGate.bindToAppointment;
    const attach =
      this.dependencies.patientConfirmationGate.attachBoundAppointment;
    const recordBinding =
      this.dependencies.patientConfirmationAuditRepository
        .recordAppointmentBinding;
    const transaction =
      this.dependencies.patientConfirmationGate.withAuditTransaction;
    if (!bind || !attach || !recordBinding || !transaction) {
      throw new AppError(
        503,
        "APPOINTMENT_CONFIRMATION_GATE_UNCONFIGURED",
        "预约患者确认门禁尚未配置。",
        false,
      );
    }
    await transaction.call(
      this.dependencies.patientConfirmationGate,
      async (gate, audit) => {
        await gate.bindToAppointment!({
          context: actor.context,
          patientId: input.patientId,
          actorId: actor.actorId,
          confirmationId: input.confirmationId,
          appointmentIdempotencyKey: idempotencyKey,
        });
        try {
          await audit.recordAppointmentBinding!({
            context: actor.context,
            patientId: input.patientId,
            actorId: actor.actorId,
            actorRole: actor.actorRole,
            confirmationId: input.confirmationId,
            correlationId: actor.correlationId,
            appointmentIdempotencyKey: idempotencyKey,
          });
        } catch {
          throw this.auditUnavailable();
        }
      },
    );

    await this.audit({
      ...actor,
      action: "APPOINTMENT_CREATE",
      outcome: "ATTEMPTED",
      patientId: input.patientId,
      idempotencyKey,
    });
    try {
      const create = this.requireGateway("createAppointment");
      const appointment = await create({
        context: actor.context,
        patientId: input.patientId,
        scheduledStart: input.scheduledStart,
        scheduledEnd: scheduledEnd(input.scheduledStart, input.durationMinutes),
        reasonCode: input.reasonCode,
        idempotencyKey,
      });
      await attach.call(this.dependencies.patientConfirmationGate, {
        context: actor.context,
        patientId: input.patientId,
        actorId: actor.actorId,
        confirmationId: input.confirmationId,
        appointmentId: appointment.id,
      });
      await this.audit({
        ...actor,
        action: "APPOINTMENT_CREATE",
        outcome: "SUCCEEDED",
        patientId: input.patientId,
        appointmentId: appointment.id,
        idempotencyKey,
      });
      return appointment;
    } catch (error) {
      await this.auditFailure(actor, "APPOINTMENT_CREATE", error, {
        patientId: input.patientId,
        idempotencyKey,
      });
      throw error;
    }
  }

  async transition(
    actor: ActorContext,
    appointmentId: string,
    input:
      | { targetStatus: "arrived"; expectedVersion: string }
      | {
          targetStatus: "cancelled";
          expectedVersion: string;
          cancellationCode:
            "PATIENT_REQUEST" | "CLINIC_REQUEST" | "DUPLICATE" | "OTHER";
        },
    idempotencyKey: string,
  ): Promise<AppointmentSummary> {
    const get = this.requireGateway("getAppointment");
    const current = await get(actor.context, appointmentId);
    try {
      assertTransitionAllowed(current.status, input.targetStatus);
    } catch (error) {
      throw this.mapRuleError(error);
    }
    const action =
      input.targetStatus === "arrived"
        ? ("APPOINTMENT_ARRIVE" as const)
        : ("APPOINTMENT_CANCEL" as const);
    await this.audit({
      ...actor,
      action,
      outcome: "ATTEMPTED",
      patientId: current.patient.id,
      appointmentId,
      idempotencyKey,
    });
    try {
      const transition = this.requireGateway("transitionAppointment");
      const appointment = await transition({
        context: actor.context,
        appointmentId,
        expectedVersion: input.expectedVersion,
        idempotencyKey,
        targetStatus: input.targetStatus,
        ...(input.targetStatus === "cancelled"
          ? { cancellationCode: input.cancellationCode }
          : {}),
      });
      await this.audit({
        ...actor,
        action,
        outcome: "SUCCEEDED",
        patientId: appointment.patient.id,
        appointmentId,
        idempotencyKey,
      });
      return appointment;
    } catch (error) {
      await this.auditFailure(actor, action, error, {
        patientId: current.patient.id,
        appointmentId,
        idempotencyKey,
      });
      throw error;
    }
  }

  private requireGateway<
    K extends
      | "listAppointments"
      | "createAppointment"
      | "getAppointment"
      | "transitionAppointment",
  >(key: K): NonNullable<ClinicalGateway[K]> {
    const method = this.dependencies.clinicalGateway[key];
    if (!method) {
      throw new AppError(
        503,
        "APPOINTMENT_GATEWAY_UNCONFIGURED",
        "预约临床平台能力尚未配置。",
        false,
      );
    }
    return method.bind(this.dependencies.clinicalGateway) as NonNullable<
      ClinicalGateway[K]
    >;
  }

  private async audit(
    input: Parameters<AppointmentAuditRepository["append"]>[0],
  ): Promise<void> {
    try {
      await this.dependencies.appointmentAuditRepository.append(input);
    } catch {
      throw this.auditUnavailable();
    }
  }

  private async auditFailure(
    actor: ActorContext,
    action: "APPOINTMENT_CREATE" | "APPOINTMENT_ARRIVE" | "APPOINTMENT_CANCEL",
    error: unknown,
    references: {
      patientId?: string;
      appointmentId?: string;
      idempotencyKey?: string;
    },
  ): Promise<void> {
    const failureCode =
      error instanceof AppError ? error.code : "APPOINTMENT_OPERATION_FAILED";
    await this.audit({
      ...actor,
      ...references,
      action,
      outcome: "FAILED",
      failureCode,
    });
  }

  private auditUnavailable(): AppError {
    return new AppError(
      503,
      "APPOINTMENT_AUDIT_FAILED",
      "预约审计暂时不可用，系统未返回成功。",
      true,
    );
  }

  private mapRuleError(error: unknown): AppError {
    if (error instanceof AppointmentRuleError) {
      return new AppError(error.statusCode, error.code, error.message, false);
    }
    return error as AppError;
  }
}
