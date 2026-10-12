import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../');
const { default: Ajv } = await import(pathToFileURL(path.join(root, 'node_modules/.pnpm/ajv@8.20.0/node_modules/ajv/dist/2020.js')).href);
const { default: formats } = await import(pathToFileURL(path.join(root, 'node_modules/.pnpm/ajv-formats@3.0.1_ajv@8.20.0/node_modules/ajv-formats')).href + '/dist/index.js');
const validator = new Ajv({ strict: false, allErrors: true });
formats(validator);
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
const H = v => crypto.createHash('sha256').update(v).digest('hex');
function checkRefs(v) {
  if (!v || typeof v !== 'object') return;
  if (v.uri?.startsWith('repo://') && v.integrity_sha256) {
    if (H(fs.readFileSync(path.join(root, v.uri.slice(7)))) !== v.integrity_sha256)
      throw Error('Raw ref mismatch: '+v.uri);
  }
  for (const x of Object.values(v)) checkRefs(x);
}
for (const [folder, schema] of [['','work-item'],['task-requests/','task-request'],['agent-outputs/','agent-output']]) {
  const value = JSON.parse(fs.readFileSync(path.join(root,'.agents/work-items',folder,'ACI-0365.json')));
  const contract = JSON.parse(fs.readFileSync(path.join(root,'.agents/schemas',schema+'.schema.json')));
  if (!validator.validate(contract,value)) throw Error(JSON.stringify(validator.errors));
  const { integrity_sha256, ...payload } = value;
  if (integrity_sha256 !== H(JSON.stringify(canon(payload)))) throw Error('Self hash mismatch');
  checkRefs(value);
  process.stdout.write(schema+': PASS strict-schema/self-hash/raw-refs\n');
}
