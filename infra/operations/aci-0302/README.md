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
