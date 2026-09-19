import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const CONTAINER = `aci0242-pg-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
const PORT = String(20000 + Math.floor(Math.random() * 20000));
const PASSWORD = randomBytes(24).toString("base64url");
const DATABASE_URL = `postgres://postgres:${encodeURIComponent(PASSWORD)}@127.0.0.1:${PORT}/clinic_aci0242`;

function redact(value) {
  return String(value).replace(
    /POSTGRES_PASSWORD=\S+/g,
    "POSTGRES_PASSWORD=REDACTED",
  );
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    env: { ...process.env, ...options.env },
    encoding: "utf8",
    windowsHide: true,
    timeout: options.timeoutMs ?? 180_000,
    shell: process.platform === "win32" && command === "corepack",
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.filter((arg) => !String(arg).includes("PASSWORD")).join(" ")} failed: ${redact(result.stderr || result.stdout || result.error?.message)}`,
    );
  }
  return result;
}

function docker(args, options = {}) {
  return run("docker", args, options);
}

function containerExists() {
  const inspect = spawnSync("docker", ["inspect", CONTAINER], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 15_000,
  });
  return inspect.status === 0;
}

function destroyLabContainer() {
  const removed = spawnSync("docker", ["rm", "-f", CONTAINER], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 30_000,
  });
  if (removed.error) {
    throw new Error(`ACI0242_CLEANUP_FAILED: ${redact(removed.error.message)}`);
  }
  if (removed.status !== 0 && containerExists()) {
    throw new Error(
      `ACI0242_CLEANUP_FAILED: docker rm -f exit ${removed.status}: ${redact(removed.stderr || removed.stdout || "unknown")}`,
    );
  }
  if (containerExists()) {
    throw new Error(
      "ACI0242_CLEANUP_FAILED: docker inspect still finds the lab container",
    );
  }
}

function fail(error, errorCode) {
  console.error(
    JSON.stringify({
      workItemId: "ACI-0242",
      status: "FAILED",
      errorCode,
      safeDefault: "STOP_NO_WRITE",
      message: redact(error),
      cleanupVerified:
        errorCode !== "ACI0242_CLEANUP_FAILED" ? undefined : false,
    }),
  );
  process.exitCode = 1;
}

let operationError;
let cleanupError;
let containerStarted = false;
try {
  docker(["version", "--format", "{{.Server.Version}}"], { timeoutMs: 15_000 });
  docker([
    "run",
    "-d",
    "--name",
    CONTAINER,
    "-e",
    "POSTGRES_DB=clinic_aci0242",
    "-e",
    "POSTGRES_PASSWORD=" + PASSWORD,
    "-p",
    `127.0.0.1:${PORT}:5432`,
    "postgres:17-alpine",
  ]);
  containerStarted = true;

  let ready = false;
  for (let i = 0; i < 40; i += 1) {
    const ping = spawnSync(
      "docker",
      [
        "exec",
        CONTAINER,
        "pg_isready",
        "-U",
        "postgres",
        "-d",
        "clinic_aci0242",
      ],
      { encoding: "utf8", windowsHide: true, timeout: 10_000 },
    );
    if (ping.status === 0) {
      ready = true;
      break;
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
  if (!ready) throw new Error("aci0242 postgres did not become ready");

  run(
    "node",
    [
      path.join(ROOT, "services/integration/node_modules/tsx/dist/cli.mjs"),
      "src/database/migrate.ts",
    ],
    {
      cwd: path.join(ROOT, "services/integration"),
      env: { DATABASE_URL },
      timeoutMs: 180_000,
    },
  );
  run(
    "node",
    [
      path.join(ROOT, "services/integration/node_modules/vitest/vitest.mjs"),
      "run",
      "--fileParallelism=false",
      "src/testing/aci0242-postgres-licensed.test.ts",
    ],
    {
      cwd: path.join(ROOT, "services/integration"),
      env: { TEST_DATABASE_URL: DATABASE_URL },
      timeoutMs: 240_000,
    },
  );
} catch (error) {
  operationError = error;
} finally {
  if (containerStarted) {
    try {
      destroyLabContainer();
    } catch (error) {
      cleanupError = error;
    }
  }
}

if (cleanupError) {
  fail(cleanupError, "ACI0242_CLEANUP_FAILED");
} else if (operationError) {
  const dockerDown =
    String(operationError).includes("docker") ||
    String(operationError).includes("npipe");
  fail(
    operationError,
    dockerDown
      ? "DOCKER_ENGINE_UNAVAILABLE"
      : "ACI0242_POSTGRES_VERIFICATION_FAILED",
  );
} else {
  console.log(
    JSON.stringify({
      workItemId: "ACI-0242",
      status: "PASS",
      evidenceLevel: "ISOLATED_POSTGRES",
      licensedPublishList: "BLOCKED",
      westernIngestOriginalKeyReplay: "BLOCKED",
      container: CONTAINER,
      cleanupVerified: true,
      productionReady: false,
    }),
  );
}
