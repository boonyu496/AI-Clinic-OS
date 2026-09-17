import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { isIP } from "node:net";

export const providerSecretKinds = [
  "ASR_TRANSCRIPTION",
  "LLM_NOTE_DRAFT",
] as const;

export type ProviderSecretKind = (typeof providerSecretKinds)[number];

export const asrVendors = ["IFLYTEK"] as const;
export const llmVendors = ["DEEPSEEK", "OPENAI_COMPATIBLE"] as const;
export const providerVendors = [...asrVendors, ...llmVendors] as const;

export type AsrVendor = (typeof asrVendors)[number];
export type LlmVendor = (typeof llmVendors)[number];
export type ProviderVendor = (typeof providerVendors)[number];

export const aiRunProviderIds = ["deepseek", "openai_compatible"] as const;
export type AiRunProviderId = (typeof aiRunProviderIds)[number];

/** Persist the assigned LLM vendor, not a hardcoded DeepSeek label. */
export function aiRunProviderId(vendor: string | undefined): AiRunProviderId {
  const normalized = vendor?.trim().toLowerCase();
  if (normalized === "openai_compatible") {
    return "openai_compatible";
  }
  return "deepseek";
}

export const domesticProcessingRegion = "CN" as const;

export type DomesticProcessingRegion = typeof domesticProcessingRegion;

export const IFLYTEK_LFASR_DEFAULT_ENDPOINT = "https://raasr.xfyun.cn";
export const IFLYTEK_LFASR_DISPLAY_NAME = "科大讯飞 录音文件转写";
export const IFLYTEK_LFASR_MEDICAL_DOMAIN = "medical";
export const DEEPSEEK_DEFAULT_ENDPOINT = "https://api.deepseek.com/v1";

export type ProviderSecretRejectionReason =
  | "UNKNOWN_KIND"
  | "UNKNOWN_VENDOR"
  | "KIND_VENDOR_MISMATCH"
  | "SECRET_MISSING"
  | "OVERSEAS_PROCESSING_FORBIDDEN"
  | "PROCESSING_REGION_REQUIRED"
  | "ENDPOINT_REQUIRED";

export interface IflytekAsrCredentialPayload {
  vendor: "IFLYTEK";
  appId: string;
  apiKey: string;
  apiSecret: string;
}

/** LFASR signa uses the console 接口密钥 (ifasr_new secretkey). APISecret is a fallback only. */
export function iflytekSignaSecret(
  payload: Pick<IflytekAsrCredentialPayload, "apiKey" | "apiSecret">,
): string {
  return payload.apiKey.trim() || payload.apiSecret.trim();
}

export interface LlmCredentialPayload {
  vendor: LlmVendor;
  apiKey: string;
  endpoint: string;
  model?: string;
}

export type ProviderCredentialPayload =
  IflytekAsrCredentialPayload | LlmCredentialPayload;

export type ProviderSecretEvaluation =
  | {
      outcome: "ACCEPTABLE";
      kind: ProviderSecretKind;
      vendor: ProviderVendor;
      processingRegion: DomesticProcessingRegion;
      endpoint: string;
      displayName: string;
      payload: ProviderCredentialPayload;
    }
  | { outcome: "REJECTED"; reason: ProviderSecretRejectionReason };

const CREDENTIAL_FIELD = /^[\x21-\x7E]{8,256}$/;
const OFFICIAL_HOSTS = new Set(["raasr.xfyun.cn", "api.deepseek.com"]);

export interface ProviderEndpointPolicy {
  allowedCustomHosts?: readonly string[];
  allowTestHosts?: boolean;
}

function isTestHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".example.test") ||
    hostname.endsWith(".local")
  );
}

export function isProviderEndpointAllowed(
  endpoint: string,
  policy: ProviderEndpointPolicy = {},
): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  const hostname = url.hostname.toLowerCase();
  const testHost = policy.allowTestHosts && isTestHost(hostname);
  if (
    url.username ||
    url.password ||
    isIP(hostname) !== 0 ||
    (url.protocol !== "https:" && !(testHost && url.protocol === "http:"))
  ) {
    return false;
  }
  if (OFFICIAL_HOSTS.has(hostname) || testHost) return true;
  return (policy.allowedCustomHosts ?? []).some(
    (allowed) => allowed.toLowerCase() === hostname,
  );
}

