import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])]),
        )
      : value;
export function canonicalHash(value) {
  const copy = { ...value };
  delete copy.integrity_sha256;
  return sha256(JSON.stringify(canonical(copy)));
}

// Only the keywords used by the ledger contract are supported; additions fail closed.
function schemaErrors(value, schema, rootSchema, label = "ledger") {
  const errors = [];
  const supported = new Set([
    "$schema",
    "$id",
    "$defs",
    "$ref",
    "title",
    "type",
    "const",
    "enum",
    "anyOf",
    "properties",
    "required",
    "additionalProperties",
    "items",
    "minItems",
    "uniqueItems",
    "minLength",
    "pattern",
  ]);
  for (const key of Object.keys(schema))
    if (!supported.has(key))
      errors.push(`${label}: unsupported schema keyword ${key}`);
  if (schema.$ref) {
    if (!/^#\/\$defs\/[A-Za-z0-9_-]+$/.test(schema.$ref))
      return [`${label}: unsupported schema ref`];
    const target = rootSchema.$defs?.[schema.$ref.split("/").at(-1)];
    return target
      ? schemaErrors(value, target, rootSchema, label)
      : [`${label}: missing schema ref`];
  }
  if (
    schema.anyOf &&
    !schema.anyOf.some(
      (s) => schemaErrors(value, s, rootSchema, label).length === 0,
    )
  )
    errors.push(`${label}: no valid schema alternative`);
  const actual =
    value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  if (schema.type && schema.type !== actual)
    return [...errors, `${label}: expected ${schema.type}`];
  if ("const" in schema && value !== schema.const)
    errors.push(`${label}: const mismatch`);
  if (schema.enum && !schema.enum.includes(value))
    errors.push(`${label}: enum mismatch`);
  if (actual === "string") {
    if (schema.minLength && value.trim().length < schema.minLength)
      errors.push(`${label}: empty/short string`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value))
      errors.push(`${label}: pattern mismatch`);
  }
  if (actual === "object") {
    for (const key of schema.required || [])
      if (!(key in value)) errors.push(`${label}: missing ${key}`);
    for (const [key, child] of Object.entries(value)) {
      if (schema.properties?.[key])
        errors.push(
          ...schemaErrors(
            child,
            schema.properties[key],
            rootSchema,
            `${label}.${key}`,
          ),
        );
      else if (schema.additionalProperties === false)
        errors.push(`${label}: unknown property ${key}`);
    }
  }
  if (actual === "array") {
    if (value.length < (schema.minItems || 0))
      errors.push(`${label}: too few items`);
    if (
      schema.uniqueItems &&
      new Set(value.map((v) => JSON.stringify(canonical(v)))).size !==
        value.length
    )
      errors.push(`${label}: duplicate item`);
    if (schema.items)
      value.forEach((v, i) =>
        errors.push(
          ...schemaErrors(v, schema.items, rootSchema, `${label}[${i}]`),
        ),
      );
  }
  return errors;
}

function readReference(ref, root) {
  if (
    !ref ||
    !/^repo:\/\/[A-Za-z0-9_./-]+$/.test(ref.uri || "") ||
    !/^[a-f0-9]{64}$/.test(ref.integrity_sha256 || "")
  )
    throw new Error("invalid evidence reference");
  const relative = ref.uri.slice(7);
  if (relative.split("/").some((p) => !p || p === "." || p === ".."))
    throw new Error("evidence path escape");
  const resolved = fs.realpathSync(path.resolve(root, relative));
  const inside = path.relative(fs.realpathSync(root), resolved);
  if (inside.startsWith("..") || path.isAbsolute(inside))
    throw new Error("evidence path escape");
  const bytes = fs.readFileSync(resolved);
  if (sha256(bytes) !== ref.integrity_sha256)
    throw new Error(`evidence raw hash mismatch: ${relative}`);
  return bytes;
}

function readControlled(ref, root) {
  const value = JSON.parse(readReference(ref, root));
  if (
    !value.integrity_sha256 ||
    canonicalHash(value) !== value.integrity_sha256
  )
    throw new Error("controlled evidence self-hash mismatch");
  return value;
}

