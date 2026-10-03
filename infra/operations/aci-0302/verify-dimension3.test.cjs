/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { evaluatePortEvidence } = require("./verify-dimension3.cjs");

function goodEvidence() {
  return {
    ss: [
      "State Recv-Q Send-Q Local Address:Port Peer Address:Port",
      "LISTEN 0 511 127.0.0.1:80 0.0.0.0:*",
      "LISTEN 0 511 127.0.0.1:443 0.0.0.0:*",
      "LISTEN 0 511 172.17.0.1:443 0.0.0.0:*",
    ].join("\n"),
    input4:
      "-P INPUT ACCEPT\n-A INPUT -j CLINIC-OS-4-123-456\n-A INPUT -j YJ-FIREWALL-INPUT",
    input6: "-P INPUT ACCEPT\n-A INPUT -j CLINIC-OS-6-123-456",
    chain4:
      "-N CLINIC-OS-4-123-456\n-A CLINIC-OS-4-123-456 -p tcp --dport 22 -j ACCEPT\n-A CLINIC-OS-4-123-456 -j DROP",
    chain6: "-N CLINIC-OS-6-123-456\n-A CLINIC-OS-6-123-456 -j DROP",
    serviceEnabled: "enabled",
    serviceUnit: "ExecStart=/usr/local/sbin/clinic-os-firewall.sh",
    installedFirewallHash: "abc",
    expectedFirewallHash: "abc",
    installedNginxHash: "def",
    expectedNginxHash: "def",
    nginxTest: "nginx: configuration file test is successful",
  };
}

test("complete port evidence passes only its narrow port scope", () => {
  assert.equal(evaluatePortEvidence(goodEvidence()).result, "PASS");
});

test("wildcard listener fails despite closed firewall chains", () => {
  const evidence = goodEvidence();
  evidence.ss += "\nLISTEN 0 511 0.0.0.0:443 0.0.0.0:*";
  assert.equal(evaluatePortEvidence(evidence).result, "FAIL");
});

test("80/443 ACCEPT in an active chain fails", () => {
  const evidence = goodEvidence();
  evidence.chain4 += "\n-A CLINIC-OS-4-123-456 -p tcp --dport 80 -j ACCEPT";
  assert.equal(evaluatePortEvidence(evidence).result, "FAIL");
});

test("only exact Docker bridge OIDC and ERP permits remain compatible with closed public ports", () => {
  const evidence = goodEvidence();
  evidence.chain4 = evidence.chain4.replace(
    "-A CLINIC-OS-4-123-456 -j DROP",
    "-A CLINIC-OS-4-123-456 -s 172.18.0.0/16 -d 172.17.0.1/32 -i br+ -p tcp -m tcp --dport 443 -j ACCEPT\n-A CLINIC-OS-4-123-456 -s 172.18.0.0/16 -d 172.17.0.1/32 -i br+ -p tcp -m tcp --dport 8104 -j ACCEPT\n-A CLINIC-OS-4-123-456 -j DROP",
  );
  assert.equal(evaluatePortEvidence(evidence).result, "PASS");
  evidence.chain4 = evidence.chain4.replace(
    "-d 172.17.0.1/32 -i br+ -p tcp -m tcp --dport 443",
    "-d 82.156.85.60/32 -i br+ -p tcp -m tcp --dport 443",
  );
  assert.equal(evaluatePortEvidence(evidence).result, "FAIL");
});

test("broad ACCEPT before DROP fails", () => {
  const evidence = goodEvidence();
  evidence.chain4 = evidence.chain4.replace(
    "-A CLINIC-OS-4-123-456 -j DROP",
    "-A CLINIC-OS-4-123-456 -j ACCEPT\n-A CLINIC-OS-4-123-456 -j DROP",
  );
  assert.equal(evaluatePortEvidence(evidence).result, "FAIL");
});

test("jump to another chain before DROP fails", () => {
  const evidence = goodEvidence();
  evidence.chain6 = evidence.chain6.replace(
    "-A CLINIC-OS-6-123-456 -j DROP",
    "-A CLINIC-OS-6-123-456 -j OTHER\n-A CLINIC-OS-6-123-456 -j DROP",
  );
  assert.equal(evaluatePortEvidence(evidence).result, "FAIL");
});

test("installed startup script mismatch fails even when active rules are closed", () => {
  const evidence = goodEvidence();
  evidence.installedFirewallHash = "old-script";
  assert.equal(evaluatePortEvidence(evidence).result, "FAIL");
});

test("missing persistence evidence stays unverified", () => {
  const evidence = goodEvidence();
  delete evidence.serviceUnit;
  assert.equal(evaluatePortEvidence(evidence).result, "UNVERIFIED");
});
