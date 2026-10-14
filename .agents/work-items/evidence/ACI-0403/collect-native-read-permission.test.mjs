import test from "node:test";
import assert from "node:assert/strict";
import { collectNativeReadPermission as collect } from "./collect-native-read-permission.mjs";
const input = {
  scope: { tenant: "test-tenant", clinic: "test-clinic" },
  items: [0, 1, 2].map((i) => ({
    item_code: "test-item-" + i,
    stock_uom: "test-base",
  })),
  subject_user: "test-inventory",
  correlation_id: "test-correlation",
};
const env = {
  CLINIC_ERP_TENANT_ID: "test-tenant",
  CLINIC_ERP_CLINIC_ID: "test-clinic",
  ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
  ERPNEXT_SITE_HOST: "test.invalid",
  ERPNEXT_INVENTORY_API_KEY: "fixture-key",
  ERPNEXT_INVENTORY_API_SECRET: "fixture-secret",
};
function fake(mode) {
  let identity = 0,
    items = 0,
    calls = [];
  const fetch = async (url, options) => {
    calls.push({
      url: String(url),
      method: options.method,
      redirect: options.redirect,
    });
    const path = url.pathname;
    if (mode === "throw") throw Error("sensitive-fixture");
    if (mode === "bad-json")
      return {
        ok: true,
        status: 200,
        json: async () => {
          throw Error("sensitive-fixture");
        },
      };
    if (mode === "403")
      return {
        ok: false,
        status: 403,
        json: async () => ({ private: "sensitive-fixture" }),
      };
    let body;
    if (path.endsWith("get_logged_user"))
      body = {
        message:
          mode === "wrong-user" || mode === "admin"
            ? "Administrator"
            : mode === "identity-drift" && identity++
              ? "other"
              : input.subject_user,
      };
    else if (path.startsWith("/api/resource/Item/")) {
      items++;
      const name = decodeURIComponent(path.split("/").at(-1));
      body = {
        data: {
          doctype: "Item",
          name,
          item_code: name,
          stock_uom: mode === "unit-drift" && items > 3 ? "other" : "test-base",
          disabled: mode === "disabled" ? 1 : 0,
          custom_ai_clinic_tenant_id:
            mode === "cross-tenant" ? "other" : input.scope.tenant,
          custom_ai_clinic_clinic_id: input.scope.clinic,
          item_name: "sensitive-fixture",
          api_secret: "sensitive-fixture",
        },
      };
    } else if (path.endsWith("get_doc_permissions"))
      body = {
        message: {
          permissions: {
            read: mode === "false-read" ? 0 : mode === "bad-read" ? "1" : 1,
            select: mode === "missing-select" ? undefined : 0,
            write: 1,
            owner: "sensitive-fixture",
          },
        },
      };
    else if (path.endsWith("has_permission")) {
      assert.equal(url.searchParams.get("perm_type"), "read");
      assert.equal(url.searchParams.get("doctype"), "Item");
      assert.equal(url.searchParams.has("user"), false);
      body = {
        message: {
          has_permission:
            mode === "false-read"
              ? false
              : mode === "disagree"
                ? false
                : mode === "bad-boolean"
                  ? 1
                  : true,
        },
      };
    } else throw Error("UNEXPECTED_REQUEST");
    return { ok: true, status: 200, json: async () => body };
  };
  return { fetch, calls };
}
test("happy original identity reads only14 and never exports clearance or sensitive fields", async () => {
  const f = fake();
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, true);
  assert.equal(r.requests.length, 14);
  assert.equal(r.observations.filter((x) => x.evaluated_read).length, 3);
  assert.equal(r.observations.filter((x) => x.evaluated_select).length, 0);
  assert.equal(r.Inventory_complete_visibility_proven, false);
  assert.equal(r.atomic_snapshot, false);
  assert.equal(r.runtime_role_cache_or_merged_hooks_exported, false);
  assert.equal(r.business_stock_permission_mutations_requested, 0);
  assert(f.calls.every((x) => x.method === "GET" && x.redirect === "error"));
  assert(!JSON.stringify(r).includes("sensitive-fixture"));
  assert(!JSON.stringify(r).includes("fixture-secret"));
  assert(
    !f.calls.some((x) =>
      /login|getdocinfo|getdoc\?|get_count|Server%20Script/.test(x.url),
    ),
  );
});
test("input rejection before network", async () => {
  for (const patch of [
    { subject_user: "Administrator" },
    { subject_user: "Guest" },
    { items: input.items.slice(0, 2) },
    { items: [input.items[0], input.items[0], input.items[2]] },
    { scope: { tenant: "other", clinic: "test-clinic" } },
    { scope: { ...input.scope, extra: "bad" } },
    { correlation_id: "" },
  ]) {
    const f = fake();
    await assert.rejects(collect({ ...input, ...patch }, env, f.fetch));
    assert.equal(f.calls.length, 0);
  }
});
test("endpoint refuses public host or path credentials and malformed Host before network", async () => {
  for (const patch of [
    { ERPNEXT_BASE_URL: "http://example.invalid:8104" },
    { ERPNEXT_BASE_URL: "http://user:password@127.0.0.1:8104" },
    { ERPNEXT_BASE_URL: "http://127.0.0.1:8104/path" },
    { ERPNEXT_SITE_HOST: "bad\r\nHost: bad" },
  ]) {
    const f = fake();
    await assert.rejects(collect(input, { ...env, ...patch }, f.fetch));
    assert.equal(f.calls.length, 0);
  }
});
test("wrong native actor stops before Item and permission calls", async () => {
  const f = fake("wrong-user");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.requests.length, 1);
});
test("cross tenant scope stops before permission RPC", async () => {
  const f = fake("cross-tenant");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.requests.length, 2);
});
test("disabled Item rejected", async () => {
  const f = fake("disabled");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.requests.length, 2);
});
test("unit drift after RPC invalidates completion", async () => {
  const f = fake("unit-drift");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.error, "ITEM_SCOPE_OR_BASIS_AFTER_INVALID");
});
test("identity drift invalidates completion", async () => {
  const f = fake("identity-drift");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.error, "ORIGINAL_IDENTITY_AFTER_NOT_VERIFIED");
});
test("HTTP403 is refusal and not no permission or absent data", async () => {
  const f = fake("403");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.requests[0].status, 403);
  assert.equal(r.observations.length, 0);
});
test("transport exception redacted", async () => {
  const f = fake("throw");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert(!JSON.stringify(r).includes("sensitive-fixture"));
});
test("parse exception redacted evenHTTP200", async () => {
  const f = fake("bad-json");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.requests[0].status, 200);
  assert(!JSON.stringify(r).includes("sensitive-fixture"));
});
test("read disagreement records non-completion rather than permission grant", async () => {
  const f = fake("disagree");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.observations[0].error, "NATIVE_READ_PREDICATES_DISAGREE");
});
test("non-bit read flag invalid", async () => {
  const f = fake("bad-read");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.observations[0].error, "PERMISSION_RESPONSE_INVALID");
});
test("missing select invalid instead of false assumption", async () => {
  const f = fake("missing-select");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
});
test("non-boolean has_permission invalid", async () => {
  const f = fake("bad-boolean");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
});
test("both native false are a valid denied observation,never write clearance", async () => {
  const f = fake("false-read");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, true);
  assert(
    r.observations.every(
      (x) =>
        !x.evaluated_read && !x.has_read_permission && x.read_results_match,
    ),
  );
  assert.equal(r.Inventory_complete_visibility_proven, false);
});
