import { createHash, createHmac } from "node:crypto";
import {
  AsrBatchTranscriptionError,
  type AsrBatchTranscriptionInput,
  type AsrBatchTranscriptionProvider,
  type AsrBatchTranscriptionResult,
  type AsrBatchTranscriptionSegment,
} from "../../ports/asr-batch-transcription-provider.js";
import {
  IFLYTEK_LFASR_DEFAULT_ENDPOINT,
  IFLYTEK_LFASR_MEDICAL_DOMAIN,
  iflytekSignaSecret,
  type IflytekAsrCredentialPayload,
} from "../../domain/scribe-runtime-policy.js";
import {
  assertProviderEndpointSafe,
  type ProviderEndpointPolicy,
} from "../provider/provider-outbound-policy.js";
import { wavDurationMs } from "./wav-audio.js";

export interface IflytekAudioBytes {
  bytes: Uint8Array;
  fileName: string;
}

export interface IflytekLfasrBatchTranscriptionProviderOptions {
  credentials: IflytekAsrCredentialPayload;
  endpoint?: string;
  fetchImplementation?: typeof fetch;
  loadAudio?: (
    storageObjectRef: string,
  ) => Promise<IflytekAudioBytes | undefined>;
  sleep?: (ms: number) => Promise<void>;
  nowSeconds?: () => number;
  maxPolls?: number;
  endpointPolicy?: ProviderEndpointPolicy;
}

interface LfasrApiResponse {
  code?: string;
  content?: {
    orderId?: string;
    orderResult?: string;
    orderInfo?: { status?: number; failType?: number };
  };
}

export function createIflytekLfasrSigna(
  appId: string,
  apiSecret: string,
  ts: string,
): string {
  const md5 = createHash("md5").update(`${appId}${ts}`).digest("hex");
  return createHmac("sha1", apiSecret).update(md5).digest("base64");
}

export function iflytekUncertainty(
  confidence: number,
): "NONE" | "LOW_CONFIDENCE" | "AMBIGUOUS" {
  if (confidence < 0.2) return "AMBIGUOUS";
  if (confidence < 0.6) return "LOW_CONFIDENCE";
  return "NONE";
}

export function parseIflytekLfasrOrderResult(
  orderResult: string,
  durationMs: number,
): AsrBatchTranscriptionSegment[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(orderResult) as unknown;
  } catch {
    throw new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false, {
      cause: Object.assign(new Error("iflytek-order-result"), {
        code: "unparseable-order-result",
      }),
    });
  }
  const lattice = extractLattice(parsed);
  const segments: AsrBatchTranscriptionSegment[] = [];
  for (const item of lattice) {
    const best = normalizeJson1Best(item);
    if (!best) continue;
    const startMs = toMilliseconds(best.bg);
    const endMs = Math.min(toMilliseconds(best.ed) || durationMs, durationMs);
    const text = best.words.join("").trim();
    if (!text || endMs <= startMs) continue;
    const confidence = best.scores.length
      ? Math.min(
          1,
          Math.max(
            0,
            best.scores.reduce((sum, value) => sum + value, 0) /
              best.scores.length,
          ),
        )
      : 0.5;
    segments.push({
      startMs,
      endMs: Math.max(endMs, startMs + 1),
      text,
      confidence,
      uncertainty: iflytekUncertainty(confidence),
    });
  }
  if (segments.length === 0) {
    throw new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false, {
      cause: Object.assign(new Error("iflytek-order-result"), {
        code: "empty-segments",
      }),
    });
  }
  return segments;
}

function extractLattice(value: unknown): unknown[] {
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.lattice) && record.lattice.length > 0) {
    return record.lattice;
  }
  if (Array.isArray(record.lattice2) && record.lattice2.length > 0) {
    return record.lattice2;
  }
  return [];
}

