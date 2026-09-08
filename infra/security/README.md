# Deployment security baseline

ACI-0134 adds a reviewable, machine-checked baseline for TLS, runtime secret
injection, secret rotation/revocation evidence, loopback-only development port
publishing, and recovery objectives. It does not contain a certificate, private
key, credential, production host name, or deployment authorization.

Run the static gate and its negative self-test:

```powershell
corepack pnpm validate:deployment-security
```

`nginx.pilot.conf.template` is a configuration contract, not an active reverse
proxy or production compose stack. Before a controlled pilot, an operator must
bind it to an approved domain, managed certificate source, immutable image
digest, private service network, and audited secret manager. The external
security owner must then accept the live TLS and perimeter scan evidence.

Secret values move through `CREATED -> ACTIVE -> ROTATING -> REVOKED ->
DESTROYED`. Only identifiers, owner roles, timestamps, hashes, and outcomes may
be retained as lifecycle evidence. Values must never enter source control,
ordinary logs, browser storage, image layers, or handoff documents.
