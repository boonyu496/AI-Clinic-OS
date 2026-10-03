"use strict";

const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const crypto = require("node:crypto");
const {
  chromium,
} = require("../../apps/doctor-web/node_modules/@playwright/test");
const {
  reviewDimension4Receipt,
} = require("../../infra/operations/aci-0302/verify-dimension24-receipts.cjs");

const identityFile =
  process.env.CLINIC_SSH_IDENTITY_FILE || "C:\\Users\\陈雨\\Downloads\\manus.pem";
const knownHostsFile =
  process.env.CLINIC_SSH_KNOWN_HOSTS || "C:\\Users\\陈雨\\.ssh\\known_hosts";
const host = process.env.CLINIC_SSH_HOST || "root@82.156.85.60";

const runId = new Date().toISOString().replace(/[^0-9]/gu, "").slice(0, 14);
const evidenceFolder = `dimension4-${runId}`;
const evidenceDir = path.join(__dirname, "evidence", evidenceFolder);
if (!fs.existsSync(evidenceDir)) {
  fs.mkdirSync(evidenceDir, { recursive: true });
}

function ssh(command) {
  const args = [
    "-i",
    identityFile,
    "-o",
    `UserKnownHostsFile=${knownHostsFile}`,
    "-o",
    "StrictHostKeyChecking=yes",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    host,
    command,
  ];
  return execFileSync("ssh", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function parseCreds(raw) {
  const values = {};
  for (const line of raw.split(/\r?\n/u)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const index = line.indexOf("=");
    values[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
  return values;
}

function decodeBase32(value) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of value.toUpperCase().replace(/=+$/u, "")) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error("invalid TOTP encoding");
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let offset = 0; offset + 8 <= bits.length; offset += 8) {
    bytes.push(parseInt(bits.slice(offset, offset + 8), 2));
  }
  return Buffer.from(bytes);
}

function currentTotp(secretBase32, timeStepSeconds = 30) {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / timeStepSeconds);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto
    .createHmac("sha1", key)
    .update(counterBuffer)
    .digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

function waitForPort(port, host = "127.0.0.1", timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    function tryConnect() {
      const sock = new net.Socket();
      sock.setTimeout(1000);
      sock.once("connect", () => {
        sock.destroy();
        resolve(true);
      });
      sock.once("error", () => {
        sock.destroy();
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timeout waiting for ${host}:${port}`));
        } else {
          setTimeout(tryConnect, 300);
        }
      });
      sock.once("timeout", () => {
        sock.destroy();
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timeout waiting for ${host}:${port}`));
        } else {
          setTimeout(tryConnect, 300);
        }
      });
      sock.connect(port, host);
    }
    tryConnect();
  });
}

