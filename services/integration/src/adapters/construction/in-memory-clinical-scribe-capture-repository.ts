import { createHash } from "node:crypto";
import {
  captureDeviceState,
  captureStateForAcknowledgement,
  validateCaptureChunk,
  validateCaptureProgress,
  isSafeCapturePatientLabel,
  type CaptureDeviceView,
  type CaptureRunView,
} from "../../domain/clinical-scribe-capture.js";
import { AppError } from "../../errors.js";
import type { ClinicalScribeRepository } from "../../ports/clinical-scribe-repository.js";
import type {
  ArmCaptureDeviceInput,
  BindCaptureRunInput,
  CaptureHeartbeatInput,
  ClinicalScribeCaptureRepository,
  ExpireCaptureChunksInput,
  QueueCaptureCommandInput,
  ReadCaptureChunksInput,
  ReadCaptureDeviceInput,
  ReadCaptureRunInput,
  ReadActiveCaptureRunInput,
  ReleaseStaleEmptyCaptureRunInput,
  SetActiveEncounterInput,
  UpdateCaptureRunStateInput,
  WriteCaptureChunkInput,
} from "../../ports/clinical-scribe-capture-repository.js";

function scope(input: {
  context: { tenantId: string; clinicId: string };
  actor: { id: string };
}): string {
  return `${input.context.tenantId}:${input.context.clinicId}:${input.actor.id}`;
}

export class InMemoryClinicalScribeCaptureRepository implements ClinicalScribeCaptureRepository {
  readonly auditEvents: string[] = [];
  failAudit = false;
  private readonly devices = new Map<
    string,
    CaptureDeviceView & { scope: string }
  >();
  private readonly runs = new Map<
    string,
    CaptureRunView & { scope: string; commandKey?: string }
  >();
  private readonly chunks = new Map<
    string,
    Map<
      number,
      { manifest: WriteCaptureChunkInput["manifest"]; bytes: Uint8Array }
    >
  >();
  private readonly commandReceipts = new Map<
    string,
    { sessionId: string; action: QueueCaptureCommandInput["action"] }
  >();

  constructor(
    private readonly sessionReader?: Pick<
      ClinicalScribeRepository,
      "findScopedSession"
    >,
  ) {}

  async readActiveRun(
    input: ReadActiveCaptureRunInput,
  ): Promise<CaptureRunView | undefined> {
    const run = [...this.runs.values()].find(
      (run) =>
        run.scope === scope(input) &&
        !["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN"].includes(run.state) &&
        run.failureCode !== "CAPTURE_ENCOUNTER_CHANGED",
    );
    if (!run) return undefined;
    this.audit("CAPTURE_ACTIVE_RUN_VIEWED");
    return structuredClone(run);
  }

  async releaseStaleEmptyRun(
    input: ReleaseStaleEmptyCaptureRunInput,
  ): Promise<CaptureRunView> {
    const run = this.runs.get(input.sessionId);
    if (!run || run.scope !== scope(input))
      throw new AppError(
        409,
        "CAPTURE_RECOVERY_NOT_READY",
        "录音仍可能在处理。",
        false,
      );
    const observed = JSON.stringify(run);
    const session = await this.sessionReader?.findScopedSession({
      ...input,
      encounterId: run.encounterId,
    });
    const currentSession = await this.sessionReader?.findScopedSession({
      ...input,
      encounterId: run.encounterId,
    });
    if (
      JSON.stringify(currentSession) !== JSON.stringify(session) ||
      JSON.stringify(this.runs.get(input.sessionId)) !== observed ||
      !session ||
      session.status !== "STOPPED" ||
      session.storageState !== "READY" ||
      session.actorRole !== "DOCTOR" ||
      session.actorId !== input.actor.id ||
      session.tenantId !== input.context.tenantId ||
      session.clinicId !== input.context.clinicId ||
      session.encounterId !== run.encounterId ||
      run.state !== "UPLOADING" ||
      run.failureCode === "CAPTURE_ENCOUNTER_CHANGED" ||
      Date.parse(input.occurredAt) - Date.parse(run.lastHeartbeatAt) < 60_000
    )
      throw new AppError(
        409,
        "CAPTURE_RECOVERY_NOT_READY",
        "录音仍可能在处理。",
        false,
      );
    if (this.chunks.get(input.sessionId)?.size)
      throw new AppError(
        409,
        "CAPTURE_RECOVERY_HAS_AUDIO",
        "已有加密音频，不能释放。",
        false,
      );
    this.audit("CAPTURE_FAILED");
    const next = {
      ...run,
      state: "FAILED" as const,
      failureCode: "CAPTURE_AUDIO_INCOMPLETE" as const,
    };
    this.runs.set(input.sessionId, next);
    const device = this.devices.get(run.deviceId);
    if (
      device?.scope === scope(input) &&
      device.state === "BUSY" &&
      ![...this.runs.values()].some(
        (other) =>
          other.deviceId === run.deviceId &&
          !["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN"].includes(other.state),
      )
    )
      this.devices.set(run.deviceId, { ...device, state: "READY" });
    return structuredClone(next);
  }

