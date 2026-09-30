import { readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";

const ROOT = process.cwd();
const DEFAULT_POLICY = path.join(ROOT, "infra", "security", "port-policy.json");

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

export function isAllowedTarget(target) {
  return new Set(["127.0.0.1", "::1", "localhost"]).has(target);
}

export function probePort(target, port, timeoutMs = 300) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: target, port });
    let settled = false;
    const finish = (open) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ port, open });
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

export async function scanPolicy(target, policy, probe = probePort) {
  invariant(isAllowedTarget(target), "Port scan target must be loopback");
  const ports = [
    ...new Set([
      ...(policy.allowedOpenPorts ?? []),
      ...(policy.mustBeClosedPorts ?? []),
    ]),
  ].sort((a, b) => a - b);
  invariant(
    ports.every((port) => Number.isInteger(port) && port > 0 && port < 65536),
    "Port policy contains an invalid port",
  );
  const observations = await Promise.all(
    ports.map((port) => probe(target, port)),
  );
  const openPorts = observations
    .filter((item) => item.open)
    .map((item) => item.port);
  const violations = openPorts.filter((port) =>
    policy.mustBeClosedPorts.includes(port),
  );
  return {
    target,
    scannedAt: new Date().toISOString(),
    scannedPorts: ports,
    openPorts,
    prohibitedOpenPorts: violations,
    passed: violations.length === 0,
    scope: policy.scope,
  };
}

async function selfTest() {
  invariant(isAllowedTarget("127.0.0.1"), "Loopback target was rejected");
  invariant(!isAllowedTarget("192.0.2.10"), "Non-loopback target was accepted");
  const policy = {
    scope: "SELF_TEST",
    allowedOpenPorts: [80, 443],
    mustBeClosedPorts: [3306, 5432, 6379, 8000],
  };
  const result = await scanPolicy(
    "127.0.0.1",
    policy,
    async (_target, port) => ({
      port,
      open: port === 5432 || port === 3306,
    }),
  );
  invariant(
    !result.passed &&
      result.prohibitedOpenPorts.includes(5432) &&
      result.prohibitedOpenPorts.includes(3306),
    "Self-test missed a prohibited open port",
  );
}

if (process.argv.includes("--self-test")) {
  await selfTest();
  console.log("ACI-0134 loopback port scanner self-test: PASS");
} else {
  const targetIndex = process.argv.indexOf("--target");
  const target = targetIndex >= 0 ? process.argv[targetIndex + 1] : "127.0.0.1";
  invariant(target, "--target requires a value");
  const policy = JSON.parse(readFileSync(DEFAULT_POLICY, "utf8"));
  const result = await scanPolicy(target, policy);
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
}
