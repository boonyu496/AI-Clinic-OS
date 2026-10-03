/* eslint-disable @typescript-eslint/no-require-imports */
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../../..");
const firewallPath = path.join(root, "output/clinic-os-firewall.sh");
const nginxPath = path.join(__dirname, "clinic-os-loopback.conf");

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function firstInputJump(rules) {
  return rules.match(/^-A INPUT -j (\S+)/m)?.[1];
}

function listenerAddresses(ssOutput) {
  return ssOutput
    .split(/\r?\n/)
    .map((line) => line.match(/^LISTEN\s+\S+\s+\S+\s+(\S+)/)?.[1])
    .filter(Boolean);
}

function evaluatePortEvidence(evidence) {
  const required = [
    "ss",
    "input4",
    "input6",
    "chain4",
    "chain6",
    "serviceEnabled",
    "serviceUnit",
    "installedFirewallHash",
    "expectedFirewallHash",
    "installedNginxHash",
    "expectedNginxHash",
    "nginxTest",
  ];
  const missing = required.filter((field) => !evidence[field]);
  if (missing.length)
    return {
      result: "UNVERIFIED",
      reasons: [`missing: ${missing.join(", ")}`],
    };

  const reasons = [];
  const allowed = new Set([
    "127.0.0.1:80",
    "127.0.0.1:443",
    "172.17.0.1:443",
    "172.18.0.1:443",
  ]);
  const forbiddenListeners = listenerAddresses(evidence.ss).filter(
    (address) => {
      const port = address.match(/:(80|443)$/)?.[1];
      return port && !allowed.has(address);
    },
  );
  if (forbiddenListeners.length)
    reasons.push(
      `unexpected 80/443 listeners: ${forbiddenListeners.join(", ")}`,
    );

  const chain4 = firstInputJump(evidence.input4);
  const chain6 = firstInputJump(evidence.input6);
  if (!/^CLINIC-OS-4-[A-Za-z0-9-]+$/.test(chain4 ?? ""))
    reasons.push("IPv4 first INPUT jump is not the staged Clinic chain");
  if (!/^CLINIC-OS-6-[A-Za-z0-9-]+$/.test(chain6 ?? ""))
    reasons.push("IPv6 first INPUT jump is not the staged Clinic chain");
  for (const [family, chain, rules] of [
    ["IPv4", chain4, evidence.chain4],
    ["IPv6", chain6, evidence.chain6],
  ]) {
    const commands = rules
      .split(/\r?\n/)
      .filter((line) => line.startsWith(`-A ${chain} `));
    if (!chain || commands.at(-1) !== `-A ${chain} -j DROP`)
      reasons.push(`${family} active chain has no terminal DROP`);
    const allowedAccepts = new Set([
      `-A ${chain} -i lo -j ACCEPT`,
      `-A ${chain} -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT`,
      `-A ${chain} -p ${family === "IPv4" ? "icmp" : "ipv6-icmp"} -j ACCEPT`,
      ...(family === "IPv4"
        ? [
            `-A ${chain} -p tcp --dport 22 -j ACCEPT`,
            `-A ${chain} -p tcp -m tcp --dport 22 -j ACCEPT`,
          ]
        : []),
    ]);
    if (family === "IPv4") {
      for (const port of [443, 8104]) {
        for (const [source, destination, iface] of [
          ["172.17.0.0/16", "172.17.0.1/32", "docker0"],
          ["172.18.0.0/16", "172.17.0.1/32", "br+"],
          ["172.18.0.0/16", "172.18.0.1/32", "br+"],
        ]) {
          allowedAccepts.add(
            `-A ${chain} -s ${source} -d ${destination} -i ${iface} -p tcp -m tcp --dport ${port} -j ACCEPT`,
          );
        }
      }
    }
    if (
      commands.some(
        (line) =>
          (line.endsWith("-j ACCEPT") && !allowedAccepts.has(line)) ||
          !/ -j (?:ACCEPT|DROP)$/.test(line),
      )
    ) {
      reasons.push(`${family} active chain has an unexpected permit or jump`);
    }
  }
  if (evidence.serviceEnabled.trim() !== "enabled")
    reasons.push("firewall startup service is not enabled");
  if (
    !evidence.serviceUnit.includes(
      "ExecStart=/usr/local/sbin/clinic-os-firewall.sh",
    )
  )
    reasons.push("firewall service points to an unexpected script");
  if (evidence.installedFirewallHash !== evidence.expectedFirewallHash)
    reasons.push("installed firewall script differs from candidate");
  if (evidence.installedNginxHash !== evidence.expectedNginxHash)
    reasons.push("installed Nginx config differs from candidate");
  if (!evidence.nginxTest.includes("test is successful"))
    reasons.push("Nginx configuration test did not pass");
  return { result: reasons.length ? "FAIL" : "PASS", reasons };
}

