import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

// No authorization model here: suites call production adapters and routes.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const live = process.argv.includes("--postgres");
if (
  process.argv
    .slice(2)
    .some((arg) => !["--self-test", "--postgres"].includes(arg))
) {
  console.error("IAM_SCOPE=FAIL unknown runner argument");
  process.exit(1);
}
if (live && !process.env.IAM_SCOPE_TEST_DATABASE_URL) {
  console.error(
    "IAM_SCOPE=NOT_RUN dedicated IAM_SCOPE_TEST_DATABASE_URL required",
  );
  process.exit(1);
}
const output = path.join(root, "output/iam-scope");
fs.mkdirSync(output, { recursive: true });
const reportName = live ? "postgres-vitest.json" : "contract-vitest.json";
const reportPath = path.join(output, reportName);
if (fs.existsSync(reportPath)) fs.unlinkSync(reportPath);
const suites = live
  ? ["src/routes/iam-production-chain.postgres.test.ts"]
  : [
      "src/routes/iam-production-chain.test.ts",
      "src/routes/iam-scope-isolation.test.ts",
      "src/routes/staff-identity.test.ts",
      "src/routes/internal-workspaces.test.ts",
      "src/adapters/construction/production-principal-resolver-construction.test.ts",
      "src/adapters/construction/staff-identity-policy-principal-resolver.test.ts",
      "src/adapters/construction/cookie-resume-principal-resolver.test.ts",
      "src/domain/staff-identity-lifecycle.test.ts",
      "src/domain/authorization.test.ts",
    ];
// Fixed command only, no request or arbitrary caller data interpolated.
const command =
  "corepack pnpm --filter @ai-clinic/integration test " +
  suites.join(" ") +
  " --reporter=json --outputFile=../../output/iam-scope/" +
  reportName;
const child = spawnSync(command, { cwd: root, shell: true, stdio: "inherit" });
let ok = child.status === 0 && fs.existsSync(reportPath);
let report;
if (fs.existsSync(reportPath)) {
  try {
    report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  } catch {
    ok = false;
  }
}
if (report) {
  ok =
    ok &&
    report.success === true &&
    report.numFailedTests === 0 &&
    report.numPendingTests === 0 &&
    report.numTodoTests === 0 &&
    report.numPassedTests > 0 &&
    suites.every((suite) =>
      report.testResults.some(
        (result) =>
          result.name.replaceAll("\\", "/").endsWith(suite) &&
          result.status === "passed" &&
          result.assertionResults.length > 0 &&
          result.assertionResults.every(
            (assertion) => assertion.status === "passed",
          ),
      ),
    );
}
const summary = {
  gateId: "G1-01-B",
  ok,
  evidenceLevel: live
    ? "REAL_POSTGRES_SYNTHETIC_OIDC_CONTRACT"
    : "PRODUCTION_ADAPTER_CONTRACT_WITH_SYNTHETIC_PERSISTENCE_AND_DISCOVERY",
  passed: report?.numPassedTests ?? 0,
  failed: report?.numFailedTests ?? 0,
  skipped: report?.numPendingTests ?? 0,
  suites,
  realExternalOidc: "NOT_RUN",
  browserE2e: "NOT_RUN",
  GO_LIVE_WITHHELD: true,
  GL_OBS_5DAY: true,
};
fs.writeFileSync(
  path.join(output, live ? "postgres-summary.json" : "contract-summary.json"),
  JSON.stringify(summary, null, 2) + "\n",
);
console.log(JSON.stringify(summary));
process.exit(ok ? 0 : 1);
