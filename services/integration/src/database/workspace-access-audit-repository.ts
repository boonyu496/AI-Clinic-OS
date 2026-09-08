import { createHash, randomUUID } from "node:crypto";
import type { DoctorWorkspaceReadInput } from "../domain/doctor-workspace.js";
import type {
  AuthenticationAuditInput,
  IdentityLifecycleAuditInput,
  WorkspaceAccessAuditRepository,
} from "../ports/workspace-access-audit-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";

function historyReferenceHash(input: DoctorWorkspaceReadInput): string {
  return createHash("sha256")
    .update(
      [
        "doctor-workspace-history-read",
        input.tenantId,
        input.clinicId,
        input.patientId,
        input.encounterId,
        input.actorId,
        input.correlationId,
        ...[...input.historyEncounterIds].sort(),
      ].join(":"),
    )
    .digest("hex");
}

function authenticationReferenceHash(input: AuthenticationAuditInput): string {
  return createHash("sha256")
    .update(
      [
        "authentication-succeeded",
        input.tenantId,
        input.clinicId,
        input.actorId,
        input.actorRole,
        input.correlationId,
      ].join(":"),
    )
    .digest("hex");
}

/**
 * 仅记录受限历史读取的范围和引用哈希；不记录患者姓名、FHIR 原文或病历正文。
 */
export class PostgresWorkspaceAccessAuditRepository implements WorkspaceAccessAuditRepository {
  constructor(private readonly database: SqlExecutor) {}

  async recordPatientHistoryRead(
    input: DoctorWorkspaceReadInput,
  ): Promise<void> {
    await this.database.query(
      `INSERT INTO workspace_access_audit_event (
        id, tenant_id, clinic_id, event_type, actor_id, actor_role, patient_id,
        encounter_id, correlation_id, resource_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        "DOCTOR_WORKSPACE_HISTORY_VIEWED",
        input.actorId,
        input.actorRole,
        input.patientId,
        input.encounterId,
        input.correlationId,
        historyReferenceHash(input),
      ],
    );
  }

  /**
   * 认证成功事件按主体的每个生效角色指派各写一行，保持 tenant/clinic 作用域；
   * 只记录主体标识、角色与引用哈希，不记录凭据、令牌或患者数据。
   */
  async recordAuthenticationEvent(
    input: AuthenticationAuditInput,
  ): Promise<void> {
    await this.database.query(
      `INSERT INTO authentication_audit_event (
        id, tenant_id, clinic_id, event_type, actor_id, actor_role,
        correlation_id, resource_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        "AUTHENTICATION_SUCCEEDED",
        input.actorId,
        input.actorRole,
        input.correlationId,
        authenticationReferenceHash(input),
      ],
    );
  }

  /**
   * 身份生命周期事件复用 authentication_audit_event 表与同一审计通道；
   * 只记录主体引用哈希，不记录邀请令牌、会话令牌或 TOTP 材料。
   */
  async recordIdentityLifecycleEvent(
    input: IdentityLifecycleAuditInput,
  ): Promise<void> {
    const resourceHash = createHash("sha256")
      .update(
        [
          input.eventType,
          input.tenantId,
          input.clinicId,
          input.actorId,
          input.actorRole,
          input.subjectRef,
          input.correlationId,
        ].join(":"),
      )
      .digest("hex");
    await this.database.query(
      `INSERT INTO authentication_audit_event (
        id, tenant_id, clinic_id, event_type, actor_id, actor_role,
        correlation_id, resource_hash
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        randomUUID(),
        input.tenantId,
        input.clinicId,
        input.eventType,
        input.actorId,
        input.actorRole,
        input.correlationId,
        resourceHash,
      ],
    );
  }
}
