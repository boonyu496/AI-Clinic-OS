import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  git,
  gitHashes,
  cleanSource,
  sha256,
  requireGate,
} from "./release-gate.mjs";

export const groups = [
  "local",
  "scribe",
  "postgres",
  "oidc-fhir-erp",
  "browser-p0",
  "physical-audio",
  "operations-recovery",
];
const base = "727512eea09cd1c00e9a241caa7cdf6ee43d3e0e";
const planPath = "testing/overall/plan.json";
export const controlled = (p) =>
  /^(apps|services|packages|infra|testing|scripts|tools|\.github)\//.test(p) ||
  /^\.agents\/(scripts|schemas)\//.test(p) ||
  /^[^/]+\.(json|ya?ml|[cm]?[jt]sx?|toml)$/.test(p) ||
  /^\.(npmrc|nvmrc|gitattributes|gitignore|dockerignore|editorconfig|prettierignore)$/.test(
    p,
  ) ||
  /^\.env[^/]*$/.test(p);
const paths = (root, source) =>
  git(root, "ls-tree", "-r", "--name-only", source)
    .toString()
    .trim()
    .split("\n")
    .filter(controlled);

export function compareFiles(prior, current, overrides) {
  for (const [p, h] of Object.entries(prior))
    requireGate(current[p] === (overrides[p] ?? h), "TEST_SOURCE_BYTES:" + p);
  for (const [p, h] of Object.entries(current))
    if (!(p in prior))
      requireGate(overrides[p] === h, "TEST_SOURCE_UNREGISTERED:" + p);
  for (const [p, h] of Object.entries(overrides))
    requireGate(current[p] === h, "TEST_SOURCE_OVERRIDE_MISSING:" + p);
}

export function validateEvidence(root, source, receipt, plan) {
  requireGate(
    receipt.source === source && /^[a-f0-9]{40}$/.test(source),
    "TEST_RECEIPT_SOURCE",
  );
  requireGate(
    Array.isArray(receipt.groups) && receipt.groups.length === groups.length,
    "TEST_RECEIPT_GROUPS",
  );
  requireGate(
    new Set(receipt.groups.map((g) => g.id)).size === groups.length,
    "TEST_RECEIPT_DUPLICATE_GROUP",
  );
  for (const id of groups) {
    const result = receipt.groups.find((g) => g.id === id);
    requireGate(
      result?.status === "PASS" &&
        Number.isSafeInteger(result.executed) &&
        result.executed > 0 &&
        Number.isSafeInteger(result.skipped) &&
        result.skipped === 0,
      "TEST_GROUP_NOT_VERIFIED:" + id,
    );
    requireGate(
      result.plan_sha256 ===
        sha256(
          Buffer.from(JSON.stringify(plan.groups.find((g) => g.id === id))),
        ),
      "TEST_GROUP_PLAN:" + id,
    );
    requireGate(result.evidence?.length > 0, "TEST_GROUP_EVIDENCE:" + id);
    for (const ref of result.evidence) {
      requireGate(
        typeof ref.path === "string" && /^[a-f0-9]{64}$/.test(ref.sha256),
        "TEST_EVIDENCE_REFERENCE",
      );
      const p = path.resolve(root, ref.path);
      requireGate(
        fs.lstatSync(p).isFile() && sha256(fs.readFileSync(p)) === ref.sha256,
        "TEST_EVIDENCE_BYTES",
      );
    }
  }
  return {
    status: "EVIDENCE_SET_COMPLETE_AWAITING_INDEPENDENT_REVIEW",
    release_authorized: false,
  };
}

export function checkVersion(root, source) {
  const clean = cleanSource(root, source);
  const plan = JSON.parse(git(root, "show", source + ":" + planPath));
  requireGate(
    plan.base_source === base &&
      plan.accepted_business_source ===
        "00f85edeb7eab05c9a556747359633f43d5136a9" &&
      plan.recording_source === "ad377a6c576dd7372c3894008d0fad63ae0c96ce",
    "TEST_SOURCE_LINEAGE",
  );
  git(root, "merge-base", "--is-ancestor", base, source);
  requireGate(
    JSON.stringify(plan.groups.map((g) => g.id)) === JSON.stringify(groups),
    "TEST_PLAN_GROUPS",
  );
  requireGate(
    plan.groups.every(
      (g) => g.commands.length > 0 && g.prerequisites.length > 0,
    ),
    "TEST_PLAN_INCOMPLETE",
  );
  const prior = gitHashes(root, base, paths(root, base));
  const currentPaths = paths(root, source).filter((p) => p !== planPath);
  const current = gitHashes(root, source, currentPaths);
  compareFiles(prior, current, plan.overrides);
  for (const ref of plan.preserved_evidence)
    requireGate(
      sha256(git(root, "show", source + ":" + ref.path)) === ref.sha256,
      "TEST_PRESERVED_EVIDENCE:" + ref.path,
    );
  const productPaths = paths(root, plan.accepted_business_source).filter(
    (p) => /^(apps|services|packages)\//.test(p) || p === "pnpm-lock.yaml",
  );
  const product = gitHashes(root, plan.accepted_business_source, productPaths);
  compareFiles(
    product,
    Object.fromEntries(
      Object.entries(current).filter(
        ([p]) =>
          /^(apps|services|packages)\//.test(p) || p === "pnpm-lock.yaml",
      ),
    ),
    Object.fromEntries(
      Object.entries(plan.overrides).filter(
        ([p]) =>
          /^(apps|services|packages)\//.test(p) || p === "pnpm-lock.yaml",
      ),
    ),
  );
  return {
    source,
    tree: clean.tree_sha,
    manifest_sha256: sha256(git(root, "show", source + ":" + planPath)),
    business_paths: productPaths.length,
    status: "TEST_VERSION_BOUND",
    groups: plan.groups.map((g) => ({ ...g, status: "NOT_RUN" })),
    software_review: "PENDING",
    release_authorized: false,
    plan,
  };
}

