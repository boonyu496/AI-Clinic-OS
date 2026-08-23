import { createHash, createPublicKey, createVerify } from "node:crypto";
import type { KeyObject } from "node:crypto";
import type {
  IdentityVerificationFailure,
  IdentityVerificationResult,
  VerifiedIdentity,
  VerifiedIdentityResolver,
} from "../../ports/verified-identity-resolver.js";

const SUPPORTED_ALGORITHMS = new Set(["RS256", "ES256"]);
const DEFAULT_CLOCK_SKEW_SECONDS = 60;
const DEFAULT_METADATA_CACHE_TTL_MS = 300_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
const MAX_SESSION_ID_LENGTH = 64;

export interface OidcVerifiedIdentityResolverOptions {
  /** Expected OIDC issuer, for example https://idp.example.com. */
  issuer: string;
  /** Expected token audience (this service client id). */
  audience: string;
  /** Injectable fetch for tests and controlled deployments. */
  fetchImpl?: typeof fetch;
  /** Injectable clock for deterministic tests. */
  clock?: () => Date;
  /** Allowed clock skew when comparing time-based claims. Defaults to 60s. */
  clockSkewSeconds?: number;
  /** Discovery/JWKS cache lifetime. Defaults to 5 minutes. */
  metadataCacheTtlMs?: number;
  /** Per-request provider HTTP timeout. Defaults to 10 seconds. */
  requestTimeoutMs?: number;
}

interface JwtHeader {
  alg?: unknown;
  kid?: unknown;
}

interface JwtClaims {
  iss?: unknown;
  sub?: unknown;
  aud?: unknown;
  exp?: unknown;
  iat?: unknown;
  nbf?: unknown;
  sid?: unknown;
  jti?: unknown;
}

interface ProviderMetadata {
  issuer: string;
  jwksUri: string;
}

interface JsonWebKeyRecord {
  kty?: unknown;
  kid?: unknown;
  alg?: unknown;
  use?: unknown;
  n?: unknown;
  e?: unknown;
  crv?: unknown;
  x?: unknown;
  y?: unknown;
}

