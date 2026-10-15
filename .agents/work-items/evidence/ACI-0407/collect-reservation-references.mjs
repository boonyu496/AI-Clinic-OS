// Operator evidence only. Reservation metadata never proves live business usage or history completeness.
export const targetDocTypes = [
  "Purchase Order",
  "Sales Order",
  "Material Request",
  "Pick List",
  "Purchase Receipt",
  "Job Card",
  "Subcontracting Inward Order",
  "Stock Reservation Entry",
];
export const itemFields = [
  "name",
  "item_code",
  "stock_uom",
  "custom_ai_clinic_tenant_id",
  "custom_ai_clinic_clinic_id",
  "disabled",
];
const ID = "/api/method/frappe.auth.get_logged_user";
const object = (x) => x && typeof x === "object" && !Array.isArray(x);
export async function collectReservationReferences(
  input,
  env,
  fetchImpl = fetch,
) {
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
      operation: "ORIGINAL_INVENTORY_LEGACY_RESERVATION_REFERENCE_SCOPE",
      scope: input.scope,
      correlation_id: input.correlation_id,
      recorded_at_utc: new Date().toISOString(),
      snapshots: [],
      metadata: [],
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
    if (
      ![
        ID,
        "/api/method/frappe.desk.form.load.getdoctype",
        ...resources,
      ].includes(path)
    )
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
  for (const doctype of targetDocTypes) {
    const r = await get(
      "/api/method/frappe.desk.form.load.getdoctype",
      { doctype, with_parent: "0" },
      "RESERVATION_METADATA_" + doctype,
    );
    if (r.error) return finish("METADATA_READ_REFUSED_OR_FAILED");
    const docs = r.body?.docs;
    if (
      !Array.isArray(docs) ||
      !docs.length ||
      docs.length > 32 ||
      docs.some(
        (x) =>
          !object(x) ||
          x.doctype !== "DocType" ||
          typeof x.name !== "string" ||
          !x.name ||
          x.name.length > 128,
      ) ||
      docs.filter((x) => x.name === doctype).length !== 1
    )
      return finish("METADATA_BUNDLE_INVALID");
    const schemas = [];
    const schema_occurrences = [];
    let duplicate_child_schema_entries_identical = 0;
    for (const d of docs) {
      if (!Array.isArray(d.fields) || d.fields.length > 4096)
        return finish("METADATA_FIELDS_INVALID");
      const fields = [];
      for (const f of d.fields) {
        if (
          !object(f) ||
          typeof f.fieldname !== "string" ||
          !/^[a-zA-Z0-9_]+$/.test(f.fieldname) ||
          typeof f.fieldtype !== "string" ||
          !f.fieldtype ||
          f.fieldtype.length > 64
        )
          return finish("METADATA_FIELD_INVALID");
        const x = { fieldname: f.fieldname, fieldtype: f.fieldtype };
        if (
          ["Link", "Table", "Table MultiSelect", "Dynamic Link"].includes(
            f.fieldtype,
          ) ||
          (f.fieldtype === "Select" &&
            ["voucher_type", "from_voucher_type"].includes(f.fieldname))
        ) {
          if (
            typeof f.options !== "string" ||
            !f.options ||
            f.options.length > 256
          )
            return finish("METADATA_LINK_OR_TABLE_OPTIONS_INVALID");
          x.options = f.options;
          if (
            ["Table", "Table MultiSelect"].includes(f.fieldtype) &&
            !docs.some((v) => v.name === f.options)
          )
            return finish("METADATA_CHILD_SCHEMA_MISSING");
        }
        fields.push(x);
      }
      if (new Set(fields.map((x) => x.fieldname)).size !== fields.length)
        return finish("METADATA_DUPLICATE_FIELDS");
      schema_occurrences.push({
        occurrence_index: schema_occurrences.length,
        name: d.name,
        fields,
      });
      const prior = schemas.find((x) => x.name === d.name);
      if (prior) {
        if (JSON.stringify(prior.fields) !== JSON.stringify(fields))
          return finish("METADATA_DUPLICATE_CHILD_CONFLICT");
        duplicate_child_schema_entries_identical++;
      } else schemas.push({ name: d.name, fields });
    }
    result.metadata.push({
      doctype,
      schemas,
      duplicate_child_schema_entries_identical,
      schema_occurrences,
    });
  }
  const after = await snapshot("AFTER");
  if (!after) return finish("AFTER_SCOPE_OR_IDENTITY_NOT_VERIFIED");
  result.snapshots.push(after);
  const { phase: b, ...bv } = before,
    { phase: a, ...av } = after;
  if (JSON.stringify(bv) !== JSON.stringify(av))
    return finish("BEFORE_AFTER_MINIMAL_FIELDS_DRIFT");
  result.metadata_read_does_not_prove_business_permission_or_usage = true;
  result.completed = true;
  return finish();
}
