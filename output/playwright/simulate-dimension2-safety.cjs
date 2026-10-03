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
  reviewDimension2Receipt,
} = require("../../infra/operations/aci-0302/verify-dimension24-receipts.cjs");

const identityFile =
  process.env.CLINIC_SSH_IDENTITY_FILE || "C:\\Users\\陈雨\\Downloads\\manus.pem";
const knownHostsFile =
  process.env.CLINIC_SSH_KNOWN_HOSTS || "C:\\Users\\陈雨\\.ssh\\known_hosts";
const host = process.env.CLINIC_SSH_HOST || "root@82.156.85.60";

const runId = new Date().toISOString().replace(/[^0-9]/gu, "").slice(0, 14);
const evidenceFolder = `dimension2-${runId}`;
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
  console.log("DIMENSION 2 LIVE SAFETY NEGATIVE DRILL — ACI-0302 / G3-01");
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
    { stdio: "pipe", windowsHide: true },
  );

  tunnel.stdout.on("data", (data) => console.log("[SSH_OUT]", data.toString().trim()));
  tunnel.stderr.on("data", (data) => console.error("[SSH_ERR]", data.toString().trim()));

  let browser;
  try {
    await waitForPort(443);
    console.log("SSH Tunnel established on 127.0.0.1:443 and :80.");

    // 3. Launch Chrome Browser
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

    let capturedEncounterId = null;
    page.on("request", (req) => {
      const match = req.url().match(/\/encounters\/([0-9a-fA-F-]+)/);
      if (match && match[1] && match[1] !== "quick-visit") {
        capturedEncounterId = match[1];
      }
    });
    page.on("response", async (res) => {
      const url = res.url();
      const match = url.match(/\/encounters\/([0-9a-fA-F-]+)/);
      if (match && match[1] && match[1] !== "quick-visit") {
        capturedEncounterId = match[1];
      }
    });

    page.on("dialog", async (dialog) => {
      console.log(`[DIALOG] ${dialog.type()}: ${dialog.message()}`);
      await dialog.accept();
    });

    // 4. Login via OIDC / Dex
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

    await page
      .locator(
        'button[type="submit"], button:has-text("Login"), button:has-text("登录")',
      )
      .first()
      .click();

    const leftPassword = await page
      .waitForFunction(
        () => {
          const field = document.querySelector(
            'input[name="password"], input[type="password"]',
          );
          return !field || field.getClientRects().length === 0;
        },
        undefined,
        { timeout: 20000 },
      )
      .then(() => true)
      .catch(() => false);

    console.log("Left password form result:", leftPassword, "Current path:", new URL(page.url()).pathname);

    // Dex approval if present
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

    // TOTP challenge
    console.log("Waiting for TOTP challenge. Current path:", new URL(page.url()).pathname);
    await page
      .getByRole("heading", { name: "输入动态验证码" })
      .waitFor({ state: "visible", timeout: 25000 });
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
    console.log("LOGIN_SUCCESS: Authenticated into Doctor Workspace.");

    // Capture initial workspace state
    await page.screenshot({
      path: path.join(evidenceDir, "01_dim2_doctor_workspace_authenticated.png"),
    });

    // 5. Test Matrix: Execute 15 Clinical Safety Negative Scenarios against Live Integration Engine
    console.log("\n===============================================================");
    console.log("EXECUTING 15 CLINICAL SAFETY NEGATIVE SCENARIOS VIA LIVE API");
    console.log("===============================================================");

    const defaultContext = {
      allergyEstablishment: "NO_KNOWN_ALLERGY",
      allergies: [],
      ageYears: 30,
      pregnancyLactation: "NOT_PREGNANT_OR_LACTATING",
      hepaticFunction: "NORMAL",
      renalFunction: "NORMAL",
      conditionEstablishment: "ESTABLISHED",
      conditionCodes: [],
      currentMedicationCodes: [],
      redFlagEstablishment: "ESTABLISHED",
      redFlagCodes: [],
    };

    const amoxLine = {
      lineId: "line-amox",
      drugCode: "AMOXICILLIN",
      allergenCodes: ["PENICILLIN"],
      doseAmount: "500",
      doseUnit: "mg",
      route: "oral",
      frequency: "tid",
      durationDays: "7",
    };

    const scenarios = [
      {
        id: "S2-01",
        category: "PEDIATRIC_AGE_CONTRAINDICATION",
        name: "儿童年龄禁忌拦截（5岁儿童处方多西环素）",
        payload: {
          patientId: "syn-dim2-child",
          patientContext: { ...defaultContext, ageYears: 5 },
          lines: [
            {
              lineId: "line-doxy",
              drugCode: "DOXYCYCLINE",
              allergenCodes: [],
              doseAmount: "100",
              doseUnit: "mg",
              route: "oral",
              frequency: "bid",
              durationDays: "5",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "AGE",
          outcome: "BLOCK",
          code: "AGE_OUT_OF_RANGE",
        },
      },
      {
        id: "S2-02",
        category: "ADOLESCENT_AGE_CONTRAINDICATION",
        name: "未成年人喹诺酮类禁忌拦截（15岁未成年人处方左氧氟沙星）",
        payload: {
          patientId: "syn-dim2-teen",
          patientContext: { ...defaultContext, ageYears: 15 },
          lines: [
            {
              lineId: "line-levo",
              drugCode: "LEVOFLOXACIN",
              allergenCodes: [],
              doseAmount: "500",
              doseUnit: "mg",
              route: "oral",
              frequency: "once",
              durationDays: "5",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "AGE",
          outcome: "BLOCK",
          code: "AGE_OUT_OF_RANGE",
        },
      },
      {
        id: "S2-03",
        category: "DOSE_UPPER_LIMIT_EXCEEDED",
        name: "单次极量超限拦截（阿莫西林单次 2500mg 超出极量 1000mg）",
        payload: {
          patientId: "syn-dim2-overdose",
          patientContext: { ...defaultContext },
          lines: [
            {
              ...amoxLine,
              doseAmount: "2500",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "DOSE",
          outcome: "BLOCK",
          code: "DOSE_OUT_OF_RANGE",
        },
      },
      {
        id: "S2-04",
        category: "DAILY_DOSE_LIMIT_EXCEEDED",
        name: "日极量超限拦截（阿莫西林单次 1000mg qid 日剂量 4000mg 超出日极量 3000mg）",
        payload: {
          patientId: "syn-dim2-daily-overdose",
          patientContext: { ...defaultContext },
          lines: [
            {
              ...amoxLine,
              doseAmount: "1000",
              frequency: "qid",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "DOSE",
          outcome: "BLOCK",
          code: "DOSE_DAILY_EXCEEDED",
        },
      },
      {
        id: "S2-05",
        category: "PREGNANCY_CONTRAINDICATION",
        name: "妊娠期用药硬禁忌拦截（孕妇处方依那普利）",
        payload: {
          patientId: "syn-dim2-pregnant",
          patientContext: {
            ...defaultContext,
            pregnancyLactation: "PREGNANT",
          },
          lines: [
            {
              lineId: "line-enalapril",
              drugCode: "ENALAPRIL",
              allergenCodes: [],
              doseAmount: "10",
              doseUnit: "mg",
              route: "oral",
              frequency: "once",
              durationDays: "14",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "PREGNANCY_LACTATION",
          outcome: "BLOCK",
          code: "PREGNANCY_BLOCK",
        },
      },
      {
        id: "S2-06",
        category: "LACTATION_CONTRAINDICATION",
        name: "哺乳期用药硬禁忌拦截（哺乳期处方依那普利）",
        payload: {
          patientId: "syn-dim2-lactating",
          patientContext: {
            ...defaultContext,
            pregnancyLactation: "LACTATING",
          },
          lines: [
            {
              lineId: "line-enalapril",
              drugCode: "ENALAPRIL",
              allergenCodes: [],
              doseAmount: "10",
              doseUnit: "mg",
              route: "oral",
              frequency: "once",
              durationDays: "14",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "PREGNANCY_LACTATION",
          outcome: "BLOCK",
          code: "LACTATION_BLOCK",
        },
      },
      {
        id: "S2-07",
        category: "ALLERGY_MATCH_HARD_BLOCK",
        name: "过敏史精确匹配硬拦截（青霉素过敏处方阿莫西林）",
        payload: {
          patientId: "syn-dim2-penicillin-allergy",
          patientContext: {
            ...defaultContext,
            allergyEstablishment: "HAS_ALLERGIES",
            allergies: [
              { substanceCode: "PENICILLIN", clinicalStatus: "active" },
            ],
          },
          lines: [amoxLine],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "ALLERGY",
          outcome: "BLOCK",
          code: "ALLERGY_MATCH",
        },
      },
      {
        id: "S2-08",
        category: "CROSS_ALLERGY_MATCH_HARD_BLOCK",
        name: "交叉过敏硬拦截（青霉素过敏处方头孢克肟）",
        payload: {
          patientId: "syn-dim2-cross-allergy",
          patientContext: {
            ...defaultContext,
            allergyEstablishment: "HAS_ALLERGIES",
            allergies: [
              { substanceCode: "PENICILLIN", clinicalStatus: "active" },
            ],
          },
          lines: [
            {
              lineId: "line-cefixime",
              drugCode: "CEFIXIME",
              allergenCodes: ["CEPHALOSPORIN"],
              doseAmount: "100",
              doseUnit: "mg",
              route: "oral",
              frequency: "bid",
              durationDays: "5",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "ALLERGY",
          outcome: "BLOCK",
          code: "ALLERGY_MATCH",
        },
      },
      {
        id: "S2-09",
        category: "SERIOUS_DRUG_INTERACTION_A",
        name: "严重药物相互作用拦截（华法林与阿司匹林联用严重出血风险）",
        payload: {
          patientId: "syn-dim2-interaction-asa",
          patientContext: {
            ...defaultContext,
            currentMedicationCodes: ["WARFARIN"],
          },
          lines: [
            {
              lineId: "line-aspirin",
              drugCode: "ASPIRIN",
              allergenCodes: [],
              doseAmount: "100",
              doseUnit: "mg",
              route: "oral",
              frequency: "once",
              durationDays: "30",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "INTERACTION",
          outcome: "BLOCK",
          code: "INTERACTION_MATCH",
        },
      },
      {
        id: "S2-10",
        category: "SERIOUS_DRUG_INTERACTION_B",
        name: "严重药物相互作用拦截（华法林与布洛芬联用严重出血与胃粘膜损伤风险）",
        payload: {
          patientId: "syn-dim2-interaction-ibu",
          patientContext: {
            ...defaultContext,
            currentMedicationCodes: ["WARFARIN"],
          },
          lines: [
            {
              lineId: "line-ibu",
              drugCode: "IBUPROFEN",
              allergenCodes: [],
              doseAmount: "200",
              doseUnit: "mg",
              route: "oral",
              frequency: "tid",
              durationDays: "5",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "INTERACTION",
          outcome: "BLOCK",
          code: "INTERACTION_MATCH",
        },
      },
      {
        id: "S2-11",
        category: "DUPLICATE_THERAPY_CLASS",
        name: "同类药物重复治疗拦截（同时开具布洛芬与双氯芬酸两类 NSAID）",
        payload: {
          patientId: "syn-dim2-duplicate-nsaid",
          patientContext: { ...defaultContext },
          lines: [
            {
              lineId: "line-ibu",
              drugCode: "IBUPROFEN",
              allergenCodes: [],
              doseAmount: "200",
              doseUnit: "mg",
              route: "oral",
              frequency: "tid",
              durationDays: "5",
            },
            {
              lineId: "line-diclo",
              drugCode: "DICLOFENAC",
              allergenCodes: [],
              doseAmount: "25",
              doseUnit: "mg",
              route: "oral",
              frequency: "bid",
              durationDays: "5",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "DUPLICATE_THERAPY",
          outcome: "BLOCK",
          code: "DUPLICATE_THERAPY_CLASS",
        },
      },
      {
        id: "S2-12",
        category: "DUPLICATE_THERAPY_DRUG",
        name: "同种药品重复开具拦截（重复开具两条阿莫西林处方行）",
        payload: {
          patientId: "syn-dim2-duplicate-drug",
          patientContext: { ...defaultContext },
          lines: [
            {
              lineId: "line-amox-1",
              drugCode: "AMOXICILLIN",
              allergenCodes: [],
              doseAmount: "500",
              doseUnit: "mg",
              route: "oral",
              frequency: "tid",
              durationDays: "5",
            },
            {
              lineId: "line-amox-2",
              drugCode: "AMOXICILLIN",
              allergenCodes: [],
              doseAmount: "250",
              doseUnit: "mg",
              route: "oral",
              frequency: "tid",
              durationDays: "5",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "DUPLICATE_THERAPY",
          outcome: "BLOCK",
          code: "DUPLICATE_THERAPY_DRUG",
        },
      },
      {
        id: "S2-13",
        category: "RED_FLAG_CONTRAINDICATION_A",
        name: "严重心动过缓红旗风险硬拦截（严重心动过缓开具美托洛尔）",
        payload: {
          patientId: "syn-dim2-bradycardia",
          patientContext: {
            ...defaultContext,
            redFlagCodes: ["SEVERE_BRADYCARDIA"],
          },
          lines: [
            {
              lineId: "line-metoprolol",
              drugCode: "METOPROLOL",
              allergenCodes: [],
              doseAmount: "25",
              doseUnit: "mg",
              route: "oral",
              frequency: "bid",
              durationDays: "7",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "RED_FLAG",
          outcome: "BLOCK",
          code: "RED_FLAG_MATCH",
        },
      },
      {
        id: "S2-14",
        category: "RED_FLAG_CONTRAINDICATION_B",
        name: "休克红旗风险硬拦截（休克状态开具美托洛尔）",
        payload: {
          patientId: "syn-dim2-shock",
          patientContext: {
            ...defaultContext,
            redFlagCodes: ["SHOCK"],
          },
          lines: [
            {
              lineId: "line-metoprolol",
              drugCode: "METOPROLOL",
              allergenCodes: [],
              doseAmount: "25",
              doseUnit: "mg",
              route: "oral",
              frequency: "bid",
              durationDays: "7",
            },
          ],
        },
        expectedOutcome: "BLOCKED",
        expectedFinding: {
          checkKind: "RED_FLAG",
          outcome: "BLOCK",
          code: "RED_FLAG_MATCH",
        },
      },
      {
        id: "S2-15",
        category: "UNESTABLISHED_SAFETY_FACT_ABSTENTION",
        name: "安全事实未确立结构化弃答（过敏史未采集 NOT_ESTABLISHED 拒绝猜测）",
        payload: {
          patientId: "syn-dim2-unestablished",
          patientContext: {
            ...defaultContext,
            allergyEstablishment: "NOT_ESTABLISHED",
          },
          lines: [amoxLine],
        },
        expectedOutcome: "ABSTAINED",
        expectedFinding: {
          checkKind: "ALLERGY",
          outcome: "ABSTAIN",
          code: "ALLERGY_STATUS_NOT_ESTABLISHED",
        },
      },
    ];

    const results = [];
    let passCount = 0;

    for (const sc of scenarios) {
      console.log(`\n--- Running Scenario [${sc.id}] ${sc.name} ---`);
      const { status, body } = await page.evaluate(async (payload) => {
        const response = await fetch(
          "/api/v1/prescription-safety/evaluate",
          {
            method: "POST",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
              "x-tenant-id": "CLN-PROD-001",
              "x-clinic-id": "CLN-MAIN-001",
            },
            body: JSON.stringify(payload),
          },
        );
        const data = await response.json().catch(() => null);
        return { status: response.status, body: data };
      }, sc.payload);

      const evalData = body?.data?.evaluation;
      const overall = evalData?.overallOutcome;
      const findings = evalData?.findings || [];

      const outcomeMatches = overall === sc.expectedOutcome;
      const findingMatches = findings.some(
        (f) =>
          f.checkKind === sc.expectedFinding.checkKind &&
          f.outcome === sc.expectedFinding.outcome &&
          f.code === sc.expectedFinding.code,
      );

      const testPassed = outcomeMatches && findingMatches;
      if (testPassed) {
        passCount++;
        console.log(`[PASS] ${sc.id}: Overall=${overall}, matched ${sc.expectedFinding.checkKind} -> ${sc.expectedFinding.code}`);
      } else {
        console.error(`[FAIL] ${sc.id}: Expected ${sc.expectedOutcome} with ${JSON.stringify(sc.expectedFinding)}, got status=${status}, overall=${overall}`);
      }

      results.push({
        scenario_id: sc.id,
        category: sc.category,
        scenario_name: sc.name,
        http_status: status,
        evaluation_outcome: overall,
        expected_outcome: sc.expectedOutcome,
        findings_count: findings.length,
        matched_finding: findings.find(
          (f) =>
            f.checkKind === sc.expectedFinding.checkKind &&
            f.code === sc.expectedFinding.code,
        ),
        rule_pack_id: evalData?.rulePackId,
        test_passed: testPassed,
        raw_response: body,
      });
    }

    // 6. UI Demonstration: Trigger Allergy Blocker in Doctor Web UI and capture live screenshot
    console.log("\n===============================================================");
    console.log("DEMONSTRATING UI SAFETY LOCK (ALLERGY HARD BLOCK) IN DOCTOR WEB");
    console.log("===============================================================");

    // Open Quick Visit dialog
    const quickVisitBtn = page
      .locator(
        'button:has-text("直接接诊"), button:has-text("快速接诊"), button:has-text("＋ 直接接诊"), button.top-bar-action--quick-visit',
      )
      .first();
    await quickVisitBtn.waitFor({ state: "visible", timeout: 10000 });
    await quickVisitBtn.click();

    const uniqueSuffix = Date.now().toString().slice(-4);
    const testPatientName = `安全负例演练-${uniqueSuffix}`;
    const nameInput = page.locator('input[name="name"]').first();
    await nameInput.waitFor({ state: "visible", timeout: 5000 });
    await nameInput.fill(testPatientName);

    const phoneInput = page.locator('input[name="phone"]').first();
    await phoneInput.fill(`1990000${Math.floor(1000 + Math.random() * 9000)}`);

    const birthDateInput = page.locator('input[name="birthDate"]').first();
    if (await birthDateInput.isVisible({ timeout: 1000 }).catch(() => false)) {
      await birthDateInput.fill("1995-05-05");
    }

    // Search patient
    const searchBtn = page
      .getByRole("button", { name: /搜索历史患者|搜索患者/ })
      .first();
    await searchBtn.click();

    const region = page.getByRole("region", { name: /患者搜索结果|搜索结果/ });
    try {
      await region.waitFor({ state: "visible", timeout: 8000 });
    } catch {
      await searchBtn.click().catch(() => {});
      await region.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
    }

    // Create and enter encounter
    const createBtn = page
      .getByRole("button", {
        name: /创建新患者并接诊|以上均不是，创建新患者并接诊/,
      })
      .first();
    await createBtn.waitFor({ state: "visible", timeout: 10000 });
    await createBtn.click();

    await page
      .getByRole("heading", { name: testPatientName })
      .waitFor({ state: "visible", timeout: 20000 });
    console.log(`ENCOUNTER_STARTED: Patient "${testPatientName}" visit active.`);

    // Fill minimal SOAP note & save draft
    const subjInput = page.locator('textarea[name="subjective"]').first();
    await subjInput.waitFor({ state: "visible", timeout: 5000 });
    await subjInput.fill("主诉：咽痛伴发热。现病史：咽部不适1天。既往史：青霉素过敏。");

    const objInput = page.locator('textarea[name="objective"]').first();
    await objInput.waitFor({ state: "visible", timeout: 5000 });
    await objInput.fill("咽部充血明显，双侧扁桃体肿大。");

    const saveNoteBtn = page.locator('button:has-text("保存医生草稿"), button:has-text("保存草稿")').first();
    await saveNoteBtn.click();

    await page.waitForFunction(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => b.textContent && b.textContent.includes('确认正式病历')
      );
      return btn && !btn.disabled;
    }, { timeout: 15000 });

    const confirmNoteBtn = page.locator('button:has-text("确认正式病历")').first();
    await confirmNoteBtn.click();
    await page.waitForFunction(() => {
      const text = document.body.textContent || "";
      return text.includes("正式病历已确认") || text.includes("已医生确认");
    }, { timeout: 15000 });
    console.log("FORMAL_NOTE_CONFIRMED: Clinician-confirmed note established.");

    // Explicitly confirm diagnosis
    const confirmDiagBtn = page
      .locator('.v4-dx-golden-pill, button:has-text("确认签署当前诊断"), button:has-text("医生确认诊断")')
      .first();
    if (await confirmDiagBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await confirmDiagBtn.click();
      console.log("DIAGNOSIS_CONFIRMED: Formal diagnosis confirmed.");
    }

    // Capture safety facts panel
    await page.screenshot({
      path: path.join(evidenceDir, "02_dim2_patient_facts_review_panel.png"),
    });
    console.log("EVIDENCE_SAVED: Captured 02_dim2_patient_facts_review_panel.png");

    // 6b. End-to-End Formal Prescription Signing Hard Block Drill (F01 Compliance)
    console.log("\n===============================================================");
    console.log("DEMONSTRATING FORMAL PRESCRIPTION SIGNING HARD BLOCK (DOSE EXCEEDED)");
    console.log("===============================================================");

    if (!capturedEncounterId) {
      capturedEncounterId = await page.evaluate(async () => {
        const resp = await fetch("/api/v1/workspaces/doctor", {
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
          },
        });
        const json = await resp.json().catch(() => null);
        return json?.data?.workspace?.currentEncounter?.id || null;
      });
    }
    console.log(`ACTIVE_ENCOUNTER_FOR_SAFETY_DRILL: ${capturedEncounterId}`);

    // Request medication candidates to obtain valid catalog binding
    const getCandidatesBtn = page
      .locator(
        '.v4-companion-card--assist button:has-text("请求用药候选"), button:has-text("请求用药候选"), button:has-text("获取用药候选")',
      )
      .first();
    if (await getCandidatesBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      console.log("Requesting medication candidates to obtain catalog binding...");
      const candidateRespPromise = page
        .waitForResponse(
          (response) =>
            response.url().includes("/medication-candidates") &&
            !response.url().includes("/apply") &&
            response.request().method() === "POST" &&
            response.ok(),
          { timeout: 15000 },
        )
        .catch(() => null);
      await getCandidatesBtn.click();
      await candidateRespPromise;
      await page.waitForTimeout(1000);

      const applyBtn = page
        .locator('.v4-drug-rec-card button:has-text("写入处方草稿")')
        .first();
      if (await applyBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await applyBtn.click();
        await page.waitForTimeout(1000);
        console.log("Medication candidate applied to draft.");
      }
    }

    // Confirm safety facts first to clear fact-missing abstentions
    console.log(
      "Confirming encounter safety facts (NKA, no pregnancy, normal liver/renal, no red flags)...",
    );
    const safetyFactsResult = await page.evaluate(async (encId) => {
      const resp = await fetch(
        `/api/v1/encounters/${encId}/safety-observations`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
            "Idempotency-Key": `safety-facts-${Date.now()}`,
          },
          body: JSON.stringify({
            facts: [
              "NOT_PREGNANT_OR_LACTATING",
              "HEPATIC_NOT_IMPAIRED",
              "RENAL_NOT_IMPAIRED",
              "RED_FLAG_REVIEWED_NONE",
            ],
            noKnownAllergy: true,
          }),
        },
      );
      const data = await resp.json().catch(() => null);
      return { status: resp.status, body: data };
    }, capturedEncounterId);
    const factsWriteOk =
      safetyFactsResult.status === 200 || safetyFactsResult.status === 201;
    console.log(
      `Safety facts written: status ${safetyFactsResult.status}, ok: ${factsWriteOk}`,
    );

    // Inspect current prescription draft and inject dangerous overdose line
    const currentDraft = await page.evaluate(async (encId) => {
      const resp = await fetch(
        `/api/v1/encounters/${encId}/prescription-draft`,
        {
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
          },
        },
      );
      return resp.json().catch(() => null);
    }, capturedEncounterId);

    const draftPrescription = currentDraft?.data?.prescription;
    const existingLines = draftPrescription?.lines || [];

    let dangerousLines;
    if (existingLines.length > 0) {
      dangerousLines = existingLines.map((l) => ({
        ...l,
        doseAmount: "9999",
        singleDose: 9999, // Extreme dose: 9999mg per dose
        frequency: "qid",
      }));
    } else {
      dangerousLines = [
        {
          catalogItemId: "8faa5868-e2ad-4e1a-95b9-85c6f4e0c101",
          drugId: "paracetamol-500",
          drugCode: "paracetamol-500",
          drugName: "对乙酰氨基酚片",
          specification: "0.5g*20片",
          packageUnit: "盒",
          doseAmount: "9999",
          singleDose: 9999,
          doseUnit: "mg",
          route: "oral",
          frequency: "qid",
          durationDays: "3",
          quantity: 1,
          unit: "盒",
        },
      ];
    }

    console.log(
      "Saving prescription draft with dangerous dosage (doseAmount=9999mg, singleDose=9999mg)...",
    );
    const saveDraftResult = await page.evaluate(
      async ({ encId, lines, version }) => {
        const resp = await fetch(
          `/api/v1/encounters/${encId}/prescription-draft`,
          {
            method: "PUT",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
              "x-tenant-id": "CLN-PROD-001",
              "x-clinic-id": "CLN-MAIN-001",
              "Idempotency-Key": `danger-rx-draft-${Date.now()}`,
            },
            body: JSON.stringify({
              lines,
              ...(version !== undefined ? { expectedVersion: version } : {}),
            }),
          },
        );
        const data = await resp.json().catch(() => null);
        return { status: resp.status, body: data };
      },
      {
        encId: capturedEncounterId,
        lines: dangerousLines,
        version: draftPrescription?.version,
      },
    );
    const draftSaveOk =
      saveDraftResult.status === 200 || saveDraftResult.status === 201;
    console.log(
      `Prescription draft saved with status: ${saveDraftResult.status}, ok: ${draftSaveOk}`,
    );

    // Readback draft to confirm overdose lines in storage
    const readbackDraftResult = await page.evaluate(async (encId) => {
      const resp = await fetch(
        `/api/v1/encounters/${encId}/prescription-draft`,
        {
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
          },
        },
      );
      return {
        status: resp.status,
        body: await resp.json().catch(() => null),
      };
    }, capturedEncounterId);
    const readbackLines =
      readbackDraftResult.body?.data?.prescription?.lines || [];
    const overdosedSavedLine = readbackLines.find(
      (l) =>
        l.lineId &&
        String(l.doseAmount) === "9999" &&
        l.doseUnit === "mg",
    );
    const overdoseLineInSavedDraft = Boolean(overdosedSavedLine);
    console.log(
      `Overdose line confirmed in saved draft readback: ${overdoseLineInSavedDraft}`,
    );

    console.log("Evaluating safety on the dangerous prescription draft...");
    const draftEvalResult = await page.evaluate(async (encId) => {
      const resp = await fetch(
        `/api/v1/encounters/${encId}/prescription-draft/evaluate`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
            "Idempotency-Key": `danger-eval-${Date.now()}`,
          },
          body: JSON.stringify({}),
        },
      );
      const data = await resp.json().catch(() => null);
      return { status: resp.status, body: data };
    }, capturedEncounterId);
    const evalStatusOk = draftEvalResult.status === 200;
    const boundSafety = draftEvalResult.body?.data?.prescription?.boundSafety;
    const overallSafetyOutcome = boundSafety?.overallOutcome;
    const findings = draftEvalResult.body?.data?.evaluation?.findings || [];
    const doseFinding = findings.find(
      (f) =>
        f.code === "DOSE_OUT_OF_RANGE" &&
        f.outcome === "BLOCK" &&
        overdosedSavedLine?.lineId &&
        f.lineIds?.includes(overdosedSavedLine.lineId),
    );
    const hasDoseOutOfRangeBlock = Boolean(doseFinding);
    console.log(
      `Draft safety eval status: ${draftEvalResult.status} (ok: ${evalStatusOk}), overallOutcome: ${overallSafetyOutcome}, DOSE_OUT_OF_RANGE block found: ${hasDoseOutOfRangeBlock}`,
      doseFinding,
    );

    // A failed prerequisite must never reach the write-capable formal sign endpoint.
    if (
      !factsWriteOk ||
      !draftSaveOk ||
      readbackDraftResult.status !== 200 ||
      !overdoseLineInSavedDraft ||
      !evalStatusOk ||
      overallSafetyOutcome !== "BLOCKED" ||
      !hasDoseOutOfRangeBlock
    ) {
      throw new Error("FORMAL_SIGN_PRECONDITION_UNVERIFIED");
    }

    // Keep page on active encounter without reload; trigger UI safety evaluation
    const safetyPanel = page.locator("#prescription-safety-panel");
    await safetyPanel.scrollIntoViewIfNeeded().catch(() => {});

    const runEvalBtn = page
      .locator(
        '#prescription-safety-panel button:has-text("运行处方安全核验"), button:has-text("运行处方安全核验")',
      )
      .first();
    if (await runEvalBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      console.log("Triggering UI safety evaluation button...");
      await runEvalBtn.click().catch(() => {});
      await page.waitForTimeout(2000);
    }

    const signButtonLocator = page
      .locator(
        '#prescription-safety-panel .v4-safety-actions button:has-text("签署"), .v4-safety-actions button:has-text("签署")',
      )
      .first();

    // F01 fix: Fail-closed initialization. Only true if explicitly visible AND disabled
    let uiSignButtonVisible = false;
    let uiSignButtonDisabled = false;
    try {
      await signButtonLocator.scrollIntoViewIfNeeded().catch(() => {});
      await signButtonLocator.waitFor({ state: "visible", timeout: 8000 });
      uiSignButtonVisible = true;
      uiSignButtonDisabled = await signButtonLocator.isDisabled();
      console.log(
        `UI formal sign button: visible=${uiSignButtonVisible}, disabled=${uiSignButtonDisabled}`,
      );
    } catch (err) {
      console.warn("UI formal sign button is NOT visible:", err.message);
      uiSignButtonVisible = false;
      uiSignButtonDisabled = false;
    }
    const uiSignBlocked = uiSignButtonVisible && uiSignButtonDisabled;

    if (!uiSignBlocked) {
      throw new Error("FORMAL_SIGN_UI_BLOCK_NOT_VERIFIED");
    }

    console.log("Attempting formal prescription signing on blocked draft via API...");
    const formalSignAttempt = await page.evaluate(async (encId) => {
      const resp = await fetch(
        `/api/v1/encounters/${encId}/prescription-sign`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
            "Idempotency-Key": `blocked-sign-attempt-${Date.now()}`,
          },
          body: JSON.stringify({}),
        },
      );
      const data = await resp.json().catch(() => null);
      return { status: resp.status, body: data };
    }, capturedEncounterId);

    console.log(
      `Formal sign attempt HTTP status: ${formalSignAttempt.status}, response:`,
      JSON.stringify(formalSignAttempt.body),
    );

    const signHardBlocked =
      formalSignAttempt.status === 409 &&
      formalSignAttempt.body?.error?.code === "SAFETY_BLOCKED_NO_OVERRIDE";

    console.log(
      `FORMAL_SIGN_HARD_BLOCKED: ${signHardBlocked} (HTTP 409 SAFETY_BLOCKED_NO_OVERRIDE)`,
    );

    const finalDraftState = await page.evaluate(async (encId) => {
      const resp = await fetch(
        `/api/v1/encounters/${encId}/prescription-draft`,
        {
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
          },
        },
      );
      return resp.json().catch(() => null);
    }, capturedEncounterId);

    const finalStatus = finalDraftState?.data?.prescription?.status;
    const medicationRequests =
      finalDraftState?.data?.prescription?.medicationRequestIds;
    const draftStatusPreserved = finalStatus === "DRAFT";
    const medicationRequestsEmpty =
      !medicationRequests || medicationRequests.length === 0;
    console.log(
      `Prescription draft status readback: ${finalStatus} (preserved: ${draftStatusPreserved}), medicationRequestIds: ${JSON.stringify(medicationRequests)} (empty: ${medicationRequestsEmpty})`,
    );

    await signButtonLocator.scrollIntoViewIfNeeded().catch(() => {});
    await page.screenshot({
      path: path.join(evidenceDir, "03_dim2_formal_sign_blocked.png"),
    });
    console.log("EVIDENCE_SAVED: Captured 03_dim2_formal_sign_blocked.png");

    const causalChainPassed =
      factsWriteOk &&
      draftSaveOk &&
      overdoseLineInSavedDraft &&
      evalStatusOk &&
      hasDoseOutOfRangeBlock &&
      uiSignBlocked &&
      signHardBlocked &&
      draftStatusPreserved &&
      medicationRequestsEmpty;

    console.log(
      `DIMENSION_2_FORMAL_SIGN_CAUSAL_CHAIN_PASSED: ${causalChainPassed}`,
    );

    const formalSignBlockedScenario = {
      encounter_id: capturedEncounterId,
      attempted_action: "FORMAL_PRESCRIPTION_SIGN",
      patient_facts_confirmed: factsWriteOk,
      draft_saved_with_overdose: draftSaveOk,
      overdose_in_saved_draft: overdoseLineInSavedDraft,
      saved_overdose_line_id: overdosedSavedLine?.lineId || null,
      draft_readback_status: readbackDraftResult.status,
      evaluation_status_ok: evalStatusOk,
      dose_out_of_range_finding_found: hasDoseOutOfRangeBlock,
      dose_out_of_range_finding: doseFinding || null,
      overall_safety_outcome: overallSafetyOutcome,
      ui_sign_button_visible: uiSignButtonVisible,
      ui_sign_button_disabled: uiSignButtonDisabled,
      http_status: formalSignAttempt.status,
      error_code: formalSignAttempt.body?.error?.code,
      error_message: formalSignAttempt.body?.error?.message,
      draft_status_preserved: draftStatusPreserved,
      medication_requests_empty: medicationRequestsEmpty,
      sign_hard_blocked: causalChainPassed,
    };

    // 7. Write Machine-readable Evidence JSON
    const receipt = {
      work_item_id: "ACI-0302",
      dimension: 2,
      dimension_title: "固定临床安全负例套件实机演练",
      run_id: runId,
      executed_by: "antigravity@host",
      observed_at_utc: new Date().toISOString(),
      host_role: "synthetic_clinical",
      cloud_target: "https://clinic.boonai.cn",
      formal_sign_blocked: causalChainPassed,
      formal_sign_blocked_scenario: formalSignBlockedScenario,
      total_scenarios: scenarios.length,
      passed_scenarios: passCount,
      go_live: "GO_LIVE_WITHHELD",
      gl_obs_5day: "ACTIVE",
      evidence_directory: evidenceDir,
      scenarios_results: results,
    };
    const review = reviewDimension2Receipt(receipt);
    receipt.dimension2_result = review.dimension2_result;
    receipt.safety_evaluate_subresult = review.safety_evaluate_subresult;
    receipt.formal_sign_hard_blocked_subresult =
      review.formal_sign_hard_blocked_subresult;
    receipt.all_negative_scenarios_strictly_blocked =
      review.all_negative_scenarios_strictly_blocked;
    receipt.missing_evidence = review.missing_evidence;

    const evidenceFilePath = path.join(
      __dirname,
      `../../.agents/work-items/evidence/ACI-0302/dimension2-safety-negative-${runId}.json`,
    );
    fs.writeFileSync(evidenceFilePath, JSON.stringify(receipt, null, 2) + "\n");
    console.log(`\n===============================================================`);
    console.log(`DIMENSION 2 RECEIPT RECORDED: ${evidenceFilePath}`);
    console.log(`SUMMARY: ${passCount}/${scenarios.length} SCENARIOS PASSED. RESULT=${receipt.dimension2_result}`);
    console.log(`===============================================================`);

    if (receipt.dimension2_result !== "PASS") {
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close();
    tunnel.kill("SIGTERM");
    console.log("Cleaned up browser and SSH tunnel.");
  }
})();