  async armDevice(input: ArmCaptureDeviceInput): Promise<CaptureDeviceView> {
    this.audit("DEVICE_ARMED");
    const owner = scope(input);
    const activeRun = [...this.runs.values()].find(
      (run) =>
        run.scope === owner &&
        run.failureCode !== "CAPTURE_ENCOUNTER_CHANGED" &&
        !["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN"].includes(run.state),
    );
    if (activeRun && activeRun.deviceId !== input.deviceId) {
      throw new AppError(
        409,
        "CAPTURE_SESSION_EXISTS",
        "当前医生已有进行中的采音会话。",
        false,
      );
    }
    const current = this.devices.get(input.deviceId);
    if (current?.scope === owner && activeRun) {
      const busy = {
        ...current,
        state: "BUSY" as const,
        lastHeartbeatAt: input.occurredAt,
      };
      this.devices.set(input.deviceId, busy);
      return structuredClone(busy);
    }
    for (const [id, device] of this.devices) {
      if (device.scope === owner && id !== input.deviceId)
        this.devices.set(id, { ...device, state: "REVOKED" });
    }
    const device = {
      id: input.deviceId,
      state: "READY" as const,
      lastHeartbeatAt: input.occurredAt,
      microphoneReady: false,
      scope: owner,
    };
    this.devices.set(input.deviceId, device);
    return structuredClone(device);
  }

  async readDevice(
    input: ReadCaptureDeviceInput,
  ): Promise<CaptureDeviceView | undefined> {
    const owner = scope(input);
    const device = input.deviceId
      ? this.devices.get(input.deviceId)
      : [...this.devices.values()].find(
          (candidate) =>
            candidate.scope === owner && candidate.state !== "REVOKED",
        );
    if (!device || device.scope !== owner) return undefined;
    return {
      ...structuredClone(device),
      state: captureDeviceState(
        device.state === "BUSY"
          ? "BUSY"
          : device.state === "REVOKED"
            ? "REVOKED"
            : "READY",
        device.lastHeartbeatAt,
        new Date(input.occurredAt),
      ),
    };
  }

