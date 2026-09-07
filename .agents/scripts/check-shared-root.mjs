import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function classifySharedRootStatus(statusLines, lockText) {
  const paths = statusLines
    .filter(Boolean)
    .map((line) => line.slice(3).replace(/^"|"$/g, ""));
  if (paths.length === 0) return { state: "CLEAN", paths };

  const active = /^\|\s*状态\s*\|\s*`ACTIVE`\s*\|/m.test(lockText);
  if (active && paths.length === 1 && paths[0] === "AI-ONDUTY.md") {
    return { state: "ACTIVE_LOCK_ONLY", paths };
  }

  return { state: "DIRTY", paths };
}

function runGit(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trimEnd();
}

export function findSharedRoot(cwd = process.cwd()) {
  const commonDir = runGit(
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    cwd,
  ).trim();
  return path.dirname(commonDir);
}

export function inspectSharedRoot(cwd = process.cwd()) {
  const sharedRoot = findSharedRoot(cwd);
  const statusText = runGit(
    ["-C", sharedRoot, "status", "--porcelain=v1", "--untracked-files=all"],
    cwd,
  );
  const lockPath = path.join(sharedRoot, "AI-ONDUTY.md");
  const lockText = fs.existsSync(lockPath)
    ? fs.readFileSync(lockPath, "utf8")
    : "";
  const result = classifySharedRootStatus(
    statusText ? statusText.split(/\r?\n/) : [],
    lockText,
  );
  return {
    ...result,
    sharedRoot,
    branch: runGit(["-C", sharedRoot, "branch", "--show-current"], cwd),
    head: runGit(["-C", sharedRoot, "rev-parse", "HEAD"], cwd),
  };
}

function main() {
  try {
    const result = inspectSharedRoot();
    if (result.state === "DIRTY") {
      console.error("SHARED_ROOT_GUARD=FAIL");
      console.error(`root=${result.sharedRoot}`);
      console.error(`branch=${result.branch}`);
      console.error(`head=${result.head}`);
      for (const dirtyPath of result.paths)
        console.error(`- unexpected_dirty_path=${dirtyPath}`);
      process.exit(1);
    }

    console.log("SHARED_ROOT_GUARD=PASS");
    console.log(`state=${result.state}`);
    console.log(`root=${result.sharedRoot}`);
    console.log(`branch=${result.branch}`);
    console.log(`head=${result.head}`);
  } catch (error) {
    console.error("SHARED_ROOT_GUARD=FAIL");
    console.error(`error=${error.message}`);
    process.exit(1);
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) main();
