const TRANSACTION_STORAGE_KEY = "ai-clinic.staff-oidc.transaction.v1";
const TRANSACTION_TTL_MS = 10 * 60 * 1000;

export interface StaffOidcConfig {
  issuer: string;
  clientId: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  redirectUri: string;
  scope: string;
  endSessionEndpoint?: string;
}

interface OidcTransaction {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  createdAt: number;
}

interface AuthorizationRequestDependencies {
  crypto?: Crypto;
  storage?: Storage;
  now?: () => number;
}

interface CallbackDependencies extends AuthorizationRequestDependencies {
  fetchImpl?: typeof fetch;
}

export interface StaffAccessToken {
  accessToken: string;
  expiresAt: number;
}

export class OidcFlowError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "OidcFlowError";
  }
}

function validBrowserEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        (url.hostname === "127.0.0.1" || url.hostname === "localhost"))
    );
  } catch {
    return false;
  }
}

export function readStaffOidcConfig(): StaffOidcConfig | undefined {
  const isPreviewHost =
    typeof window !== "undefined" &&
    (window.location.origin === "https://clinic-preview.boonai.cn" ||
      window.location.hostname === "clinic-preview.boonai.cn");
  const isProdHost =
    typeof window !== "undefined" &&
    (window.location.origin === "https://clinic.boonai.cn" ||
      window.location.hostname === "clinic.boonai.cn");

  const issuer =
    import.meta.env.VITE_STAFF_OIDC_ISSUER?.trim() ||
    (isProdHost
      ? "https://clinic.boonai.cn/dex"
      : isPreviewHost
        ? "https://clinic-preview.boonai.cn/dex"
        : "");
  const clientId =
    import.meta.env.VITE_STAFF_OIDC_CLIENT_ID?.trim() ||
    (isProdHost
      ? "ai-clinic-doctor-web"
      : isPreviewHost
        ? "ai-clinic-integration"
        : "");
  const authorizationEndpoint =
    import.meta.env.VITE_STAFF_OIDC_AUTHORIZATION_ENDPOINT?.trim() ||
    (isProdHost
      ? "https://clinic.boonai.cn/dex/auth"
      : isPreviewHost
        ? "https://clinic-preview.boonai.cn/dex/auth"
        : "");
  const tokenEndpoint =
    import.meta.env.VITE_STAFF_OIDC_TOKEN_ENDPOINT?.trim() ||
    (isProdHost
      ? "https://clinic.boonai.cn/dex/token"
      : isPreviewHost
        ? "https://clinic-preview.boonai.cn/dex/token"
        : "");
  const configuredRedirectUri =
    import.meta.env.VITE_STAFF_OIDC_REDIRECT_URI?.trim() ||
    (isProdHost
      ? "https://clinic.boonai.cn/auth/callback"
      : isPreviewHost
        ? "https://clinic-preview.boonai.cn/auth/callback"
        : "");
  const redirectUri =
    configuredRedirectUri ||
    (typeof window === "undefined"
      ? ""
      : new URL("/auth/callback", window.location.origin).toString());
  const scope =
    import.meta.env.VITE_STAFF_OIDC_SCOPE?.trim() || "openid profile email";
  const endSessionEndpoint =
    import.meta.env.VITE_STAFF_OIDC_END_SESSION_ENDPOINT?.trim() || undefined;

  if (
    !issuer ||
    !clientId ||
    !authorizationEndpoint ||
    !tokenEndpoint ||
    !validBrowserEndpoint(issuer) ||
    !validBrowserEndpoint(authorizationEndpoint) ||
    !validBrowserEndpoint(tokenEndpoint) ||
    !validBrowserEndpoint(redirectUri) ||
    (endSessionEndpoint && !validBrowserEndpoint(endSessionEndpoint))
  ) {
    return undefined;
  }

  return {
    issuer: issuer.replace(/\/$/u, ""),
    clientId,
    authorizationEndpoint,
    tokenEndpoint,
    redirectUri,
    scope,
    ...(endSessionEndpoint ? { endSessionEndpoint } : {}),
  };
}

function randomBase64Url(cryptoImpl: Crypto, byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  cryptoImpl.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/gu, "");
}

async function sha256Base64Url(
  cryptoImpl: Crypto,
  value: string,
): Promise<string> {
  const digest = await cryptoImpl.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  let binary = "";
  for (const byte of new Uint8Array(digest)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/gu, "");
}

