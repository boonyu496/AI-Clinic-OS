import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const taskPath = ".agents/work-items/task-requests/ACI-0279.json";
const workPath = ".agents/work-items/ACI-0279.json";
const outputPath =
  ".agents/work-items/agent-outputs/ACI-0279-vr027901-remediation.json";

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function verifyTaskRequestSelfHash(task) {
  const { integrity_sha256: claimed, ...body } = task;
  return claimed === sha256(JSON.stringify(body));
}

function verifySelfHash(document) {
  const { integrity_sha256: claimed, ...body } = document;
  return claimed === sha256(JSON.stringify(body));
}

function verifyCurrentFiles() {
  const taskBytes = readFileSync(path.join(root, taskPath));
  const task = JSON.parse(taskBytes);
  const work = JSON.parse(readFileSync(path.join(root, workPath), "utf8"));
  const outputBytes = readFileSync(path.join(root, outputPath));
  const output = JSON.parse(outputBytes);
  if (!verifyTaskRequestSelfHash(task)) {
    throw new Error("ACI-0279 TaskRequest self-hash mismatch");
  }
  if (work.task_request_ref?.integrity_sha256 !== sha256(taskBytes)) {
    throw new Error("ACI-0279 WorkItem TaskRequest byte-reference mismatch");
  }
  if (
    !verifySelfHash(output) ||
    work.agent_output_ref?.integrity_sha256 !== sha256(outputBytes)
  ) {
    throw new Error(
      "ACI-0279 AgentOutput self-hash or WorkItem byte-reference mismatch",
    );
  }
  if (!verifySelfHash(work)) {
    throw new Error("ACI-0279 WorkItem self-hash mismatch");
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  if (
    process.argv.length > 3 ||
    (process.argv[2] && process.argv[2] !== "--self-test")
  ) {
    throw new Error(
      "Usage: verify-aci0279-artifact-integrity.mjs [--self-test]",
    );
  }
  if (process.argv[2] === "--self-test") {
    const task = JSON.parse(readFileSync(path.join(root, taskPath), "utf8"));
    if (
      !verifyTaskRequestSelfHash(task) ||
      verifyTaskRequestSelfHash({ ...task, description: "tampered" })
    ) {
      throw new Error("TaskRequest tamper negative test failed");
    }
    console.log("ACI0279_TASK_REQUEST_TAMPER_NEGATIVE=PASS");
  }
  verifyCurrentFiles();
  console.log("ACI0279_TASK_REQUEST_INTEGRITY=PASS");
}
