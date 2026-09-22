# ACI-0261 operator live path

Operator identity is not stored in the repository. Set both variables to existing local files before `load-and-run-remaining.cjs`:

- `ACI0261_SSH_IDENTITY_FILE`
- `ACI0261_SSH_KNOWN_HOSTS`

`StrictHostKeyChecking=yes`. The helper only reads the existing synthetic physician login file and the existing receipt Encounter id. It does not send `install`, `chmod`, or `mkdir`.

Workstation loopback forwards `127.0.0.1:443/80/8080` to the clinical test host. Chrome maps `clinic.boonai.cn` to `127.0.0.1`. Public DNS and public 80/443 stay unchanged.

If the authorized Encounter is absent from today's board, fail closed before any billing, dispense or stock POST.

Credentials stay in the child-process environment and are deleted after launch. Evidence may contain identifier hashes only.