  async setActiveEncounter(
    input: SetActiveEncounterInput,
  ): Promise<CaptureDeviceView | undefined> {
    const owner = scope(input);
    const device = this.devices.get(input.deviceId);
    if (!device || device.scope !== owner || device.state === "REVOKED")
      return undefined;
    if (input.patientLabel && !isSafeCapturePatientLabel(input.patientLabel))
      throw new AppError(
        400,
        "CAPTURE_LABEL_INVALID",
        "患者标签必须脱敏。",
        false,
      );
    if ((device.bindingVersion ?? 0) !== input.expectedBindingVersion)
      throw new AppError(
        409,
        "CAPTURE_BINDING_CONFLICT",
        "采音绑定已更新，请核对当前就诊。",
        false,
      );
    if (
      captureDeviceState(
        device.state === "BUSY" ? "BUSY" : "READY",
        device.lastHeartbeatAt,
        new Date(input.occurredAt),
      ) === "OFFLINE"
    )
      throw new AppError(
        409,
        "CAPTURE_DEVICE_OFFLINE",
        "采音设备未就绪。",
        false,
      );
    if (
      device.activeEncounterId === input.encounterId &&
      device.activePatientLabel === input.patientLabel
    )
      return structuredClone(device);
    const changed = device.activeEncounterId !== input.encounterId;
    const superseded = [...this.runs.values()].filter(
      (run) =>
        run.scope === owner &&
        run.encounterId !== input.encounterId &&
        run.failureCode !== "CAPTURE_ENCOUNTER_CHANGED" &&
        ["STARTING", "RECORDING", "PAUSED", "INTERRUPTED"].includes(run.state),
    );
    // All audit checks precede mutation, matching the SQL transaction rollback.
    this.audit("CAPTURE_ENCOUNTER_BOUND");
    superseded.forEach(() => this.audit("CAPTURE_INTERRUPTED"));
    for (const run of superseded) {
      run.state = "INTERRUPTED";
      run.failureCode = "CAPTURE_ENCOUNTER_CHANGED";
      delete run.command;
    }
    const processing = [...this.runs.values()].some(
      (run) =>
        run.scope === owner &&
        !["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN"].includes(run.state) &&
        run.failureCode !== "CAPTURE_ENCOUNTER_CHANGED",
    );
    const updated = {
      ...device,
      bindingVersion: (device.bindingVersion ?? 0) + 1,
      state: changed && !processing ? ("READY" as const) : device.state,
    };
    if (input.encounterId) updated.activeEncounterId = input.encounterId;
    else delete updated.activeEncounterId;
    if (input.patientLabel) updated.activePatientLabel = input.patientLabel;
    else delete updated.activePatientLabel;
    this.devices.set(device.id, updated);
    return structuredClone(updated);
  }

  async bindRun(input: BindCaptureRunInput): Promise<CaptureRunView> {
    const replay = this.runs.get(input.sessionId);
    if (
      replay &&
      replay.scope === scope(input) &&
      replay.deviceId === input.deviceId &&
      replay.encounterId === input.encounterId
    ) {
      return structuredClone(replay);
    }
    const device = await this.readDevice(input);
    if (!device || device.state !== "READY" || device.id !== input.deviceId)
      throw new AppError(
        409,
        "CAPTURE_DEVICE_OFFLINE",
        "采音设备未就绪。",
        false,
      );
    if (device.microphoneReady !== true)
      throw new AppError(
        409,
        "CAPTURE_MICROPHONE_NOT_READY",
        "请在手机启用麦克风并保持采音页在前台。",
        false,
      );
    if (
      ((device.bindingVersion ?? 0) > 0 || device.activeEncounterId) &&
      device.activeEncounterId !== input.encounterId
    )
      throw new AppError(
        409,
        "CAPTURE_BINDING_CONFLICT",
        "采音设备已绑定其他就诊。",
        false,
      );
    const owner = scope(input);
    const active = [...this.runs.values()].find(
      (run) =>
        run.scope === owner &&
        run.failureCode !== "CAPTURE_ENCOUNTER_CHANGED" &&
        !["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN"].includes(run.state),
    );
    if (active)
      throw new AppError(
        409,
        "CAPTURE_SESSION_EXISTS",
        "当前医生已有进行中的采音会话。",
        false,
      );
    this.audit("CAPTURE_STARTED");
    const run = {
      sessionId: input.sessionId,
      encounterId: input.encounterId,
      deviceId: input.deviceId,
      state: "STARTING" as const,
      activeRecordingMs: 0,
      lastHeartbeatAt: input.occurredAt,
      commandVersion: 1,
      acknowledgedCommandVersion: 0,
      commandIssuedAt: input.occurredAt,
      command: {
        version: 1,
        action: "START" as const,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
      },
      microphoneReady: false,
      scope: owner,
    };
    this.runs.set(input.sessionId, run);
    const stored = this.devices.get(input.deviceId);
    if (stored) this.devices.set(input.deviceId, { ...stored, state: "BUSY" });
    return structuredClone(run);
  }