function verifyNestedReferences(value, root) {
  if (!value || typeof value !== "object") return;
  if ("uri" in value && "integrity_sha256" in value) readReference(value, root);
  else
    for (const child of Object.values(value))
      verifyNestedReferences(child, root);
}

function workItem(id, root) {
  if (!/^ACI-[0-9]{4,}$/.test(id)) throw new Error("invalid WorkItem id");
  const value = JSON.parse(
    fs.readFileSync(path.join(root, ".agents/work-items", `${id}.json`)),
  );
  if (
    value.work_item_id !== id ||
    canonicalHash(value) !== value.integrity_sha256
  )
    throw new Error(`WorkItem identity/self-hash mismatch: ${id}`);
  return value;
}

function scopeDecision(requirement, root, bindRelease = false) {
  const decision = readControlled(requirement.scope_decision_ref, root);
  if (
    decision.decision_type !== "REQUIREMENT_SCOPE" ||
    decision.requirement_id !== requirement.requirement_id ||
    decision.scope_status !== requirement.scope_status ||
    decision.decision_principal !== "project_owner@ai-clinic-os"
  )
    throw new Error("scope decision mismatch");
  readReference(decision.authorization_source_ref, root);
  if (
    bindRelease &&
    (decision.release_batch_id !== requirement.release_batch_id ||
      decision.target_environment !== requirement.target_environment)
  )
    throw new Error("scope decision release target/batch mismatch");
}

function matchAllowed(file, pattern) {
  if (pattern === file) return true;
  // Existing controlled WorkItems use suffix globs, never arbitrary regex.
  if (
    !pattern.endsWith("*") ||
    pattern.slice(0, -1).includes("*") ||
    pattern.includes("..")
  )
    return false;
  return file.startsWith(pattern.slice(0, -1));
}

