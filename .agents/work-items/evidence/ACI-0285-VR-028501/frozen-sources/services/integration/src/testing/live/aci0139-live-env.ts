import { existsSync, readFileSync } from "node:fs";
import https from "node:https";
import { resolve } from "node:path";

function loadUntrackedLabEnv(): void {
  const file = resolve(process.cwd(), "../../.env.integration-lab");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    const key = line.slice(0, idx);
    const value = line.slice(idx + 1);
    process.env[key] = value;
  }
}

loadUntrackedLabEnv();

export function liveIntegrationEnabled(): boolean {
  return process.env.ACI0139_LIVE_INTEGRATION === "true";
}

export function requireLiveLabEnv() {
  const databaseUrl = process.env.DATABASE_URL;
  const medplumBaseUrl = process.env.MEDPLUM_BASE_URL;
  const medplumClientId = process.env.MEDPLUM_CLIENT_ID;
  const medplumClientSecret = process.env.MEDPLUM_CLIENT_SECRET;
  const practitionerRoleId = process.env.MEDPLUM_LAB_PRACTITIONER_ROLE_ID;
  const tenantId = process.env.ACI0139_TENANT_ID ?? "tenant-lab";
  const clinicId = process.env.ACI0139_CLINIC_ID ?? "clinic-lab";

  if (
    !databaseUrl ||
    !medplumBaseUrl ||
    !medplumClientId ||
    !medplumClientSecret ||
    !practitionerRoleId
  ) {
    throw new Error(
      "ACI-0139 live tests require DATABASE_URL, MEDPLUM_BASE_URL, MEDPLUM_CLIENT_ID, MEDPLUM_CLIENT_SECRET and MEDPLUM_LAB_PRACTITIONER_ROLE_ID from the untracked .env.integration-lab.",
    );
  }

  return {
    databaseUrl,
    medplumBaseUrl,
    medplumClientId,
    medplumClientSecret,
    practitionerRoleId,
    tenantId,
    clinicId,
  };
}

export function liveOidcEnabled(): boolean {
  return process.env.ACI0144_LIVE_OIDC === "true";
}

export function requireLiveOidcEnv() {
  const issuer = process.env.OIDC_ISSUER;
  const audience = process.env.OIDC_AUDIENCE;
  const caFile = process.env.OIDC_LAB_CA_FILE;
  const username =
    process.env.OIDC_LAB_USERNAME ?? "synthetic-doctor@ai-clinic.local";
  const password = process.env.OIDC_LAB_PASSWORD ?? "password";
  const subject = process.env.OIDC_LAB_SUBJECT ?? "synthetic-doctor-001";
  if (!issuer || !audience || !caFile) {
    throw new Error(
      "ACI-0144 live OIDC tests require OIDC_ISSUER, OIDC_AUDIENCE and OIDC_LAB_CA_FILE from the untracked .env.integration-lab.",
    );
  }
  const caPath = resolve(process.cwd(), "../../", caFile);
  if (!existsSync(caPath)) {
    throw new Error(
      "ACI-0144 live OIDC tests require the untracked loopback lab CA at infra/docker/.integration-lab-certs/lab.crt.",
    );
  }
  return { issuer, audience, caPath, username, password, subject };
}

export function createLabFetch(caPath: string): typeof fetch {
  const ca = readFileSync(caPath);
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : String(input),
    );
    const method = init?.method ?? "GET";
    const headers: Record<string, string> = {};
    const headerInit = init?.headers;
    if (headerInit instanceof Headers) {
      headerInit.forEach((value, key) => {
        headers[key] = value;
      });
    } else if (Array.isArray(headerInit)) {
      for (const entry of headerInit) {
        const name = entry[0];
        const headerValue = entry[1];
        if (typeof name === "string" && typeof headerValue === "string") {
          headers[name] = headerValue;
        }
      }
    } else if (headerInit) {
      for (const [key, value] of Object.entries(headerInit)) {
        if (typeof value === "string") headers[key] = value;
      }
    }
    let body: string | undefined;
    if (init?.body != null) {
      if (typeof init.body === "string") {
        body = init.body;
      } else if (init.body instanceof URLSearchParams) {
        body = init.body.toString();
      } else {
        body = String(init.body);
      }
    }
    return await new Promise<Response>((resolvePromise, reject) => {
      const req = https.request(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || 443,
          path: `${url.pathname}${url.search}`,
          method,
          headers,
          ca,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => {
            chunks.push(chunk);
          });
          res.on("end", () => {
            const responseHeaders = new Headers();
            for (const [key, value] of Object.entries(res.headers)) {
              if (typeof value === "string") {
                responseHeaders.set(key, value);
              } else if (Array.isArray(value)) {
                responseHeaders.set(key, value.join(", "));
              }
            }
            resolvePromise(
              new Response(Buffer.concat(chunks), {
                status: res.statusCode ?? 0,
                headers: responseHeaders,
              }),
            );
          });
        },
      );
      req.on("error", reject);
      if (init?.signal) {
        if (init.signal.aborted) {
          req.destroy();
          reject(init.signal.reason ?? new Error("aborted"));
          return;
        }
        init.signal.addEventListener("abort", () => {
          req.destroy();
        });
      }
      if (body) req.write(body);
      req.end();
    });
  }) as typeof fetch;
}
