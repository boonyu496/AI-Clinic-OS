import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const providerSecretKinds = [
  "ASR_TRANSCRIPTION",
  "LLM_NOTE_DRAFT",
] as const;

export type ProviderSecretKind = (typeof providerSecretKinds)[number];

export const domesticProcessingRegion = "CN" as const;

export type DomesticProcessingRegion = typeof domesticProcessingRegion;

export type ProviderSecretRejectionReason =
  | "UNKNOWN_KIND"
  | "SECRET_MISSING"
  | "OVERSEAS_PROCESSING_FORBIDDEN"
  | "PROCESSING_REGION_REQUIRED";

export type ProviderSecretEvaluation =
  | {
      outcome: "ACCEPTABLE";
      kind: ProviderSecretKind;
      processingRegion: DomesticProcessingRegion;
    }
  | { outcome: "REJECTED"; reason: ProviderSecretRejectionReason };

const OVERSEAS_HOST =
  /(?:^|\.)(?:openai\.com|anthropic\.com|googleapis\.com|google\.com|amazonaws\.com|azure\.com|microsoft\.com|cloudflare\.com)$/iu;

export function evaluateProviderSecretSubmission(input: {
  kind: string;
  secret: string;
  processingRegion: string;
  endpoint?: string;
}): ProviderSecretEvaluation {
  if (!providerSecretKinds.includes(input.kind as ProviderSecretKind)) {
    return { outcome: "REJECTED", reason: "UNKNOWN_KIND" };
  }
  if (input.processingRegion !== domesticProcessingRegion) {
    return { outcome: "REJECTED", reason: "PROCESSING_REGION_REQUIRED" };
  }
  if (input.secret.trim().length < 8 || input.secret.trim().length > 256) {
    return { outcome: "REJECTED", reason: "SECRET_MISSING" };
  }
  if (input.endpoint && !isDomesticOrTestEndpoint(input.endpoint)) {
    return { outcome: "REJECTED", reason: "OVERSEAS_PROCESSING_FORBIDDEN" };
  }
  return {
    outcome: "ACCEPTABLE",
    kind: input.kind as ProviderSecretKind,
    processingRegion: domesticProcessingRegion,
  };
}

export function isDomesticOrTestEndpoint(endpoint: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(endpoint).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (
    hostname === "localhost" ||
    hostname.endsWith(".example.test") ||
    hostname.endsWith(".local")
  ) {
    return true;
  }
  if (OVERSEAS_HOST.test(hostname) && !hostname.endsWith(".cn")) {
    return false;
  }
  return hostname.endsWith(".cn") || hostname.endsWith(".com.cn");
}

export interface SealedProviderSecret {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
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
): SealedProviderSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", wrappingKey(keyHex), iv);
  const ciphertext = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
}

export function openProviderSecret(
  sealed: SealedProviderSecret,
  keyHex: string,
): string {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    wrappingKey(keyHex),
    sealed.iv,
  );
  decipher.setAuthTag(sealed.authTag);
  return Buffer.concat([
    decipher.update(sealed.ciphertext),
    decipher.final(),
  ]).toString("utf8");
}