function ssh(command) {
  const identity = process.env.CLINIC_SSH_IDENTITY_FILE;
  if (!identity) throw new Error("CLINIC_SSH_IDENTITY_FILE is required");
  const args = [
    "-n",
    "-i",
    identity,
    "-p",
    "22",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=8",
    "-o",
    "StrictHostKeyChecking=yes",
    "-o",
    "IdentitiesOnly=yes",
  ];
  if (process.env.CLINIC_SSH_KNOWN_HOSTS)
    args.push("-o", `UserKnownHostsFile=${process.env.CLINIC_SSH_KNOWN_HOSTS}`);
  args.push("root@82.156.85.60", command);
  return execFileSync("ssh", args, {
    encoding: "utf8",
    timeout: 15000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function collect() {
  const input4 = ssh("iptables -S INPUT");
  const input6 = ssh("ip6tables -S INPUT");
  const chain4 = firstInputJump(input4);
  const chain6 = firstInputJump(input6);
  const remoteHash = (file) => ssh(`sha256sum ${file}`).split(/\s+/)[0];
  const evidence = {
    ss: ssh("ss -lnt"),
    input4,
    input6,
    chain4:
      chain4 && /^CLINIC-OS-4-[A-Za-z0-9-]+$/.test(chain4)
        ? ssh(`iptables -S ${chain4}`)
        : "",
    chain6:
      chain6 && /^CLINIC-OS-6-[A-Za-z0-9-]+$/.test(chain6)
        ? ssh(`ip6tables -S ${chain6}`)
        : "",
    serviceEnabled: ssh("systemctl is-enabled clinic-os-firewall.service"),
    serviceUnit: ssh("systemctl cat clinic-os-firewall.service"),
    installedFirewallHash: remoteHash("/usr/local/sbin/clinic-os-firewall.sh"),
    expectedFirewallHash: sha256(readFileSync(firewallPath)),
    installedNginxHash: remoteHash(
      "/etc/nginx/sites-available/clinic-os-loopback",
    ),
    expectedNginxHash: sha256(readFileSync(nginxPath)),
    nginxTest: ssh("nginx -t 2>&1"),
  };
  const decision = evaluatePortEvidence(evidence);
  const receipt = {
    work_item_id: "ACI-0302",
    observer: "codex@host",
    observed_at_utc: new Date().toISOString(),
    host_role: "synthetic_clinical",
    dimension3_port_result: decision.result,
    dimension3_full_result: "UNVERIFIED",
    reasons: decision.reasons,
    go_live: "GO_LIVE_WITHHELD",
    commands: evidence,
  };
  const stamp = receipt.observed_at_utc.replace(/\D/g, "").slice(0, 14);
  const output = path.join(
    root,
    `.agents/work-items/evidence/ACI-0302/dimension3-port-${stamp}-codex.json`,
  );
  writeFileSync(output, JSON.stringify(receipt, null, 2) + "\n");
  console.log(`${decision.result} ${output}`);
  if (decision.result !== "PASS") process.exitCode = 1;
}

if (require.main === module) collect();
module.exports = { evaluatePortEvidence };
