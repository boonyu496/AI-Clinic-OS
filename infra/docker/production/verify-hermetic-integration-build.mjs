import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "../../..");

export function runHermeticBuildVerification() {
  const distDir = path.join(REPO_ROOT, "services/integration/dist");
  if (!existsSync(distDir)) {
    mkdirSync(distDir, { recursive: true });
  }

  const sentinelName = "__sentinel_untracked_pollution__.js";
  const sentinelPath = path.join(distDir, sentinelName);
  writeFileSync(
    sentinelPath,
    '// Sentinel file to test build hermeticity\nconsole.log("CONTAMINATION_SENTINEL_FAILURE");\n',
    "utf8",
  );

  const testTag = "clinic-os/production-integration:hermetic-test";

  try {
    // 1. Build test image
    console.log("Building hermetic-test image...");
    execFileSync(
      "docker",
      [
        "build",
        "--file",
        "infra/docker/production/Dockerfile.integration",
        "--tag",
        testTag,
        ".",
      ],
      {
        cwd: REPO_ROOT,
        stdio: "inherit",
      },
    );

    // 2. Assert sentinel is NOT inside /app
    const sentinelCheck = spawnSync(
      "docker",
      ["run", "--rm", testTag, "sh", "-c", `test -f /app/dist/${sentinelName}`],
      { cwd: REPO_ROOT },
    );

    if (sentinelCheck.status === 0) {
      throw new Error(
        `HERMETICITY_FAILURE: Untracked sentinel file ${sentinelName} was leaked into /app in the production container!`,
      );
    }

    // 3. Assert old contaminated diagnosis-code-candidates.js is NOT inside /app
    const oldLeakCheck = spawnSync(
      "docker",
      [
        "run",
        "--rm",
        testTag,
        "sh",
        "-c",
        "test -f /app/dist/domain/diagnosis-code-candidates.js",
      ],
      { cwd: REPO_ROOT },
    );

    if (oldLeakCheck.status === 0) {
      throw new Error(
        "HERMETICITY_FAILURE: Old contaminated diagnosis-code-candidates.js was found inside /app!",
      );
    }

    console.log("HERMETIC_INTEGRATION_BUILD=PASS");
    return { ok: true };
  } finally {
    // Cleanup host sentinel
    try {
      rmSync(sentinelPath, { force: true });
    } catch {
      // ignore
    }
    // Cleanup test docker image
    try {
      spawnSync("docker", ["rmi", testTag], { cwd: REPO_ROOT });
    } catch {
      // ignore
    }
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  try {
    runHermeticBuildVerification();
    process.exit(0);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
