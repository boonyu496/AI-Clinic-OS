import { createHash } from "node:crypto";
import {
  isOpenRecordingSession,
  nextRecordingStatus,
  type ClinicalScribeSession,
} from "../../domain/clinical-scribe.js";
import { AppError } from "../../errors.js";
import type {
  ClaimExpiredClinicalScribeSessionsInput,
  ClinicalScribeRepository,
  ClinicalScribeStartLookupInput,
  CreateClinicalScribeSessionInput,
  ReadClinicalScribeSessionInput,
  ReadNamedClinicalScribeSessionInput,
  TransitionClinicalScribeSessionInput,
  UpdateClinicalScribeStorageStateInput,
} from "../../ports/clinical-scribe-repository.js";

export interface ClinicalScribeAuditEvent {
  action:
    | "SESSION_STARTED"
    | "SESSION_VIEWED"
    | "SESSION_PAUSED"
    | "SESSION_RESUMED"
    | "SESSION_STOPPED"
    | "CONSENT_WITHDRAWN"
    | "SESSION_EXPIRED"
    | "STORAGE_DELETED"
    | "STORAGE_DELETE_FAILED";
  outcome: "SUCCEEDED" | "FAILED";
  tenantId: string;
  clinicId: string;
  encounterId: string;
  sessionId: string;
  actorId: string;
  correlationId: string;
  failureCode?: string;
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function scopeKey(input: {
  context?: { tenantId: string; clinicId: string };
  tenantId?: string;
  clinicId?: string;
  encounterId: string;
}): string {
  const tenantId = input.context?.tenantId ?? input.tenantId;
  const clinicId = input.context?.clinicId ?? input.clinicId;
  return [tenantId, clinicId, input.encounterId].join(":");
}

function idempotencyKey(
  input: ClinicalScribeStartLookupInput,
  action: string,
): string {
  return hash(`${scopeKey(input)}:${action}:${input.idempotencyKey}`);
}

function clone(session: ClinicalScribeSession): ClinicalScribeSession {
  return structuredClone(session);
}

function currentSessionRank(session: ClinicalScribeSession): number {
  if (isOpenRecordingSession(session.status)) return 0;
  return 1;
}

function scopedSessions(
  sessions: Iterable<ClinicalScribeSession>,
  input: {
    context?: { tenantId: string; clinicId: string };
    encounterId: string;
  },
): ClinicalScribeSession[] {
  return [...sessions].filter(
    (session) => scopeKey(session) === scopeKey(input),
  );
}

export class InMemoryClinicalScribeRepository implements ClinicalScribeRepository {
  readonly auditEvents: ClinicalScribeAuditEvent[] = [];
  failAudit = false;
  private readonly sessions = new Map<string, ClinicalScribeSession>();
  private readonly startReplays = new Map<string, string>();
  private readonly transitionReplays = new Map<string, string>();

  async findStartReplay(
    input: ClinicalScribeStartLookupInput,
  ): Promise<ClinicalScribeSession | undefined> {
    const sessionId = this.startReplays.get(idempotencyKey(input, "START"));
    const session = sessionId ? this.sessions.get(sessionId) : undefined;
    return session ? clone(session) : undefined;
  }

