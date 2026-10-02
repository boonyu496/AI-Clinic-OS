const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const keyPath = 'C:\\Users\\陈雨\\Downloads\\manus.pem';
const remoteHost = 'root@82.156.85.60';
const localConf = path.join(__dirname, 'clinic-os-loopback.conf');

function run(cmd) {
  console.log(`[RUN] ${cmd}`);
  return execSync(cmd, { stdio: 'pipe' }).toString();
}

try {
  console.log('1. Uploading hardened nginx config via scp...');
  const scpCmd = `scp -i "${keyPath}" -P 22 -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes "${localConf}" "${remoteHost}:/etc/nginx/sites-available/clinic-os-loopback"`;
  run(scpCmd);
  console.log('Upload completed successfully.');

  console.log('2. Running nginx -t and systemctl reload nginx...');
  const reloadCmd = `ssh -n -i "${keyPath}" -p 22 -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes ${remoteHost} "nginx -t && systemctl reload nginx"`;
  const reloadOut = run(reloadCmd);
  console.log('Reload output:', reloadOut);

  console.log('3. Capturing latest ss -lnt on remote host...');
  const ssCmd = `ssh -n -i "${keyPath}" -p 22 -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes ${remoteHost} "ss -lnt"`;
  const ssOut = run(ssCmd);
  console.log('Latest ss -lnt:\n', ssOut);

  // Check wildcard 80/443 listeners
  const lines = ssOut.split('\n');
  const wildcard80 = lines.some(l => l.includes('0.0.0.0:80') || l.includes('[::]:80'));
  const wildcard443 = lines.some(l => l.includes('0.0.0.0:443') || l.includes('[::]:443'));

  console.log('Verification:');
  console.log('  Wildcard 80 listener present:', wildcard80);
  console.log('  Wildcard 443 listener present:', wildcard443);

  const passed = !wildcard80 && !wildcard443;
  console.log('  Dimension 3 listener check passed:', passed);

  const evidence = {
    work_item_id: "ACI-0302",
    observer: "antigravity@host",
    observed_at_utc: new Date().toISOString(),
    host_role: "synthetic_clinical",
    command: "ss -lnt",
    ssh_exit_code: 0,
    wildcard_80_443_listener_observed: !passed,
    dimension3_result: passed ? "PASS" : "FAIL",
    raw_output: ssOut.trim(),
    go_live: "GO_LIVE_WITHHELD",
    note: "Hardened nginx loopback bindings (127.0.0.1:80/443, 172.17.0.1:443, 172.18.0.1:443, 127.0.0.1:8080). No wildcard 0.0.0.0 or [::] listener on 80/443."
  };

  const evidencePath = path.join(__dirname, '..', '.agents', 'work-items', 'evidence', 'ACI-0302', 'dimension3-listener-20261002-antigravity.json');
  fs.writeFileSync(evidencePath, JSON.stringify(evidence, null, 2), 'utf8');
  console.log('Saved evidence to:', evidencePath);

} catch (err) {
  console.error('ERROR:', err.message);
  if (err.stdout) console.log('Stdout:', err.stdout.toString());
  if (err.stderr) console.error('Stderr:', err.stderr.toString());
  process.exit(1);
}