export function displayNameForVendor(
  kind: ProviderSecretKind,
  vendor: ProviderVendor,
): string {
  if (kind === "ASR_TRANSCRIPTION" && vendor === "IFLYTEK") {
    return IFLYTEK_LFASR_DISPLAY_NAME;
  }
  if (kind === "LLM_NOTE_DRAFT" && vendor === "DEEPSEEK") {
    return "DeepSeek";
  }
  if (kind === "LLM_NOTE_DRAFT" && vendor === "OPENAI_COMPATIBLE") {
    return "境内 OpenAI 兼容大模型";
  }
  return vendor;
}

export function evaluatePlatformProviderSecret(
  input: {
    kind: string;
    vendor: string;
    processingRegion: string;
    endpoint?: string;
    appId?: string;
    apiKey?: string;
    apiSecret?: string;
    model?: string;
  },
  endpointPolicy: ProviderEndpointPolicy = {},
): ProviderSecretEvaluation {
  if (!providerSecretKinds.includes(input.kind as ProviderSecretKind)) {
    return { outcome: "REJECTED", reason: "UNKNOWN_KIND" };
  }
  if (input.processingRegion !== domesticProcessingRegion) {
    return { outcome: "REJECTED", reason: "PROCESSING_REGION_REQUIRED" };
  }
  const kind = input.kind as ProviderSecretKind;
  if (kind === "ASR_TRANSCRIPTION") {
    return evaluateIflytekAsrSecret(input, endpointPolicy);
  }
  return evaluateLlmSecret(input, endpointPolicy);
}

function evaluateIflytekAsrSecret(
  input: {
    vendor: string;
    endpoint?: string;
    appId?: string;
    apiKey?: string;
    apiSecret?: string;
  },
  endpointPolicy: ProviderEndpointPolicy,
): ProviderSecretEvaluation {
  if (!asrVendors.includes(input.vendor as AsrVendor)) {
    return { outcome: "REJECTED", reason: "KIND_VENDOR_MISMATCH" };
  }
  const appId = input.appId?.trim() ?? "";
  const apiKey = input.apiKey?.trim() ?? "";
  const apiSecret = input.apiSecret?.trim() ?? "";
  const signaSecret = iflytekSignaSecret({ apiKey, apiSecret });
  if (!CREDENTIAL_FIELD.test(appId) || !CREDENTIAL_FIELD.test(signaSecret)) {
    return { outcome: "REJECTED", reason: "SECRET_MISSING" };
  }
  const endpoint = (input.endpoint ?? IFLYTEK_LFASR_DEFAULT_ENDPOINT).trim();
  if (!isProviderEndpointAllowed(endpoint, endpointPolicy)) {
    return { outcome: "REJECTED", reason: "OVERSEAS_PROCESSING_FORBIDDEN" };
  }
  return {
    outcome: "ACCEPTABLE",
    kind: "ASR_TRANSCRIPTION",
    vendor: "IFLYTEK",
    processingRegion: domesticProcessingRegion,
    endpoint,
    displayName: IFLYTEK_LFASR_DISPLAY_NAME,
    payload: {
      vendor: "IFLYTEK",
      appId,
      apiKey: apiKey || signaSecret,
      apiSecret: signaSecret,
    },
  };
}

function evaluateLlmSecret(
  input: {
    vendor: string;
    endpoint?: string;
    apiKey?: string;
    model?: string;
  },
  endpointPolicy: ProviderEndpointPolicy,
): ProviderSecretEvaluation {
  if (!llmVendors.includes(input.vendor as LlmVendor)) {
    return { outcome: "REJECTED", reason: "KIND_VENDOR_MISMATCH" };
  }
  const apiKey = input.apiKey?.trim() ?? "";
  if (!CREDENTIAL_FIELD.test(apiKey)) {
    return { outcome: "REJECTED", reason: "SECRET_MISSING" };
  }
  const vendor = input.vendor as LlmVendor;
  const endpoint = (
    input.endpoint?.trim() ||
    (vendor === "DEEPSEEK" ? DEEPSEEK_DEFAULT_ENDPOINT : "")
  ).trim();
  if (!endpoint) {
    return { outcome: "REJECTED", reason: "ENDPOINT_REQUIRED" };
  }
  if (!isProviderEndpointAllowed(endpoint, endpointPolicy)) {
    return { outcome: "REJECTED", reason: "OVERSEAS_PROCESSING_FORBIDDEN" };
  }
  const model = input.model?.trim();
  return {
    outcome: "ACCEPTABLE",
    kind: "LLM_NOTE_DRAFT",
    vendor,
    processingRegion: domesticProcessingRegion,
    endpoint,
    displayName: displayNameForVendor("LLM_NOTE_DRAFT", vendor),
    payload: {
      vendor,
      apiKey,
      endpoint,
      ...(model ? { model } : {}),
    },
  };
}