function failure(
  failureCode: IdentityVerificationFailure["failureCode"],
  retryable: boolean,
): IdentityVerificationFailure {
  return { authenticationState: "UNAUTHENTICATED", failureCode, retryable };
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function decodeBase64UrlJson(segment: string): unknown | undefined {
  try {
    return JSON.parse(
      Buffer.from(segment, "base64url").toString("utf8"),
    ) as unknown;
  } catch {
    return undefined;
  }
}

function decodeBase64UrlBuffer(segment: string): Buffer | undefined {
  try {
    const buffer = Buffer.from(segment, "base64url");
    if (buffer.toString("base64url") !== segment) {
      return undefined;
    }
    return buffer;
  } catch {
    return undefined;
  }
}

function boundedText(value: string, maxLength: number): string {
  return value.length <= maxLength ? value : value.slice(0, maxLength);
}

/**
 * Converts an IEEE-P1363 raw ECDSA signature (r followed by s) into ASN.1 DER
 * as required by node:crypto verify for EC keys.
 */
function derSignatureFromRaw(raw: Buffer): Buffer | undefined {
  if (raw.length === 0 || raw.length % 2 !== 0) {
    return undefined;
  }
  const half = raw.length / 2;

  const wrapInteger = (bytes: Buffer): Buffer => {
    let value = bytes;
    if ((value[0] ?? 0) & 0x80) {
      value = Buffer.concat([Buffer.from([0x00]), value]);
    }
    let start = 0;
    while (
      start < value.length - 1 &&
      value[start] === 0x00 &&
      !((value[start + 1] ?? 0) & 0x80)
    ) {
      start += 1;
    }
    const trimmed = value.subarray(start);
    return Buffer.concat([Buffer.from([0x02, trimmed.length]), trimmed]);
  };

  const r = wrapInteger(raw.subarray(0, half));
  const s = wrapInteger(raw.subarray(half));
  return Buffer.concat([Buffer.from([0x30, r.length + s.length]), r, s]);
}

function extractBearerToken(request: unknown): string | undefined {
  const headers = (request as { headers?: unknown } | null | undefined)
    ?.headers;
  if (!headers || typeof headers !== "object") {
    return undefined;
  }
  const authorization = (headers as Record<string, unknown>)["authorization"];
  const values = Array.isArray(authorization) ? authorization : [authorization];
  for (const value of values) {
    if (typeof value !== "string") {
      continue;
    }
    const match = /^Bearer\s+(.+)$/i.exec(value.trim());
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return undefined;
}

async function fetchJson(
  url: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<unknown> {
  const response = await fetchImpl(url, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(
      "provider responded with status " + String(response.status),
    );
  }
  return (await response.json()) as unknown;
}

/**
 * Production identity verification adapter for OIDC-issued bearer JWTs.
 *
 * Security properties:
 * - Only asymmetric algorithms RS256/ES256 are accepted; none and HMAC
 *   algorithms are rejected to prevent algorithm-confusion attacks.
 * - The issuer discovery document and JWKS are fetched over HTTPS from the
 *   configured issuer only, cached with a TTL, and validated before use.
 * - Signature, issuer, audience, expiry and not-before claims are all
 *   verified server-side; client-supplied role, tenant, clinic or
 *   qualification data is never read.
 * - Every rejection path returns a structured failure; this adapter never
 *   throws and never fabricates an authenticated identity.
 */
export class OidcVerifiedIdentityResolver implements VerifiedIdentityResolver {
  private readonly issuer: string;
  private readonly audience: string;
  private readonly fetchImpl: typeof fetch;
  private readonly clock: () => Date;
  private readonly clockSkewMs: number;
  private readonly metadataCacheTtlMs: number;
  private readonly requestTimeoutMs: number;
  private metadataCache:
    { metadata: ProviderMetadata; fetchedAt: number } | undefined;
  private metadataFetch: Promise<ProviderMetadata> | undefined;
  private jwksCache:
    { keys: readonly JsonWebKeyRecord[]; fetchedAt: number } | undefined;
  private jwksFetch: Promise<readonly JsonWebKeyRecord[]> | undefined;

  constructor(options: OidcVerifiedIdentityResolverOptions) {
    if (!isHttpsUrl(options.issuer)) {
      throw new Error("OIDC issuer must be an HTTPS URL.");
    }
    if (options.audience.trim().length === 0) {
      throw new Error("OIDC audience must not be empty.");
    }
    this.issuer = options.issuer;
    this.audience = options.audience;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.clock = options.clock ?? (() => new Date());
    this.clockSkewMs =
      (options.clockSkewSeconds ?? DEFAULT_CLOCK_SKEW_SECONDS) * 1000;
    this.metadataCacheTtlMs =
      options.metadataCacheTtlMs ?? DEFAULT_METADATA_CACHE_TTL_MS;
    this.requestTimeoutMs =
      options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  async resolveVerifiedIdentity(
    request: unknown,
  ): Promise<IdentityVerificationResult> {
    const token = extractBearerToken(request);
    if (!token) {
      return failure("ASSERTION_MISSING", false);
    }

    const segments = token.split(".");
    if (segments.length !== 3) {
      return failure("ASSERTION_MALFORMED", false);
    }
    const [headerSegment, payloadSegment, signatureSegment] = segments;
    const header = decodeBase64UrlJson(headerSegment!) as JwtHeader | undefined;
    const claims = decodeBase64UrlJson(payloadSegment!) as
      JwtClaims | undefined;
    if (
      !header ||
      !claims ||
      typeof header !== "object" ||
      typeof claims !== "object"
    ) {
      return failure("ASSERTION_MALFORMED", false);
    }

    const algorithm = header.alg;
    if (typeof algorithm !== "string" || !SUPPORTED_ALGORITHMS.has(algorithm)) {
      return failure("ASSERTION_INVALID", false);
    }
    if (typeof header.kid !== "string" || header.kid.trim().length === 0) {
      return failure("ASSERTION_INVALID", false);
    }

    const metadata = await this.loadProviderMetadata();
    if (!metadata) {
      return failure("IDENTITY_PROVIDER_UNAVAILABLE", true);
    }

    const signingKey = await this.loadSigningKey(header.kid, algorithm);
    if (!signingKey) {
      return failure("ASSERTION_INVALID", false);
    }

    const signature = decodeBase64UrlBuffer(signatureSegment!);
    if (!signature) {
      return failure("ASSERTION_MALFORMED", false);
    }
    const signingInput = headerSegment + "." + payloadSegment;
    if (!verifySignature(algorithm, signingKey, signingInput, signature)) {
      return failure("ASSERTION_INVALID", false);
    }

    return this.mapVerifiedClaims(claims, token);
  }

  verifyRequestIdentity(request: unknown): Promise<IdentityVerificationResult> {
    return this.resolveVerifiedIdentity(request);
  }

  private mapVerifiedClaims(
    claims: JwtClaims,
    token: string,
  ): IdentityVerificationResult {
    const now = this.clock();

    if (claims.iss !== this.issuer) {
      return failure("ASSERTION_INVALID", false);
    }
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(this.audience)) {
      return failure("ASSERTION_INVALID", false);
    }
    if (typeof claims.sub !== "string" || claims.sub.trim().length === 0) {
      return failure("ASSERTION_INVALID", false);
    }
    if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp)) {
      return failure("ASSERTION_INVALID", false);
    }
    if (now.getTime() >= (claims.exp + this.clockSkewMs / 1000) * 1000) {
      return failure("ASSERTION_EXPIRED", false);
    }
    for (const claim of [claims.nbf, claims.iat]) {
      if (
        claim !== undefined &&
        (typeof claim !== "number" ||
          !Number.isFinite(claim) ||
          claim > (now.getTime() + this.clockSkewMs) / 1000)
      ) {
        return failure("ASSERTION_INVALID", false);
      }
    }

    const expiresAt = new Date(claims.exp * 1000);
    const authenticatedAt =
      typeof claims.iat === "number"
        ? new Date(Math.min(claims.iat * 1000, now.getTime()))
        : now;
    const oidcSessionClaim =
      typeof claims.sid === "string" && claims.sid.trim().length > 0
        ? claims.sid.trim()
        : typeof claims.jti === "string" && claims.jti.trim().length > 0
          ? claims.jti.trim()
          : undefined;
    const sessionId = oidcSessionClaim
      ? boundedText(oidcSessionClaim, MAX_SESSION_ID_LENGTH)
      : createHash("sha256").update(token).digest("hex");

    const identity: VerifiedIdentity = {
      authenticationState: "AUTHENTICATED",
      issuer: this.issuer,
      subject: claims.sub,
      sessionId,
      authenticatedAt,
      expiresAt,
      authenticationMethods: ["oidc"],
      authenticationStrength: "oidc_jwt_bearer",
    };
    return identity;
  }

  private async loadProviderMetadata(): Promise<ProviderMetadata | undefined> {
    const now = Date.now();
    if (
      this.metadataCache &&
      now - this.metadataCache.fetchedAt < this.metadataCacheTtlMs
    ) {
      return this.metadataCache.metadata;
    }
    if (!this.metadataFetch) {
      this.metadataFetch = this.fetchProviderMetadata().finally(() => {
        this.metadataFetch = undefined;
      });
    }
    try {
      const metadata = await this.metadataFetch;
      this.metadataCache = { metadata, fetchedAt: now };
      return metadata;
    } catch {
      return undefined;
    }
  }

  private async fetchProviderMetadata(): Promise<ProviderMetadata> {
    const discoveryUrl = this.issuer + "/.well-known/openid-configuration";
    const document = await fetchJson(
      discoveryUrl,
      this.requestTimeoutMs,
      this.fetchImpl,
    );
    if (!document || typeof document !== "object") {
      throw new Error("discovery document is not an object");
    }
    const record = document as Record<string, unknown>;
    if (record.issuer !== this.issuer) {
      throw new Error("discovery issuer mismatch");
    }
    if (typeof record.jwks_uri !== "string" || !isHttpsUrl(record.jwks_uri)) {
      throw new Error("discovery jwks_uri missing or not HTTPS");
    }
    return { issuer: this.issuer, jwksUri: record.jwks_uri };
  }

  private async loadSigningKey(
    kid: string,
    algorithm: string,
  ): Promise<KeyObject | undefined> {
    let keys = await this.loadJwks(false);
    let jwk = selectSigningKey(keys, kid, algorithm);
    if (!jwk) {
      // Force one refresh to handle key rotation before giving up.
      keys = await this.loadJwks(true);
      jwk = selectSigningKey(keys, kid, algorithm);
    }
    if (!jwk) {
      return undefined;
    }
    try {
      return createPublicKey({ key: jwk as never, format: "jwk" });
    } catch {
      return undefined;
    }
  }

  private async loadJwks(
    forceRefresh: boolean,
  ): Promise<readonly JsonWebKeyRecord[]> {
    const now = Date.now();
    if (
      !forceRefresh &&
      this.jwksCache &&
      now - this.jwksCache.fetchedAt < this.metadataCacheTtlMs
    ) {
      return this.jwksCache.keys;
    }
    if (!this.jwksFetch) {
      this.jwksFetch = this.fetchJwks().finally(() => {
        this.jwksFetch = undefined;
      });
    }
    try {
      const keys = await this.jwksFetch;
      this.jwksCache = { keys, fetchedAt: now };
      return keys;
    } catch {
      return [];
    }
  }

  private async fetchJwks(): Promise<readonly JsonWebKeyRecord[]> {
    const metadata = await this.loadProviderMetadata();
    if (!metadata) {
      throw new Error("provider metadata unavailable");
    }
    const document = await fetchJson(
      metadata.jwksUri,
      this.requestTimeoutMs,
      this.fetchImpl,
    );
    if (!document || typeof document !== "object") {
      throw new Error("jwks document is not an object");
    }
    const keys = (document as Record<string, unknown>)["keys"];
    if (!Array.isArray(keys)) {
      throw new Error("jwks keys missing");
    }
    return keys.filter(
      (key): key is JsonWebKeyRecord => Boolean(key) && typeof key === "object",
    );
  }
}

function selectSigningKey(
  keys: readonly JsonWebKeyRecord[],
  kid: string,
  algorithm: string,
): JsonWebKeyRecord | undefined {
  return keys.find((key) => {
    if (key.kid !== kid || (key.use !== undefined && key.use !== "sig")) {
      return false;
    }
    if (algorithm === "RS256") {
      return key.kty === "RSA";
    }
    return key.kty === "EC" && key.crv === "P-256";
  });
}

function verifySignature(
  algorithm: string,
  key: KeyObject,
  signingInput: string,
  signature: Buffer,
): boolean {
  try {
    if (algorithm === "RS256") {
      const verifier = createVerify("RSA-SHA256");
      verifier.update(signingInput);
      verifier.end();
      return verifier.verify(key, signature);
    }
    const der = derSignatureFromRaw(signature);
    if (!der) {
      return false;
    }
    const verifier = createVerify("sha256");
    verifier.update(signingInput);
    verifier.end();
    return verifier.verify(key, der);
  } catch {
    return false;
  }
}
