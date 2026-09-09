import { existsSync, readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function loadErpnextLabEnv(): void {
  const file = resolve(process.cwd(), "../../.env.erpnext-lab");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    const key = line.slice(0, idx);
    const value = line.slice(idx + 1);
    process.env[key] = value;
  }
}

loadErpnextLabEnv();

function liveErpnextEnabled(): boolean {
  return process.env.ACI0145_LIVE_ERPNEXT === "true";
}

function pingLoopback(
  port: string,
  site: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolvePing, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path: "/api/method/frappe.ping",
        headers: { Host: site },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () =>
          resolvePing({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe.skipIf(!liveErpnextEnabled())(
  "ACI-0145 loopback ERPNext/Marley synthetic lab",
  () => {
    it("answers frappe.ping over loopback HTTP", async () => {
      const site = process.env.ERPNEXT_LAB_SITE ?? "lab.localhost";
      const port = process.env.ERPNEXT_LAB_HTTP_PORT ?? "8104";
      const response = await pingLoopback(port, site);
      expect(
        response.status,
        `ping HTTP ${response.status} ${response.body}`,
      ).toBe(200);
      const body = JSON.parse(response.body) as { message?: unknown };
      expect(body.message === "pong" || body.message === true).toBe(true);
    });
  },
);