/** Clinic-admin single-string secrets are retired. Always reject. */
export function evaluateProviderSecretSubmission(input: {
  kind: string;
  secret: string;
  processingRegion: string;
  endpoint?: string;
}):
  | {
      outcome: "ACCEPTABLE";
      kind: ProviderSecretKind;
      processingRegion: DomesticProcessingRegion;
    }
  | { outcome: "REJECTED"; reason: ProviderSecretRejectionReason } {
  void input;
  return { outcome: "REJECTED", reason: "SECRET_MISSING" };
}

export function serializeProviderCredentialPayload(
  payload: ProviderCredentialPayload,
): string {
  return JSON.stringify(payload);
}

export function parseProviderCredentialPayload(
  raw: string,
): ProviderCredentialPayload | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== "object") return undefined;
  const record = parsed as Record<string, unknown>;
  if (record.vendor === "IFLYTEK") {
    if (typeof record.appId !== "string") return undefined;
    const apiKey = typeof record.apiKey === "string" ? record.apiKey : "";
    const apiSecret =
      typeof record.apiSecret === "string" ? record.apiSecret : "";
    const signaSecret = iflytekSignaSecret({ apiKey, apiSecret });
    if (!signaSecret) return undefined;
    return {
      vendor: "IFLYTEK",
      appId: record.appId,
      apiKey: apiKey || signaSecret,
      apiSecret: signaSecret,
    };
  }
  if (record.vendor === "DEEPSEEK" || record.vendor === "OPENAI_COMPATIBLE") {
    if (typeof record.apiKey !== "string") return undefined;
    const endpoint =
      typeof record.endpoint === "string" && record.endpoint.trim()
        ? record.endpoint.trim()
        : record.vendor === "DEEPSEEK"
          ? DEEPSEEK_DEFAULT_ENDPOINT
          : "";
    if (!endpoint) return undefined;
    return {
      vendor: record.vendor,
      apiKey: record.apiKey,
      endpoint,
      ...(typeof record.model === "string" ? { model: record.model } : {}),
    };
  }
  return undefined;
}

export function isDomesticOrTestEndpoint(endpoint: string): boolean {
  return isProviderEndpointAllowed(endpoint, { allowTestHosts: true });
}

export interface SealedProviderSecret {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
}

export interface ProviderSecretEncryptionContext {
  tenantId: string;
  kind: ProviderSecretKind;
  vendor: ProviderVendor;
  version: number;
  encryptionContextVersion: 1;
}

function providerSecretAad(context: ProviderSecretEncryptionContext): Buffer {
  return Buffer.from(
    [
      "platform-provider-secret",
      context.tenantId,
      context.kind,
      context.vendor,
      context.version,
      `v${context.encryptionContextVersion}`,
    ].join(":"),
    "utf8",
  );
}

function wrappingKey(keyHex: string): Buffer {
  const key = Buffer.from(keyHex, "hex");
  if (key.length !== 32) {
    throw new Error("PROVIDER_SECRET_KEY_MUST_BE_32_BYTES_HEX");
  }
  return key;
}

export function sealProviderSecret(
  secret: string,
  keyHex: string,
  context: ProviderSecretEncryptionContext,
): SealedProviderSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", wrappingKey(keyHex), iv);
  cipher.setAAD(providerSecretAad(context));
  const ciphertext = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
}

export function openProviderSecret(
  sealed: SealedProviderSecret,
  keyHex: string,
  context: ProviderSecretEncryptionContext,
): string {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    wrappingKey(keyHex),
    sealed.iv,
  );
  decipher.setAAD(providerSecretAad(context));
  decipher.setAuthTag(sealed.authTag);
  return Buffer.concat([
    decipher.update(sealed.ciphertext),
    decipher.final(),
  ]).toString("utf8");
}
