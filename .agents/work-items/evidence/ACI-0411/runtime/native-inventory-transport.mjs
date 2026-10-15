import http from "node:http";
export async function collectSignedInventoryIdentity(input, env) {
  const base = new URL(env.ERPNEXT_BASE_URL);
  if (
    input.scope.tenant !== env.CLINIC_ERP_TENANT_ID ||
    input.scope.clinic !== env.CLINIC_ERP_CLINIC_ID ||
    input.site_host !== env.ERPNEXT_SITE_HOST ||
    !env.ERPNEXT_INVENTORY_API_KEY ||
    !env.ERPNEXT_INVENTORY_API_SECRET ||
    base.protocol !== "http:" ||
    base.port !== "8104" ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash ||
    !(
      /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(base.hostname) ||
      ["127.0.0.1", "localhost", "host.docker.internal"].includes(base.hostname)
    )
  )
    throw Error("ORIGINAL_SCOPE_ENDPOINT_INVALID");
  const path = "/api/method/frappe.auth.get_logged_user";
  const rows = [];
  for (let offset = 0; offset < input.rows.length; offset += 4) {
    const batch = await Promise.all(
      input.rows.slice(offset, offset + 4).map(async (row) => {
        const started_at = Date.now() / 1000;
        let status = 0,
          actor = null;
        try {
          const response = await new Promise((resolve, reject) => {
            const req = http.request(
              new URL(path, base),
              {
                method: "GET",
                headers: {
                  Authorization: `token ${env.ERPNEXT_INVENTORY_API_KEY}:${env.ERPNEXT_INVENTORY_API_SECRET}`,
                  Host: input.site_host,
                  "X-Aci0411-Proof": row.proof,
                  Connection: "close",
                  "X-Correlation-Id": "ACI0411-runtime-" + row.nonce,
                },
              },
              (res) => {
                let text = "";
                res.on("data", (chunk) => {
                  text += chunk;
                  if (text.length > 4096)
                    res.destroy(Error("RESPONSE_TOO_LARGE"));
                });
                res.on("end", () => resolve({ status: res.statusCode, text }));
                res.on("error", reject);
              },
            );
            req.on("error", reject);
            req.setTimeout(10000, () => req.destroy(Error("TIMEOUT")));
            req.end();
          });
          status = response.status;
          const value = JSON.parse(response.text);
          actor = value.message === input.scope.user ? value.message : null;
        } catch {}
        return {
          nonce: row.nonce,
          method: "GET",
          path,
          status,
          actor,
          started_at,
          finished_at: Date.now() / 1000,
        };
      }),
    );
    rows.push(...batch);
    if (batch.some((r) => r.status !== 200 || !r.actor)) break;
  }
  return rows;
}
