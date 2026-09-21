"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..", "..");

function sha256File(absPath) {
  return crypto
    .createHash("sha256")
    .update(fs.readFileSync(absPath))
    .digest("hex");
}

function repoPath(uri) {
  if (!uri.startsWith("repo://")) throw new Error("unsupported uri " + uri);
  return path.join(ROOT, uri.slice("repo://".length).replace(/\//g, path.sep));
}

function checkRef(label, ref) {
  const abs = repoPath(ref.uri);
  const actual = sha256File(abs);
  const match = actual === ref.integrity_sha256;
  console.log(
    "%s uri=%s declared=%s actual=%s match=%s",
    label,
    ref.uri,
    ref.integrity_sha256,
    actual,
    match,
  );
  return match;
}

const workItem = JSON.parse(
  fs.readFileSync(
    path.join(ROOT, ".agents", "work-items", "ACI-0257.json"),
    "utf8",
  ),
);
const agentOutput = JSON.parse(
  fs.readFileSync(
    path.join(ROOT, ".agents", "work-items", "agent-outputs", "ACI-0257.json"),
    "utf8",
  ),
);

const refs = [
  ["workItem.human_gate_record", workItem.human_gate_record],
  ["workItem.task_request_ref", workItem.task_request_ref],
  ["workItem.agent_output_ref", workItem.agent_output_ref],
  [
    "agentOutput.authorization_proof",
    agentOutput.scope.authorization_proof.proof_ref,
  ],
];
for (const [index, item] of (agentOutput.evidence || []).entries()) {
  refs.push(["agentOutput.evidence." + index, item]);
}
for (const [index, item] of (agentOutput.artifacts || []).entries()) {
  refs.push(["agentOutput.artifacts." + index, item]);
}

let ok = true;
for (const [label, ref] of refs) {
  if (!checkRef(label, ref)) ok = false;
}
if (!ok) process.exit(1);
console.log("ACI0257_HASH_RECOMPUTE=PASS");
