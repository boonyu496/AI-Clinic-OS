import test from "node:test";
import assert from "node:assert/strict";
import {
  collectGeneralReadSelect as collect,
  targetDocTypes,
} from "./collect-general-read-select.mjs";
const input = {
  scope: { tenant: "test-tenant", clinic: "test-clinic" },
  items: [0, 1, 2].map((i) => ({
    item_code: "test-item-" + i,
    stock_uom: "test-base",
  })),
  subject_user: "test-inventory",
  company: "test-company",
  warehouse: "test-warehouse",
  correlation_id: "test-correlation",
};
const env = {
  CLINIC_ERP_TENANT_ID: "test-tenant",
  CLINIC_ERP_CLINIC_ID: "test-clinic",
  ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
  ERPNEXT_SITE_HOST: "test.invalid",
  ERPNEXT_INVENTORY_API_KEY: "fixture-key",
  ERPNEXT_INVENTORY_API_SECRET: "fixture-secret",
  ERPNEXT_COMPANY: input.company,
  ERPNEXT_WAREHOUSE: input.warehouse,
};
function fake(mode) {
  let identity = 0,
    items = 0,
    warehouse = 0;
  const calls = [];
  return {
    calls,
    fetch: async (url, options) => {
      calls.push({
        url: String(url),
        method: options.method,
        redirect: options.redirect,
      });
      const path = url.pathname;
      let body;
      if (mode === "throw") throw Error("sensitive-fixture");
      if (mode === "bad-json")
        return {
          ok: true,
          status: 200,
          json: async () => {
            throw Error("sensitive-fixture");
          },
        };
      if (path.endsWith("get_logged_user"))
        body = {
          message:
            mode === "admin"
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
            stock_uom:
              mode === "unit-drift" && items > 3 ? "other" : "test-base",
            disabled: 0,
            custom_ai_clinic_tenant_id:
              mode === "cross-tenant" ? "other" : input.scope.tenant,
            custom_ai_clinic_clinic_id: input.scope.clinic,
            item_defaults:
              mode === "no-default" ? [] : [{ company: input.company }],
            item_name: "sensitive-fixture",
          },
        };
      } else if (path.startsWith("/api/resource/Company/"))
        body = {
          data: {
            doctype: "Company",
            name: mode === "wrong-company" ? "other" : input.company,
            opening_balance: "sensitive-fixture",
          },
        };
      else if (path.startsWith("/api/resource/Warehouse/")) {
        warehouse++;
        body = {
          data: {
            doctype: "Warehouse",
            name: input.warehouse,
            company:
              mode === "warehouse-drift" && warehouse > 1
                ? "other"
                : input.company,
            disabled: mode === "disabled" ? 1 : 0,
            is_group: mode === "group" ? 1 : 0,
            private: "sensitive-fixture",
          },
        };
      } else if (path.endsWith("has_permission")) {
        assert.equal(url.searchParams.get("docname"), "");
        assert(targetDocTypes.includes(url.searchParams.get("doctype")));
        assert(["read", "select"].includes(url.searchParams.get("perm_type")));
        assert.equal(url.searchParams.has("user"), false);
        if (mode === "403")
          return {
            ok: false,
            status: 403,
            json: async () => ({ error: "sensitive-fixture" }),
          };
        body = {
          message: {
            has_permission:
              mode === "bad-bool"
                ? 1
                : mode === "all-denied"
                  ? false
                  : url.searchParams.get("doctype") !== "Server Script",
          },
        };
      } else throw Error("UNAPPROVED_CALL");
      return { ok: true, status: 200, json: async () => body };
    },
  };
}
test("nine allow one deny on32read calls with all safety boundaries preserved", async () => {
  const f = fake();
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, true);
  assert.equal(r.requests.length, 32);
  assert.equal(r.predicates.filter((x) => x.read && x.select).length, 9);
  assert.equal(r.predicates.at(-1).read, false);
  assert.equal(r.predicates.at(-1).select, false);
  assert.equal(
    r.scope_basis_and_configured_mapping_at_recorded_reads_match,
    true,
  );
  for (const k of [
    "Inventory_complete_visibility_proven",
    "record_or_query_filter_scope_verified",
    "role_cache_or_merged_hook_values_exported",
    "all_historical_parent_company_verified",
    "atomic_snapshot",
  ])
    assert.equal(r[k], false);
  assert(f.calls.every((x) => x.method === "GET" && x.redirect === "error"));
  assert(!JSON.stringify(r).includes("sensitive-fixture"));
  assert(!JSON.stringify(r).includes("fixture-secret"));
  assert(
    !f.calls.some((x) =>
      /login|get_count|\/resource\/(?:Stock|Server)|get_docinfo/.test(x.url),
    ),
  );
});
test("invalid or changed input mapping before network", async () => {
  for (const patch of [
    { subject_user: "Administrator" },
    { subject_user: "Guest" },
    { items: input.items.slice(0, 2) },
    { items: [input.items[0], input.items[0], input.items[2]] },
    { scope: { tenant: "other", clinic: "test-clinic" } },
    { company: "other" },
    { warehouse: "other" },
    { correlation_id: "" },
  ]) {
    const f = fake();
    await assert.rejects(collect({ ...input, ...patch }, env, f.fetch));
    assert.equal(f.calls.length, 0);
  }
});
test("public endpoint or credential URL refused before network", async () => {
  for (const url of [
    "http://example.invalid:8104",
    "http://user:password@127.0.0.1:8104",
    "http://127.0.0.1:8104/path",
  ]) {
    const f = fake();
    await assert.rejects(
      collect(input, { ...env, ERPNEXT_BASE_URL: url }, f.fetch),
    );
    assert.equal(f.calls.length, 0);
  }
});
test("native administrator substituted actor refused", async () => {
  const f = fake("admin");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.requests.length, 1);
});
test("cross tenant stops before general predicate", async () => {
  const f = fake("cross-tenant");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.requests.length, 2);
});
test("missing Item default company refused", async () => {
  const f = fake("no-default");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.predicates.length, 0);
});
test("wrong company resource id refused", async () => {
  const f = fake("wrong-company");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.predicates.length, 0);
});
test("disabled warehouse refused", async () => {
  const f = fake("disabled");
  assert.equal((await collect(input, env, f.fetch)).completed, false);
});
test("group warehouse refused", async () => {
  const f = fake("group");
  assert.equal((await collect(input, env, f.fetch)).completed, false);
});
test("warehouse company drift after predicates invalidates completion", async () => {
  const f = fake("warehouse-drift");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.error, "SCOPE_OR_MAPPING_AFTER_INVALID");
});
test("unit drift after predicates invalidates completion", async () => {
  const f = fake("unit-drift");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
});
test("identity drift invalidates completion", async () => {
  const f = fake("identity-drift");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.error, "ORIGINAL_IDENTITY_AFTER_NOT_VERIFIED");
});
test("HTTP403 remains refusal rather than nativefalse", async () => {
  const f = fake("403");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.predicates[0].read_error, "NATIVE_READ_REFUSED");
  assert.equal(Object.hasOwn(r.predicates[0], "read"), false);
});
test("invalid boolean fails without coercion", async () => {
  const f = fake("bad-bool");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert.equal(r.predicates[0].read_error, "PERMISSION_ENVELOPE_INVALID");
});
test("transport failure redacted", async () => {
  const f = fake("throw");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert(!JSON.stringify(r).includes("sensitive-fixture"));
});
test("parse failure redacted evenHTTP200", async () => {
  const f = fake("bad-json");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, false);
  assert(!JSON.stringify(r).includes("sensitive-fixture"));
});
test("all nativefalse are completed denial observations without globalclearance", async () => {
  const f = fake("all-denied");
  const r = await collect(input, env, f.fetch);
  assert.equal(r.completed, true);
  assert(r.predicates.every((x) => x.read === false && x.select === false));
  assert.equal(r.Inventory_complete_visibility_proven, false);
});