(async () => {
  console.log("===============================================================");
  console.log("DIMENSION 4 LIVE OPERATIONS, RECONCILIATION & RECOVERY DRILL — ACI-0302");
  console.log("===============================================================");

  // 1. Fetch credentials
  const rawCreds = ssh(
    "test -f /root/aci0249-synthetic-physician-login.txt && cat /root/aci0249-synthetic-physician-login.txt",
  );
  const creds = parseCreds(rawCreds);
  const email = creds.idp_email || "physician-01@clinic.local";
  const password = creds.idp_password;
  const totpSecret = creds.totp_secret_base32;

  // 2. Establish SSH Tunnel
  console.log("Establishing SSH Tunnel 443:443 to synthetic cloud host...");
  const tunnel = spawn(
    "ssh",
    [
      "-i",
      identityFile,
      "-p",
      "22",
      "-o",
      "IdentitiesOnly=yes",
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=15",
      "-o",
      `UserKnownHostsFile=${knownHostsFile}`,
      "-o",
      "StrictHostKeyChecking=yes",
      "-o",
      "ExitOnForwardFailure=yes",
      "-N",
      "-L",
      "127.0.0.1:443:127.0.0.1:443",
      "-L",
      "127.0.0.1:80:127.0.0.1:80",
      host,
    ],
    { stdio: "ignore" },
  );

  let browser;
  try {
    await waitForPort(443, "127.0.0.1", 20000);
    console.log("SSH Tunnel established on 127.0.0.1:443 and :80.");

    // 3. Launch Chrome with host resolver redirection
    browser = await chromium.launch({
      headless: process.env.CLINIC_REHEARSAL_HEADLESS !== "false",
      executablePath:
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      args: [
        "--no-proxy-server",
        "--host-resolver-rules=MAP clinic.boonai.cn 127.0.0.1",
        "--ignore-certificate-errors-spki-list=Jzxmw1gcmrhNX8v0Q7UHCEqlCb5c9zJ3BzCxSQeBU6k=",
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      ignoreHTTPSErrors: false,
    });

    const page = await context.newPage();
    page.on("response", async (response) => {
      const pathname = new URL(response.url()).pathname;
      if (
        pathname.endsWith("/token") ||
        pathname === "/api/v1/staff-identity/sessions"
      ) {
        const body = await response.json().catch(() => null);
        const requestHeaders = response.request().headers();
        const token = body?.access_token;
        let claims = null;
        if (typeof token === "string" && token.split(".").length === 3) {
          try {
            claims = JSON.parse(
              Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
            );
          } catch {
            claims = null;
          }
        }
        console.log("AUTH_STEP", pathname, response.status(), body?.error?.code || "", {
          authorizationHeaderPresent: Boolean(requestHeaders.authorization),
          ...(claims ? { issuer: claims.iss, audience: claims.aud, issuedAt: claims.iat, expiresAt: claims.exp, now: Math.floor(Date.now() / 1000) } : {}),
        });
      }
    });

    page.on("dialog", async (dialog) => {
      console.log(`[DIALOG] ${dialog.type()}: ${dialog.message()}`);
      await dialog.accept();
    });

    // 4. Dex OIDC + MFA Login
    console.log("Logging into Doctor Web via Dex OIDC...");
    await page.goto("https://clinic.boonai.cn/", {
      waitUntil: "domcontentloaded",
      timeout: 25000,
    });
    console.log("Page opened. Current path:", new URL(page.url()).pathname);

    const loginButton = page.getByRole("button", {
      name: /员工安全登录|使用员工账号登录|使用 OIDC 登录/,
    });
    await loginButton.waitFor({ state: "visible", timeout: 15000 });
    await loginButton.click();

    console.log("Clicked login button. Waiting for Dex. Current path:", new URL(page.url()).pathname);

    const emailInput = page
      .locator(
        'input[name="login"], input#login, input[type="email"], input[name="email"]',
      )
      .first();
    const passwordInput = page
      .locator('input[name="password"], input[type="password"]')
      .first();
    await emailInput.waitFor({ state: "visible", timeout: 20000 });
    await emailInput.fill(email);
    await passwordInput.fill(password);
    console.log("Filled email and password in Dex.");

    const submitDex = page
      .locator('button[type="submit"], input[type="submit"], button:has-text("Login")')
      .first();
    await submitDex.click();

    const leftPassword = await page
      .waitForFunction(
        () => {
          const field = document.querySelector('input[name="password"], input[type="password"]');
          return !field || field.getClientRects().length === 0;
        },
        undefined,
        { timeout: 20000 },
      )
      .then(() => true)
      .catch(() => false);

    console.log("Left password form result:", leftPassword, "Current path:", new URL(page.url()).pathname);

    const approval = page
      .locator(
        'button:has-text("Grant Access"), button:has-text("Approve"), button:has-text("允许")',
      )
      .first();
    try {
      await approval.waitFor({ state: "visible", timeout: 3000 });
      await approval.click();
      console.log("Clicked Dex grant access button.");
    } catch {
      // not prompted
    }

    console.log("Waiting for TOTP challenge. Current path:", new URL(page.url()).pathname);
    try {
      await page
        .getByRole("heading", { name: "输入动态验证码" })
        .waitFor({ state: "visible", timeout: 25000 });
    } catch (error) {
      await page.screenshot({
        path: path.join(evidenceDir, "auth-stage-failure.png"),
      });
      console.error("TOTP challenge unavailable at", new URL(page.url()).pathname);
      throw error;
    }
    const totpCode = currentTotp(totpSecret);
    await page.getByLabel("6 位验证码").fill(totpCode);
    console.log("Filled TOTP code. Submitting session...");

    const sessionResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          "/api/v1/staff-identity/sessions" &&
        response.request().method() === "POST",
      { timeout: 20000 },
    );

    await page.getByRole("button", { name: "验证并进入工作台" }).click();
    const established = await sessionResponse;
    if (established.status() !== 200) {
      throw new Error(`Session rejected with status ${established.status()}`);
    }
    console.log("MFA Session established successfully.");

    await page
      .getByRole("heading", { name: /早上好|下午好|晚上好|您好/ })
      .waitFor({ state: "visible", timeout: 25000 });
    console.log("AUTHENTICATED: Doctor Workspace active.");

    const results = [];

    // ===============================================================
    // S4-01: FEFO Batch Preview and Expiration Exclusion Live Probe
    // ===============================================================
    console.log("\n--- Executing S4-01: FEFO Batch Preview & Expiry Exclusion ---");
    const fefoResponse = await page.evaluate(async () => {
      const response = await fetch(
        "/api/v1/inventory/erp-items/SYN-PARACETAMOL/fefo-preview?requestedQuantity=1&requestedUnit=Nos&unitRole=DISPENSE",
        {
          method: "GET",
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
          },
        },
      );
      const data = await response.json().catch(() => null);
      return { status: response.status, body: data };
    });

    console.log(`S4-01 Response status: ${fefoResponse.status}`);
    const s401PreviewObserved =
      fefoResponse.status === 200 &&
      fefoResponse.body?.data?.readModel?.allocationStatus ===
        "PREVIEW_COMPLETE";
    const shortageResponse = await page.evaluate(async () => {
      const response = await fetch(
        "/api/v1/inventory/erp-items/SYN-PARACETAMOL/fefo-preview?requestedQuantity=46&requestedUnit=Nos&unitRole=DISPENSE",
        {
          method: "GET",
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
          },
        },
      );
      return { status: response.status, body: await response.json().catch(() => null) };
    });
    console.log(
      `S4-01 preview observed: ${s401PreviewObserved}, Details:`,
      JSON.stringify(fefoResponse.body).slice(0, 200),
    );
    results.push({
      scenario_id: "S4-01",
      scenario_name: "FEFO批次分配与效期准入实机验证",
      category: "INVENTORY_FEFO_EXPIRY_ALLOCATION",
      http_status: fefoResponse.status,
      response_snippet: fefoResponse.body,
      shortage_http_status: shortageResponse.status,
      shortage_allocation_status: shortageResponse.body?.data?.readModel?.allocationStatus,
      shortage_remaining_base_quantity: shortageResponse.body?.data?.readModel?.remainingBaseQuantity,
      test_passed: false,
      preview_observed: s401PreviewObserved,
    });

    // ===============================================================
    // S4-02: Negative Stock Deduction Hard Interception Probe
    // ===============================================================
    console.log("\n--- Executing S4-02: Negative Stock Hard Interception ---");
    // A made-up encounter or batch only proves validation rejects a malformed
    // request. This gate requires a real signed synthetic prescription and
    // source ERP balance evidence before any posting attempt is meaningful.
    console.log("S4-02 NOT_RUN: signed synthetic prescription and ERP balance fixture absent.");
    results.push({
      scenario_id: "S4-02",
      scenario_name: "负库存强拦截与库存变动不可逆验证",
      category: "NEGATIVE_STOCK_HARD_INTERCEPTION",
      execution_status: "NOT_RUN",
      reason: "SIGNED_PRESCRIPTION_AND_ERP_BALANCE_FIXTURE_ABSENT",
      test_passed: false,
      negative_stock_code_observed: false,
    });

    // ===============================================================
    // S4-03: Financial & Operational Today Board and Decimal Precision
    // ===============================================================
    console.log("\n--- Executing S4-03: Today Board & Decimal Balance Check ---");
    const todayBoardResponse = await page.evaluate(async () => {
      const response = await fetch(
        "/api/v1/ops/today-board",
        {
          method: "GET",
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
          },
        },
      );
      const data = await response.json().catch(() => null);
      return { status: response.status, body: data };
    });

    console.log(`S4-03 Today Board Status: ${todayBoardResponse.status}`);
    const board = todayBoardResponse.body?.data?.board;
    const health = board?.reconciliationHealth;
    const reconciliationResponse = board?.businessDate
      ? await page.evaluate(async (businessDate) => {
          const response = await fetch(
            `/api/v1/ops/today-board/reconciliation?date=${encodeURIComponent(businessDate)}`,
            {
              method: "GET",
              credentials: "same-origin",
              headers: {
                Accept: "application/json",
                "x-tenant-id": "CLN-PROD-001",
                "x-clinic-id": "CLN-MAIN-001",
              },
            },
          );
          return { status: response.status, body: await response.json().catch(() => null) };
        }, board.businessDate)
      : { status: 0, body: null };
    const detailedHealth = reconciliationResponse.body?.data?.reconciliationHealth;
    const summaryResponse = board?.businessDate
      ? await page.evaluate(async (businessDate) => {
          const response = await fetch(
            `/api/v1/billing/daily-summary?date=${encodeURIComponent(businessDate)}`,
            {
              method: "GET",
              credentials: "same-origin",
              headers: {
                Accept: "application/json",
                "x-tenant-id": "CLN-PROD-001",
                "x-clinic-id": "CLN-MAIN-001",
              },
            },
          );
          return { status: response.status, body: await response.json().catch(() => null) };
        }, board.businessDate)
      : { status: 0, body: null };
    const dailySummary = summaryResponse.body?.data?.dailySummary;
    const fields = [
      "postedChargeTotalMinor", "receivedTotalMinor", "outstandingTotalMinor",
      "netCashDrawerMinor", "cashReceivedMinor", "cashRefundMinor", "cashExpenseMinor",
    ];
    const summaryArithmeticMatched = summaryResponse.status === 200 &&
      reconciliationResponse.status === 200 &&
      fields.every((field) => Number.isSafeInteger(dailySummary?.[field])) &&
      dailySummary.businessDate === board.businessDate &&
      dailySummary.postedChargeTotalMinor - dailySummary.receivedTotalMinor - dailySummary.outstandingTotalMinor === detailedHealth?.varianceMinor &&
      dailySummary.cashReceivedMinor - dailySummary.cashRefundMinor - dailySummary.cashExpenseMinor === detailedHealth?.netCashDrawerMinor &&
      dailySummary.postedChargeCount === detailedHealth?.postedChargeCount &&
      detailedHealth?.status === health?.status &&
      detailedHealth?.unresolvedExceptionCount === health?.unresolvedExceptionCount;
    const s403BoardBalancedObserved =
      todayBoardResponse.status === 200 &&
      health?.status === "BALANCED" &&
      health?.isBalanced === true &&
      health?.unresolvedExceptionCount === 0 &&
      summaryArithmeticMatched;
    console.log(
      `S4-03 balanced board observed: ${s403BoardBalancedObserved}, Health:`,
      JSON.stringify(health),
    );
    results.push({
      scenario_id: "S4-03",
      scenario_name: "资金/费用平账与今日看板日结核对",
      category: "OPERATIONAL_TODAY_BOARD_RECONCILIATION",
      http_status: todayBoardResponse.status,
      daily_summary_http_status: summaryResponse.status,
      reconciliation_http_status: reconciliationResponse.status,
      detailed_reconciliation_health: detailedHealth,
      daily_summary_arithmetic_matched: summaryArithmeticMatched,
      daily_summary_aggregate: dailySummary ? Object.fromEntries(
        [...fields, "businessDate", "postedChargeCount"].map((field) => [field, dailySummary[field]]),
      ) : null,
      response_snippet: {
        data: {
          board: {
            businessDate: board?.businessDate,
            reconciliationHealth: health,
          },
        },
        correlationId: todayBoardResponse.body?.correlationId,
      },
      test_passed: false,
      balanced_board_observed: s403BoardBalancedObserved,
    });

    // ===============================================================
    // S4-04: Disaster Recovery Lab & Corrupted Backup Injection Test
    // ===============================================================
    console.log("\n--- Executing S4-04: Recovery Lab Self-Tests & Corrupted Backup Injections ---");

    // 1. Run recovery-drill self-test
    console.log("Running run-recovery-drill.mjs --self-test...");
    const recoveryDrillOutput = execFileSync(
      "node",
      ["infra/operations/recovery-lab/run-recovery-drill.mjs", "--self-test"],
      { cwd: path.join(__dirname, "../.."), encoding: "utf8" },
    );
    console.log(`run-recovery-drill.mjs output: ${recoveryDrillOutput.trim()}`);
    const drill1Pass = recoveryDrillOutput.includes("PASS");

    // 2. Run migration backup drill self-test
    console.log("Running verify-migration-backup-drill.mjs --self-test...");
    const migrationDrillOutput = execFileSync(
      "node",
      ["infra/operations/recovery-lab/verify-migration-backup-drill.mjs", "--self-test"],
      { cwd: path.join(__dirname, "../.."), encoding: "utf8" },
    );
    console.log(`verify-migration-backup-drill.mjs output: ${migrationDrillOutput.trim()}`);
    const drill2Pass = migrationDrillOutput.includes("PASS");

    // 3. In-process Corrupted Backup Injection Test
    console.log("Executing in-process corrupted backup injection probes...");
    const { encryptBackup } = await import(
      "../../infra/operations/recovery-lab/run-recovery-drill.mjs"
    );
    const {
      verifyBackupForRestore,
    } = await import("../../infra/operations/recovery-lab/drill-guards.mjs");

    const key = crypto.randomBytes(32);
    const plaintext = Buffer.from("SYNTHETIC_DATABASE_DUMP_VERIFICATION_CONTENT_20261003");
    const expectedPlaintextSha256 = `sha256:${crypto.createHash("sha256").update(plaintext).digest("hex")}`;
    const validMetadata = {
      classification: "SYNTHETIC_TEST_ONLY",
      region: "ap-shanghai",
      encryption: "AES-256-GCM",
      stream: "INTEGRATION_MAPPING_AUDIT",
    };

    const validEnvelope = encryptBackup(plaintext, key, crypto.randomBytes(12), validMetadata);

    const injectionProbes = [];

    // Probe 1: Valid envelope verification
    try {
      const decrypted = verifyBackupForRestore(validEnvelope, key, validMetadata, expectedPlaintextSha256);
      injectionProbes.push({
        probe: "VALID_ENVELOPE_RESTORE",
        passed: decrypted.equals(plaintext),
        description: "合法 AES-256-GCM 备份成功通过验证与解密",
      });
    } catch (e) {
      injectionProbes.push({
        probe: "VALID_ENVELOPE_RESTORE",
        passed: false,
        error: e.message,
      });
    }

    // Probe 2: Corrupted auth tag rejection
    const tamperedTagEnvelope = Buffer.from(validEnvelope);
    tamperedTagEnvelope[15] ^= 0xff; // flip bit in GCM tag
    try {
      verifyBackupForRestore(tamperedTagEnvelope, key, validMetadata, expectedPlaintextSha256);
      injectionProbes.push({ probe: "TAMPERED_TAG_REJECTION", passed: false });
    } catch {
      injectionProbes.push({
        probe: "TAMPERED_TAG_REJECTION",
        passed: true,
        description: "篡改认证标签被 GCM 底层拒绝（STOP_NO_WRITE）",
      });
    }

    // Probe 3: Tampered plaintext digest mismatch rejection
    try {
      verifyBackupForRestore(validEnvelope, key, validMetadata, "sha256:0000000000000000000000000000000000000000000000000000000000000000");
      injectionProbes.push({ probe: "TAMPERED_DIGEST_REJECTION", passed: false });
    } catch (e) {
      const match = e.message.includes("BACKUP_DIGEST_MISMATCH");
      injectionProbes.push({
        probe: "TAMPERED_DIGEST_REJECTION",
        passed: match,
        description: "哈希指纹不匹配被坚决拒绝：BACKUP_DIGEST_MISMATCH",
      });
    }

    // Probe 4: Policy rejection on unapproved region
    try {
      verifyBackupForRestore(validEnvelope, key, { ...validMetadata, region: "ap-beijing" }, expectedPlaintextSha256);
      injectionProbes.push({ probe: "UNAPPROVED_REGION_REJECTION", passed: false });
    } catch (e) {
      const match = e.message.includes("BACKUP_POLICY_REJECTED");
      injectionProbes.push({
        probe: "UNAPPROVED_REGION_REJECTION",
        passed: match,
        description: "非合规地域备份被策略硬拦截：BACKUP_POLICY_REJECTED",
      });
    }

    // Probe 5: Truncated envelope rejection
    try {
      verifyBackupForRestore(validEnvelope.subarray(0, 20), key, validMetadata, expectedPlaintextSha256);
      injectionProbes.push({ probe: "TRUNCATED_ENVELOPE_REJECTION", passed: false });
    } catch (e) {
      const match = e.message.includes("BACKUP_TRUNCATED");
      injectionProbes.push({
        probe: "TRUNCATED_ENVELOPE_REJECTION",
        passed: match,
        description: "截断残损备份被拦截：BACKUP_TRUNCATED",
      });
    }

    const objectives = { status: "NOT_MEASURED" };
    const s404SimulationPass =
      drill1Pass &&
      drill2Pass &&
      injectionProbes.every((p) => p.passed);

    console.log(`S4-04 local simulation: ${s404SimulationPass ? "PASS" : "FAIL"}; actual RPO/RTO NOT_MEASURED`);
    results.push({
      scenario_id: "S4-04",
      scenario_name: "灾难恢复与损坏备份注入拒绝测试（RPO/RTO与探针自检）",
      category: "DISASTER_RECOVERY_AND_FAILURE_INJECTION",
      recovery_drill_selftest_passed: drill1Pass,
      migration_drill_selftest_passed: drill2Pass,
      injection_probes: injectionProbes,
      rpo_rto_assessment: objectives,
      simulation_subresult: s404SimulationPass ? "PASS" : "FAIL",
      test_passed: false,
    });

    // Capture screenshot of Doctor Workspace Dashboard
    await page.screenshot({
      path: path.join(evidenceDir, "01_dim4_operations_dashboard_reviewed.png"),
    });
    console.log("EVIDENCE_SAVED: Captured 01_dim4_operations_dashboard_reviewed.png");

    // Record Dimension 4 Receipt
    const review = reviewDimension4Receipt({ scenarios_results: results });
    for (const scenario of results) {
      scenario.review_status = review.scenario_statuses[scenario.scenario_id];
      scenario.test_passed = scenario.review_status === "PASS";
    }
    const receipt = {
      work_item_id: "ACI-0302",
      dimension: 4,
      dimension_title: "恢复平账实机演练",
      run_id: runId,
      executed_by: "codex@host",
      observed_at_utc: new Date().toISOString(),
      host_role: "synthetic_clinical",
      cloud_target: "https://clinic.boonai.cn",
      dimension4_result: review.dimension4_result,
      total_scenarios: results.length,
      passed_scenarios: results.filter((r) => r.test_passed).length,
      fefo_expiry_enforced: review.fefo_expiry_enforced,
      negative_stock_forbidden_strictly:
        review.negative_stock_forbidden_strictly,
      reconciliation_and_decimal_precision_verified:
        review.reconciliation_and_decimal_precision_verified,
      recovery_rpo_rto_and_corrupted_backup_rejected:
        review.recovery_rpo_rto_and_corrupted_backup_rejected,
      go_live: "GO_LIVE_WITHHELD",
      gl_obs_5day: "ACTIVE",
      evidence_directory: evidenceDir,
      scenarios_results: results,
    };

    const evidenceFilePath = path.join(
      __dirname,
      `../../.agents/work-items/evidence/ACI-0302/dimension4-ops-reconcile-${runId}.json`,
    );
    fs.writeFileSync(evidenceFilePath, JSON.stringify(receipt, null, 2) + "\n");
    console.log(`\n===============================================================`);
    console.log(`DIMENSION 4 RECEIPT RECORDED: ${evidenceFilePath}`);
    console.log(`SUMMARY: ${receipt.passed_scenarios}/${results.length} SCENARIOS PASSED. RESULT=${receipt.dimension4_result}`);
    console.log(`===============================================================`);

    if (receipt.dimension4_result !== "PASS") {
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close();
    tunnel.kill("SIGTERM");
    console.log("Cleaned up browser and SSH tunnel.");
  }
})();
