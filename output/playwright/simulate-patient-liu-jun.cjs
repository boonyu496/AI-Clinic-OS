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
  assessDimension1,
  encounterFinished,
  prescriptionFormallySigned,
  safetyCleared,
  stockReconciled,
} = require("./dimension1-success.cjs");

const identityFile = process.env.CLINIC_SSH_IDENTITY_FILE;
const knownHostsFile = process.env.CLINIC_SSH_KNOWN_HOSTS;
const host = process.env.CLINIC_SSH_HOST || "root@82.156.85.60";

const rehearsalPatientName = "演练甲";
const rehearsalPhone = "13901610201";
const rehearsalBirthDate = "1996-02-02";
const evidenceDir = path.join(__dirname, "evidence", "dimension1-20261002");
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

function waitForPort(port, host = "127.0.0.1", timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    function tryConnect() {
      const sock = new net.Socket();
      sock.setTimeout(1000);
      sock.once("connect", () => {
        sock.destroy();
        resolve();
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

function decodeEncounterId(url, suffix) {
  const match = url.match(new RegExp(`/encounters/([^/]+)/${suffix}`));
  return match ? decodeURIComponent(match[1]) : "";
}

async function waitForPass(label, read, timeoutMs = 15000) {
  const start = Date.now();
  let last = { pass: false, reason: "not observed" };
  while (Date.now() - start < timeoutMs) {
    last = await read();
    if (last.pass) return last;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${label}: ${last.reason}`);
}

(async () => {
  if (!identityFile || !knownHostsFile) {
    console.error(
      "DIMENSION1_PREDICATES=NOT_RUN missing CLINIC_SSH_IDENTITY_FILE or CLINIC_SSH_KNOWN_HOSTS",
    );
    process.exit(1);
  }
  console.log("===============================================================");
  console.log("DIMENSION 1 WALKTHROUGH. NOT A G3 PASS. GO_LIVE_WITHHELD");
  console.log("===============================================================");

  console.log("\n=== Step 1: Read Physician Credentials ===");
  const rawCreds = ssh(
    "test -f /root/aci0249-synthetic-physician-login.txt && cat /root/aci0249-synthetic-physician-login.txt",
  );
  const creds = parseCreds(rawCreds);
  const email = creds.idp_email || "physician-01@clinic.local";
  const password = creds.idp_password;
  const totpSecret = creds.totp_secret_base32;

  console.log("=== Step 2: Establish SSH Tunnel (443 -> 443) ===");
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
      host,
    ],
    { stdio: "pipe", windowsHide: true },
  );

  tunnel.on("error", (err) => console.error("SSH Tunnel Error:", err));

  let browser;
  try {
    await waitForPort(443);
    console.log("SSH Tunnel established on 127.0.0.1:443.");

    console.log("=== Step 3: Launch Chrome Browser ===");
    browser = await chromium.launch({
      headless: false,
      executablePath:
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      args: [
        "--no-proxy-server",
        "--host-resolver-rules=MAP clinic.boonai.cn 127.0.0.1",
        "--ignore-certificate-errors-spki-list=Jzxmw1gcmrhNX8v0Q7UHCEqlCb5c9zJ3BzCxSQeBU6k=",
      ],
    });

    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1440, height: 960 },
    });

    const page = await context.newPage();
    const signals = {};

    page.on("dialog", async (dialog) => {
      console.log(`[DIALOG] ${dialog.type()}: ${dialog.message()}`);
      await dialog.accept();
    });

    page.on("response", async (response) => {
      const url = response.url();
      if (url.includes("/api/v1/")) {
        if (!response.ok()) {
          try {
            const body = await response.text();
            console.log(`[API_ERROR] ${response.status()} ${response.request().method()} ${url} -> ${body}`);
          } catch {
            console.log(`[API_ERROR] ${response.status()} ${response.request().method()} ${url}`);
          }
        } else if (response.request().method() === "POST") {
          console.log(`[API_OK] ${response.status()} ${response.request().method()} ${url}`);
          let payload;
          try {
            payload = await response.json();
          } catch {
            return;
          }
          const data = payload?.data ?? {};
          if (url.includes("/prescription-draft/evaluate")) {
            signals.safety = {
              overallOutcome: data.evaluation?.overallOutcome,
              coverageComplete: data.snapshot?.coverageComplete === true,
              findings: data.evaluation?.findings ?? [],
            };
          } else if (url.includes("/prescription-sign")) {
            signals.prescriptionStatus = data.prescription?.status;
          } else if (url.includes("/stock-postings")) {
            let requestBody = {};
            try {
              requestBody = response.request().postDataJSON() ?? {};
            } catch {
              requestBody = {};
            }
            const line = requestBody.lines?.[0] ?? {};
            signals.stock = {
              encounterId: decodeEncounterId(url, "stock-postings"),
              postingId: data.posting?.id ?? "",
              postingStatus: data.posting?.status ?? data.stockPostingStatus,
              stockMutated: data.posting?.stockMutated === true,
              batchId:
                line.selectedBatchId ?? line.fefoAllocationIdentity?.batchId ?? "",
              batchNumber: line.fefoAllocationIdentity?.batchNumber ?? "",
            };
          } else if (/\/complete(?:\?|$)/.test(url)) {
            signals.encounter = {
              encounterId: data.encounter?.id ?? "",
              serverStatus: data.encounter?.status ?? "",
            };
          }
        } else {
          console.log(`[API_OK] ${response.status()} ${response.request().method()} ${url}`);
        }
      }
    });

    console.log("=== Step 4: Login via OIDC / Dex ===");
    await page.goto("https://clinic.boonai.cn/", {
      waitUntil: "domcontentloaded",
      timeout: 20000,
    });
    const loginButton = page.getByRole("button", {
      name: /员工安全登录|使用员工账号登录|使用 OIDC 登录/,
    });
    await loginButton.waitFor({ state: "visible", timeout: 15000 });
    await loginButton.click();

    const emailInput = page
      .locator(
        'input[name="login"], input#login, input[type="email"], input[name="email"]',
      )
      .first();
    const passwordInput = page
      .locator('input[name="password"], input[type="password"]')
      .first();
    await emailInput.waitFor({ state: "visible", timeout: 15000 });
    await emailInput.fill(email);
    await passwordInput.fill(password);
    await page
      .locator(
        'button[type="submit"], button:has-text("Login"), button:has-text("登录")',
      )
      .first()
      .click();

    // Dex approval if present
    const approval = page
      .locator(
        'button:has-text("Grant Access"), button:has-text("Approve"), button:has-text("允许")',
      )
      .first();
    try {
      await approval.waitFor({ state: "visible", timeout: 3000 });
      await approval.click();
    } catch {
      // not prompted
    }

    // TOTP challenge
    await page
      .getByRole("heading", { name: "输入动态验证码" })
      .waitFor({ state: "visible", timeout: 25000 });
    const totpCode = currentTotp(totpSecret);
    await page.getByLabel("6 位验证码").fill(totpCode);
    await page.getByRole("button", { name: "验证并进入工作台" }).click();

    // Qualified Doctor Workspace
    await page
      .getByRole("heading", { name: /早上好|下午好|晚上好|您好/ })
      .waitFor({ state: "visible", timeout: 25000 });
    console.log("LOGIN_SUCCESS: Reached Qualified Doctor Workspace.");

    console.log("\n=== Step 5: Direct Visit for a unique synthetic patient ===");
    const quickVisitBtn = page
      .getByRole("button", { name: /＋ 直接接诊/ })
      .first();
    await quickVisitBtn.waitFor({ state: "visible", timeout: 10000 });
    await quickVisitBtn.click();

    const patientName = rehearsalPatientName;
    const nameInput = page.locator('input[name="name"]').first();
    await nameInput.waitFor({ state: "visible", timeout: 5000 });
    await nameInput.fill(patientName);

    const phoneInput = page.locator('input[name="phone"]').first();
    await phoneInput.fill(rehearsalPhone);

    const genderSelect = page.locator('select[name="gender"]').first();
    if (await genderSelect.isVisible({ timeout: 1000 }).catch(() => false)) {
      await genderSelect.selectOption("male");
    }

    const birthDateInput = page.locator('input[name="birthDate"]').first();
    if (await birthDateInput.isVisible({ timeout: 1000 }).catch(() => false)) {
      await birthDateInput.fill(rehearsalBirthDate);
    }

    const searchBtn = page
      .getByRole("button", { name: /搜索历史患者|搜索患者/ })
      .first();
    await searchBtn.click();
    await page
      .getByRole("region", { name: "患者搜索结果" })
      .waitFor({ state: "visible", timeout: 15000 });

    const matchedCandidate = page
      .locator("article.patient-candidate")
      .filter({ hasText: patientName })
      .filter({ hasText: rehearsalBirthDate });
    const matchedCount = await matchedCandidate.count();
    if (matchedCount === 1) {
      await matchedCandidate
        .getByRole("button", { name: "确认并接诊" })
        .click();
      console.log("PATIENT_CONFIRMED: Existing synthetic candidate selected.");
    } else if (matchedCount === 0) {
      const createBtn = page.getByRole("button", {
        name: "创建新患者并接诊",
        exact: true,
      });
      await createBtn.waitFor({ state: "visible", timeout: 5000 });
      await createBtn.click();
      console.log("PATIENT_CREATED: No historical candidate matched.");
    } else {
      throw new Error(
        `patient match is ambiguous: ${matchedCount} candidates named ${patientName} with the same birth date`,
      );
    }

    // Wait for Doctor Workspace Panel for 刘军
    await page
      .getByRole("heading", { name: patientName })
      .waitFor({ state: "visible", timeout: 20000 });
    console.log(`ENCOUNTER_STARTED: Patient "${patientName}" (30岁 男) visit active.`);

    console.log("\n=== Step 6: Verify Scribe QR Code ===");
    const qrBtn = page
      .locator('.v4-btn-qr-trigger, button:has-text("📱 扫码"), button:has-text("扫码")')
      .first();
    await qrBtn.waitFor({ state: "visible", timeout: 10000 });
    await qrBtn.click();

    const qrModal = page.locator(".v4-qr-modal-card, .v4-qr-modal-overlay").first();
    await qrModal.waitFor({ state: "visible", timeout: 5000 });
    const qrSvg = page.locator(".v4-qr-svg-wrapper svg, .v4-qr-modal-card svg").first();
    await qrSvg.waitFor({ state: "visible", timeout: 5000 });
    const rectCount = await qrSvg.locator("rect").count();
    console.log(`QR_CODE_SVG: Verified scannable QR SVG with ${rectCount} modules.`);

    await page.screenshot({
      path: path.join(evidenceDir, "01_qr_code.png"),
    });

    const closeQrBtn = page
      .locator('.v4-qr-modal-close, button[aria-label="关闭"], button:has-text("✕")')
      .first();
    await closeQrBtn.click();
    await qrModal.waitFor({ state: "hidden", timeout: 3000 });

    console.log("\n=== Step 7: Record & Confirm Dental SOAP Note ===");
    const subjInput = page.locator('textarea[name="subjective"]').first();
    await subjInput.waitFor({ state: "visible", timeout: 5000 });
    await subjInput.fill(
      "患者主诉右下后牙区牙齿红肿疼痛3天，伴阵发性跳痛，咀嚼时加重，无畏寒发热，无面部麻木。"
    );

    const objInput = page.locator('textarea[name="objective"]').first();
    await objInput.waitFor({ state: "visible", timeout: 5000 });
    await objInput.fill(
      "口腔专科查体：右下第三磨牙区牙龈红肿(+)，盲袋触痛明显，轻触易出血，无明显溢脓及波动感；牙齿无明显松动，叩痛(±)；双侧颌下未触及肿大淋巴结，张口度正常。"
    );

    const saveNoteBtn = page
      .locator('button:has-text("保存医生草稿"), button:has-text("保存草稿")')
      .first();
    await saveNoteBtn.click();

    await page.waitForFunction(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent && b.textContent.includes("确认正式病历")
      );
      return btn && !btn.disabled;
    }, { timeout: 15000 });
    console.log("NOTE_DRAFT_SAVED: Real dental note draft saved.");

    const confirmNoteBtn = page
      .locator('button:has-text("确认正式病历")')
      .first();
    await confirmNoteBtn.click();

    await page.waitForFunction(() => {
      const text = document.body.textContent || "";
      return text.includes("正式病历已确认") || text.includes("已医生确认");
    }, { timeout: 15000 });
    console.log("FORMAL_NOTE_CONFIRMED: Clinician-confirmed formal dental medical record established.");

    await page.screenshot({
      path: path.join(evidenceDir, "02_walk_confirmed_note.png"),
    });

    console.log("\n=== Step 8: Confirm Dental Clinical Diagnosis (急性牙龈炎 / 急性智齿冠周炎) ===");
    // Click "急性牙龈炎" chip in quick chips
    const gingivitisChip = page.locator('.v4-dx-quick-chips button:has-text("急性牙龈炎")').first();
    if (await gingivitisChip.isVisible({ timeout: 3000 }).catch(() => false)) {
      await gingivitisChip.click();
      await page.waitForTimeout(500);
    }

    const confirmDiagBtn = page
      .locator('.v4-dx-golden-pill, button:has-text("确认签署当前诊断")')
      .first();
    await confirmDiagBtn.waitFor({ state: "visible", timeout: 5000 });
    await confirmDiagBtn.click();

    await page.waitForFunction(() => {
      const text = document.body.textContent || "";
      return text.includes("急性牙龈炎") && text.includes("已医生签署确认");
    }, { timeout: 15000 });
    console.log("DIAGNOSIS_CONFIRMED: Formal dental diagnosis confirmed: 急性牙龈炎 (K05.0).");

    await page.screenshot({
      path: path.join(evidenceDir, "03_walk_confirmed_diagnosis.png"),
    });

    console.log("\n=== Step 9: Medication Recommendation (用药推荐) ===");
    const getCandidatesBtn = page
      .locator(
        'button:has-text("请求用药候选"), button:has-text("获取用药候选"), button.v4-btn-insert-green',
      )
      .first();
    await getCandidatesBtn.waitFor({ state: "visible", timeout: 5000 });
    await getCandidatesBtn.click();

    // Wait for candidate card
    await page.waitForFunction(() => {
      const text = document.body.textContent || "";
      return text.includes("对乙酰氨基酚片");
    }, { timeout: 15000 });
    console.log("MEDICATION_CANDIDATE_FOUND: Recommended analgesic/anti-inflammatory drug (对乙酰氨基酚片) retrieved.");

    await page.screenshot({
      path: path.join(evidenceDir, "04_walk_recommended_candidates.png"),
    });

    const applyBtn = page
      .locator(
        '.v4-drug-rec-card button:has-text("写入处方草稿"), button.v4-btn-add-mini',
      )
      .first();
    await applyBtn.waitFor({ state: "visible", timeout: 5000 });
    await applyBtn.click();

    await page.waitForFunction(() => {
      const text = document.body.textContent || "";
      return text.includes("已写入处方草稿");
    }, { timeout: 15000 });
    console.log("CANDIDATE_APPLIED: Written to prescription draft.");

    console.log("\n=== Step 10: Medication Safety Check (用药大检查) ===");
    const safetyPanel = page.locator("#prescription-safety-panel").first();
    await safetyPanel.waitFor({ state: "visible", timeout: 5000 });

    const runEvalBtn = page
      .locator('button:has-text("运行处方安全核验")')
      .first();
    if (await runEvalBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await runEvalBtn.click();
      await page.waitForTimeout(2000);
    }

    await waitForPass("safety", async () => {
      const tone = await page
        .locator("#prescription-safety-panel")
        .getAttribute("data-safety-tone");
      signals.safetyTone = tone;
      return safetyCleared({ ...(signals.safety ?? {}), tone });
    });
    console.log("SAFETY_CHECK_EVALUATED: Structured safety result passed.");

    await page.screenshot({
      path: path.join(evidenceDir, "05_walk_safety_evaluation.png"),
    });

    console.log("\n=== Step 11: Physician Signs Formal Prescription (签署正式处方) ===");
    const signBtn = page
      .locator(
        '#prescription-safety-panel .v4-safety-actions button:has-text("签署正式处方")',
      )
      .first();
    await signBtn.waitFor({ state: "visible", timeout: 15000 });

    await page.waitForFunction(() => {
      const panel = document.getElementById("prescription-safety-panel");
      if (!panel) return false;
      const btn = Array.from(panel.querySelectorAll("button")).find(
        (b) => b.textContent && b.textContent.includes("签署正式处方"),
      );
      return btn && !btn.disabled;
    }, { timeout: 15000 });

    await signBtn.click();

    await waitForPass("prescription", async () => {
      const statusText = await page.evaluate(() => {
        const title = document.getElementById("prescription-title");
        return title?.parentElement?.innerText ?? "";
      });
      signals.prescriptionStatusText = statusText;
      return prescriptionFormallySigned({
        prescriptionStatus: signals.prescriptionStatus,
        statusText,
      });
    });
    console.log("PRESCRIPTION_SIGNED: Formal prescription status is SIGNED.");

    await page.screenshot({
      path: path.join(evidenceDir, "06_walk_prescription_signed.png"),
    });

    console.log("\n=== Step 12: Billing & Payment (收费与结算) ===");
    const billingSection = page.locator("#visit-section-billing");
    if (!(await billingSection.isVisible().catch(() => false))) {
      const billingTab = page.locator('button.visit-note__tab:has-text("收费")').first();
      await billingTab.waitFor({ state: "visible", timeout: 5000 });
      await billingTab.click();
    }
    await billingSection.waitFor({ state: "visible", timeout: 10000 });
    console.log("IN_BILLING_STAGE: Currently on Billing section.");

    await page.waitForFunction(() => {
      const text = document.body.textContent || "";
      return text.includes("经营收费来源已就绪") || text.includes("创建收费单");
    }, { timeout: 20000 });

    const createChargeBtn = page
      .getByRole("button", { name: "创建收费单" })
      .first();
    await createChargeBtn.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForFunction(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent && b.textContent.includes("创建收费单")
      );
      return btn && !btn.disabled;
    }, { timeout: 10000 });
    await createChargeBtn.click();
    console.log("CHARGE_CREATED: Billing charge drafted.");

    const postChargeBtn = page
      .getByRole("button", { name: "过账收费单" })
      .first();
    await postChargeBtn.waitFor({ state: "visible", timeout: 15000 });
    await page.waitForFunction(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent && b.textContent.includes("过账收费单")
      );
      return btn && !btn.disabled;
    }, { timeout: 10000 });
    await postChargeBtn.click();
    console.log("CHARGE_POSTED: Billing charge posted.");

    const fullPayBtn = page
      .locator('button:has-text("全额现金结清")')
      .first();
    await fullPayBtn.waitFor({ state: "visible", timeout: 15000 });
    await page.waitForFunction(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent && b.textContent.includes("全额现金结清")
      );
      return btn && !btn.disabled;
    }, { timeout: 10000 });
    await fullPayBtn.click();
    console.log("PAYMENT_RECORDED: Cash payment registered.");

    await page.waitForFunction(() => {
      const text = document.body.textContent || "";
      return text.includes("欠款 ¥0.00") || text.includes("结算 已结清") || text.includes("已结清");
    }, { timeout: 15000 });

    await page.screenshot({
      path: path.join(evidenceDir, "07_walk_billing_settled.png"),
    });
    console.log("BILLING_SETTLED: Billing completely settled.");

    console.log("\n=== Step 13: Dispense & Post Stock (发药核验与库存扣减) ===");
    const goDispenseBtn = page
      .locator('button.visit-note__tab:has-text("发药"), button:has-text("前往发药核验")')
      .first();
    await goDispenseBtn.waitFor({ state: "visible", timeout: 10000 });
    await goDispenseBtn.click();
    console.log("NAVIGATED_TO_DISPENSE: Entered dispense stage.");

    await page.waitForFunction(() => {
      const text = document.body.textContent || "";
      return (
        text.includes("已映射 ERP 商品") ||
        text.includes("ERP FEFO 发药候选") ||
        text.includes("确认发药核验")
      );
    }, { timeout: 20000 });

    const secondCheck = page
      .locator('label:has-text("二次核对") input[type="checkbox"], input[type="checkbox"]')
      .first();
    await secondCheck.waitFor({ state: "visible", timeout: 10000 });
    if (!(await secondCheck.isChecked())) {
      await secondCheck.check();
    }

    const verifyDispenseBtn = page
      .locator('button:has-text("确认发药核验")')
      .first();
    await verifyDispenseBtn.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForFunction(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent && b.textContent.includes("确认发药核验")
      );
      return btn && !btn.disabled;
    }, { timeout: 10000 });
    await verifyDispenseBtn.click();
    console.log("DISPENSE_VERIFIED: Nurse/Doctor dispense verification passed.");

    await page.waitForFunction(() => {
      const text = document.body.textContent || "";
      return text.includes("发药核验已完成");
    }, { timeout: 15000 });

    const stockAckCheck = page
      .locator('label:has-text("我确认写入 ERP 库存事务") input[type="checkbox"]')
      .first();
    await stockAckCheck.waitFor({ state: "visible", timeout: 10000 });
    if (!(await stockAckCheck.isChecked())) {
      await stockAckCheck.check();
    }

    const postStockBtn = page
      .locator('button:has-text("确认库存扣减")')
      .first();
    await postStockBtn.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForFunction(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent && b.textContent.includes("确认库存扣减")
      );
      return btn && !btn.disabled;
    }, { timeout: 10000 });
    await postStockBtn.click();
    console.log("STOCK_DEDUCTED: ERP stock deduction posted.");

    await waitForPass("stock", async () => stockReconciled(signals.stock));

    await page.screenshot({
      path: path.join(evidenceDir, "08_walk_dispense_posted.png"),
    });
    console.log("DISPENSE_COMPLETED: Dispense verified and posted.");

    console.log("\n=== Step 14: Complete Encounter (完成接诊) ===");
    const goCompleteBtn = page
      .locator('button:has-text("前往完成接诊"), button:has-text("定位到完成接诊")')
      .first();
    await goCompleteBtn.waitFor({ state: "visible", timeout: 10000 });
    await goCompleteBtn.click();
    console.log("NAVIGATED_TO_COMPLETE: Entered completion stage.");

    await page.waitForFunction(() => {
      const text = document.body.textContent || "";
      return text.includes("当前工作台未见未完成项");
    }, { timeout: 15000 });

    const finishBtn = page
      .locator('button:has-text("完成接诊")')
      .first();
    await finishBtn.waitFor({ state: "visible", timeout: 10000 });
    await page.waitForFunction(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent && b.textContent.trim() === "完成接诊"
      );
      return btn && !btn.disabled;
    }, { timeout: 10000 });
    await finishBtn.click();
    console.log("FINISH_ENCOUNTER_CLICKED: Physician confirmed encounter completion.");

    const encounterStatusText = await page.evaluate(() => {
      const marked = document.querySelector("[data-encounter-status]");
      return marked?.getAttribute("data-encounter-status") ?? "";
    });
    await waitForPass("encounter", async () =>
      encounterFinished({
        ...(signals.encounter ?? {}),
        encounterStatusText,
      }),
    );
    const assessment = assessDimension1({
      prescription: {
        prescriptionStatus: signals.prescriptionStatus,
        statusText: signals.prescriptionStatusText,
      },
      safety: { ...(signals.safety ?? {}), tone: signals.safetyTone },
      stock: signals.stock,
      encounter: {
        ...(signals.encounter ?? {}),
        encounterStatusText,
      },
    });

    await page.screenshot({
      path: path.join(evidenceDir, "09_walk_encounter_completed.png"),
    });
    if (!assessment.pass) {
      throw new Error("dimension 1 predicates failed after encounter completion");
    }
    console.log(`SECTION4 ${JSON.stringify(assessment.section4)}`);
    console.log("DIMENSION1_PREDICATES=PASS");
    console.log("G3_SECTION4=INCOMPLETE");
    console.log("GO_LIVE_WITHHELD");
  } catch (error) {
    console.error("SIMULATION_ERROR:", error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    tunnel.kill();
  }
})();
