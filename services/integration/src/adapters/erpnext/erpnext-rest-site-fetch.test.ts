import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { createErpNextSiteFetch } from "./erpnext-rest-site-fetch.js";

describe("createErpNextSiteFetch", () => {
  it("keeps Host lab.localhost when TCP target is 127.0.0.1", async () => {
    const seen: { host?: string; url?: string } = {};
    const server = createServer((request, response) => {
      seen.host = request.headers.host;
      seen.url = request.url;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ message: "pong" }));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string") {
      server.close();
      throw new Error("test HTTP server did not bind a TCP port");
    }

    try {
      const fetchImpl = createErpNextSiteFetch();
      const response = await fetchImpl(
        `http://127.0.0.1:${address.port}/api/method/frappe.ping`,
        { headers: { Host: "lab.localhost", Accept: "application/json" } },
      );
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ message: "pong" });
      expect(seen.host).toBe("lab.localhost");
      expect(seen.url).toBe("/api/method/frappe.ping");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
