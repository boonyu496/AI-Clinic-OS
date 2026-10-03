# ACI-0302 dimension 3 port closure repair

This slice repairs the synthetic clinical host's port closure after VR-030209. It does not complete the identity, privacy, or other G3 rehearsal dimensions.

## Sources and ownership

- `output/clinic-os-firewall.sh` is the source for the enabled `clinic-os-firewall.service` executable at `/usr/local/sbin/clinic-os-firewall.sh`. The service reads `ROLE=clinical` from `/etc/clinic-os/firewall.env`. Both IPv4 and IPv6 chains are fully staged before either `INPUT` jump changes. The clinical role permits SSH 22 and denies external 80/443; existing loopback and established traffic remain available.
- `clinic-os-loopback.conf` is the reviewed Nginx source for `/etc/nginx/sites-available/clinic-os-loopback`. The old `output/harden-dimension3.cjs` direct-upload helper was removed. `verify-dimension3.cjs` performs read-only SSH collection and reports only the port closure subresult. It never uploads or changes a remote file.
- The dimension 1 receipt remains a record of its original observation, including its then-current dimension 3 failure. Later dimension 3 observations are separate receipts.

## 2026-10-03 synthetic host repair

At the time of repair, the host's existing Nginx configuration already matched `clinic-os-loopback.conf` (SHA-256 `8ef2773711f807a3b968df889f8d46dc592429745c914986331bbd6e9655db06`), so Nginx was not replaced or reloaded. The old firewall startup executable was copied to `/usr/local/sbin/clinic-os-firewall.sh.aci0302-pre-repair`. The candidate firewall script was uploaded to a temporary path, checked with `bash -n` and SHA-256, installed by same-filesystem rename, and `clinic-os-firewall.service` was restarted twice. Both restarts returned `active`. The active rules were saved to `/etc/iptables/rules.v4` and `rules.v6` after backups of the prior files. The enabled service remains the boot-time rule source; a full host reboot was not performed.

The final implementer read-only command receipt is `.agents/work-items/evidence/ACI-0302/dimension3-port-20261003003721-codex.json`. It records `dimension3_port_result=PASS` and `dimension3_full_result=UNVERIFIED`: both `INPUT` chains begin with the new Clinic chain, have terminal `DROP`, and lack 80/443 `ACCEPT`; `ss` shows 80/443 only on loopback and expected Docker bridges; the installed firewall and Nginx hashes match the candidate. Local `/api/health/live` and `/api/health/ready` returned 200. Workstation requests to the public 80/443 addresses returned HTTP 000, which does not by itself identify the blocking layer.

## Local checks

```text
wsl -e bash -lc "cd '/mnt/d/chengxu/Clinic Management System' && bash -n output/clinic-os-firewall.sh && bash infra/operations/aci-0302/test-firewall-script.sh"
node --test infra/operations/aci-0302/verify-dimension3.test.cjs
node infra/security/validate-deployment-security.mjs --self-test
node infra/security/validate-deployment-security.mjs
```

The Bash fake-firewall test covers role selection, multiport batching, IPv6 staging and switch failures, legacy chain preservation, and the clinical 80/443 deny rule. A real service restart was performed; host reboot and the full G3 identity/privacy matrix remain for independent verification. `GO_LIVE_WITHHELD` and `GL-OBS-5DAY` remain in force.

## Dimension 2/4 receipt correction

`VR-030210` independently reviewed the 2026-10-03 dimension 2/4 run artifacts. Their original bytes and seven SHA-256 values are frozen at reviewer snapshot `0f97a854483c4ef060bca41c68306de94f9a580a` and `dimension24-original-byte-manifest.json`. The historical receipts remain unchanged. Run `node infra/operations/aci-0302/verify-dimension24-receipts.cjs` to verify those blobs and recompute the narrow verdict; exit code 1 is expected because full dimension 2/4 evidence is incomplete or contradictory. `verify-dimension24-receipts.test.cjs` covers the original 503 ERP response, schema 400, unbalanced board, simulated recovery, and duplicated safety scenarios.

The revised Playwright runners fail closed: 15 Safety Engine API results are labeled a subresult, and dimension 2 remains `UNVERIFIED` until the fixed suite plus formal action/audit/state evidence exist. Dimension 4 reports a real ERP 503, schema rejection or unbalanced board as failed or unverified; it no longer submits a blind stock POST or labels local crypto self-tests and literal RPO/RTO inputs as actual recovery. The next controlled run needs frozen synthetic fixtures and exact deployed image/source evidence. Neither runner is an independent acceptance tool.

## 2026-10-03 dimension 2/4 synthetic host repair self-test

The enabled staged firewall had cut off the Integration container from both the ERP tunnel on host bridge port 8104 and the internal OIDC discovery/JWKS listener on host bridge port 443. A browser token was issued, but server-side verification timed out after 10 seconds and returned `AUTHENTICATION_REQUIRED`. The clinical firewall role now permits these two ports only from Docker bridge interfaces and source subnets to the host bridge addresses. The operations role has neither exception. Public 80/443 remain closed; the browser still uses the existing workstation SSH tunnel.

The installed script SHA-256 is `4d44b69d2042d6a6477553900978d682c7b696a10fcb9679bbd53d0505b2785d`. The prior executable and saved IPv4/IPv6 rules have separate host-local backups. The enabled firewall service returned `active`, its rules were saved, internal OIDC metadata and ERP ping each returned HTTP 200, and workstation public 80/443 probes returned HTTP 000. A host reboot was not performed.

The current synthetic ERP Item is `SYN-PARACETAMOL` in `Nos`, with one eligible batch `SYN-BATCH-20260920` and 45 units at `Stores - CLN` on 2026-10-03. The browser runner now requests that real fixture; 1 unit receives a read-only `PREVIEW_COMPLETE`, while 46 units receives `INSUFFICIENT_ELIGIBLE_STOCK` and a remaining quantity of 1. One batch does not prove FEFO ordering or expired/quarantined exclusion. The former fictional encounter stock POST was removed: negative-stock posting requires a signed synthetic prescription, completed dispense verification, a current FEFO identity, and ERP balance before/after evidence. It remains `NOT_RUN`.

The day's board and authorized reconciliation endpoint returned `BALANCED`, and the billing daily-summary integer arithmetic matched, but the day has zero posted charges. This cannot establish transaction-backed day-close integrity. The recovery negative probes passed locally; actual isolated restore and RPO/RTO remain `NOT_MEASURED`. Dimension 4 remains `FAIL`; dimension 2 remains `UNVERIFIED` despite 15/15 evaluation API responses and one live formal-sign 409 hard block. See the new run receipts and the implementation self-test note under `.agents/work-items/evidence/ACI-0302/`. The implementation principal cannot independently accept these changes.
