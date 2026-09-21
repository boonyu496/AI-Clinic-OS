# ACI-0257 reviewer live GET-only inputs

This helper is fail-closed and has no repository default private key. It does not send `install`, `chmod`, or other host-mutating commands.

## Required environment

| Name                        | Meaning                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `ACI0257_SSH_IDENTITY_FILE` | Reviewer-local absolute path to the owner-provisioned **server-restricted** identity (forced-command allowlist; not a general shell) |
| `ACI0257_SSH_KNOWN_HOSTS`   | Reviewer-local absolute path to a `known_hosts` file that already contains the console-verified clinical-host ED25519 key            |

Optional: `ACI0257_SSH_HOST` (default `root@82.156.85.60`).

If either required path is missing or does not exist, `load-and-run-get-only.cjs` exits before opening SSH. It sets `StrictHostKeyChecking=yes` and does not use `accept-new`.

The helper sends only these remote tokens:

- `aci0257-read-login`
- `aci0257-read-encounter`

The matching host forced command is `output/playwright/aci-0257/reviewer-forced-command.sh`. The clinical-host `authorized_keys` line for this identity MUST include `restrict,command=...`. An identity that opens an unrestricted root shell is not a valid ACI-0257 reviewer credential.

## Out-of-band pack

The owner provisions identity and `known_hosts` outside git. On this workstation the pack is `C:\Temp\aci0257-reviewer-readonly\` and is not part of the repository. Copy that directory to the reviewer host; do not commit it.

Pack ACL must be the reviewer principal read-only and the provisioning owner writable. Remove inherited `Authenticated Users` write. Expected clinical-host ED25519 fingerprint (console-verified from `/etc/ssh/ssh_host_ed25519_key.pub`): `SHA256:ls0q2GcLR10/v8k04nLys/oqyi0i3qibNIYnr10nloc`. Reject a pack whose `known_hosts` does not match.

## Run

```powershell
$env:ACI0257_SSH_IDENTITY_FILE = "C:\Temp\aci0257-reviewer-readonly\clinical-reviewer-restricted"
$env:ACI0257_SSH_KNOWN_HOSTS = "C:\Temp\aci0257-reviewer-readonly\known_hosts"
node output/playwright/aci-0257/verify-hashes.cjs
node output/playwright/aci-0257/load-and-run-get-only.cjs
```

Physician login material stays on the clinical host (`/root/aci0249-synthetic-physician-login.txt`, mode 600) and is only injected into the current process environment.
