import { git, successorScopePreflight } from "./release-gate.mjs";

try {
  const source = git(process.cwd(), "rev-parse", "HEAD").toString().trim();
  const { registry } = successorScopePreflight(process.cwd(), source);
  console.log(
    `ACCEPTED_SCOPE_PREFLIGHT=PASS source_paths=${Object.keys(registry.files).length} required_items=${registry.required_items.length} activation=SEPARATE_GATE no_build=true no_deploy=true`,
  );
} catch (error) {
  console.error("ACCEPTED_SCOPE_PREFLIGHT=FAIL " + error.message);
  process.exitCode = 1;
}
