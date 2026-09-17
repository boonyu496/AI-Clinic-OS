import { createHash } from "node:crypto";
import {
  presentCaptureDevice,
  captureStateForAcknowledgement,
  isValidCaptureAcknowledgement,
  validateCaptureChunk,
  validateCaptureProgress,
  type CaptureDeviceState,
  type CaptureDeviceView,
  type CaptureRunView,
} from "../../domain/clinical-scribe-capture.js";
import { AppError } from "../../errors.js";
import type {
  ArmCaptureDeviceInput,
  BindCaptureRunInput,
  CaptureHeartbeatInput,
  ClinicalScribeCaptureRepository,
  QueueCaptureCommandInput,
  ReadCaptureChunksInput,
  ReadCaptureDeviceInput,
  ReadCaptureRunInput,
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

function storedDeviceState(
  state: CaptureDeviceView["state"],
): Exclude<CaptureDeviceState, "OFFLINE"> {
  return state === "BUSY" ? "BUSY" : state === "REVOKED" ? "REVOKED" : "READY";
}

function viewDevice(
  device: CaptureDeviceView,
  occurredAt: string,
): CaptureDeviceView {
  return presentCaptureDevice({
    id: device.id,
    storedState: storedDeviceState(device.state),
    lastHeartbeatAt: device.lastHeartbeatAt,
    now: new Date(occurredAt),
    ...(device.activeEncounterId
      ? { activeEncounterId: device.activeEncounterId }
      : {}),
    ...(device.activePatientLabel
      ? { activePatientLabel: device.activePatientLabel }
      : {}),
  });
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

  async armDevice(input: ArmCaptureDeviceInput): Promise<CaptureDeviceView> {
    this.audit("DEVICE_ARMED");
    const owner = scope(input);
    const activeRun = [...this.runs.values()].find(
      (run) =>
        run.scope === owner &&
        !["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN", "INTERRUPTED"].includes(
          run.state,
        ),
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
    return viewDevice(device, input.occurredAt);
  }

  async setActiveEncounter(
    input: SetActiveEncounterInput,
  ): Promise<CaptureDeviceView | undefined> {
    const owner = scope(input);
    const device = [...this.devices.values()].find(
      (candidate) =>
        candidate.scope === owner && candidate.state !== "REVOKED",
    );
    if (!device) return undefined;
    if (input.encounterId !== undefined) {
      device.activeEncounterId = input.encounterId;
      // 切换就诊时，若存在老患者未结束的会话，自动安全阻断
      for (const run of this.runs.values()) {
        if (
          run.scope === owner &&
          run.encounterId !== input.encounterId &&
          ["STARTING", "RECORDING", "PAUSED"].includes(run.state)
        ) {
          run.state = "INTERRUPTED";
          run.failureCode = "CAPTURE_COMMAND_TIMEOUT";
        }
      }
    } else {
      delete device.activeEncounterId;
    }
    if (input.patientLabel !== undefined) {
      device.activePatientLabel = input.patientLabel;
    } else {
      delete device.activePatientLabel;
    }
    if (device.state === "BUSY") {
      device.state = "READY";
    }
    return viewDevice(device, input.occurredAt);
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
    const owner = scope(input);
    const active = [...this.runs.values()].find(
      (run) =>
        run.scope === owner &&
        !["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN", "INTERRUPTED"].includes(
          run.state,
        ),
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
    if (!run || run.scope !== scope(input))
      throw new AppError(
        404,
        "CAPTURE_RUN_NOT_FOUND",
        "未找到采音会话。",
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
    });
    const matches = [...this.runs.values()].filter(
      (candidate) =>
        candidate.deviceId === input.deviceId &&
        candidate.scope === scope(input) &&
        (!["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN", "INTERRUPTED"].includes(
          candidate.state,
        ) ||
          candidate.commandVersion > candidate.acknowledgedCommandVersion),
    );
    const live = matches.filter(
      (candidate) =>
        !["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN", "INTERRUPTED"].includes(
          candidate.state,
        ),
    );
    const run = live.at(-1) ?? matches.at(-1);
    if (run && input.acknowledgement) {
      if (input.acknowledgement.commandVersion > run.commandVersion) {
        throw new AppError(
          409,
          "CAPTURE_COMMAND_VERSION_CONFLICT",
          "采音命令版本已更新。",
          false,
        );
      }
      if (
        input.acknowledgement.commandVersion === run.commandVersion &&
        run.command &&
        (input.acknowledgement.commandVersion <=
          run.acknowledgedCommandVersion ||
          isValidCaptureAcknowledgement(
            run.command.action,
            input.acknowledgement.state,
          ))
      ) {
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
        this.runs.set(run.sessionId, next);
        Object.assign(run, next);
        if (state === "INTERRUPTED") this.audit("CAPTURE_INTERRUPTED");
        if (state === "CONSENT_WITHDRAWN") {
          const currentDevice = this.devices.get(run.deviceId);
          if (currentDevice)
            this.devices.set(run.deviceId, { ...currentDevice, state: "READY" });
        }
      } else {
        validateCaptureProgress({
          previousActiveMs: run.activeRecordingMs,
          nextActiveMs: input.acknowledgement.activeRecordingMs,
        });
        run.activeRecordingMs = input.acknowledgement.activeRecordingMs;
        run.lastHeartbeatAt = input.occurredAt;
      }
    } else if (run) {
      run.lastHeartbeatAt = input.occurredAt;
    }
    const refreshed = this.devices.get(input.deviceId)!;
    return {
      device: viewDevice(refreshed, input.occurredAt),
      ...(run ? { run: structuredClone(run) } : {}),
    };
  }

  async writeChunk(
    input: WriteCaptureChunkInput,
  ): Promise<{ replayed: boolean }> {
    validateCaptureChunk(input);
    const run = this.runs.get(input.sessionId);
    if (!run || run.scope !== scope(input) || run.deviceId !== input.deviceId)
      throw new AppError(
        404,
        "CAPTURE_RUN_NOT_FOUND",
        "未找到采音会话。",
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
    if (!run || run.scope !== scope(input) || run.deviceId !== input.deviceId)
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
    if (!run || run.scope !== scope(input) || run.deviceId !== input.deviceId) {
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
    if (!run || run.scope !== scope(input))
      throw new AppError(
        404,
        "CAPTURE_RUN_NOT_FOUND",
        "未找到采音会话。",
        false,
      );
    this.audit(input.auditEvent);
    const next = {
      ...run,
      state: input.state,
      ...(input.failureCode ? { failureCode: input.failureCode } : {}),
    };
    this.runs.set(input.sessionId, next);
    if (
      ["DRAFT_READY", "FAILED", "CONSENT_WITHDRAWN", "INTERRUPTED"].includes(
        input.state,
      )
    ) {
      const device = this.devices.get(run.deviceId);
      if (device) this.devices.set(run.deviceId, { ...device, state: "READY" });
    }
    return structuredClone(next);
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
