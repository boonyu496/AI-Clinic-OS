const { chromium } = require("@playwright/test");
const crypto = require("node:crypto");

function decodeBase32(value) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of value.toUpperCase().replace(/=+$/u, "")) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error("invalid TOTP secret encoding");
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

async function waitForSecretFieldToDisappear(page, timeout) {
  await page.waitForFunction(
    () => {
      const field = document.querySelector(
        'input[name="password"], input[type="password"]',
      );
      return !field || field.getClientRects().length === 0;
    },
    undefined,
    { timeout },
  );
}

(async () => {
  let email = process.env.ACI250_EMAIL;
  let password = process.env.ACI250_PASSWORD;
  let totpSecret = process.env.ACI250_TOTP_SECRET;
  if (!email || !password || !totpSecret) {
    throw new Error("isolated credential environment is incomplete");
  }

  let stage = "launch";
  const browser = await chromium.launch({
    headless: false,
    executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    args: [
      "--no-proxy-server",
      "--host-resolver-rules=MAP clinic.boonai.cn 127.0.0.1",
      "--ignore-certificate-errors-spki-list=Jzxmw1gcmrhNX8v0Q7UHCEqlCb5c9zJ3BzCxSQeBU6k=",
    ],
  });
  const context = await browser.newContext({
    ignoreHTTPSErrors: false,
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/v1/staff-identity/sessions") {
      const headers = request.headers();
      console.log(
        `SESSION_REQUEST_AUTH_HEADER=${typeof headers.authorization === "string"}`,
      );
      console.log(
        `SESSION_REQUEST_SCOPE_HEADERS=${Boolean(headers["x-tenant-id"] && headers["x-clinic-id"])}`,
      );
      if (typeof headers.authorization === "string") {
        try {
          const token = headers.authorization.replace(/^Bearer\s+/iu, "");
          const payload = JSON.parse(
            Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
          );
          console.log(`JWT_ISSUER=${payload.iss ?? "missing"}`);
          console.log(
            `JWT_AUDIENCE=${Array.isArray(payload.aud) ? payload.aud.join(",") : (payload.aud ?? "missing")}`,
          );
          console.log(`JWT_SUBJECT=${payload.sub ?? "missing"}`);
          console.log(`JWT_EXPIRY_PRESENT=${Number.isFinite(payload.exp)}`);
        } catch {
          console.log("JWT_SAFE_DECODE=failed");
        }
      }
    }
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (
      url.origin === "https://clinic.boonai.cn" &&
      (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/"))
    ) {
      console.log(
        `HTTP=${response.request().method()} ${url.pathname} ${response.status()}`,
      );
      if (url.pathname.startsWith("/api/") && response.status() >= 400) {
        void response
          .json()
          .then((payload) =>
            console.log(
              `API_ERROR_CODE=${url.pathname} ${payload?.error?.code ?? "UNKNOWN"}`,
            ),
          )
          .catch(() =>
            console.log(`API_ERROR_CODE=${url.pathname} UNPARSEABLE`),
          );
      }
    }
  });

  try {
    stage = "open_app";
    await page.goto("https://clinic.boonai.cn/", {
      waitUntil: "domcontentloaded",
      timeout: 20_000,
    });
    const loginButton = page.getByRole("button", {
      name: /员工安全登录|使用员工账号登录|使用 OIDC 登录/,
    });
    await loginButton.waitFor({ state: "visible", timeout: 15_000 });
    console.log("APP_LOGIN_SHELL=reachable");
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
    await waitForSecretFieldToDisappear(page, 15_000);
    email = undefined;
    password = undefined;
    delete process.env.ACI250_EMAIL;
    delete process.env.ACI250_PASSWORD;
    console.log("DEX_PASSWORD_ACCEPTED=true");

    stage = "dex_approval";
    const approval = page
      .locator(
        'button:has-text("Grant Access"), button:has-text("Approve"), button:has-text("允许")',
      )
      .first();
    if (await approval.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await approval.click();
      console.log("DEX_APPROVAL_COMPLETED=true");
    }

    stage = "mfa_challenge";
    const mfaHeading = page.getByRole("heading", { name: "输入动态验证码" });
    await mfaHeading.waitFor({ state: "visible", timeout: 25_000 });
    console.log("MFA_CHALLENGE=visible");
    const totpInput = page.getByLabel("6 位验证码");
    await totpInput.fill(currentTotp(totpSecret));
    totpSecret = undefined;
    delete process.env.ACI250_TOTP_SECRET;
    const establishedSession = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          "/api/v1/staff-identity/sessions" &&
        response.request().method() === "POST" &&
        response.status() === 200,
      { timeout: 15_000 },
    );
    await page.getByRole("button", { name: "验证并进入工作台" }).click();
    await establishedSession;
    const sessionCookie = (await context.cookies("https://clinic.boonai.cn")).find(
      (cookie) => cookie.name === "clinic_staff_session",
    );
    console.log(`SESSION_COOKIE_PRESENT=${Boolean(sessionCookie)}`);
    if (sessionCookie) {
      console.log(`SESSION_COOKIE_DOMAIN=${sessionCookie.domain}`);
      console.log(`SESSION_COOKIE_PATH=${sessionCookie.path}`);
      console.log(`SESSION_COOKIE_HTTPONLY=${sessionCookie.httpOnly}`);
      console.log(`SESSION_COOKIE_SECURE=${sessionCookie.secure}`);
      console.log(`SESSION_COOKIE_SAMESITE=${sessionCookie.sameSite}`);
    }
    const protectedProbe = await page.evaluate(async () => {
      const headers = {
        Accept: "application/json",
        "x-tenant-id": "CLN-PROD-001",
        "x-clinic-id": "CLN-MAIN-001",
      };
      const results = [];
      for (const path of [
        "/api/v1/staff-identity/sessions/current",
        "/api/v1/ops/today-board",
      ]) {
        const response = await fetch(path, {
          credentials: "same-origin",
          headers,
        });
        let code = "OK";
        if (!response.ok) {
          code = await response
            .json()
            .then((payload) => payload?.error?.code ?? "UNKNOWN")
            .catch(() => "UNPARSEABLE");
        }
        results.push({ path, status: response.status, code });
      }
      return results;
    });
    for (const probe of protectedProbe) {
      console.log(
        `PROTECTED_PROBE=${probe.path} status=${probe.status} code=${probe.code}`,
      );
      if (probe.status !== 200) {
        throw new Error("protected API probe failed");
      }
    }

    stage = "staff_workspace";
    await page.getByRole("heading", { name: /早上好/ }).waitFor({
      state: "visible",
      timeout: 25_000,
    });
    console.log("QUALIFIED_STAFF_WORKSPACE=visible");
    await page.getByRole("button", { name: /直接接诊/ }).first().waitFor({
      state: "visible",
      timeout: 15_000,
    });
    console.log("QUICK_VISIT_ENTRY=visible");

    stage = "quick_visit_dialog";
    await page.getByRole("button", { name: /直接接诊/ }).first().click();
    await page.getByRole("dialog", { name: /直接接诊/ }).waitFor({
      state: "visible",
      timeout: 10_000,
    });
    console.log("QUICK_VISIT_DIALOG=visible");
    console.log("SECRET_SAFE_LOGIN_RESULT=PASS");
  } catch (error) {
    console.error(`SECRET_SAFE_LOGIN_RESULT=FAIL stage=${stage}`);
    if (stage !== "dex_password") {
      const url = new URL(page.url());
      console.error(`SAFE_URL=${url.origin}${url.pathname}`);
      const headings = await page
        .getByRole("heading")
        .allTextContents()
        .catch(() => []);
      const alerts = await page
        .getByRole("alert")
        .allTextContents()
        .catch(() => []);
      console.error(`SAFE_HEADINGS=${JSON.stringify(headings.slice(0, 4))}`);
      console.error(`SAFE_ALERTS=${JSON.stringify(alerts.slice(0, 4))}`);
    }
    process.exitCode = 1;
  } finally {
    email = undefined;
    password = undefined;
    totpSecret = undefined;
    delete process.env.ACI250_EMAIL;
    delete process.env.ACI250_PASSWORD;
    delete process.env.ACI250_TOTP_SECRET;
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
})();
