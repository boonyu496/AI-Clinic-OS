const {
  chromium,
} = require("../../../apps/doctor-web/node_modules/@playwright/test");
const crypto = require("node:crypto");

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
    bytes.push(Number.parseInt(bits.slice(offset, offset + 8), 2));
  }
  return Buffer.from(bytes);
}

function currentTotp(secret) {
  const counter = Math.floor(Date.now() / 1000 / 30);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = crypto
    .createHmac("sha1", decodeBase32(secret))
    .update(message)
    .digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

function idHash(value) {
  if (!value) return "missing";
  return crypto.createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function redactedPath(pathname) {
  return pathname.replace(
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/giu,
    ":id",
  );
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

async function visible(locator, timeout = 10_000) {
  return locator.isVisible({ timeout }).catch(() => false);
}

(async () => {
  let email = process.env.ACI261_EMAIL;
  let password = process.env.ACI261_PASSWORD;
  let totpSecret = process.env.ACI261_TOTP_SECRET;
  const resumeEncounterId = process.env.ACI261_RESUME_ENCOUNTER_ID;
  if (!email || !password || !totpSecret || !resumeEncounterId) {
    throw new Error("isolated credential environment is incomplete");
  }

  let stage = "launch";
  let browser;
  let context;
  let page;
  try {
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
    context = await browser.newContext({
      ignoreHTTPSErrors: false,
      viewport: { width: 1440, height: 1000 },
    });
    page = await context.newPage();

    page.on("response", (response) => {
      const url = new URL(response.url());
      if (
        url.origin === "https://clinic.boonai.cn" &&
        url.pathname.startsWith("/api/")
      ) {
        console.log(
          `HTTP=${response.request().method()} ${redactedPath(url.pathname)} ${response.status()}`,
        );
      }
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
      const dexState = await page.evaluate(() => {
        const text = (document.body?.innerText || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 280);
        const errors = [...document.querySelectorAll(".error, .alert, [role=alert]")]
          .map((el) => (el.textContent || "").trim())
          .filter(Boolean)
          .slice(0, 5);
        return { text, errors };
      });
      console.error(`DEX_VISIBLE=${dexState.text}`);
      console.error(`DEX_ERRORS=${JSON.stringify(dexState.errors)}`);
      throw new Error("dex password form remained visible");
    }
    email = undefined;
    password = undefined;
    delete process.env.ACI261_EMAIL;
    delete process.env.ACI261_PASSWORD;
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
    delete process.env.ACI261_TOTP_SECRET;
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
      .getByRole("heading", { name: /早上好/ })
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
      };
    }, resumeEncounterId);
    delete process.env.ACI261_RESUME_ENCOUNTER_ID;
    if (
      resumeTarget.status !== 200 ||
      !resumeTarget.patientId ||
      !resumeTarget.patientName ||
      resumeTarget.encounterId !== resumeEncounterId
    ) {
      throw new Error("authorized synthetic encounter cannot be resumed");
    }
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
      const kinds = items.map((item) => item?.kind || "missing");
      const hasTarget = items.some(
        (item) => item?.encounterId === targetEncounterId,
      );
      const continueLabels = [...document.querySelectorAll("button")]
        .map((button) =>
          (button.getAttribute("aria-label") || button.innerText || "")
            .replace(/\s+/g, " ")
            .trim(),
        )
        .filter((label) => label.includes("继续接诊"))
        .map((label) => label.slice(0, 80));
      return {
        status: response.status,
        businessDate: payload?.data?.board?.businessDate || "missing",
        itemCount: items.length,
        kinds,
        hasTarget,
        continueLabels,
      };
    }, resumeEncounterId);
    console.log(`TODAY_BOARD_HTTP=${boardProbe.status}`);
    console.log(`TODAY_BOARD_DATE=${boardProbe.businessDate}`);
    console.log(`TODAY_BOARD_ITEMS=${boardProbe.itemCount}`);
    console.log(`TODAY_BOARD_KINDS=${JSON.stringify(boardProbe.kinds)}`);
    console.log(`TODAY_BOARD_HAS_TARGET=${boardProbe.hasTarget}`);
    console.log(`CONTINUE_LABELS=${JSON.stringify(boardProbe.continueLabels)}`);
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
      const raw = payload?.data?.status;
      return {
        http: response.status,
        status:
          typeof raw === "string"
            ? raw
            : raw && typeof raw.status === "string"
              ? raw.status
              : "missing",
      };
    }, encounterId);
    console.log(
      `BILLING_STATUS_HTTP=${billingStatus.http} status=${billingStatus.status}`,
    );

    stage = "billing_nav";
    await page.getByRole("button", { name: "收费发药" }).click();
    const billingNav = page.getByRole("button", { name: /^收费$/ });
    if (await visible(billingNav, 5_000)) await billingNav.click();
    if (billingStatus.status === "PAID") {
      console.log("BILLING=ALREADY_PAID skip_create_post_pay");
    } else {
      const openBilling = page.getByRole("button", {
        name: "办理接诊收费 / 查看单据",
      });
      if (await visible(openBilling, 5_000)) await openBilling.click();
      await page
        .getByText("经营收费来源已就绪")
        .waitFor({ state: "visible", timeout: 15_000 });

      stage = "billing_create";
      const chargeResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith("/v1/billing/charges") &&
          response.request().method() === "POST",
        { timeout: 20_000 },
      );
      await page.getByRole("button", { name: "创建收费单" }).click();
      const chargeCreated = await chargeResponse;
      if (!chargeCreated.ok()) throw new Error("charge creation failed");
      const chargePayload = await chargeCreated.json();
      const chargeId = chargePayload?.data?.charge?.id;
      if (!chargeId) throw new Error("missing charge id");

      stage = "billing_post";
      const postCharge = page.getByRole("button", { name: "过账收费单" });
      await postCharge.waitFor({ state: "visible", timeout: 10_000 });
      const postResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith(
            `/v1/billing/charges/${chargeId}/post`,
          ) && response.request().method() === "POST",
        { timeout: 20_000 },
      );
      await postCharge.click();
      const posted = await postResponse;
      if (!posted.ok()) throw new Error("charge posting failed");

      stage = "billing_pay";
      const payInFull = page.getByRole("button", { name: /全额现金结清/ });
      await payInFull.waitFor({ state: "visible", timeout: 10_000 });
      const payResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith(
            `/v1/billing/charges/${chargeId}/payments`,
          ) && response.request().method() === "POST",
        { timeout: 20_000 },
      );
      await payInFull.click();
      const paid = await payResponse;
      if (!paid.ok()) throw new Error("cash payment failed");
      await page
        .getByText("本接诊收费已结清")
        .waitFor({ state: "visible", timeout: 15_000 });
      console.log(`BILLING=PASS charge=${idHash(chargeId)}`);
    }

    stage = "dispensing_nav";
    const dispenseNav = page.getByRole("button", { name: /^发药核验$/ });
    if (await visible(dispenseNav, 5_000)) await dispenseNav.click();
    await page
      .getByRole("heading", { name: "发药核验", exact: true })
      .waitFor({ state: "visible", timeout: 10_000 });

    stage = "dispensing";
    const patientConfirm = page.getByLabel("核验患者标识");
    await patientConfirm.waitFor({ state: "visible", timeout: 10_000 });
    await patientConfirm.fill(patientId);
    const mapped = page.locator(".drug-erp-mapping-status").filter({
      hasText: /已映射 ERP 商品/,
    });
    const unmapped = page.getByText(/尚未建立本诊所 ERP 商品映射/);
    await mapped
      .or(unmapped)
      .first()
      .waitFor({ state: "visible", timeout: 15_000 });
    if (await unmapped.first().isVisible()) {
      throw new Error("ERP mapping gate blocked");
    }
    const fefoReady = page.getByText(/推荐批次/).first();
    const fefoBlocked = page.getByRole("alert");
    await fefoReady.or(fefoBlocked).waitFor({ state: "visible", timeout: 15_000 });
    if (await fefoBlocked.isVisible()) {
      throw new Error("FEFO preview blocked");
    }
    const fefoDiag = await page.evaluate(async (targetEncounterId) => {
      const headers = {
        Accept: "application/json",
        "x-tenant-id": "CLN-PROD-001",
        "x-clinic-id": "CLN-MAIN-001",
      };
      const snapshot = async () => {
        const response = await fetch(
          `/api/v1/encounters/${encodeURIComponent(targetEncounterId)}/dispense-verification`,
          { credentials: "same-origin", headers },
        );
        const payload = await response.json().catch(() => ({}));
        const line = payload?.data?.fefoPreview?.lines?.[0];
        const identity = line?.recommendedIdentity;
        const preview = line?.preview;
        return {
          http: response.status,
          outcome: payload?.data?.fefoPreview?.outcome || "missing",
          block: line?.block?.code || "none",
          allocationStatus: preview?.allocationStatus || "missing",
          conversion: preview?.conversion?.outcome || "missing",
          allocations: Array.isArray(preview?.allocations)
            ? preview.allocations.length
            : -1,
          sourceVersion: identity?.sourceVersion || "missing",
          validUntil: identity?.validUntil || "missing",
          asOfDate: identity?.asOfDate || "missing",
          conversionTableVersion: identity?.conversionTableVersion || "missing",
          allocatedBaseQuantity: identity?.allocatedBaseQuantity || "missing",
          baseStockUnit: identity?.baseStockUnit || "missing",
        };
      };
      const first = await snapshot();
      const second = await snapshot();
      return {
        first,
        second,
        validUntilChanged: first.validUntil !== second.validUntil,
        sourceVersionStable: first.sourceVersion === second.sourceVersion,
      };
    }, encounterId);
    console.log(`FEFO_GET1=${JSON.stringify(fefoDiag.first)}`);
    console.log(`FEFO_GET2=${JSON.stringify(fefoDiag.second)}`);
    console.log(`FEFO_VALID_UNTIL_CHANGED=${fefoDiag.validUntilChanged}`);
    console.log(`FEFO_SOURCE_VERSION_STABLE=${fefoDiag.sourceVersionStable}`);
    if (
      fefoDiag.first.http !== 200 ||
      fefoDiag.first.allocationStatus !== "PREVIEW_COMPLETE" ||
      fefoDiag.first.block !== "none"
    ) {
      throw new Error("FEFO preview not ready for verification");
    }
    if (!fefoDiag.sourceVersionStable) {
      throw new Error("FEFO sourceVersion drifted between GET snapshots");
    }
    console.log("FEFO_TTL_JITTER_EXPECTED=ACI-0262_excludes_validUntil");
    await page
      .getByLabel("我已二次核对患者、药品、批次、效期和实发数量")
      .check();
    const verifyDispense = page.getByRole("button", {
      name: "确认发药核验",
    });
    if (!(await verifyDispense.isEnabled())) {
      throw new Error("dispensing gate blocked");
    }
    const dispenseResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith(
          `/v1/encounters/${encounterId}/dispense-verification`,
        ) && response.request().method() === "POST",
      { timeout: 20_000 },
    );
    await verifyDispense.click();
    const dispensed = await dispenseResponse;
    if (!dispensed.ok()) {
      const body = await dispensed.json().catch(() => ({}));
      const code = body?.error?.code || `HTTP_${dispensed.status()}`;
      throw new Error(`dispense verification failed ${code}`);
    }
    await page
      .getByText(/发药核验已完成/)
      .waitFor({ state: "visible", timeout: 15_000 });
    console.log("DISPENSE_VERIFICATION=PASS");

    stage = "stock";
    await page
      .getByLabel("我确认写入 ERP 库存事务，而不是把核验当作扣库")
      .check();
    const stockResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith(
          `/v1/encounters/${encounterId}/stock-postings`,
        ) && response.request().method() === "POST",
      { timeout: 20_000 },
    );
    await page.getByRole("button", { name: "确认库存扣减" }).click();
    const stockPosted = await stockResponse;
    if (!stockPosted.ok()) throw new Error("stock posting failed");
    const stockPayload = await stockPosted.json();
    const stockPostingId = stockPayload?.data?.posting?.id;
    const erpDocumentId = stockPayload?.data?.posting?.erpDocumentId;
    if (!stockPostingId) throw new Error("missing stock posting id");
    await page
      .getByText(/库存状态：POSTED/)
      .waitFor({ state: "visible", timeout: 15_000 });
    console.log(
      `STOCK_POSTING=PASS stock=${idHash(stockPostingId)} erp=${idHash(erpDocumentId)}`,
    );
    console.log("ACI0261_REMAINING_P0=PASS");
    console.log("ENCOUNTER_COMPLETION=NOT_AUTHORIZED");
  } catch (error) {
    console.error(`ACI0261_REMAINING_P0=FAIL stage=${stage}`);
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
    delete process.env.ACI261_EMAIL;
    delete process.env.ACI261_PASSWORD;
    delete process.env.ACI261_TOTP_SECRET;
    delete process.env.ACI261_RESUME_ENCOUNTER_ID;
    if (context) await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
  }
})();