export function parseArgs(args) {
  const values = {},
    flags = new Set(["--plan", "--check"]);
  const valued = new Set(["--source", "--receipt", "--run", "--output"]);
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    requireGate(
      flags.has(flag) || valued.has(flag),
      "UNKNOWN_TEST_VERSION_ARGUMENT",
    );
    requireGate(!(flag in values), "DUPLICATE_TEST_VERSION_ARGUMENT");
    if (flags.has(flag)) values[flag] = true;
    else {
      requireGate(
        typeof args[i + 1] === "string" && !args[i + 1].startsWith("--"),
        "TEST_VERSION_ARGUMENT_VALUE_REQUIRED",
      );
      values[flag] = args[++i];
    }
  }
  requireGate(
    /^[a-f0-9]{40}$/.test(values["--source"] || ""),
    "EXACT_TEST_SOURCE_REQUIRED",
  );
  requireGate(
    !(values["--receipt"] && values["--run"]),
    "ONE_TEST_VERSION_ACTION_REQUIRED",
  );
  requireGate(
    Boolean(values["--run"]) === Boolean(values["--output"]),
    "TEST_RUN_OUTPUT_REQUIRED",
  );
  return values;
}

export function testOutputPath(root, output) {
  requireGate(
    typeof output === "string" && path.win32.isAbsolute(output),
    "TEST_OUTPUT_ABSOLUTE_PATH_REQUIRED",
  );
  const out = path.win32.resolve(output),
    relative = path.win32.relative("D:/Temp/ai-clinic-os-tests/overall", out);
  requireGate(
    relative &&
      relative !== ".." &&
      !relative.startsWith("..\\") &&
      !path.win32.isAbsolute(relative),
    "TEST_OUTPUT_MUST_USE_D_RUNTIME",
  );
  const sourceRelative = path.win32.relative(root, out);
  requireGate(
    sourceRelative === ".." ||
      sourceRelative.startsWith("..\\") ||
      path.win32.isAbsolute(sourceRelative),
    "TEST_OUTPUT_MUST_BE_OUTSIDE_SOURCE",
  );
  return out;
}

function noSymlinkAncestors(target) {
  for (let cursor = path.resolve(target); ; cursor = path.dirname(cursor)) {
    if (fs.existsSync(cursor))
      requireGate(
        !fs.lstatSync(cursor).isSymbolicLink(),
        "TEST_REPARSE_PATH_REFUSED",
      );
    if (path.dirname(cursor) === cursor) break;
  }
}

export function localEnvironment(inherited) {
  const runtime = "D:/Temp/ai-clinic-os-tests/";
  const folders = {
    TEMP: "tmp",
    TMP: "tmp",
    TMPDIR: "tmp",
    XDG_CACHE_HOME: "cache",
    COREPACK_HOME: "corepack",
    npm_config_cache: "npm-cache",
    PLAYWRIGHT_BROWSERS_PATH: "playwright",
    PIP_CACHE_DIR: "pip-cache",
    UV_CACHE_DIR: "uv-cache",
    NODE_COMPILE_CACHE: "node-compile-cache",
    PYTHONPYCACHEPREFIX: "pycache",
  };
  const env = { ...inherited },
    cacheKeys = new Set(Object.keys(folders).map((k) => k.toLowerCase()));
  for (const key of Object.keys(env))
    if (
      cacheKeys.has(key.toLowerCase()) ||
      /DATABASE_URL|PASSWORD|SECRET|TOKEN|API_KEY|BASE_URL|^CLOUD_|^ACI\d.*LIVE|^VITE_/i.test(
        key,
      )
    )
      delete env[key];
  for (const [key, folder] of Object.entries(folders))
    env[key] = runtime + folder;
  env.COREPACK_ENABLE_NETWORK = "0";
  return env;
}

