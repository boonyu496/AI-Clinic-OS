/**
 * Shared helpers for the ACI-0154 synthetic browser-login lab.
 * Secrets are read from untracked `.env.integration-lab` and never printed.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "../../..");
export const LAB_ENV_PATH = path.join(ROOT, ".env.integration-lab");
export const LAB_ENV_EXAMPLE = path.join(
  ROOT,
  "infra/docker/integration-lab.env.example",
);
export const COMPOSE_FILE = path.join(
  ROOT,
  "infra/docker/compose.integration-lab.yml",
);
export const CERT_FILE = path.join(
  ROOT,
  "infra/docker/.integration-lab-certs/lab.crt",
);

export function parseEnvFile(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    out[line.slice(0, idx)] = line.slice(idx + 1);
  }
  return out;
}

export function loadLabEnv() {
  if (!existsSync(LAB_ENV_PATH)) {
    throw new Error(
      "ACI-0154 live lab requires untracked .env.integration-lab. Copy infra/docker/integration-lab.env.example first.",
    );
  }
  return parseEnvFile(readFileSync(LAB_ENV_PATH, "utf8"));
}

export function sqlLiteral(value) {
  return `'${String(value).replace(/'/gu, "''")}'`;
}

export function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function run(command, args, options = {}) {
  execFileSync(command, args, {
    cwd: ROOT,
    stdio: options.stdio ?? "inherit",
    env: { ...process.env, ...(options.env ?? {}) },
    shell: process.platform === "win32",
    encoding: "utf8",
  });
}

export function dockerCompose(args, options = {}) {
  run(
    "docker",
    ["compose", "--env-file", LAB_ENV_PATH, "-f", COMPOSE_FILE, ...args],
    options,
  );
}

export function fetchLabHttps(urlString, ca, init = {}) {
  const url = new URL(urlString);
  const method = init.method ?? "GET";
  const headers = init.headers ?? {};
  const body = init.body;
  return new Promise((resolve, reject) => {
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
        const chunks = [];
        res.on("data", (chunk) => {
          chunks.push(chunk);
        });
        res.on("end", () => {
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(res.headers)) {
            if (typeof value === "string") responseHeaders.set(key, value);
            else if (Array.isArray(value))
              responseHeaders.set(key, value.join(", "));
          }
          resolve(
            new Response(Buffer.concat(chunks), {
              status: res.statusCode ?? 0,
              headers: responseHeaders,
            }),
          );
        });
      },
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

export async function waitForHttpsOk(urlString, ca, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetchLabHttps(urlString, ca);
      if (response.ok) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await sleep(1_000);
  }
  throw new Error(
    `Timed out waiting for ${urlString}: ${lastError instanceof Error ? lastError.message : lastError}`,
  );
}

export async function waitForHttpOk(urlString, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(urlString, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.ok || response.status === 503) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await sleep(500);
  }
  throw new Error(
    `Timed out waiting for ${urlString}: ${lastError instanceof Error ? lastError.message : lastError}`,
  );
}
