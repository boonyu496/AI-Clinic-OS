import assert from "node:assert/strict";
import test from "node:test";

import { classifySharedRootStatus } from "./check-shared-root.mjs";

test("passes when the shared root is clean", () => {
  assert.deepEqual(classifySharedRootStatus([], ""), {
    state: "CLEAN",
    paths: [],
  });
});

test("allows only the active on-duty lock as a transient change", () => {
  assert.deepEqual(
    classifySharedRootStatus([" M AI-ONDUTY.md"], "| 状态 | `ACTIVE` |\n"),
    { state: "ACTIVE_LOCK_ONLY", paths: ["AI-ONDUTY.md"] },
  );
});

test("rejects a free but modified on-duty lock", () => {
  assert.equal(
    classifySharedRootStatus([" M AI-ONDUTY.md"], "| 状态 | `FREE` |\n").state,
    "DIRTY",
  );
});

test("rejects any additional dirty path while active", () => {
  assert.equal(
    classifySharedRootStatus(
      [" M AI-ONDUTY.md", "?? .agents/work-items/ACI-9999.json"],
      "| 状态 | `ACTIVE` |\n",
    ).state,
    "DIRTY",
  );
});
