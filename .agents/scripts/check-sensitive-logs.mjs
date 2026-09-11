import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "../..");
const SCAN_ROOTS = ["apps", "services", "packages"];
const SCAN_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs"]);
const SKIP_DIR_NAMES = new Set([
  "node_modules",
  "dist",
  "coverage",
  ".git",
  "fixtures",
]);

const FORBIDDEN = [
  {
    id: "CONSOLE_LOG",
    regex: /\bconsole\.(log|info|debug)\s*\(/,
    message: "production source must not use console.log/info/debug",
  },
  {
    id: "REQUEST_BODY_JSON",
    regex: /JSON\.stringify\(\s*(req|request)\.(body|rawBody)/,
    message: "must not JSON.stringify request bodies into logs",
  },
  {
    id: "CONNECTION_SECRET",
    regex: /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:]+:[^@\s]+@/,
    message: "must not embed database/password connection strings",
  },
  {
    id: "BEARER_LITERAL",
    regex: /Bearer\s+eyJ[A-Za-z0-9_-]{8,}/,
    message: "must not embed bearer/JWT literals",
  },
  {
    id: "E2E_SECRET_FALLBACK",
    regex:
      /process\.env\.[A-Z0-9_]*(PASSWORD|SECRET|TOKEN|API_KEY)\s*(\?\?|\|\|)\s*["'][^"']{8,}["']/,
    message:
      "E2E credentials must be injected; literal secret fallbacks are forbidden",
    includeTests: true,
    pathRegex: /[\\/]e2e[\\/]/,
  },
];

function isTestFile(filePath) {
  return /\.(test|spec)(\.live)?\.(ts|tsx|js|mjs)$/.test(filePath);
}

function walk(dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR_NAMES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, files);
      continue;
    }
    if (!SCAN_EXTENSIONS.has(path.extname(entry.name))) continue;
    files.push(full);
  }
  return files;
}

function scanRoot(rootDir) {
  const findings = [];
  for (const scanRoot of SCAN_ROOTS) {
    const absolute = path.join(rootDir, scanRoot);
    try {
      readdirSync(absolute);
    } catch {
      continue;
    }
    for (const file of walk(absolute)) {
      const text = readFileSync(file, "utf8");
      const lines = text.split(/\r?\n/);
      lines.forEach((line, index) => {
        for (const rule of FORBIDDEN) {
          if (isTestFile(file) && !rule.includeTests) continue;
          if (rule.pathRegex && !rule.pathRegex.test(file)) continue;
          if (rule.regex.test(line)) {
            findings.push({
              rule: rule.id,
              message: rule.message,
              file: path.relative(rootDir, file).replaceAll("\\", "/"),
              line: index + 1,
            });
          }
          rule.regex.lastIndex = 0;
        }
      });
    }
  }
  return findings;
}

function printFindings(findings) {
  for (const finding of findings) {
    console.error(
      `- ${finding.rule} ${finding.file}:${finding.line} ${finding.message}`,
    );
  }
}

function selfTest() {
  const temp = mkdtempSync(path.join(os.tmpdir(), "aci0142-log-scan-"));
  const dirtyDir = path.join(temp, "services", "integration", "src");
  const cleanDir = path.join(temp, "apps", "doctor-web", "src");
  mkdirSync(dirtyDir, { recursive: true });
  mkdirSync(cleanDir, { recursive: true });
  writeFileSync(
    path.join(dirtyDir, "leaky.ts"),
    'console.log("patientName=SYNTHETIC_PHI_MUST_FAIL");\n',
  );
  const dirtyE2eDir = path.join(temp, "apps", "doctor-web", "e2e");
  mkdirSync(dirtyE2eDir, { recursive: true });
  writeFileSync(
    path.join(dirtyE2eDir, "leaky.spec.ts"),
    'const password = process.env.CLOUD_DOCTOR_PASSWORD || "literal-password";\n',
  );
  writeFileSync(path.join(cleanDir, "safe.ts"), "export const ready = true;\n");
  const dirty = spawnSync(
    process.execPath,
    [fileURLToPath(import.meta.url), temp],
    {
      encoding: "utf8",
    },
  );
  const cleanOnly = mkdtempSync(
    path.join(os.tmpdir(), "aci0142-log-scan-clean-"),
  );
  mkdirSync(path.join(cleanOnly, "apps", "doctor-web", "src"), {
    recursive: true,
  });
  writeFileSync(
    path.join(cleanOnly, "apps", "doctor-web", "src", "safe.ts"),
    "export const ready = true;\n",
  );
  const clean = spawnSync(
    process.execPath,
    [fileURLToPath(import.meta.url), cleanOnly],
    { encoding: "utf8" },
  );
  rmSync(temp, { recursive: true, force: true });
  rmSync(cleanOnly, { recursive: true, force: true });
  if (dirty.status === 0) {
    console.error("SENSITIVE_LOG_SCAN_SELFTEST=FAIL dirty fixture passed");
    process.exit(1);
  }
  if (!`${dirty.stderr}${dirty.stdout}`.includes("CONSOLE_LOG")) {
    console.error("SENSITIVE_LOG_SCAN_SELFTEST=FAIL missing CONSOLE_LOG");
    process.exit(1);
  }
  if (!`${dirty.stderr}${dirty.stdout}`.includes("E2E_SECRET_FALLBACK")) {
    console.error(
      "SENSITIVE_LOG_SCAN_SELFTEST=FAIL missing E2E_SECRET_FALLBACK",
    );
    process.exit(1);
  }
  if (clean.status !== 0) {
    console.error("SENSITIVE_LOG_SCAN_SELFTEST=FAIL clean fixture failed");
    console.error(clean.stderr);
    process.exit(1);
  }
  console.log("SENSITIVE_LOG_SCAN_SELFTEST=PASS");
}

const target = process.argv[2];
if (target === "--self-test") {
  selfTest();
} else {
  const root = target ? path.resolve(target) : REPO_ROOT;
  const findings = scanRoot(root);
  if (findings.length) {
    console.error("SENSITIVE_LOG_SCAN=FAIL");
    printFindings(findings);
    process.exit(1);
  }
  console.log("SENSITIVE_LOG_SCAN=PASS");
}
