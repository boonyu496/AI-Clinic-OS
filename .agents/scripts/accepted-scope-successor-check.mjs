import { git, successorScopePreflight } from "./release-gate.mjs";

try {
  const source = git(process.cwd(), "rev-parse", "HEAD").toString().trim();
  const proof = successorScopePreflight(process.cwd(), source);
  const { registry } = proof;
  console.log(
    `ACCEPTED_SCOPE_PREFLIGHT=PASS source_paths=${Object.keys(registry.files).length} required_items=${proof.required_items?.length ?? registry.required_items.length} activation=SEPARATE_GATE no_build=true no_deploy=true` +
      (proof.pending_control_paths
        ? " controller_review=SEPARATE_GATE pending_control_paths=" +
          proof.pending_control_paths.length
        : ""),
  );
} catch (error) {
  console.error("ACCEPTED_SCOPE_PREFLIGHT=FAIL " + error.message);
  process.exitCode = 1;
}