export function validateLedger(ledger, { root, schema, previous } = {}) {
  const errors = schemaErrors(ledger, schema, schema);
  if (errors.length) return errors;
  const attempt = (label, fn) => {
    try {
      return fn();
    } catch (error) {
      errors.push(`${label}: ${error.message}`);
      return null;
    }
  };
  const plan = attempt("plan", () =>
    JSON.parse(readReference(ledger.plan_ref, root)),
  );
  attempt("source request", () =>
    readReference(ledger.source_request_ref, root),
  );
  if (
    !plan?.tasks ||
    !plan.original_scope_crosswalk ||
    !plan.findings ||
    !plan.release_batches
  )
    return [...errors, "plan contract missing"];
  const records = new Map();
  for (const r of ledger.requirements) {
    if (records.has(r.requirement_id))
      errors.push(`duplicate requirement ${r.requirement_id}`);
    records.set(r.requirement_id, r);
  }
  const taskIds = new Set(plan.tasks.map((t) => t.id));
  const scopeIds = new Set(
    plan.original_scope_crosswalk
      .filter((s) => s.required)
      .map((s) => s.scope_id),
  );
  const findingIds = new Set(plan.findings.map((f) => f.id));
  for (const t of plan.tasks) {
    const mapped = ledger.requirements.filter((r) => r.task_ids.includes(t.id));
    if (!mapped.length) errors.push(`missing task mapping ${t.id}`);
    for (const dep of t.depends_on)
      if (
        !mapped.some((r) =>
          r.depends_on.some((id) => records.get(id)?.task_ids.includes(dep)),
        )
      )
        errors.push(`missing dependency mapping ${t.id}->${dep}`);
  }
  for (const s of plan.original_scope_crosswalk.filter((s) => s.required))
    for (const id of s.task_ids)
      if (
        !ledger.requirements.some(
          (r) => r.task_ids.includes(id) && r.scope_ids.includes(s.scope_id),
        )
      )
        errors.push(`missing scope mapping ${s.scope_id}->${id}`);
  for (const f of plan.findings)
    for (const id of f.task_ids)
      if (
        !ledger.requirements.some(
          (r) => r.task_ids.includes(id) && r.finding_ids.includes(f.id),
        )
      )
        errors.push(`missing finding mapping ${f.id}->${id}`);
  for (const r of ledger.requirements) {
    const label = r.requirement_id;
    const extension = r.task_ids.some((id) => !taskIds.has(id));
    if (extension)
      attempt(`${label} new task scope`, () => scopeDecision(r, root, true));
    const riskOrder = ["LOW", "MODERATE", "HIGH", "CRITICAL"];
    for (const task of plan.tasks.filter((t) => r.task_ids.includes(t.id)))
      if (
        task.risk_level &&
        riskOrder.indexOf(r.risk_level) < riskOrder.indexOf(task.risk_level)
      )
        errors.push(`${label}: frozen task risk downgrade`);
    for (const id of r.scope_ids)
      if (!scopeIds.has(id))
        errors.push(`${label}: unknown required scope ${id}`);
    for (const id of r.finding_ids)
      if (!findingIds.has(id)) errors.push(`${label}: unknown finding ${id}`);
    if (r.scope_status !== "REQUIRED")
      attempt(`${label} scope`, () => scopeDecision(r, root));
    const governanceOnly = r.task_ids.every((id) =>
      ["W00", "W01", "W02"].includes(id),
    );
    if (
      r.delivery_kind === "DOCUMENT" ||
      (!governanceOnly && r.delivery_kind !== "BUSINESS")
    )
      errors.push(
        `${label}: delivery_kind cannot downgrade code/business obligations`,
      );
    if (
      r.delivery_kind === "BUSINESS" &&
      r.target_environment !== "https://clinic.boonai.cn/"
    )
      errors.push(`${label}: wrong target_environment`);
    const batch = plan.release_batches.find((b) => b.id === r.release_batch_id);
    if (
      !extension &&
      (!batch || !r.task_ids.every((id) => batch.requires.includes(id)))
    )
      errors.push(`${label}: release_batch_id mismatch`);
    attempt(label, () => verifyNestedReferences(r, root));
    const works = r.work_item_ids
      .map((id) => attempt(label, () => workItem(id, root)))
      .filter(Boolean);
    for (const w of works) {
      attempt(`${label} WorkItem refs`, () => verifyNestedReferences(w, root));
      if (w.risk_level && w.risk_level !== r.risk_level)
        errors.push(`${label}: WorkItem risk mismatch`);
    }
    for (const file of r.allowed_change_paths) {
      if (file.split("/").some((p) => p === "." || p === ".."))
        errors.push(`${label}: change path escape`);
      if (
        !works.some((w) => w.allowed_paths?.some((p) => matchAllowed(file, p)))
      )
        errors.push(`${label}: path not in controlled WorkItem ${file}`);
    }
    if (r.work_item_ids.length && !r.execution_authorization_ref)
      errors.push(`${label}: missing execution authority`);
    if (
      r.work_item_ids.length &&
      r.components.includes("TO_BE_SCOPED_BEFORE_IMPLEMENTATION")
    )
      errors.push(`${label}: deployment components not scoped before claim`);
    const started = !["NOT_STARTED", "FAILED"].includes(
      r.implementation_status,
    );
    if (started) {
      if (!works.length || !r.execution_authorization_ref)
        errors.push(`${label}: missing implementation WorkItem/authority`);
      const receipt = attempt(`${label} implementation evidence`, () =>
        JSON.parse(readReference(r.implementation_evidence_ref, root)),
      );
      if (
        receipt &&
        (receipt.result !== "PASS" ||
          receipt.requirement_id !== r.requirement_id ||
          !works.some(
            (w) =>
              w.work_item_id === receipt.work_item_id &&
              w.implementation_principal === receipt.implementation_principal,
          ) ||
          !receipt.commands?.length ||
          !receipt.artifacts?.some((ref) =>
            r.allowed_change_paths.includes(ref.uri?.slice(7)),
          ))
      )
        errors.push(`${label}: incomplete implementation evidence`);
      if (receipt)
        attempt(`${label} implementation artifacts`, () =>
          verifyNestedReferences(receipt, root),
        );
      for (const dep of r.depends_on)
        if (records.get(dep)?.implementation_status !== "OWNER_ACCEPTED")
          errors.push(`${label}: dependency not OWNER_ACCEPTED ${dep}`);
    }
    if (
      ["INDEPENDENTLY_VALIDATED", "OWNER_ACCEPTED", "SUPERSEDED"].includes(
        r.implementation_status,
      )
    ) {
      const vr = attempt(`${label} validation`, () =>
        readControlled(r.validation_ref, root),
      );
      const w = works[0];
      if (
        !r.candidate_sha ||
        !vr ||
        !w ||
        vr.schema_version !== "2.1.0" ||
        !/^VR-[0-9]+$/.test(vr.report_id || "") ||
        vr.work_item_id !== w.work_item_id ||
        vr.commit_or_tree_ref !== r.candidate_sha ||
        vr.conclusion !== "PASS" ||
        !vr.evidence?.length ||
        !vr.results?.some((result) => result.status === "PASS") ||
        vr.results?.some(
          (result) => result.status !== "PASS" || !result.evidence_ref,
        )
      )
        errors.push(`${label}: validation candidate/result mismatch`);
      if (vr && w) {
        if (
          vr.implementation_principal !== w.implementation_principal ||
          vr.validation_principal !== w.validation_principal ||
          vr.implementation_principal === vr.validation_principal ||
          (r.risk_level !== "LOW" && !vr.validation_principal)
        )
          errors.push(`${label}: validation separation mismatch`);
        if (
          JSON.stringify(canonical(vr.scope)) !==
          JSON.stringify(canonical(w.scope))
        )
          errors.push(`${label}: validation scope mismatch`);
        attempt(`${label} validation evidence`, () =>
          verifyNestedReferences(vr, root),
        );
      }
      if (["OWNER_ACCEPTED", "SUPERSEDED"].includes(r.implementation_status)) {
        const ap = attempt(`${label} acceptance`, () =>
          readControlled(r.acceptance_ref, root),
        );
        if (
          !ap ||
          !w ||
          !vr ||
          ap.work_item_id !== w.work_item_id ||
          ap.acceptance_type !== "OWNER_FINAL_ACCEPTANCE" ||
          ap.acceptance_granted !== true ||
          ap.final_owner_decision !== "ACCEPTED" ||
          ap.accepted_candidate?.commit_sha !== r.candidate_sha ||
          ap.accepted_candidate?.validation_report !== vr.report_id ||
          ap.acceptance_principal !== "project_owner@ai-clinic-os" ||
          ap.implementation_principal !== w.implementation_principal ||
          ap.validation_principal !== vr.validation_principal ||
          [w.implementation_principal, vr.validation_principal].includes(
            ap.acceptance_principal,
          ) ||
          !ap.accepted_validation_chain?.some(
            (ref) =>
              ref.uri === r.validation_ref.uri &&
              ref.integrity_sha256 === r.validation_ref.integrity_sha256,
          )
        )
          errors.push(
            `${label}: acceptance candidate/separation/chain mismatch`,
          );
        if (ap)
          attempt(`${label} acceptance source`, () => {
            readReference(ap.authorization_source_ref, root);
            verifyNestedReferences(ap, root);
          });
        if (r.production_status === "NOT_RELEASED")
          errors.push(
            `${label}: accepted must remain RELEASE_PENDING/BLOCKED, not forgotten`,
          );
      }
    }
    if (
      ["RELEASE_PENDING", "BLOCKED", "ROLLED_BACK"].includes(
        r.production_status,
      ) &&
      !r.blocked_reason.trim()
    )
      errors.push(`${label}: missing release reason/next action`);
    // W00 cannot authenticate actual runtime bytes or deployment authorization.
    if (
      r.production_status === "PRODUCTION_VERIFIED" ||
      r.implementation_status === "SUPERSEDED"
    )
      errors.push(
        `${label}: W02 governed runtime/successor verifier required; v1 fails closed`,
      );
    if (
      r.lifecycle === "CLOSED" &&
      (r.implementation_status !== "OWNER_ACCEPTED" ||
        r.delivery_kind === "BUSINESS")
    )
      errors.push(
        `${label}: CLOSED without accepted and manifest-matching production proof`,
      );
    if (
      r.delivery_kind !== "BUSINESS" &&
      r.production_status !== "NOT_RELEASED" &&
      r.production_status !== "RELEASE_PENDING" &&
      r.production_status !== "BLOCKED"
    )
      errors.push(
        `${label}: governance/document may not claim cloud deployment`,
      );
  }
  const visiting = new Set(),
    done = new Set();
  const visit = (id) => {
    if (visiting.has(id)) {
      errors.push(`dependency cycle ${id}`);
      return;
    }
    if (done.has(id)) return;
    const r = records.get(id);
    if (!r) {
      errors.push(`missing dependency ${id}`);
      return;
    }
    visiting.add(id);
    r.depends_on.forEach(visit);
    visiting.delete(id);
    done.add(id);
  };
  records.forEach((_, id) => visit(id));
  if (previous) {
    if (JSON.stringify(previous.plan_ref) !== JSON.stringify(ledger.plan_ref))
      errors.push("frozen plan changed; governed plan successor required");
    for (const old of previous.requirements || []) {
      const r = records.get(old.requirement_id);
      if (!r) {
        errors.push(`requirement removed ${old.requirement_id}`);
        continue;
      }
      if (
        old.implementation_status === "OWNER_ACCEPTED" &&
        r.implementation_status !== "OWNER_ACCEPTED"
      )
        errors.push(
          `${r.requirement_id}: accepted status cannot be erased; W02 successor required`,
        );
      for (const field of [
        "scope_status",
        "delivery_kind",
        "target_environment",
      ])
        if (r[field] !== old[field])
          attempt(`${r.requirement_id} scope change ${field}`, () =>
            scopeDecision(r, root),
          );
      for (const field of ["scope_ids", "finding_ids", "task_ids"])
        if (old[field]?.some((id) => !r[field].includes(id)))
          errors.push(`${r.requirement_id}: removed ${field} mapping`);
      for (const field of [
        "source_ref",
        "source_locator",
        "acceptance_criteria",
        "risk_level",
      ])
        if (JSON.stringify(old[field]) !== JSON.stringify(r[field]))
          errors.push(
            `${r.requirement_id}: frozen request contract changed; append an authorized successor requirement`,
          );
      for (const field of ["candidate_sha", "validation_ref", "acceptance_ref"])
        if (
          ["OWNER_ACCEPTED", "SUPERSEDED"].includes(
            old.implementation_status,
          ) &&
          JSON.stringify(old[field]) !== JSON.stringify(r[field])
        )
          errors.push(
            `${r.requirement_id}: accepted evidence changed; W02 successor required`,
          );
    }
  }
  return errors;
}

export function verifyChangedPaths(ledger, files, { root }) {
  const monitored = (file) =>
    /^(apps|packages|services|infra|testing|scripts)\//.test(file) ||
    /^\.agents\/(scripts|schemas|templates)\//.test(file) ||
    file.startsWith(".github/") ||
    (!file.includes("/") &&
      /\.(mjs|cjs|js|ts|tsx|py|sh|ps1|json|ya?ml)$/.test(file)) ||
    file === "AGENTS.md";
  return files.filter(monitored).flatMap((file) => {
    const covered = ledger.requirements.some(
      (r) =>
        r.scope_status === "REQUIRED" &&
        r.lifecycle === "OPEN" &&
        r.execution_authorization_ref &&
        r.allowed_change_paths.includes(file) &&
        r.work_item_ids.some((id) => {
          try {
            const w = workItem(id, root);
            return w.allowed_paths?.some((p) => matchAllowed(file, p));
          } catch {
            return false;
          }
        }),
    );
    return covered ? [] : [`unregistered controlled change: ${file}`];
  });
}