  async readRun(
    input: ReadCaptureRunInput,
  ): Promise<CaptureRunView | undefined> {
    const run = this.runs.get(input.sessionId);
    if (
      !run ||
      run.scope !== scope(input) ||
      run.encounterId !== input.encounterId
    )
      return undefined;
    return structuredClone(run);
  }

  async queueCommand(
    input: QueueCaptureCommandInput,
  ): Promise<{ run: CaptureRunView; replayed: boolean }> {
    const run = this.runs.get(input.sessionId);
    if (
      !run ||
      run.scope !== scope(input) ||
      run.encounterId !== input.encounterId
    )
      throw new AppError(
        404,
        "CAPTURE_RUN_NOT_FOUND",
        "未找到采音会话。",
        false,
      );
    if (
      run.failureCode === "CAPTURE_ENCOUNTER_CHANGED" &&
      input.action !== "WITHDRAW_CONSENT"
    )
      throw new AppError(
        409,
        "CAPTURE_ENCOUNTER_CHANGED",
        "旧采音会话已中断。",
        false,
      );
    const key = createHash("sha256")
      .update(`${scope(input)}:${input.sessionId}:${input.idempotencyKey}`)
      .digest("hex");
    const receipt = this.commandReceipts.get(key);
    if (receipt) {
      if (
        receipt.sessionId !== input.sessionId ||
        receipt.action !== input.action
      ) {
        throw new AppError(
          409,
          "CAPTURE_IDEMPOTENCY_CONFLICT",
          "同一幂等键不能用于不同采音命令。",
          false,
        );
      }
      return { run: structuredClone(run), replayed: true };
    }
    this.audit(`COMMAND_${input.action}`);
    if (run.failureCode === "CAPTURE_ENCOUNTER_CHANGED") {
      // Withdrawal is a privacy action, never a command to the new patient's phone.
      this.commandReceipts.set(key, {
        sessionId: input.sessionId,
        action: input.action,
      });
      return { run: structuredClone(run), replayed: false };
    }
    const next: CaptureRunView & { scope: string; commandKey?: string } = {
      ...run,
      commandVersion: run.commandVersion + 1,
      commandIssuedAt: input.occurredAt,
      command: {
        version: run.commandVersion + 1,
        action: input.action,
        encounterId: input.encounterId,
        sessionId: input.sessionId,
      },
      commandKey: key,
    };
    delete next.failureCode;
    this.runs.set(input.sessionId, next);
    this.commandReceipts.set(key, {
      sessionId: input.sessionId,
      action: input.action,
    });
    return { run: structuredClone(next), replayed: false };
  }

