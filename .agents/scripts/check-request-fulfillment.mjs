import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { validateLedger, verifyChangedPaths } from "./request-fulfillment.mjs";

const ledgerPath = "docs/governance/REQUEST-FULFILLMENT-LEDGER.json";
try {
  const args = process.argv.slice(2);
  if (
    args.length &&
    (args.length !== 2 ||
      args[0] !== "--base" ||
      !/^[a-f0-9]{40}$/.test(args[1]) ||
      /^0+$/.test(args[1]))
  )
    throw new Error(
      "usage: check-request-fulfillment.mjs [--base <full existing git SHA>]; missing/invalid diff source fails closed",
    );
  const root = process.cwd();
  const ledger = JSON.parse(fs.readFileSync(path.join(root, ledgerPath)));
  const schema = JSON.parse(
    fs.readFileSync(
      path.join(root, ".agents/schemas/request-fulfillment-ledger.schema.json"),
    ),
  );
  let files = [],
    previous;
  if (args.length) {
    execFileSync("git", ["cat-file", "-e", `${args[1]}^{commit}`], {
      cwd: root,
      stdio: "pipe",
    });
    files = execFileSync(
      "git",
      ["diff", "--name-only", "--no-renames", "-z", args[1], "HEAD"],
      { cwd: root },
    )
      .toString("utf8")
      .split("\0")
      .filter(Boolean);
    const exists = execFileSync(
      "git",
      ["ls-tree", "--name-only", args[1], "--", ledgerPath],
      { cwd: root, encoding: "utf8" },
    ).trim();
    if (exists)
      previous = JSON.parse(
        execFileSync("git", ["show", `${args[1]}:${ledgerPath}`], {
          cwd: root,
          encoding: "utf8",
        }),
      );
  }
  const options = { root, schema, previous };
  const errors = [
    ...validateLedger(ledger, options),
    ...verifyChangedPaths(ledger, files, options),
  ];
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(
    `REQUEST_FULFILLMENT=PASS requirements=${ledger.requirements.length} changed_paths=${args.length ? files.length : "NOT_CHECKED_LOCAL_ONLY"}`,
  );
} catch (error) {
  console.error(`REQUEST_FULFILLMENT=FAIL\n${error.message}`);
  process.exitCode = 1;
}