  async createSession(
    input: CreateClinicalScribeSessionInput,
  ): Promise<{ session: ClinicalScribeSession; replayed: boolean }> {
    const replayKey = idempotencyKey(input, "START");
    const replayId = this.startReplays.get(replayKey);
    if (replayId) {
      const replay = this.sessions.get(replayId);
      if (replay) return { session: clone(replay), replayed: true };
    }
    const existing = scopedSessions(this.sessions.values(), input).find(
      (session) => isOpenRecordingSession(session.status),
    );
    if (existing) {
      throw new AppError(
        409,
        "CLINICAL_SCRIBE_SESSION_EXISTS",
        "当前就诊已有进行中的录音，请先停止后再开始新的录音。",
        false,
      );
    }
    this.appendAudit({
      action: "SESSION_STARTED",
      outcome: "SUCCEEDED",
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: input.sessionId,
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
    const session: ClinicalScribeSession = {
      id: input.sessionId,
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      patientId: input.patientId,
      actorId: input.actor.id,
      actorRole: input.actor.role,
      status: "RECORDING",
      storageState: "READY",
      storageObjectRef: input.storageObjectRef,
      consent: input.consent,
      version: 1,
      startedAt: input.startedAt,
      updatedAt: input.startedAt,
      expiresAt: input.expiresAt,
    };
    this.sessions.set(session.id, session);
    this.startReplays.set(replayKey, session.id);
    return { session: clone(session), replayed: false };
  }

  async readSessionHistory(
    input: ReadClinicalScribeSessionInput,
  ): Promise<ClinicalScribeSession[]> {
    const sessions = scopedSessions(this.sessions.values(), input)
      .sort(
        (a, b) =>
          b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id),
      )
      .slice(0, 100)
      .reverse();
    for (const session of sessions)
      this.appendAudit({
        action: "SESSION_VIEWED",
        outcome: "SUCCEEDED",
        tenantId: input.context.tenantId,
        clinicId: input.context.clinicId,
        encounterId: input.encounterId,
        sessionId: session.id,
        actorId: input.actor.id,
        correlationId: input.correlationId,
      });
    return sessions.map(clone);
  }

  async readCurrentSession(
    input: ReadClinicalScribeSessionInput,
  ): Promise<ClinicalScribeSession | undefined> {
    const session = scopedSessions(this.sessions.values(), input).sort(
      (left, right) => {
        const rank = currentSessionRank(left) - currentSessionRank(right);
        if (rank !== 0) return rank;
        return right.startedAt.localeCompare(left.startedAt);
      },
    )[0];
    if (!session) return undefined;
    this.appendAudit({
      action: "SESSION_VIEWED",
      outcome: "SUCCEEDED",
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: session.id,
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
    return clone(session);
  }

  async findScopedSession(
    input: ReadNamedClinicalScribeSessionInput,
  ): Promise<ClinicalScribeSession | undefined> {
    const session = this.sessions.get(input.sessionId);
    if (!session || scopeKey(session) !== scopeKey(input)) return undefined;
    return clone(session);
  }

  async transitionSession(
    input: TransitionClinicalScribeSessionInput,
  ): Promise<{ session: ClinicalScribeSession; replayed: boolean }> {
    const replayKey = idempotencyKey(input, input.action);
    const replayId = this.transitionReplays.get(replayKey);
    if (replayId) {
      const replay = this.sessions.get(replayId);
      if (replay) return { session: clone(replay), replayed: true };
    }
    const session = this.sessions.get(input.sessionId);
    if (
      !session ||
      scopeKey(session) !== scopeKey(input) ||
      session.encounterId !== input.encounterId
    ) {
      throw new AppError(
        404,
        "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
        "未找到当前录音会话。",
        false,
      );
    }
    if (session.version !== input.expectedVersion) {
      throw new AppError(
        409,
        "CLINICAL_SCRIBE_VERSION_CONFLICT",
        "录音会话状态已更新，请刷新后重试。",
        false,
      );
    }
    const status = nextRecordingStatus(session.status, input.action);
    const actionByTransition = {
      PAUSE: "SESSION_PAUSED",
      RESUME: "SESSION_RESUMED",
      STOP: "SESSION_STOPPED",
      WITHDRAW_CONSENT: "CONSENT_WITHDRAWN",
    } as const;
    this.appendAudit({
      action: actionByTransition[input.action],
      outcome: "SUCCEEDED",
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: session.id,
      actorId: input.actor.id,
      correlationId: input.correlationId,
    });
    const next: ClinicalScribeSession = {
      ...session,
      status,
      storageState:
        status === "CONSENT_WITHDRAWN"
          ? "DELETION_PENDING"
          : session.storageState,
      version: session.version + 1,
      updatedAt: input.occurredAt,
      ...(status === "STOPPED" ? { stoppedAt: input.occurredAt } : {}),
      ...(status === "CONSENT_WITHDRAWN"
        ? { consentWithdrawnAt: input.occurredAt }
        : {}),
    };
    this.sessions.set(next.id, next);
    this.transitionReplays.set(replayKey, next.id);
    return { session: clone(next), replayed: false };
  }

  async updateStorageState(
    input: UpdateClinicalScribeStorageStateInput,
  ): Promise<ClinicalScribeSession> {
    const session = this.sessions.get(input.sessionId);
    if (!session || scopeKey(session) !== scopeKey(input)) {
      throw new AppError(
        404,
        "CLINICAL_SCRIBE_SESSION_NOT_FOUND",
        "未找到当前录音会话。",
        false,
      );
    }
    this.appendAudit({
      action:
        input.state === "DELETED" ? "STORAGE_DELETED" : "STORAGE_DELETE_FAILED",
      outcome: input.state === "DELETED" ? "SUCCEEDED" : "FAILED",
      tenantId: input.context.tenantId,
      clinicId: input.context.clinicId,
      encounterId: input.encounterId,
      sessionId: session.id,
      actorId: input.actor.id,
      correlationId: input.correlationId,
      ...(input.failureCode ? { failureCode: input.failureCode } : {}),
    });
    const next = {
      ...session,
      storageState: input.state,
      updatedAt: input.occurredAt,
    } satisfies ClinicalScribeSession;
    this.sessions.set(next.id, next);
    return clone(next);
  }

  async claimExpiredSessions(
    input: ClaimExpiredClinicalScribeSessionsInput,
  ): Promise<ClinicalScribeSession[]> {
    const due = [...this.sessions.values()]
      .filter(
        (session) =>
          (session.storageState === "READY" &&
            session.expiresAt <= input.occurredAt) ||
          session.storageState === "DELETION_PENDING",
      )
      .sort((left, right) => left.expiresAt.localeCompare(right.expiresAt))
      .slice(0, input.limit);
    return due.map((session) => {
      this.appendAudit({
        action: "SESSION_EXPIRED",
        outcome: "SUCCEEDED",
        tenantId: session.tenantId,
        clinicId: session.clinicId,
        encounterId: session.encounterId,
        sessionId: session.id,
        actorId: input.actor.id,
        correlationId: input.correlationId,
      });
      const next: ClinicalScribeSession = {
        ...session,
        status:
          session.status === "CONSENT_WITHDRAWN" ? session.status : "STOPPED",
        storageState: "DELETION_PENDING",
        version: session.version + 1,
        updatedAt: input.occurredAt,
        stoppedAt: session.stoppedAt ?? input.occurredAt,
      };
      this.sessions.set(next.id, next);
      return clone(next);
    });
  }

  private appendAudit(event: ClinicalScribeAuditEvent): void {
    if (this.failAudit) {
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_AUDIT_UNAVAILABLE",
        "录音审计暂不可用，操作未执行。",
        true,
      );
    }
    this.auditEvents.push(event);
  }
}