function runLocal(root, proof, group, output) {
  requireGate(
    group === "scribe",
    "EXTERNAL_GROUP_REQUIRES_ITS_EXISTING_AUTHORIZED_RUNNER",
  );
  const out = testOutputPath(root, output);
  noSymlinkAncestors(out);
  requireGate(!fs.existsSync(out), "TEST_OUTPUT_ALREADY_EXISTS");
  requireGate(
    !fs
      .readdirSync(root)
      .some((p) => /^\.env($|\.)/.test(p) && !p.endsWith(".example")),
    "LOCAL_RUN_REFUSES_ENV_FILES",
  );
  const commands = [
    [
      "pnpm",
      "--filter",
      "@ai-clinic/integration",
      "exec",
      "vitest",
      "run",
      "src/routes/clinical-scribe",
      "src/routes/aci0412-scribe-recovery",
      "src/application/clinical-scribe",
      "src/adapters/scribe",
      "src/domain/clinical-scribe",
    ],
    ["pnpm", "--filter", "@ai-clinic/doctor-web", "test"],
  ];
  const env = localEnvironment(process.env);
  requireGate(
    process.platform === "win32",
    "LOCAL_RUN_REQUIRES_WINDOWS_DISK_PREFLIGHT",
  );
  for (const key of [
    "TEMP",
    "TMP",
    "TMPDIR",
    "XDG_CACHE_HOME",
    "COREPACK_HOME",
    "npm_config_cache",
    "PLAYWRIGHT_BROWSERS_PATH",
    "PIP_CACHE_DIR",
    "UV_CACHE_DIR",
    "NODE_COMPILE_CACHE",
    "PYTHONPYCACHEPREFIX",
  ])
    noSymlinkAncestors(env[key]);
  const resourceCheck = () =>
    spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-File",
        "E:/Clinic-Work/Invoke-ClinicWork.ps1",
        "-Stage",
        "preflight",
        "-Repository",
        root,
      ],
      { encoding: "utf8", env, timeout: 30000 },
    );
  fs.mkdirSync(out, { recursive: true });
  const results = [];
  for (let i = 0; i < commands.length; i++) {
    cleanSource(root, proof.source);
    const preflight = resourceCheck();
    fs.writeFileSync(
      path.join(out, `resource-preflight-${i}.json`),
      preflight.stdout || "",
      { flag: "wx" },
    );
    requireGate(
      preflight.status === 0 &&
        JSON.parse(preflight.stdout).ReadyForTests === true,
      "TEST_RESOURCE_GATE_NOT_MET",
    );
    const p = spawnSync(
      process.platform === "win32" ? "corepack.cmd" : "corepack",
      commands[i],
      {
        cwd: root,
        env,
        shell: process.platform === "win32",
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        timeout: 20 * 60 * 1000,
      },
    );
    for (const stream of ["stdout", "stderr"])
      fs.writeFileSync(
        path.join(out, `${group}-${i}.${stream}`),
        p[stream] || "",
        { flag: "wx" },
      );
    cleanSource(root, proof.source);
    results.push({
      argv: ["corepack", ...commands[i]],
      exit_code: p.status,
      error: p.error?.code ?? null,
    });
    if (p.status !== 0) break;
  }
  cleanSource(root, proof.source);
  const result = {
    source: proof.source,
    tree: proof.tree,
    manifest_sha256: proof.manifest_sha256,
    group,
    results,
    status:
      results.length === commands.length &&
      results.every((r) => r.exit_code === 0)
        ? "LOCAL_COMMANDS_PASSED_OTHER_GROUPS_NOT_RUN"
        : "LOCAL_COMMAND_FAILED",
    remaining_groups: groups
      .filter((g) => g !== group)
      .map((id) => ({ id, status: "NOT_RUN" })),
    release_authorized: false,
  };
  cleanSource(root, proof.source);
  fs.writeFileSync(
    path.join(out, group + "-execution.json"),
    JSON.stringify(result, null, 2) + "\n",
    { flag: "wx" },
  );
  if (result.status === "LOCAL_COMMAND_FAILED") process.exitCode = 1;
  return result;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const proof = checkVersion(process.cwd(), args["--source"]);
    const result = args["--run"]
      ? runLocal(process.cwd(), proof, args["--run"], args["--output"])
      : args["--receipt"]
        ? validateEvidence(
            process.cwd(),
            proof.source,
            JSON.parse(fs.readFileSync(args["--receipt"])),
            proof.plan,
          )
        : proof;
    if (result.plan) delete result.plan;
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error("OVERALL_TEST_VERSION=FAIL " + error.message);
    process.exitCode = 1;
  }
}
