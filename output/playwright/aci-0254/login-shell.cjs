"use strict";

const {
  chromium,
} = require("../../../apps/doctor-web/node_modules/@playwright/test");

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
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
  try {
    await page.goto("https://clinic.boonai.cn/", {
      waitUntil: "networkidle",
      timeout: 25_000,
    });
    await page
      .getByRole("heading", { name: "员工安全登录" })
      .waitFor({ timeout: 15_000 });
    const text = await page.evaluate(() =>
      (document.body.innerText || "").replace(/\s+/g, " ").trim().slice(0, 400),
    );
    const loginButton = await page
      .getByRole("button", { name: "使用员工账号登录" })
      .isVisible()
      .catch(() => false);
    const unavailable = text.includes("员工登录暂不可用");
    console.log(`VISIBLE_TEXT=${text}`);
    console.log(`LOGIN_BUTTON_VISIBLE=${loginButton}`);
    console.log(`UNAVAILABLE=${unavailable}`);
    if (!text.includes("员工安全登录") || !loginButton || unavailable) {
      process.exitCode = 2;
    }
  } finally {
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
})();
