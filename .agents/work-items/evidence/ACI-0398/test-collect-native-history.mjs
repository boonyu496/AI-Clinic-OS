import { test } from "node:test";
import assert from "node:assert/strict";
import { collectNativeHistory } from "./collect-native-item-history.mjs";
const env = {
  CLINIC_ERP_TENANT_ID: "SYN-T",
  CLINIC_ERP_CLINIC_ID: "SYN-C",
  ERPNEXT_BASE_URL: "https://synthetic.invalid",
  ERPNEXT_SITE_HOST: "synthetic.invalid",
  ERPNEXT_INVENTORY_API_KEY: "SYN-KEY",
  ERPNEXT_INVENTORY_API_SECRET: "SYN-SECRET",
};
const input = {
  scope: { tenant: "SYN-T", clinic: "SYN-C" },
  correlation_id: "synthetic-correlation",
  items: Array.from({ length: 3 }, (_, i) => ({ item_code: `SYN-${i} / 甲`, stock_uom: "盒" })),
};
function doc(url) {
  const name = url.searchParams.get("name");
  return { doctype: "Item", name, item_code: name, stock_uom: "盒", disabled: 0, custom_ai_clinic_tenant_id: "SYN-T", custom_ai_clinic_clinic_id: "SYN-C", __onload: { stock_exists: 0 } };
}
test("scope and duplicate targets fail before any request", async () => {
  for (const bad of [{ ...input, scope: { tenant: "OTHER", clinic: "SYN-C" } }, { ...input, items: [input.items[0], input.items[0], input.items[2]] }, { ...input, items: [] }]) {
    let calls = 0;
    await assert.rejects(collectNativeHistory(bad, env, async () => { calls++; }), /NATIVE_READ_INPUT_OR_SCOPE_INVALID/);
    assert.equal(calls, 0);
  }
});
test("only exact Item GETs, minimal persistence, no false clearance", async () => {
  let count = 0;
  const result = await collectNativeHistory(input, env, async (url, request) => {
    count++;
    assert.equal(request.method, "GET");
    assert.equal(url.pathname, "/api/method/frappe.desk.form.load.getdoc");
    assert.equal(url.searchParams.get("doctype"), "Item");
    assert.equal(request.headers["X-Correlation-Id"], input.correlation_id);
    return { ok: true, status: 200, json: async () => ({ docs: [{ ...doc(url), comments: "SYNTHETIC_PRIVATE_METADATA" }] }) };
  });
  assert.equal(count, 3);
  assert.equal(result.results.length, 3);
  assert(result.results.every((x) => x.native_stock_exists === 0));
  assert(!JSON.stringify(result).includes("SYNTHETIC_PRIVATE_METADATA"));
  assert.equal(result.all_history_or_reservations_cleared, false);
  assert.equal(result.native_view_seen_tracking_may_be_recorded, true);
  assert.equal(result.stock_unit_mapping_or_balance_mutations_requested, 0);
});
test("403 is refusal and never parsed as absent history", async () => {
  const result = await collectNativeHistory(input, env, async () => ({ ok: false, status: 403, json: () => { throw new Error("MUST_NOT_PARSE"); } }));
  assert(result.results.every((x) => x.error === "NATIVE_READ_REFUSED" && x.native_stock_exists === undefined));
});
for (const [name, change] of [
  ["other scope", (x) => ({ ...x, custom_ai_clinic_clinic_id: "OTHER" })],
  ["other id", (x) => ({ ...x, name: "OTHER" })],
  ["other basis", (x) => ({ ...x, stock_uom: "瓶" })],
  ["boolean zero", (x) => ({ ...x, __onload: { stock_exists: false } })],
  ["string zero", (x) => ({ ...x, __onload: { stock_exists: "0" } })],
  ["missing flag", (x) => ({ ...x, __onload: {} })],
  ["invalid flag", (x) => ({ ...x, __onload: { stock_exists: 2 } })],
]) {
  test(`refuses ${name}`, async () => {
    const result = await collectNativeHistory(input, env, async (url) => ({ ok: true, status: 200, json: async () => ({ docs: [change(doc(url))] }) }));
    assert(result.results.every((x) => x.error && x.native_stock_exists === undefined));
  });
}
for (const body of [{}, { docs: [] }, { docs: [null, null] }]) {
  test(`invalid envelope ${JSON.stringify(body)}`, async () => {
    const result = await collectNativeHistory(input, env, async () => ({ ok: true, status: 200, json: async () => body }));
    assert(result.results.every((x) => x.error && x.native_stock_exists === undefined));
  });
}
test("transport and parse failure stay unverified", async () => {
  for (const fake of [async () => { throw new Error("TRANSPORT"); }, async () => ({ ok: true, status: 200, json: async () => { throw new Error("PARSE"); } })]) {
    const result = await collectNativeHistory(input, env, fake);
    assert(result.results.every((x) => x.error === "NATIVE_READ_TRANSPORT_OR_PARSE_FAILURE"));
  }
});
