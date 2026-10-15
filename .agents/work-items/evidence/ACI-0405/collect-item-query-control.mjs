// Operator evidence only. Known-positive Item queries do not prove history completeness.
export const itemFields = [
  "name",
  "item_code",
  "stock_uom",
  "custom_ai_clinic_tenant_id",
  "custom_ai_clinic_clinic_id",
  "disabled",
];
const ID = "/api/method/frappe.auth.get_logged_user",
  LIST = "/api/method/frappe.client.get_list",
  COUNT = "/api/method/frappe.client.get_count";
const object = (x) => x && typeof x === "object" && !Array.isArray(x);
export async function collectItemQueryControl(input, env, fetchImpl = fetch) {
  if (
    !object(input?.scope) ||
    Object.keys(input.scope).sort().join() !== "clinic,tenant" ||
    !input.scope.tenant ||
    !input.scope.clinic ||
    input.scope.tenant !== env.CLINIC_ERP_TENANT_ID ||
    input.scope.clinic !== env.CLINIC_ERP_CLINIC_ID ||
    !Array.isArray(input.items) ||
    input.items.length !== 3 ||
    new Set(input.items.map((x) => x?.item_code)).size !== 3 ||
    input.items.some(
      (x) =>
        typeof x?.item_code !== "string" ||
        !x.item_code ||
        typeof x.stock_uom !== "string" ||
        !x.stock_uom,
    ) ||
    typeof input.subject_user !== "string" ||
    !input.subject_user ||
    ["Administrator", "Guest"].includes(input.subject_user) ||
    !input.company ||
    !input.warehouse ||
    input.company !== env.ERPNEXT_COMPANY ||
    input.warehouse !== env.ERPNEXT_WAREHOUSE ||
    !input.correlation_id ||
    !env.ERPNEXT_INVENTORY_API_KEY ||
    !env.ERPNEXT_INVENTORY_API_SECRET ||
    !/^[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(env.ERPNEXT_SITE_HOST || "")
  )
    throw Error("ORIGINAL_SCOPE_MAPPING_OR_INPUT_INVALID");
  const base = new URL(env.ERPNEXT_BASE_URL);
  const local =
    ["127.0.0.1", "localhost", "host.docker.internal"].includes(
      base.hostname,
    ) ||
    /^10\.(?:\d{1,3}\.){2}\d{1,3}$/.test(base.hostname) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(base.hostname) ||
    /^172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(base.hostname);
  if (
    !local ||
    base.protocol !== "http:" ||
    base.port !== "8104" ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash
  )
    throw Error("EXISTING_PRIVATE_ERP_ENDPOINT_REQUIRED");
  const requests = [],
    result = {
      operation: "ORIGINAL_INVENTORY_KNOWN_POSITIVE_ITEM_QUERY_CONTROL",
      scope: input.scope,
      correlation_id: input.correlation_id,
      recorded_at_utc: new Date().toISOString(),
      snapshots: [],
      queries: [],
      completed: false,
      global_history_visibility_proven: false,
      atomic_snapshot: false,
      business_mutations_requested: 0,
    };
  const headers = {
    Authorization: `token ${env.ERPNEXT_INVENTORY_API_KEY}:${env.ERPNEXT_INVENTORY_API_SECRET}`,
    Host: env.ERPNEXT_SITE_HOST,
    "X-Correlation-Id": input.correlation_id,
  };
  const resources = [
    ...input.items.map(
      (x) => "/api/resource/Item/" + encodeURIComponent(x.item_code),
    ),
    "/api/resource/Company/" + encodeURIComponent(input.company),
    "/api/resource/Warehouse/" + encodeURIComponent(input.warehouse),
  ];
  async function get(path, params, operation) {
    if (![ID, LIST, COUNT, ...resources].includes(path))
      throw Error("UNAPPROVED_READ_REQUEST");
    const url = new URL(path, base);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const entry = { operation, method: "GET", status: 0 };
    requests.push(entry);
    try {
      const r = await fetchImpl(url, {
        method: "GET",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      entry.status = r.status;
      if (!r.ok) return { error: "NATIVE_READ_REFUSED" };
      return { body: await r.json() };
    } catch {
      return { error: "NATIVE_TRANSPORT_OR_PARSE_FAILURE" };
    }
  }
  function finish(error) {
    if (error) result.error = error;
    result.requests = requests;
    result.finished_at_utc = new Date().toISOString();
    return result;
  }
  function minimalItem(x, target) {
    if (
      !object(x) ||
      x.name !== target.item_code ||
      x.item_code !== target.item_code ||
      x.stock_uom !== target.stock_uom ||
      x.disabled !== 0 ||
      x.custom_ai_clinic_tenant_id !== input.scope.tenant ||
      x.custom_ai_clinic_clinic_id !== input.scope.clinic
    )
      return null;
    return Object.fromEntries(itemFields.map((k) => [k, x[k]]));
  }
  async function snapshot(phase) {
    const id = await get(ID, {}, "IDENTITY_" + phase);
    if (id.error || id.body?.message !== input.subject_user) return null;
    const s = { phase, subject_user: id.body.message, items: [] };
    for (const target of input.items) {
      const r = await get(
        "/api/resource/Item/" + encodeURIComponent(target.item_code),
        {},
        "ITEM_" + phase,
      );
      const x = r.body?.data,
        v = minimalItem(x, target);
      if (
        r.error ||
        !v ||
        x.doctype !== "Item" ||
        !Array.isArray(x.item_defaults) ||
        !x.item_defaults.some((d) => d.company === input.company)
      )
        return null;
      s.items.push({ ...v, matched_default_company: input.company });
    }
    const c = await get(
      "/api/resource/Company/" + encodeURIComponent(input.company),
      {},
      "COMPANY_" + phase,
    );
    if (
      c.error ||
      c.body?.data?.doctype !== "Company" ||
      c.body.data.name !== input.company
    )
      return null;
    s.company = { name: c.body.data.name };
    const w = await get(
        "/api/resource/Warehouse/" + encodeURIComponent(input.warehouse),
        {},
        "WAREHOUSE_" + phase,
      ),
      x = w.body?.data;
    if (
      w.error ||
      !object(x) ||
      x.doctype !== "Warehouse" ||
      x.name !== input.warehouse ||
      x.company !== input.company ||
      x.disabled !== 0 ||
      x.is_group !== 0
    )
      return null;
    s.warehouse = {
      name: x.name,
      company: x.company,
      disabled: x.disabled,
      is_group: x.is_group,
    };
    return s;
  }
  const before = await snapshot("BEFORE");
  if (!before) return finish("BEFORE_SCOPE_OR_IDENTITY_NOT_VERIFIED");
  result.snapshots.push(before);
  for (const target of input.items) {
    const filters = JSON.stringify({
      item_code: target.item_code,
      custom_ai_clinic_tenant_id: input.scope.tenant,
      custom_ai_clinic_clinic_id: input.scope.clinic,
    });
    const list = await get(
      LIST,
      {
        doctype: "Item",
        filters,
        fields: JSON.stringify(itemFields),
        limit_start: "0",
        limit_page_length: "2",
        order_by: "name asc",
      },
      "KNOWN_ITEM_LIST",
    );
    if (
      list.error ||
      !Array.isArray(list.body?.message) ||
      list.body.message.length !== 1
    )
      return finish("KNOWN_ITEM_LIST_NOT_EXACTLY_ONE");
    const row = minimalItem(list.body.message[0], target);
    if (!row) return finish("KNOWN_ITEM_LIST_SCOPE_OR_UNIT_INVALID");
    const count = await get(
      COUNT,
      { doctype: "Item", filters },
      "KNOWN_ITEM_COUNT",
    );
    if (
      count.error ||
      !Number.isSafeInteger(count.body?.message) ||
      count.body.message !== 1
    )
      return finish("KNOWN_ITEM_COUNT_NOT_EXACTLY_ONE");
    result.queries.push({
      item: row,
      filters: JSON.parse(filters),
      list_count: 1,
      independent_native_count: count.body.message,
    });
  }
  const after = await snapshot("AFTER");
  if (!after) return finish("AFTER_SCOPE_OR_IDENTITY_NOT_VERIFIED");
  result.snapshots.push(after);
  const { phase: b, ...bv } = before,
    { phase: a, ...av } = after;
  if (JSON.stringify(bv) !== JSON.stringify(av))
    return finish("BEFORE_AFTER_MINIMAL_FIELDS_DRIFT");
  result.completed = true;
  return finish();
}
