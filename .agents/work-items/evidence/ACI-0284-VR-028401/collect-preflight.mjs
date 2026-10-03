import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const out = path.join(root, '.agents/work-items/evidence/ACI-0284-VR-028401');
const hash = x => createHash('sha256').update(x).digest('hex');
const paths = [
  '.agents/work-items/ACI-0284.json', '.agents/work-items/task-requests/ACI-0284.json',
  '.agents/work-items/agent-outputs/ACI-0284.json', '.agents/work-items/handoffs/ACI-0284.md',
  '.agents/work-items/evidence/ACI-0284-IAM-SCOPE/self-test.json',
  '.agents/work-items/human-gates/G0-02-OWNER-POLICY-RULING.json',
  'infra/operations/pre-pilot-gates/verify-iam-scope-e2e.mjs',
  'services/integration/src/routes/iam-scope-isolation.test.ts',
  'services/integration/src/routes/staff-identity.ts',
  'services/integration/src/domain/staff-identity-lifecycle.ts',
  'services/integration/src/domain/authorization-workspace-shell.ts',
  'services/integration/src/adapters/construction/staff-identity-policy-principal-resolver.ts',
  'services/integration/src/adapters/construction/identity-domain-principal-resolver.ts',
  'services/integration/src/database/staff-identity-lifecycle-repository.ts',
  'services/integration/src/ports/staff-identity-lifecycle-repository.ts',
  'services/integration/src/server.ts', 'services/integration/src/app.ts',
  'services/integration/tsconfig.json', 'services/integration/package.json',
  'package.json', 'docs/README.md', 'AGENTS.md',
  'docs/05-INTEGRATION-CONTRACT.md', 'docs/09-RBAC-PERMISSIONS.md',
  'docs/10-AUDIT-SPEC.md', 'docs/16-TEST-STRATEGY.md',
  'docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md',
  'docs/governance/FULL-SYSTEM-G1-WORK-ITEM-QUEUE.json',
];
const manifest = paths.map(p => {
  const bytes = fs.readFileSync(path.join(root, p));
  const target = path.join(out, 'snapshot', p);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes);
  return { path: p, sha256: hash(bytes), bytes: bytes.length };
});
fs.writeFileSync(path.join(out, 'snapshot-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const input = JSON.parse(fs.readFileSync(path.join(out, 'snapshot/.agents/work-items/agent-outputs/ACI-0284.json')));
const refs = [...input.artifacts, ...input.evidence, ...input.approval_status.gate_receipts].map(r => ({
  uri: r.uri, expected: r.integrity_sha256,
  actual: hash(fs.readFileSync(path.join(root, r.uri.slice(7)))),
}));
const evaluator = await import(pathToFileURL(path.join(out, 'snapshot/infra/operations/pre-pilot-gates/verify-iam-scope-e2e.mjs')));
const at = '2026-09-27T12:00:00Z';
const session = { role: 'DOCTOR', status: 'ACTIVE', qualifications: ['PHYSICIAN'], scope: { tenantId: 'tenant-a', clinicId: 'clinic-a' }, expiresAt: '2026-09-28T12:00:00Z' };
const probes = [
  { id: 'expiry-exact-invitation', context: { requestedAction: 'STAFF_INVITATION_ACCEPT', invitation: { status: 'PENDING', expiresAt: at }, now: at } },
  { id: 'revoked-inviter', context: { requestedAction: 'STAFF_INVITATION_CREATE', targetInvitationRole: 'DOCTOR', session: { ...session, role: 'CLINIC_ADMIN', status: 'REVOKED' }, now: at } },
  { id: 'expiry-exact-session', context: { session: { ...session, expiresAt: at }, targetWorkspaceId: 'doctor', now: at } },
  { id: 'unknown-action', context: { session, requestedAction: 'NOT_A_REGISTERED_ACTION', now: at } },
].map(p => ({ ...p, expectedAllowed: false, actual: evaluator.evaluateStaffScopeRequest(p.context) }));
const checks = ['check-governance', 'check-work-items', 'check-handoffs', 'check-sensitive-logs'].map(name => {
  const r = spawnSync(process.execPath, [`.agents/scripts/${name}.mjs`], { cwd: root, encoding: 'utf8' });
  fs.writeFileSync(path.join(out, `${name}.log`), `${r.stdout ?? ''}${r.stderr ?? ''}`);
  return { command: `node .agents/scripts/${name}.mjs`, exitCode: r.status, output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
});
const results = {
  mode: 'BYTE_FROZEN_STATIC_PREFLIGHT_ONLY', headIsNotCandidate: git('rev-parse', 'HEAD'),
  candidateSha: null, parentSha: null, declaredChangedPaths: null,
  gitStatus: git('status', '--short'), manifestSha256: hash(fs.readFileSync(path.join(out, 'snapshot-manifest.json'))),
  references: refs, selfTest: evaluator.runSelfTest(), reviewerProbes: probes, checks,
  notRun: ['exact-SHA isolated HTTP/unit regression', 'frozen dependency install and type/lint checks', 'real PostgreSQL/OIDC/browser E2E'],
};
fs.writeFileSync(path.join(out, 'preflight-results.json'), JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify({ refs: refs.map(r => ({ uri: r.uri, matches: r.expected === r.actual })), selfTest: results.selfTest, probes, checks: checks.map(c => ({ command: c.command, exitCode: c.exitCode })) }, null, 2));
