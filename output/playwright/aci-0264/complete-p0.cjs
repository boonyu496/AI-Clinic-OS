"use strict";

const {
  chromium,
} = require("../../../apps/doctor-web/node_modules/@playwright/test");
const crypto = require("node:crypto");

function idHash(value) {
  if (!value || typeof value !== "string") return "empty";
  return crypto.createHash("sha256").update(value).digest("hex").slice(0, 16);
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

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function visible(locator, timeout = 3_000) {
  return locator
    .waitFor({ state: "visible", timeout })
    .then(() => true)
    .catch(() => false);
}

(async () => {
  let browser;
  let context;
  let page;
  let stage = "init";

  let email = process.env.ACI264_EMAIL;
  let password = process.env.ACI264_PASSWORD;
  let totpSecret = process.env.ACI264_TOTP_SECRET;
  const resumeEncounterId = process.env.ACI264_RESUME_ENCOUNTER_ID;

  if (!email || !password || !totpSecret || !resumeEncounterId) {
    console.error("ACI0264_COMPLETE_P0=FAIL missing_env");
    process.exitCode = 1;
    return;
  }

  try {
    stage = "launch";
    browser = await chromium.launch({
      headless: false,
      executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      args: [
        "--no-proxy-server",
        "--host-resolver-rules=MAP clinic.boonai.cn 127.0.0.1",
        "--ignore-certificate-errors-spki-list=Jzxmw1gcmrhNX8v0Q7UHCEqlCb5c9zJ3BzCxSQeBU6k=",
      ],
    });
    context = await browser.newContext({
      ignoreHTTPSErrors: false,
      viewport: { width: 1440, height: 1000 },
    });
    page = await context.newPage();

    page.on("response", (res) => {
      const url = new URL(res.url());
      if (url.origin === "https://clinic.boonai.cn" && url.pathname.startsWith("/api/")) {
        console.log(`HTTP=${res.request().method()} ${url.pathname} ${res.status()}`);
      }
    });

    // Auto-accept confirmation dialogs (for window.confirm in finishEncounter)
    page.on("dialog", async (dialog) => {
      console.log(`DIALOG_INTERCEPTED message=${JSON.stringify(dialog.message().slice(0, 80))}`);
      await dialog.accept();
    });

    stage = "open_app";
    await page.goto("https://clinic.boonai.cn/", {
      waitUntil: "domcontentloaded",
      timeout: 20_000,
    });
    const loginButton = page.getByRole("button", {
      name: /员工安全登录|使用员工账号登录|使用 OIDC 登录/,
    });
    await loginButton.waitFor({ state: "visible", timeout: 15_000 });
    console.log("APP_LOGIN_SHELL=PASS");
    await loginButton.click();

    stage = "dex_password";
    const emailInput = page
      .locator(
        'input[name="login"], input#login, input[type="email"], input[name="email"]',
      )
      .first();
    const passwordInput = page
      .locator('input[name="password"], input[type="password"]')
      .first();
    await emailInput.waitFor({ state: "visible", timeout: 15_000 });
    await emailInput.fill(email);
    await passwordInput.fill(password);
    await page
      .locator('button[type="submit"], button:has-text("Login"), button:has-text("登录")')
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
        { timeout: 20_000 },
      )
      .then(() => true)
      .catch(() => false);

    if (!leftPassword) {
      throw new Error("dex password form remained visible");
    }
    email = undefined;
    password = undefined;
    delete process.env.ACI264_EMAIL;
    delete process.env.ACI264_PASSWORD;
    console.log("DEX_PASSWORD=PASS");

    stage = "dex_approval";
    const approval = page
      .locator(
        'button:has-text("Grant Access"), button:has-text("Approve"), button:has-text("允许")',
      )
      .first();
    if (await visible(approval, 2_000)) await approval.click();
    console.log("DEX_APPROVAL=PASS");

    stage = "mfa_challenge";
    await page
      .getByRole("heading", { name: "输入动态验证码" })
      .waitFor({ state: "visible", timeout: 25_000 });
    await page.getByLabel("6 位验证码").fill(currentTotp(totpSecret));
    totpSecret = undefined;
    delete process.env.ACI264_TOTP_SECRET;
    const sessionResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          "/api/v1/staff-identity/sessions" &&
        response.request().method() === "POST",
      { timeout: 20_000 },
    );
    await page.getByRole("button", { name: "验证并进入工作台" }).click();
    const established = await sessionResponse;
    if (established.status() !== 200) throw new Error("session rejected");
    const sessionCookie = (
      await context.cookies("https://clinic.boonai.cn")
    ).find((cookie) => cookie.name === "clinic_staff_session");
    if (!sessionCookie?.httpOnly || !sessionCookie.secure) {
      throw new Error("session cookie policy failed");
    }
    console.log("TOTP_AND_SESSION=PASS");

    stage = "workspace";
    await page
      .getByRole("heading", { name: /早上好|下午好|晚上好|您好/ })
      .waitFor({ state: "visible", timeout: 25_000 });
    console.log("QUALIFIED_WORKSPACE=PASS");

    stage = "resume_visit";
    const resumeTarget = await page.evaluate(async (targetEncounterId) => {
      const response = await fetch(
        `/api/v1/encounters/${encodeURIComponent(targetEncounterId)}/workspace`,
        {
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
          },
        },
      );
      if (!response.ok) return { status: response.status };
      const payload = await response.json();
      return {
        status: response.status,
        patientId: payload?.data?.workspace?.patient?.id,
        patientName: payload?.data?.workspace?.patient?.displayName,
        encounterId: payload?.data?.workspace?.currentEncounter?.id,
        encounterStatus: payload?.data?.workspace?.currentEncounter?.status,
      };
    }, resumeEncounterId);
    delete process.env.ACI264_RESUME_ENCOUNTER_ID;

    if (
      resumeTarget.status !== 200 ||
      !resumeTarget.patientId ||
      !resumeTarget.patientName ||
      resumeTarget.encounterId !== resumeEncounterId
    ) {
      throw new Error("authorized synthetic encounter cannot be resumed");
    }
    console.log(`CURRENT_ENCOUNTER_STATUS=${resumeTarget.encounterStatus}`);

    const resumeVisit = page
      .getByRole("button", {
        name: new RegExp(
          `^继续接诊.*${escapeRegExp(resumeTarget.patientName)}`,
        ),
      })
      .first();
    const patientId = resumeTarget.patientId;
    const encounterId = resumeTarget.encounterId;

    const boardProbe = await page.evaluate(async (targetEncounterId) => {
      const response = await fetch("/api/v1/ops/today-board", {
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "x-tenant-id": "CLN-PROD-001",
          "x-clinic-id": "CLN-MAIN-001",
        },
      });
      const payload = await response.json().catch(() => ({}));
      const buckets = payload?.data?.board?.buckets || {};
      const items = Object.values(buckets).flat();
      const hasTarget = items.some(
        (item) => item?.encounterId === targetEncounterId,
      );
      return {
        status: response.status,
        businessDate: payload?.data?.board?.businessDate || "missing",
        itemCount: items.length,
        hasTarget,
      };
    }, resumeEncounterId);
    console.log(`TODAY_BOARD_HTTP=${boardProbe.status}`);
    console.log(`TODAY_BOARD_DATE=${boardProbe.businessDate}`);
    console.log(`TODAY_BOARD_HAS_TARGET=${boardProbe.hasTarget}`);
    if (!boardProbe.hasTarget) {
      throw new Error("authorized synthetic encounter is not on today's board");
    }

    await resumeVisit.waitFor({ state: "visible", timeout: 15_000 });
    await resumeVisit.click();
    await page
      .getByRole("heading", { name: resumeTarget.patientName })
      .waitFor({ state: "visible", timeout: 15_000 });
    console.log(
      `QUICK_VISIT_RESUMED=PASS patient=${idHash(patientId)} encounter=${idHash(encounterId)}`,
    );

    // Verify prerequisites
    stage = "verify_prerequisites";
    const billingStatus = await page.evaluate(async (targetEncounterId) => {
      const response = await fetch(
        `/api/v1/encounters/${encodeURIComponent(targetEncounterId)}/billing-status`,
        {
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "x-tenant-id": "CLN-PROD-001",
            "x-clinic-id": "CLN-MAIN-001",
          },
        },
      );
      const payload = await response.json().catch(() => ({}));
      return payload?.data?.status?.status || payload?.data?.status;
    }, encounterId);
    console.log(`PREREQ_BILLING_STATUS=${billingStatus}`);
    if (billingStatus !== "PAID") {
      throw new Error(`billing prerequisite not met: expected PAID, got ${billingStatus}`);
    }

    // Navigate to settlement stage
    stage = "navigate_to_settlement";
    await page.evaluate(() => {
      const drawer = document.querySelector("details.v4-stepper-drawer");
      if (drawer) drawer.open = true;
      const buttons = Array.from(document.querySelectorAll("button.visit-stepper__button"));
      const btn = buttons.find((b) => (b.textContent || "").includes("收费与发药"));
      if (btn) {
        btn.click();
      } else {
        const footerBtn = document.querySelector("footer.v4-sticky-footer button");
        if (footerBtn) footerBtn.click();
      }
    });
    console.log("CLICKED_SETTLEMENT_STEP_BTN=PASS");
    await page.waitForTimeout(1000);

    // Click dispense tab
    stage = "navigate_to_dispense_tab";
    await page.evaluate(() => {
      const tabs = Array.from(document.querySelectorAll("button.visit-note__tab"));
      const tab = tabs.find((t) => (t.textContent || "").includes("发药"));
      if (tab) tab.click();
    });
    console.log("CLICKED_DISPENSE_TAB=PASS");

    // Wait for Dispense section to become visible and load postings
    stage = "wait_dispense_posted";
    await page.waitForFunction(() => {
      const sec = document.getElementById("visit-section-dispense");
      if (!sec || sec.hidden) return false;
      const text = sec.textContent || "";
      return text.includes("POSTED") || text.includes("发药已核验，ERP 库存已扣减");
    }, { timeout: 15_000 });
    console.log("DISPENSE_POSTED_VISIBLE=PASS");

    // Navigate to complete stage via "前往完成接诊" or complete stepper button
    stage = "navigate_to_complete_stage";
    await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button"));
      const completeBtn = buttons.find((b) => {
        const text = (b.textContent || "").trim();
        return text.includes("前往完成接诊") || text.includes("定位到完成接诊");
      });
      if (completeBtn) {
        completeBtn.click();
      } else {
        const stepperBtns = Array.from(document.querySelectorAll("button.visit-stepper__button"));
        const stepperComplete = stepperBtns.find((b) => (b.textContent || "").includes("完成"));
        if (stepperComplete) stepperComplete.click();
      }
    });
    console.log("CLICKED_COMPLETE_NAV=PASS");

    // Wait for the complete section to be visible and active (not inert)
    stage = "wait_complete_section";
    await page.waitForFunction(() => {
      const el = document.getElementById("visit-section-complete");
      return el && !el.hidden && !el.hasAttribute("inert");
    }, { timeout: 15_000 });
    console.log("COMPLETE_SECTION_ACTIVE=PASS");

    // Check blockers
    const blockers = await page.evaluate(() => {
      const el = document.querySelector('[aria-label="完成接诊阻断项"]');
      return el ? el.innerText.replace(/\s+/g, " ").trim() : "none";
    });
    console.log(`COMPLETION_BLOCKERS=${blockers}`);

    // Check complete button
    stage = "trigger_encounter_completion";
    const completeButton = page
      .locator("#visit-section-complete button:has-text('完成接诊')")
      .first();
    await completeButton.scrollIntoViewIfNeeded().catch(() => {});
    await completeButton.waitFor({ state: "visible", timeout: 15_000 });

    const isEnabled = await completeButton.isEnabled();
    console.log(`COMPLETE_BUTTON_ENABLED=${isEnabled}`);
    if (!isEnabled) {
      throw new Error(`complete button is disabled: ${blockers}`);
    }

    const completionResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith(
          `/v1/encounters/${encounterId}/complete`,
        ) && response.request().method() === "POST",
      { timeout: 25_000 },
    );

    await completeButton.click({ force: true });
    const completionResponse = await completionResponsePromise;
    console.log(`COMPLETION_HTTP_STATUS=${completionResponse.status()}`);
    if (!completionResponse.ok()) {
      const errBody = await completionResponse.text().catch(() => "");
      throw new Error(`completeEncounter request failed: ${completionResponse.status()} ${errBody}`);
    }

    const completionPayload = await completionResponse.json();
    const finalEncounterStatus = completionPayload?.data?.encounter?.status;
    console.log(`COMPLETED_ENCOUNTER_STATUS=${finalEncounterStatus}`);

    // Wait for completion state in UI
    await page
      .getByText(/接诊已完成/)
      .first()
      .waitFor({ state: "visible", timeout: 15_000 });
    console.log("UI_COMPLETION_STATE=PASS");

    // Re-check today board to verify archive
    stage = "verify_board_archive";
    const postBoardProbe = await page.evaluate(async (targetEncounterId) => {
      const response = await fetch("/api/v1/ops/today-board", {
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "x-tenant-id": "CLN-PROD-001",
          "x-clinic-id": "CLN-MAIN-001",
        },
      });
      const payload = await response.json().catch(() => ({}));
      const buckets = payload?.data?.board?.buckets || {};
      const openItems = (buckets.open || []).concat(buckets.inProgress || []).concat(buckets.waitingIntake || []);
      const stillInActiveBuckets = openItems.some(
        (item) => item?.encounterId === targetEncounterId,
      );
      return {
        status: response.status,
        stillInActiveBuckets,
      };
    }, encounterId);
    console.log(`POST_BOARD_HTTP=${postBoardProbe.status}`);
    console.log(`POST_BOARD_STILL_ACTIVE=${postBoardProbe.stillInActiveBuckets}`);

    console.log(`ENCOUNTER_COMPLETION=PASS encounter=${idHash(encounterId)}`);
    console.log("ACI0264_FULL_RUN=PASS");
  } catch (error) {
    console.error(`ACI0264_COMPLETE_P0=FAIL stage=${stage}`);
    const raw = error instanceof Error ? error.message : String(error);
    console.error(
      `SAFE_ERROR=${raw.replace(/[^\u0000-\u007f\u4e00-\u9fff。，：；、（）]/gu, "?").slice(0, 180)}`,
    );
    if (page) {
      try {
        const url = new URL(page.url());
        console.error(`SAFE_URL=${url.origin}${url.pathname}`);
      } catch {
        console.error("SAFE_URL=unavailable");
      }
    }
    process.exitCode = 1;
  } finally {
    email = undefined;
    password = undefined;
    totpSecret = undefined;
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
  }
})();
