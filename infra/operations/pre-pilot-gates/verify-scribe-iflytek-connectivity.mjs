#!/usr/bin/env node
/** ACI-0297: run the production adapter's synthetic tests or an explicit live probe. */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const live = process.argv.includes("--live");
if (live) {
  if (
    !process.env.IFLYTEK_APPID?.trim() ||
    !process.env.IFLYTEK_APIKEY?.trim() ||
    !process.env.IFLYTEK_TEST_AUDIO_PATH?.trim() ||
    process.env.IFLYTEK_SYNTHETIC_AUDIO_CONFIRMED !== "true"
  ) {
    console.error(
      "LIVE_NOT_RUN: provide IFLYTEK_APPID, IFLYTEK_APIKEY, IFLYTEK_TEST_AUDIO_PATH and IFLYTEK_SYNTHETIC_AUDIO_CONFIRMED=true.",
    );
    process.exitCode = 2;
  } else {
    const runner = fileURLToPath(
      new URL("./verify-scribe-iflytek-connectivity-live.ts", import.meta.url),
    );
    const result = spawnSync(
      "corepack",
      [
        "pnpm",
        "--filter",
        "@ai-clinic/integration",
        "exec",
        "tsx",
        process.platform === "win32" ? `"${runner}"` : runner,
      ],
      { cwd: root, stdio: "inherit", shell: process.platform === "win32" },
    );
    process.exitCode = result.status ?? 1;
  }
} else {
  const result = spawnSync(
    "corepack",
    [
      "pnpm",
      "--filter",
      "@ai-clinic/integration",
      "test",
      "src/adapters/asr/iflytek-lfasr-batch-transcription-provider.test.ts",
    ],
    { cwd: root, stdio: "inherit", shell: process.platform === "win32" },
  );
  process.exitCode = result.status ?? 1;
  if (process.exitCode === 0) {
    console.log("PASS_SYNTHETIC; REAL_RUNTIME_SKIPPED / PENDING_ON_SITE");
  }
}
