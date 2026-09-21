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
  let email = process.env.ACI251_EMAIL;
  let password = process.env.ACI251_PASSWORD;
  let totpSecret = process.env.ACI251_TOTP_SECRET;
  if (!email || !password || !totpSecret) {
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
      .locator('button[type="submit"], button:has-text("Login")')
      .first()
      .click();
    await page.waitForFunction(
      () => {
        const field = document.querySelector(
          'input[name="password"], input[type="password"]',
        );
        return !field || field.getClientRects().length === 0;
      },
      undefined,
      { timeout: 15_000 },
    );
    email = undefined;
    password = undefined;
    delete process.env.ACI251_EMAIL;
    delete process.env.ACI251_PASSWORD;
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
    delete process.env.ACI251_TOTP_SECRET;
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

    stage = "protected_api";
    const protectedProbe = await page.evaluate(async () => {
      const headers = {
        Accept: "application/json",
        "x-tenant-id": "CLN-PROD-001",
        "x-clinic-id": "CLN-MAIN-001",
      };
      const statuses = [];
      for (const path of [
        "/api/v1/staff-identity/sessions/current",
        "/api/v1/ops/today-board",
      ]) {
        const response = await fetch(path, {
          credentials: "same-origin",
          headers,
        });
        statuses.push({ path, status: response.status });
      }
      return statuses;
    });
    if (protectedProbe.some((probe) => probe.status !== 200)) {
      throw new Error("protected API rejected session");
    }
    console.log("DEPLOYED_TIMESTAMP_CONTRACT=PASS");

    stage = "workspace";
    await page
      .getByRole("heading", { name: /早上好/ })
      .waitFor({ state: "visible", timeout: 25_000 });
    const quickVisit = page.getByRole("button", { name: /直接接诊/ }).first();
    await quickVisit.waitFor({ state: "visible", timeout: 15_000 });
    console.log("QUALIFIED_WORKSPACE=PASS");

    let patientId;
    let encounterId;
    let runMarker;
    const resumeEncounterId = process.env.ACI251_RESUME_ENCOUNTER_ID;
    if (resumeEncounterId) {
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
      delete process.env.ACI251_RESUME_ENCOUNTER_ID;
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
      await resumeVisit.waitFor({ state: "visible", timeout: 15_000 });
      await resumeVisit.click();
      patientId = resumeTarget.patientId;
      encounterId = resumeTarget.encounterId;
      await page
        .getByRole("heading", { name: resumeTarget.patientName })
        .waitFor({ state: "visible", timeout: 15_000 });
      console.log(
        `QUICK_VISIT_RESUMED=PASS patient=${idHash(patientId)} encounter=${idHash(encounterId)}`,
      );
    } else {
      stage = "quick_visit";
      await quickVisit.click();
      const dialog = page.getByRole("dialog", { name: /直接接诊/ });
      await dialog.waitFor({ state: "visible", timeout: 10_000 });
      runMarker = `aci0251-${Date.now()}`;
      await dialog.locator('input[name="name"]').fill(`合成患者-${runMarker}`);
      await dialog.getByRole("button", { name: "搜索历史患者" }).click();
      const createPatient = dialog.getByRole("button", {
        name: /创建新患者并接诊|以上均不是/,
      });
      await createPatient.waitFor({ state: "visible", timeout: 10_000 });
      const patientResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith("/v1/patients") &&
          response.request().method() === "POST",
        { timeout: 20_000 },
      );
      const encounterResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith("/v1/encounters") &&
          response.request().method() === "POST",
        { timeout: 20_000 },
      );
      await createPatient.click();
      const patientCreated = await patientResponse;
      const encounterCreated = await encounterResponse;
      if (!patientCreated.ok() || !encounterCreated.ok()) {
        throw new Error("quick visit create failed");
      }
      const patientPayload = await patientCreated.json();
      const encounterPayload = await encounterCreated.json();
      patientId = patientPayload?.data?.patient?.id;
      encounterId = encounterPayload?.data?.encounter?.id;
      if (!patientId || !encounterId) throw new Error("missing synthetic ids");
      await page
        .getByRole("heading", { name: `合成患者-${runMarker}` })
        .waitFor({ state: "visible", timeout: 15_000 });
      console.log(
        `QUICK_VISIT=PASS patient=${idHash(patientId)} encounter=${idHash(encounterId)}`,
      );
    }

    if (process.env.ACI251_RECEIPT_ONLY === "1") {
      stage = "receipt_only_fefo";
      const fefoResponsePromise = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith(
            `/v1/encounters/${encounterId}/dispense-verification`,
          ) && response.request().method() === "GET",
        { timeout: 20_000 },
      );
      await page.getByRole("button", { name: "收费发药" }).click();
      await page
        .getByRole("heading", { name: "发药核验", exact: true })
        .waitFor({ state: "visible", timeout: 10_000 });
      const fefoResponse = await fefoResponsePromise;
      const fefoPayload = await fefoResponse.json().catch(() => ({}));
      const preview = fefoPayload?.data?.fefoPreview;
      const line = Array.isArray(preview?.lines) ? preview.lines[0] : undefined;
      console.log(`FEFO_HTTP=${fefoResponse.status()}`);
      console.log(
        `FEFO_CORRELATION=${fefoPayload?.correlationId || "missing"}`,
      );
      console.log(`FEFO_OUTCOME=${preview?.outcome || "missing"}`);
      console.log(
        `FEFO_LINE_COUNT=${Array.isArray(preview?.lines) ? preview.lines.length : 0}`,
      );
      console.log(`FEFO_MAPPING_OUTCOME=${line?.mappingOutcome || "missing"}`);
      console.log(`FEFO_BLOCK_CODE=${line?.block?.code || "none"}`);
      console.log(
        `FEFO_RECOMMENDED=${line?.recommendedIdentity ? "present" : "absent"}`,
      );
      console.log(`FEFO_PREVIEW=${line?.preview ? "present" : "absent"}`);
      console.log(`FEFO_REQUESTED_UNIT=${line?.requestedUnit || "missing"}`);
      stage = "receipt_only_billing";
      const billingReceipt = await page.evaluate(async () => {
        const response = await fetch(
          "/api/v1/billing/service-items?active=true",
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
        return {
          status: response.status,
          errorCode: payload?.error?.code || "",
          correlationId:
            payload?.error?.correlationId || payload?.correlationId || "",
        };
      });
      console.log(`BILLING_HTTP=${billingReceipt.status}`);
      console.log(`BILLING_ERROR_CODE=${billingReceipt.errorCode || "none"}`);
      console.log(
        `BILLING_CORRELATION=${billingReceipt.correlationId || "missing"}`,
      );
      console.log("ACI0251_RECEIPT_ONLY=PASS");
      return;
    }

    stage = "note_confirmation";
    const subjective = page.getByLabel("主诉与现病史");
    stage = "note_wait_subjective";
    await subjective.waitFor({ state: "visible", timeout: 15_000 });
    stage = "note_wait_editable";
    await page.waitForFunction(
      () => {
        const field = document.querySelector(
          'textarea[aria-label="主诉与现病史"]',
        );
        return field && !field.disabled;
      },
      undefined,
      { timeout: 15_000 },
    );
    stage = "note_fill_subjective";
    await subjective.fill("合成走查：咽部不适一天，无急危重症状。");
    stage = "note_fill_objective";
    const objective = page.getByLabel("查体 / 客观检查");
    await objective.waitFor({ state: "visible", timeout: 10_000 });
    await objective.fill("合成走查：一般情况稳定，咽部轻度充血。");
    const saveNote = page.getByRole("button", { name: "保存医生草稿" });
    stage = "note_save";
    await saveNote.waitFor({ state: "visible", timeout: 10_000 });
    await saveNote.click();
    const confirmNote = page.getByRole("button", { name: "确认正式病历" });
    stage = "note_confirm";
    await confirmNote.waitFor({ state: "visible", timeout: 10_000 });
    await confirmNote.click();
    await page
      .getByRole("heading", { name: "医生草稿（已确认）" })
      .waitFor({ state: "visible", timeout: 15_000 });
    console.log("FORMAL_NOTE=PASS");

    stage = "diagnosis_confirmation";
    const goldenPill = page.locator("button.v4-dx-golden-pill");
    await goldenPill.waitFor({ state: "visible", timeout: 15_000 });
    await page.waitForFunction(
      () => {
        const pill = document.querySelector("button.v4-dx-golden-pill");
        if (!(pill instanceof HTMLButtonElement)) return false;
        const style = window.getComputedStyle(pill);
        if (
          style.visibility === "hidden" ||
          style.display === "none" ||
          pill.disabled
        ) {
          return false;
        }
        const text = (pill.innerText || "").replace(/\s+/g, " ").trim();
        return text.length > 0 && !text.includes("正式签署不可用");
      },
      undefined,
      { timeout: 15_000 },
    );
    if (!(await goldenPill.isEnabled())) {
      throw new Error("visible golden diagnosis pill is disabled");
    }
    page.once("dialog", (confirmation) => confirmation.accept());
    await goldenPill.click();
    await page
      .locator(".v4-dx-chips")
      .getByText("已医生签署确认")
      .waitFor({ state: "visible", timeout: 15_000 });
    console.log("FORMAL_DIAGNOSIS=PASS");

    stage = "prescription";
    const rxGate = await page.evaluate(() => {
      const slot = document.querySelector("#visit-section-rx");
      const buttons = [...document.querySelectorAll("button")].map((b) => ({
        text: ((b.innerText || b.getAttribute("aria-label") || "") + "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 48),
        hidden: Boolean(
          b.closest("[hidden], .visually-hidden, [aria-hidden='true']"),
        ),
        disabled: b.disabled,
      }));
      const interesting = buttons.filter(
        (b) =>
          b.text.includes("手工开方") ||
          b.text.includes("前往处方") ||
          b.text.includes("签署处方"),
      );
      return {
        slotHidden: slot ? slot.hasAttribute("hidden") : "missing",
        interesting,
      };
    });
    console.log(`RX_GATE=${JSON.stringify(rxGate)}`);
    const goToRx = page.getByRole("button", { name: "前往处方开立" });
    if (await visible(goToRx, 5_000)) {
      await goToRx.click();
    }
    stage = "prescription_open_manual";
    const openManualRx = page
      .locator("#visit-section-rx")
      .getByRole("button", { name: "前往手工开方（处方签署）" });
    await openManualRx.waitFor({ state: "visible", timeout: 10_000 });
    await openManualRx.click();
    stage = "prescription_l4_heading";
    await page
      .getByRole("heading", { name: "处方签署", exact: true })
      .waitFor({ state: "visible", timeout: 10_000 });
    const l4Gate = await page.evaluate(() => {
      const headings = [...document.querySelectorAll("h1,h2,h3")].map((h) =>
        (h.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40),
      );
      const combos = [...document.querySelectorAll('[role="combobox"]')].map(
        (el) => ({
          hidden: Boolean(el.closest("[hidden], .visually-hidden")),
          disabled: "disabled" in el ? Boolean(el.disabled) : false,
        }),
      );
      return { headings, combos };
    });
    console.log(`L4_GATE=${JSON.stringify(l4Gate)}`);
    stage = "prescription_catalog";
    const catalogSearch = page.locator(
      "#visit-drug-search input[type='search']",
    );
    await catalogSearch.waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const input = document.querySelector(
          "#visit-drug-search input[type='search']",
        );
        return input instanceof HTMLInputElement && !input.disabled;
      },
      undefined,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(500);
    await catalogSearch.click();
    stage = "prescription_catalog_fill";
    const drugsResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/v1/drugs") &&
        response.request().method() === "GET",
      { timeout: 15_000 },
    );
    await catalogSearch.fill("对乙酰氨基酚");
    const drugs = await drugsResponse;
    if (!drugs.ok()) throw new Error("drug catalog search failed");
    stage = "prescription_catalog_option";
    const catalogOption = page
      .locator("#visit-drug-search")
      .getByRole("option")
      .first();
    await catalogOption.waitFor({ state: "visible", timeout: 10_000 });
    await catalogOption.click();
    console.log("PRESCRIPTION_CATALOG_OPTION=PASS");
    stage = "prescription_usage";
    await page.getByLabel("单次剂量").fill("500");
    await page.getByLabel("剂量单位").selectOption("mg");
    await page.getByLabel("给药途径").selectOption("oral");
    await page.getByLabel("频次").selectOption("tid");
    await page.getByLabel("疗程（日）").fill("3");
    await page.getByLabel("总量").fill("12");
    await page.getByLabel("发药单位").selectOption("tablet");
    stage = "prescription_save_and_evaluate";
    const saveAndCheck = page.getByRole("button", { name: "保存并检查" });
    await saveAndCheck.waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const button = [...document.querySelectorAll("button")].find(
          (el) => (el.textContent || "").trim() === "保存并检查",
        );
        return button instanceof HTMLButtonElement && !button.disabled;
      },
      undefined,
      { timeout: 10_000 },
    );
    const evaluateResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith(
          `/v1/encounters/${encounterId}/prescription-draft/evaluate`,
        ) && response.request().method() === "POST",
      { timeout: 20_000 },
    );
    await saveAndCheck.click();
    const evaluated = await evaluateResponse;
    if (!evaluated.ok())
      throw new Error("prescription safety evaluation failed");
    stage = "prescription_safety_gate";
    const safetyPanel = page.locator(".prescription-safety");
    await safetyPanel.waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForFunction(
      () => {
        const title = document.getElementById("prescription-safety-title");
        const text = (title?.textContent || "").replace(/\s+/g, " ").trim();
        return (
          text.length > 0 &&
          !text.includes("尚未检查当前处方") &&
          !text.includes("有未保存修改")
        );
      },
      undefined,
      { timeout: 15_000 },
    );
    const blockedCopy = page.getByText(/安全检查已阻断，不能签署/);
    if (await visible(blockedCopy, 1_000)) {
      throw new Error("prescription safety blocked signing");
    }
    const acknowledgement = page.getByLabel(/已知晓检查未完成/);
    if (await visible(acknowledgement, 5_000)) {
      await acknowledgement.fill("合成走查：医师已核对规则覆盖与说明书剂量。");
    }
    const reviewPrescription = page.getByRole("button", {
      name: "审阅并签署",
    });
    await reviewPrescription.waitFor({ state: "visible", timeout: 10_000 });
    if (!(await reviewPrescription.isEnabled())) {
      throw new Error("prescription safety gate blocked signing");
    }
    await reviewPrescription.click();
    await page
      .getByRole("heading", { name: "审阅正式处方" })
      .waitFor({ state: "visible", timeout: 10_000 });
    const signPrescription = page.getByRole("button", {
      name: "签署正式处方",
    });
    await signPrescription.click();
    await page
      .getByText(/已签署正式处方/)
      .first()
      .waitFor({ state: "visible", timeout: 15_000 });
    console.log("PRESCRIPTION_SIGNED=PASS");

    stage = "dispensing_nav";
    await page.getByRole("button", { name: "收费发药" }).click();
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
    await fefoReady.waitFor({ state: "visible", timeout: 15_000 });
    await page
      .getByLabel("我已二次核对患者、药品、批次、效期和实发数量")
      .check();
    const verifyDispense = page.getByRole("button", {
      name: "确认发药核验",
    });
    if (!(await verifyDispense.isEnabled())) {
      throw new Error("dispensing gate blocked");
    }
    await verifyDispense.click();
    await page
      .getByText(/发药核验已完成/)
      .waitFor({ state: "visible", timeout: 15_000 });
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
      `DISPENSING_AND_STOCK=PASS stock=${idHash(stockPostingId)} erp=${idHash(erpDocumentId)}`,
    );

    stage = "billing";
    const billingReady = page.getByText("经营收费来源已就绪");
    if (!(await visible(billingReady, 3_000))) {
      const billingNav = page.getByRole("button", { name: /^收费$/ });
      if (await visible(billingNav, 3_000)) await billingNav.click();
      const openBilling = page.getByRole("button", {
        name: "办理接诊收费 / 查看单据",
      });
      if (await visible(openBilling, 3_000)) await openBilling.click();
    }
    await billingReady.waitFor({ state: "visible", timeout: 15_000 });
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
    await page.getByRole("button", { name: "过账收费单" }).click();
    await page.getByRole("button", { name: /全额现金结清/ }).click();
    await page
      .getByText("本接诊收费已结清")
      .waitFor({ state: "visible", timeout: 15_000 });
    console.log(`BILLING=PASS charge=${idHash(chargeId)}`);

    stage = "encounter_completion";
    await page.getByRole("button", { name: "今日接诊" }).click();
    const resumeVisit = page.getByRole("button", { name: /^继续接诊/ });
    await resumeVisit.first().waitFor({ state: "visible", timeout: 15_000 });
    await resumeVisit.first().click();
    const completeStep = page.getByRole("button", {
      name: /处理阻断后结束接诊/,
    });
    if (await visible(completeStep, 5_000)) {
      await completeStep.click();
    } else {
      const goComplete = page.getByRole("button", { name: "前往完成接诊" });
      if (await visible(goComplete, 3_000)) await goComplete.click();
    }
    const complete = page.getByRole("button", { name: "完成接诊" });
    await complete.waitFor({ state: "visible", timeout: 10_000 });
    if (!(await complete.isEnabled())) {
      throw new Error("encounter completion gate blocked");
    }
    page.once("dialog", (confirmation) => confirmation.accept());
    await complete.click();
    await page
      .getByText(/已由医生显式完成/)
      .waitFor({ state: "visible", timeout: 15_000 });
    console.log("ENCOUNTER_COMPLETION=PASS");
    if (runMarker) console.log(`RUN_MARKER_HASH=${idHash(runMarker)}`);
    console.log("ACI0251_SECRET_SAFE_P0=PASS");
  } catch (error) {
    console.error(`ACI0251_SECRET_SAFE_P0=FAIL stage=${stage}`);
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
    delete process.env.ACI251_EMAIL;
    delete process.env.ACI251_PASSWORD;
    delete process.env.ACI251_TOTP_SECRET;
    delete process.env.ACI251_RESUME_ENCOUNTER_ID;
    if (context) await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
  }
})();