export async function createAuthorizationUrl(
  config: StaffOidcConfig,
  dependencies: AuthorizationRequestDependencies = {},
): Promise<string> {
  const cryptoImpl = dependencies.crypto ?? window.crypto;
  const storage = dependencies.storage ?? window.sessionStorage;
  const state = randomBase64Url(cryptoImpl, 24);
  const codeVerifier = randomBase64Url(cryptoImpl, 48);
  const codeChallenge = await sha256Base64Url(cryptoImpl, codeVerifier);
  const transaction: OidcTransaction = {
    state,
    codeVerifier,
    redirectUri: config.redirectUri,
    createdAt: (dependencies.now ?? Date.now)(),
  };
  storage.setItem(TRANSACTION_STORAGE_KEY, JSON.stringify(transaction));

  const url = new URL(config.authorizationEndpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: config.scope,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

function takeTransaction(storage: Storage): OidcTransaction {
  const raw = storage.getItem(TRANSACTION_STORAGE_KEY);
  storage.removeItem(TRANSACTION_STORAGE_KEY);
  if (!raw) {
    throw new OidcFlowError(
      "OIDC_TRANSACTION_MISSING",
      "登录事务已过期，请重新开始登录。",
    );
  }
  try {
    const parsed = JSON.parse(raw) as Partial<OidcTransaction>;
    if (
      typeof parsed.state !== "string" ||
      typeof parsed.codeVerifier !== "string" ||
      typeof parsed.redirectUri !== "string" ||
      typeof parsed.createdAt !== "number"
    ) {
      throw new Error("invalid transaction");
    }
    return parsed as OidcTransaction;
  } catch {
    throw new OidcFlowError(
      "OIDC_TRANSACTION_INVALID",
      "登录事务无效，请重新开始登录。",
    );
  }
}

export async function completeAuthorizationCallback(
  callbackUrl: string,
  config: StaffOidcConfig,
  dependencies: CallbackDependencies = {},
): Promise<StaffAccessToken> {
  const url = new URL(callbackUrl);
  const storage = dependencies.storage ?? window.sessionStorage;
  const providerError = url.searchParams.get("error");
  if (providerError) {
    storage.removeItem(TRANSACTION_STORAGE_KEY);
    throw new OidcFlowError(
      `OIDC_PROVIDER_${providerError.toUpperCase()}`,
      "身份提供方未完成登录，请重试或联系管理员。",
    );
  }
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) {
    storage.removeItem(TRANSACTION_STORAGE_KEY);
    throw new OidcFlowError(
      "OIDC_CALLBACK_INVALID",
      "登录回调缺少必要参数，请重新开始登录。",
    );
  }

  const transaction = takeTransaction(storage);
  const now = (dependencies.now ?? Date.now)();
  if (
    transaction.state !== state ||
    transaction.redirectUri !== config.redirectUri ||
    now - transaction.createdAt < 0 ||
    now - transaction.createdAt > TRANSACTION_TTL_MS
  ) {
    throw new OidcFlowError(
      "OIDC_STATE_INVALID",
      "登录安全校验失败，请重新开始登录。",
    );
  }

  let response: Response;
  try {
    response = await (dependencies.fetchImpl ?? fetch)(config.tokenEndpoint, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: config.clientId,
        redirect_uri: config.redirectUri,
        code,
        code_verifier: transaction.codeVerifier,
      }),
    });
  } catch {
    throw new OidcFlowError(
      "OIDC_TOKEN_ENDPOINT_UNAVAILABLE",
      "身份服务暂不可用，访问令牌未建立。",
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = undefined;
  }
  const token = payload as
    | { access_token?: unknown; token_type?: unknown; expires_in?: unknown }
    | undefined;
  if (
    !response.ok ||
    typeof token?.access_token !== "string" ||
    token.access_token.length < 8 ||
    token.access_token.length > 16_384 ||
    typeof token.token_type !== "string" ||
    token.token_type.toLowerCase() !== "bearer" ||
    typeof token.expires_in !== "number" ||
    !Number.isFinite(token.expires_in) ||
    token.expires_in <= 0 ||
    token.expires_in > 86_400
  ) {
    throw new OidcFlowError(
      "OIDC_TOKEN_RESPONSE_INVALID",
      "身份服务返回无效，访问令牌未建立。",
    );
  }

  return {
    accessToken: token.access_token,
    expiresAt: now + token.expires_in * 1000,
  };
}

export function clearOidcTransaction(storage: Storage = window.sessionStorage) {
  storage.removeItem(TRANSACTION_STORAGE_KEY);
}