  async heartbeat(
    input: CaptureHeartbeatInput,
  ): Promise<{ device: CaptureDeviceView; run?: CaptureRunView }> {
    const device = this.devices.get(input.deviceId);
    if (!device || device.scope !== scope(input) || device.state === "REVOKED")
      throw new AppError(
        409,
        "CAPTURE_DEVICE_REVOKED",
        "采音设备已失效，请重新启用。",
        false,
      );
    this.devices.set(input.deviceId, {
      ...device,
      lastHeartbeatAt: input.occurredAt,
      microphoneReady: input.microphoneReady === true,
    });
    const run = [...this.runs.values()].find(
      (candidate) =>
        candidate.deviceId === input.deviceId &&
        candidate.scope === scope(input) &&
        candidate.failureCode !== "CAPTURE_ENCOUNTER_CHANGED" &&
        !["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN"].includes(
          candidate.state,
        ),
    );
    if (
      run &&
      input.acknowledgement &&
      (device.bindingVersion ?? 0) > 0 &&
      (!input.acknowledgement.sessionId || !input.acknowledgement.encounterId)
    )
      throw new AppError(
        409,
        "CAPTURE_CLIENT_UPDATE_REQUIRED",
        "采音页面需要刷新后重新启用。",
        false,
      );
    const matchingAck =
      input.acknowledgement &&
      (!input.acknowledgement.sessionId ||
        input.acknowledgement.sessionId === run?.sessionId) &&
      (!input.acknowledgement.encounterId ||
        input.acknowledgement.encounterId === run?.encounterId);
    if (
      run &&
      input.acknowledgement &&
      matchingAck &&
      input.acknowledgement.commandVersion >= run.acknowledgedCommandVersion &&
      input.acknowledgement.commandVersion >= run.commandVersion
    ) {
      if (
        input.acknowledgement.commandVersion !== run.commandVersion ||
        !run.command
      )
        throw new AppError(
          409,
          "CAPTURE_COMMAND_VERSION_CONFLICT",
          "采音命令版本已更新。",
          false,
        );
      validateCaptureProgress({
        previousActiveMs: run.activeRecordingMs,
        nextActiveMs: input.acknowledgement.activeRecordingMs,
      });
      const state =
        input.acknowledgement.commandVersion > run.acknowledgedCommandVersion
          ? captureStateForAcknowledgement(
              run.command.action,
              input.acknowledgement.state,
            )
          : ["INTERRUPTED", "FAILED"].includes(input.acknowledgement.state)
            ? input.acknowledgement.state
            : run.state;
      const next = {
        ...run,
        state,
        activeRecordingMs: input.acknowledgement.activeRecordingMs,
        acknowledgedCommandVersion: run.commandVersion,
        lastHeartbeatAt: input.occurredAt,
      };
      if (state === "INTERRUPTED") this.audit("CAPTURE_INTERRUPTED");
      this.runs.set(run.sessionId, next);
      Object.assign(run, next);
      if (state === "CONSENT_WITHDRAWN") {
        const currentDevice = this.devices.get(run.deviceId);
        if (currentDevice)
          this.devices.set(run.deviceId, { ...currentDevice, state: "READY" });
      }
    } else if (run) {
      run.lastHeartbeatAt = input.occurredAt;
    }
    const refreshed = this.devices.get(input.deviceId)!;
    return {
      device: structuredClone(refreshed),
      ...(run ? { run: structuredClone(run) } : {}),
    };
  }

  async writeChunk(
    input: WriteCaptureChunkInput,
  ): Promise<{ replayed: boolean }> {
    validateCaptureChunk(input);
    const run = this.runs.get(input.sessionId);
    if (
      !run ||
      run.scope !== scope(input) ||
      run.deviceId !== input.deviceId ||
      run.encounterId !== input.encounterId
    )
      throw new AppError(
        404,
        "CAPTURE_RUN_NOT_FOUND",
        "未找到采音会话。",
        false,
      );
    if (!["RECORDING", "PAUSED", "UPLOADING"].includes(run.state))
      throw new AppError(
        409,
        "CAPTURE_CHUNK_NOT_ALLOWED",
        "当前采音状态不允许上传分片。",
        false,
      );
    const sessionChunks = this.chunks.get(input.sessionId) ?? new Map();
    const existing = sessionChunks.get(input.manifest.sequence);
    if (existing) {
      if (existing.manifest.contentSha256 !== input.manifest.contentSha256)
        throw new AppError(
          409,
          "CAPTURE_CHUNK_CONFLICT",
          "录音分片内容冲突。",
          false,
        );
      return { replayed: true };
    }
    this.audit("AUDIO_CHUNK_STORED");
    sessionChunks.set(input.manifest.sequence, {
      manifest: structuredClone(input.manifest),
      bytes: new Uint8Array(input.bytes),
    });
    this.chunks.set(input.sessionId, sessionChunks);
    return { replayed: false };
  }

