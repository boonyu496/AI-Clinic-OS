"use strict";

const {
  chromium,
} = require("../../../apps/doctor-web/node_modules/@playwright/test");

(async () => {
  const browser = await chromium.launch({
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
    ignoreHTTPSErrors: false,
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  const http = [];
  const failed = [];
  const consoles = [];
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (
      url.origin === "https://clinic.boonai.cn" &&
      (url.pathname.startsWith("/api/") ||
        url.pathname.startsWith("/dex/") ||
        url.pathname.startsWith("/auth/"))
    ) {
      http.push(
        `${response.request().method()} ${url.pathname} ${response.status()}`,
      );
    }
  });
  page.on("requestfailed", (request) => {
    const url = new URL(request.url());
    failed.push(`${request.failure()?.errorText || "failed"} ${url.pathname}`);
  });
  page.on("console", (message) => {
    consoles.push(`${message.type()}:${message.text().slice(0, 160)}`);
  });
  try {
    await page.goto("https://clinic.boonai.cn/", {
      waitUntil: "networkidle",
      timeout: 25_000,
    });
    const text = await page.evaluate(() =>
      (document.body.innerText || "").replace(/\s+/g, " ").trim().slice(0, 400),
    );
    console.log(`VISIBLE_TEXT=${text}`);
    console.log(`HTTP=${JSON.stringify(http.slice(0, 20))}`);
    console.log(`FAILED=${JSON.stringify(failed.slice(0, 20))}`);
    console.log(
      `CONSOLE=${JSON.stringify(consoles.filter((line) => /error|fail|oidc|dex|login/i.test(line)).slice(0, 20))}`,
    );
  } finally {
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
})();
