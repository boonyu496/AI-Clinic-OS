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
  type IflytekAsrCredentialPayload,
} from "../../domain/scribe-runtime-policy.js";
import {
  assertProviderEndpointSafe,
  type ProviderEndpointPolicy,
} from "../provider/provider-outbound-policy.js";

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
  descInfo?: string;
  content?: {
    orderId?: string;
    orderResult?: string;
    orderInfo?: { status?: number };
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
    throw new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false);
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
    throw new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false);
  }
  return segments;
}

function extractLattice(value: unknown): unknown[] {
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.lattice)) return record.lattice;
  if (Array.isArray(record.lattice2)) return record.lattice2;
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
  return Math.round(numeric * 10);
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
    this.maxPolls = options.maxPolls ?? 8;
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
    const orderId = await this.upload(input, audio);
    const orderResult = await this.pollResult(orderId);
    return {
      provider: "IFLYTEK",
      model: "lfasr-medical",
      modelVersion: "v2",
      language: input.languageHint ?? "zh-CN",
      segments: parseIflytekLfasrOrderResult(orderResult, input.durationMs),
    };
  }

  private authQuery(): URLSearchParams {
    const ts = String(this.nowSeconds());
    const signa = createIflytekLfasrSigna(
      this.options.credentials.appId,
      this.options.credentials.apiSecret,
      ts,
    );
    return new URLSearchParams({
      appId: this.options.credentials.appId,
      ts,
      signa,
    });
  }

  private async upload(
    input: AsrBatchTranscriptionInput,
    audio: IflytekAudioBytes,
  ): Promise<string> {
    const query = this.authQuery();
    query.set("fileName", audio.fileName);
    query.set("fileSize", String(audio.bytes.byteLength));
    query.set(
      "duration",
      String(Math.max(1, Math.round(input.durationMs / 1000))),
    );
    query.set("language", "cn");
    query.set("pd", IFLYTEK_LFASR_MEDICAL_DOMAIN);
    const body = new FormData();
    body.append(
      "file",
      new Blob([audio.bytes], { type: input.contentType }),
      audio.fileName,
    );
    const response = await this.request(
      `${this.endpoint}/v2/api/upload?${query.toString()}`,
      { method: "POST", body },
    );
    const orderId = response.content?.orderId;
    if (!orderId) {
      throw new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false);
    }
    return orderId;
  }

  private async pollResult(orderId: string): Promise<string> {
    for (let attempt = 0; attempt < this.maxPolls; attempt += 1) {
      if (attempt > 0) await this.sleep(200);
      const query = this.authQuery();
      query.set("orderId", orderId);
      query.set("resultType", "transfer");
      const response = await this.request(
        `${this.endpoint}/v2/api/getResult?${query.toString()}`,
        { method: "POST" },
      );
      const status = response.content?.orderInfo?.status;
      if (status === 4 && response.content?.orderResult) {
        return response.content.orderResult;
      }
      if (status === -1) {
        throw new AsrBatchTranscriptionError("ASR_REJECTED", false);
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
    if (!response.ok) {
      throw new AsrBatchTranscriptionError(
        response.status >= 500 ? "ASR_UNAVAILABLE" : "ASR_REJECTED",
        response.status >= 500,
      );
    }
    let payload: LfasrApiResponse;
    try {
      payload = (await response.json()) as LfasrApiResponse;
    } catch {
      throw new AsrBatchTranscriptionError("ASR_INVALID_RESPONSE", false);
    }
    if (payload.code && payload.code !== "000000") {
      throw new AsrBatchTranscriptionError("ASR_REJECTED", false);
    }
    return payload;
  }
}