  async readChunks(input: ReadCaptureChunksInput) {
    const run = this.runs.get(input.sessionId);
    if (
      !run ||
      run.scope !== scope(input) ||
      run.deviceId !== input.deviceId ||
      run.encounterId !== input.encounterId
    )
      return [];
    return [...(this.chunks.get(input.sessionId)?.values() ?? [])]
      .sort((a, b) => a.manifest.sequence - b.manifest.sequence)
      .map((chunk) => ({
        manifest: structuredClone(chunk.manifest),
        bytes: new Uint8Array(chunk.bytes),
      }));
  }

  async deleteChunks(input: ReadCaptureChunksInput): Promise<void> {
    const run = this.runs.get(input.sessionId);
    if (
      !run ||
      run.scope !== scope(input) ||
      run.deviceId !== input.deviceId ||
      run.encounterId !== input.encounterId
    ) {
      throw new AppError(
        404,
        "CAPTURE_RUN_NOT_FOUND",
        "未找到采音会话。",
        false,
      );
    }
    this.chunks.delete(input.sessionId);
  }

  async updateRunState(
    input: UpdateCaptureRunStateInput,
  ): Promise<CaptureRunView> {
    const run = this.runs.get(input.sessionId);
    if (
      !run ||
      run.scope !== scope(input) ||
      run.encounterId !== input.encounterId
    )
      throw new AppError(
        404,
        "CAPTURE_RUN_NOT_FOUND",
        "未找到采音会话。",
        false,
      );
    if (run.failureCode === "CAPTURE_ENCOUNTER_CHANGED")
      throw new AppError(
        409,
        "CAPTURE_ENCOUNTER_CHANGED",
        "旧采音会话已中断。",
        false,
      );
    if (run.state === "CONSENT_WITHDRAWN")
      throw new AppError(
        409,
        "CLINICAL_SCRIBE_CONSENT_WITHDRAWN",
        "同意已撤回。",
        false,
      );
    if (
      run.state === "DRAFT_READY" &&
      input.state === "FAILED" &&
      input.failureCode?.startsWith("CAPTURE_DRAFT_")
    )
      return structuredClone(run);
    this.audit(input.auditEvent);
    const next = {
      ...run,
      state: input.state,
      ...(input.failureCode ? { failureCode: input.failureCode } : {}),
    };
    if (!input.failureCode) delete next.failureCode;
    this.runs.set(input.sessionId, next);
    if (["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN"].includes(input.state)) {
      const device = this.devices.get(run.deviceId);
      const active = [...this.runs.values()].some(
        (other) =>
          other.deviceId === run.deviceId &&
          !["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN"].includes(other.state),
      );
      if (device?.state === "BUSY" && !active)
        this.devices.set(run.deviceId, { ...device, state: "READY" });
    }
    return structuredClone(next);
  }

  async expireSessionChunks(input: ExpireCaptureChunksInput): Promise<number> {
    const run = this.runs.get(input.sessionId);
    if (
      !run ||
      run.scope !==
        `${input.context.tenantId}:${input.context.clinicId}:${input.doctorId}` ||
      run.encounterId !== input.encounterId
    ) {
      return 0;
    }
    const activeRun =
      run.failureCode !== "CAPTURE_ENCOUNTER_CHANGED" &&
      !["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN"].includes(run.state);
    const count = this.chunks.get(input.sessionId)?.size ?? 0;
    if (activeRun || count > 0) this.audit("CAPTURE_CHUNKS_DELETED");
    if (activeRun) {
      this.runs.set(input.sessionId, {
        ...run,
        state: "FAILED",
        failureCode: "CAPTURE_AUDIO_DELETED",
      });
      const device = this.devices.get(run.deviceId);
      if (device?.state === "BUSY")
        this.devices.set(run.deviceId, { ...device, state: "READY" });
    }
    this.chunks.delete(input.sessionId);
    return count;
  }

  private audit(event: string): void {
    if (this.failAudit)
      throw new AppError(
        503,
        "CLINICAL_SCRIBE_AUDIT_UNAVAILABLE",
        "录音审计暂不可用，操作未执行。",
        true,
      );
    this.auditEvents.push(event);
  }
}
