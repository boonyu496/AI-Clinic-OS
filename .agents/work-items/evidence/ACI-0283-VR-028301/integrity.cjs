const fs = require("fs"),
  crypto = require("crypto"),
  path = require("path");
const root = process.argv[2] || "C:/Temp/aci0283-review-20260927/snapshot";
const h = (b) => crypto.createHash("sha256").update(b).digest("hex");
const results = [];
for (const p of [
  ".agents/work-items/ACI-0283.json",
  ".agents/work-items/task-requests/ACI-0283.json",
  ".agents/work-items/agent-outputs/ACI-0283.json",
  ...(process.argv.includes("--report")
    ? [".agents/work-items/validation-reports/ACI-0283-VR-028301.json"]
    : []),
]) {
  const obj = JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
  const clone = { ...obj };
  delete clone.integrity_sha256;
  const forms = {
    compact: h(JSON.stringify(clone)),
    prettyLF: h(JSON.stringify(clone, null, 2) + "\n"),
  };
  results.push({
    file: p,
    kind: "selfHash",
    pass: Object.values(forms).includes(obj.integrity_sha256),
    canonicalization:
      Object.keys(forms).find((k) => forms[k] === obj.integrity_sha256) || null,
  });
  function scan(v) {
    if (!v || typeof v !== "object") return;
    if (v.uri?.startsWith("repo://") && v.integrity_sha256) {
      const rel = v.uri.slice(7);
      results.push({
        file: p,
        ref: rel,
        kind: "byteHash",
        pass:
          fs.existsSync(path.join(root, rel)) &&
          h(fs.readFileSync(path.join(root, rel))) === v.integrity_sha256,
      });
    }
    for (const x of Object.values(v)) if (x && typeof x === "object") scan(x);
  }
  scan(obj);
}
console.log(
  JSON.stringify({ results, allPassed: results.every((x) => x.pass) }, null, 2),
);
process.exitCode = results.every((x) => x.pass) ? 0 : 1;