function normalizeJson1Best(item: unknown):
  | {
      bg: string;
      ed: string;
      words: string[];
      scores: number[];
    }
  | undefined {
  if (!item || typeof item !== "object") return undefined;
  const record = item as Record<string, unknown>;
  let best = record.json_1best;
  if (typeof best === "string") {
    try {
      best = JSON.parse(best) as unknown;
    } catch {
      return undefined;
    }
  }
  if (!best || typeof best !== "object") return undefined;
  const st = (best as Record<string, unknown>).st;
  if (!st || typeof st !== "object") return undefined;
  const stRecord = st as Record<string, unknown>;
  const words: string[] = [];
  const scores: number[] = [];
  const rts = Array.isArray(stRecord.rt) ? stRecord.rt : [];
  for (const rt of rts) {
    if (!rt || typeof rt !== "object") continue;
    const ws = Array.isArray((rt as Record<string, unknown>).ws)
      ? ((rt as Record<string, unknown>).ws as unknown[])
      : [];
    for (const w of ws) {
      if (!w || typeof w !== "object") continue;
      const cws = Array.isArray((w as Record<string, unknown>).cw)
        ? ((w as Record<string, unknown>).cw as unknown[])
        : [];
      for (const cw of cws) {
        if (!cw || typeof cw !== "object") continue;
        const token = cw as Record<string, unknown>;
        if (typeof token.w === "string" && token.w.trim()) {
          words.push(token.w);
        }
        if (typeof token.wc === "string" || typeof token.sc === "string") {
          const raw = Number(token.wc ?? token.sc);
          if (Number.isFinite(raw)) scores.push(raw > 1 ? raw / 100 : raw);
        }
      }
    }
  }
  return {
    bg: String(stRecord.bg ?? "0"),
    ed: String(stRecord.ed ?? "0"),
    words,
    scores,
  };
}

function toMilliseconds(value: string): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  return Math.round(numeric);
}

export class IflytekLfasrBatchTranscriptionProvider implements AsrBatchTranscriptionProvider {
  private readonly fetchImplementation: typeof fetch;
  private readonly endpoint: string;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly nowSeconds: () => number;
  private readonly maxPolls: number;

  constructor(
    private readonly options: IflytekLfasrBatchTranscriptionProviderOptions,
  ) {
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.endpoint = (
      options.endpoint ?? IFLYTEK_LFASR_DEFAULT_ENDPOINT
    ).replace(/\/$/u, "");
    this.sleep =
      options.sleep ??
      ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.nowSeconds =
      options.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
    this.maxPolls = options.maxPolls ?? 90;
  }

  async transcribeBatch(
    input: AsrBatchTranscriptionInput,
  ): Promise<AsrBatchTranscriptionResult> {
    if (!this.options.loadAudio) {
      throw new AsrBatchTranscriptionError("ASR_UNAVAILABLE", false);
    }
    const audio = await this.options.loadAudio(input.storageObjectRef);
    if (!audio?.bytes.length) {
      throw new AsrBatchTranscriptionError("ASR_UNAVAILABLE", false);
    }
    const durationMs = wavDurationMs(audio.bytes) ?? input.durationMs;
    const orderId = await this.upload({ ...input, durationMs }, audio);
    const orderResult = await this.pollResult(orderId);
    return {
      provider: "IFLYTEK",
      model: "lfasr-medical",
      modelVersion: "v2",
      language: input.languageHint ?? "zh-CN",
      segments: parseIflytekLfasrOrderResult(orderResult, durationMs),
    };
  }

  private authQuery(): URLSearchParams {
    const rawAppId = this.options.credentials?.appId?.trim();
    if (!rawAppId) {
      throw new AsrBatchTranscriptionError("ASR_REJECTED", false, {
        cause: Object.assign(new Error("iflytek-appid-missing"), {
          code: "26601",
          descInfo: "no appId info",
        }),
      });
    }
    const secret = iflytekSignaSecret(this.options.credentials)?.trim();
    if (!secret) {
      throw new AsrBatchTranscriptionError("ASR_REJECTED", false, {
        cause: Object.assign(new Error("iflytek-secret-missing"), {
          code: "26601",
          descInfo: "no secret info",
        }),
      });
    }
    const ts = String(this.nowSeconds());
    const signa = createIflytekLfasrSigna(rawAppId, secret, ts);
    const params = new URLSearchParams({
      appId: rawAppId,
      ts,
      signa,
    });
    return params;
  }

