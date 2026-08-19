# ACI-0106 Bootstrap and Initial CI Failure Evidence

## Bootstrap Evidence

- Bootstrap date: 2026-08-18 GMT+8.
- Local canonical and remote `main` SHA: `815bdd956df981125c8b22f942e6be9eb1168262`.
- Target repository: `https://github.com/boonyu496/AI-Clinic-OS` (`PRIVATE`).
- Bootstrap result: one authorized `main -> main` push completed; remote SHA verification passed.
- Remote inventory after bootstrap: default branch `main`; exactly one remote branch (`main`); no tags; no extra GitHub writes recorded.

## Initial GitHub Actions Evidence

Two active `Agent Governance` workflows were automatically triggered by the bootstrap push, both for `815bdd956df981125c8b22f942e6be9eb1168262`, and both completed with `failure`.

| Workflow file                               |        Run ID | Job                | Failing step                  | Actual evidence                                                                                                                                        |
| ------------------------------------------- | ------------: | ------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `.github/workflows/agent-governance.v1.yml` | `32145791197` | `agent-governance` | `Setup Node`                  | `actions/setup-node@v4` with `cache: pnpm` reported `Unable to locate executable file: pnpm`.                                                          |
| `.github/workflows/agent-governance.yml`    | `32145791185` | `agent-governance` | `Run repository verification` | Governance, work-item, handoff, and production dependency audit completed; `prettier --check .` reported code-style issues in 17 files and exited `1`. |

- This evidence records failures as failures. It does not claim first remote CI passed.
- No rerun, cancel, dispatch, workflow change, code fix, second push, or GitHub settings write occurred while capturing this evidence.
- ACI-0106 remains blocked and is not closed, complete, remote-synced, or CI-pass.

## Repair Boundary

The authorized local-only repair scope is limited to: one governance evidence commit, minimal workflow de-duplication/removal of the proven failing cache variant, and formatter-only changes required by the reported Prettier check. Any later remote update requires a fresh independent review, a canonical merge, and a new project-owner authorization for the new SHA.