  private async upload(
    input: AsrBatchTranscriptionInput,
    audio: IflytekAudioBytes,
  ): Promise<string> {
    if (!audio.bytes || audio.bytes.byteLength === 0) {
      throw new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false, {
        cause: Object.assign(new Error("iflytek-empty-audio"), {
          code: "empty-audio-bytes",
        }),
      });
    }
    const query = this.authQuery();
    query.set("fileName", audio.fileName);
    query.set("fileSize", String(audio.bytes.byteLength));
    query.set("duration", String(Math.max(1, Math.round(input.durationMs))));
    query.set("language", "cn");
    query.set("pd", IFLYTEK_LFASR_MEDICAL_DOMAIN);
    if (audio.fileName.toLowerCase().endsWith(".wav")) {
      query.set("standardWav", "1");
    }
    const response = await this.request(
      `${this.endpoint}/v2/api/upload?${query.toString()}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: Buffer.from(audio.bytes),
      },
    );
    const orderId = response.content?.orderId;
    if (!orderId) {
      throw new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false, {
        cause: Object.assign(new Error("iflytek-upload"), {
          code: "missing-order-id",
        }),
      });
    }
    return orderId;
  }

  private async pollResult(orderId: string): Promise<string> {
    for (let attempt = 0; attempt < this.maxPolls; attempt += 1) {
      if (attempt > 0) await this.sleep(2_000);
      const query = this.authQuery();
      query.set("orderId", orderId);
      query.set("resultType", "transfer");
      const response = await this.request(
        `${this.endpoint}/v2/api/getResult?${query.toString()}`,
        { method: "GET" },
      );
      const status = response.content?.orderInfo?.status;
      const failType = response.content?.orderInfo?.failType;
      if (status === 4) {
        if (failType && failType !== 0) {
          throw new AsrBatchTranscriptionError("ASR_REJECTED", false, {
            cause: Object.assign(new Error("iflytek-failed"), {
              code: `failType:${failType}`,
            }),
          });
        }
        if (response.content?.orderResult) {
          return response.content.orderResult;
        }
        throw new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false);
      }
      if (status === -1) {
        throw new AsrBatchTranscriptionError("ASR_REJECTED", false, {
          cause: Object.assign(new Error("iflytek-aborted"), {
            code: "status:-1",
          }),
        });
      }
    }
    throw new AsrBatchTranscriptionError("ASR_TIMEOUT", true);
  }

  private async request(
    url: string,
    init: RequestInit,
  ): Promise<LfasrApiResponse> {
    let response: Response;
    try {
      await assertProviderEndpointSafe(url, {
        ...(this.options.endpointPolicy ?? {}),
        ...(this.options.fetchImplementation
          ? { skipDnsResolution: true }
          : {}),
      });
      response = await this.fetchImplementation(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "TimeoutError") {
        throw new AsrBatchTranscriptionError("ASR_TIMEOUT", true);
      }
      throw new AsrBatchTranscriptionError("ASR_UNAVAILABLE", true);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new AsrBatchTranscriptionError(
        response.ok
          ? "ASR_INVALID_RESPONSE"
          : response.status >= 500
            ? "ASR_UNAVAILABLE"
            : "ASR_REJECTED",
        !response.ok && response.status >= 500,
      );
    }
    if (!payload || typeof payload !== "object") {
      throw new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false);
    }
    const parsed = payload as LfasrApiResponse;
    if (typeof parsed.code !== "string" || !/^\d{5,6}$/u.test(parsed.code)) {
      throw new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false);
    }
    if (parsed.code !== "000000") {
      throw new AsrBatchTranscriptionError("ASR_REJECTED", false, {
        cause: Object.assign(new Error("iflytek-rejected"), {
          code: parsed.code,
        }),
      });
    }
    if (!response.ok) {
      throw new AsrBatchTranscriptionError(
        response.status >= 500 ? "ASR_UNAVAILABLE" : "ASR_REJECTED",
        response.status >= 500,
      );
    }
    return parsed;
  }
}
