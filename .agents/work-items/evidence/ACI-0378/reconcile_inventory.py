"""Read-only accepted-source coverage; creates a review inventory, never activates it."""
import argparse
import copy
import hashlib
import json
import re
import subprocess
from pathlib import Path

ACCEPTED_IDS = (353, 354, 362, 365, 367, 368, 370, 371, 373)
BASELINE = '.agents/work-items/evidence/ACI-0353-accepted-scope-v2.json'
SELECTOR = '.agents/work-items/evidence/accepted-scope-active.json'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()


def self_hash(value):
    unsigned = dict(value)
    digest = unsigned.pop('integrity_sha256', None)
    if digest != sha(canonical(unsigned)):
        raise ValueError('EVIDENCE_SELF_HASH')


def business(path):
    return path.startswith(('apps/', 'packages/', 'services/')) or path == 'pnpm-lock.yaml'


def controls(path):
    return path.startswith(('.agents/scripts/', '.agents/schemas/', 'infra/', '.github/')) or path == 'package.json'


def allowed(work, path):
    return any(p == path or (p.endswith('*') and '*' not in p[:-1] and path.startswith(p[:-1]))
               for p in work['allowed_paths'])


def check_coverage(baseline, files, old_controls, current_controls, records, required, activation=False):
    if activation:
        raise ValueError('UNAUTHORIZED_ACTIVATION')
    if not set(baseline['files']) <= set(files):
        raise ValueError('BASELINE_PATH_OMISSION')
    if old_controls != current_controls:
        raise ValueError('CONTROL_BYTES_CHANGED')
    if not set(baseline['required_items']) <= set(required):
        raise ValueError('REQUIRED_ITEM_OMISSION')
    ids = [r['work_item_id'] for r in records]
    if len(ids) != len(set(ids)) or not {r['work_item_id'] for r in baseline['records']} <= set(ids):
        raise ValueError('ACCEPTED_RECORD_OMISSION')
    witnesses = {}
    for record in records:
        if record.get('new_record'):
            if not record['acceptance_granted'] or not record['independent']:
                raise ValueError('UNACCEPTED_OR_SELF_REVIEWED_RECORD')
            for path, digest in record['authorized_pin_paths'].items():
                witnesses.setdefault(path, {}).setdefault(digest, []).append(record['work_item_id'])
    changed = []
    for path, digest in sorted(files.items()):
        previous = baseline['files'].get(path)
        if digest != previous:
            accepted = witnesses.get(path, {}).get(digest)
            if not accepted:
                raise ValueError('UNACCEPTED_SOURCE_BYTE:' + path)
            changed.append({'path': path, 'previous_sha256': previous, 'current_sha256': digest,
                            'accepted_work_item_ids': accepted})
    return changed


class GitEvidence:
    def __init__(self, repo, evidence_source, custody):
        self.repo, self.evidence_source, self.custody = Path(repo), evidence_source, Path(custody)
        self.trees, self.blobs, self.materials = {}, {}, {}
        self.reader = subprocess.Popen(['git', 'cat-file', '--batch'], cwd=self.repo,
                                       stdin=subprocess.PIPE, stdout=subprocess.PIPE)

    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.repo)

    def tree(self, commit):
        if commit not in self.trees:
            result = {}
            for item in self.git('ls-tree', '-r', '-z', commit).split(b'\0'):
                if item:
                    meta, name = item.split(b'\t', 1)
                    if meta.split()[1] == b'blob':
                        result[name.decode()] = meta.split()[2].decode()
            self.trees[commit] = result
        return self.trees[commit]

    def blob(self, oid):
        if oid not in self.blobs:
            self.reader.stdin.write((oid + '\n').encode()); self.reader.stdin.flush()
            header = self.reader.stdout.readline().split()
            if len(header) != 3 or header[1] != b'blob':
                raise ValueError('GIT_BLOB_REQUIRED')
            raw = self.reader.stdout.read(int(header[2])); assert self.reader.stdout.read(1) == b'\n'
            self.blobs[oid] = raw
        return self.blobs[oid]

    def at(self, commit, path):
        return self.blob(self.tree(commit)[path])

    def material(self, path, expected=None, origin=None):
        if not path.startswith('.agents/') or '..' in Path(path).parts:
            raise ValueError('METADATA_ONLY_CUSTODY')
        options = [(self.evidence_source, path)]
        options += [(self.evidence_source, p) for p in self.tree(self.evidence_source) if p.endswith('/' + path)]
        if origin:
            options.append((origin, path))
        raw, location = None, None
        for commit, candidate_path in options:
            if candidate_path in self.tree(commit):
                value = self.at(commit, candidate_path)
                if expected is None or sha(value) == expected:
                    raw, location = value, {'kind': 'GIT_BLOB', 'commit': commit, 'path': candidate_path,
                                            'blob': self.tree(commit)[candidate_path]}
                    break
        if raw is None:
            local = self.repo / path
            if not local.is_file():
                raise ValueError('MISSING_ORIGINAL_METADATA:' + path)
            raw = local.read_bytes()
            if expected and sha(raw) != expected:
                raise ValueError('RAW_REFERENCE_MISMATCH:' + path)
            location = {'kind': 'HOST_CUSTODY_ORIGINAL', 'path': path, 'remote_original_independence': 'UNVERIFIED'}
        digest = sha(raw)
        destination = self.custody / (digest + Path(path).suffix)
        destination.parent.mkdir(parents=True, exist_ok=True)
        if destination.exists() and destination.read_bytes() != raw:
            raise ValueError('CUSTODY_COLLISION')
        destination.write_bytes(raw)
        self.materials[digest] = {'original_uri': 'repo://' + path, 'sha256': digest, 'origin': location,
                                  'custody_filename': destination.name}
        parsed = json.loads(raw.decode('utf-8-sig')) if path.endswith('.json') else None
        return parsed, {'uri': 'repo://' + path, 'integrity_sha256': digest}

    def reference(self, ref, origin=None):
        if not ref['uri'].startswith('repo://') or not re.fullmatch('[a-f0-9]{64}', ref['integrity_sha256']):
            raise ValueError('INVALID_METADATA_REFERENCE')
        return self.material(ref['uri'][7:], ref['integrity_sha256'], origin)

    def hashes(self, source, predicate):
        return {p: sha(self.blob(oid)) for p, oid in self.tree(source).items() if predicate(p)}

    def close(self):
        self.reader.stdin.close(); self.reader.stdout.close(); self.reader.wait()


def build_inventory(repo, source, evidence_source, custody):
    store = GitEvidence(repo, evidence_source, custody)
    try:
        baseline = json.loads(store.at(evidence_source, BASELINE)); self_hash(baseline)
        records, pending = copy.deepcopy(baseline['records']), []
        for number in ACCEPTED_IDS:
            identity = 'ACI-' + str(number).zfill(4)
            ap, apref = store.material('.agents/work-items/approvals/' + identity + '-owner-final-acceptance.json')
            self_hash(ap); candidate = ap['accepted_candidate']['commit_sha']
            if not ap['acceptance_granted'] or ap['acceptance_principal'] != 'project_owner@ai-clinic-os':
                raise ValueError('OWNER_ACCEPTANCE_REQUIRED:' + identity)
            if store.git('rev-parse', candidate + '^{tree}').decode().strip() != ap['accepted_candidate']['tree_sha']:
                raise ValueError('ACCEPTED_TREE_MISMATCH:' + identity)
            subprocess.run(['git', 'merge-base', '--is-ancestor', candidate, source], cwd=store.repo, check=True)
            freeze, freeze_ref = store.material('.agents/work-items/evidence/' + identity + '-accepted-freeze.json', origin=candidate)
            if identity == 'ACI-0373':
                # AP037301 intentionally has no manufactured historical tag or
                # owner_acceptance_ref. Bind its actual commit/tree/AP/VR/pin.
                if not (freeze['candidate_sha'] == candidate
                        and freeze['tree_sha'] == ap['accepted_candidate']['tree_sha']
                        and freeze['acceptance_id'] == ap['acceptance_id']
                        and freeze['review'] == ap['accepted_candidate']['validation_report']
                        and freeze['original_candidate_unchanged'] is True
                        and freeze['local_tag_created'] is False):
                    raise ValueError('FREEZE_ACCEPTANCE_MISMATCH:' + identity)
                store.reference(ap['authorization_source_ref'], candidate)
                pin, pinref = store.material('.agents/work-items/evidence/ACI-0373-candidate.json')
            else:
                if freeze['candidate_sha'] != candidate or freeze['owner_acceptance_ref']['integrity_sha256'] != apref['integrity_sha256']:
                    raise ValueError('FREEZE_ACCEPTANCE_MISMATCH:' + identity)
                if store.git('rev-parse', freeze['tag'] + '^{commit}').decode().strip() != candidate:
                    raise ValueError('ORIGINAL_TAG_MISMATCH:' + identity)
                pin, pinref = store.reference(freeze['candidate_pin_ref'], candidate)
            if pin.get('integrity_sha256'): self_hash(pin)
            if pin['candidate_sha'] != candidate:
                raise ValueError('PIN_CANDIDATE_MISMATCH:' + identity)
            primary, primary_ref, ancillary = None, None, []
            for reference in ap['accepted_validation_chain']:
                value, normalized = store.reference(reference, candidate)
                if (value.get('report_id') == ap['accepted_candidate']['validation_report']
                        and 'validation_principal' in value and 'commit_or_tree_ref' in value):
                    if primary is not None:
                        raise ValueError('AMBIGUOUS_FORMAL_REPORT:' + identity)
                    primary, primary_ref = value, normalized
                else:
                    ancillary.append(normalized)
            if primary is None:
                raise ValueError('FORMAL_INDEPENDENT_REPORT_REQUIRED:' + identity)
            self_hash(primary)
            if not (primary['conclusion'] == 'PASS' and primary['commit_or_tree_ref'] == candidate
                    and primary['work_item_id'] == identity
                    and primary['implementation_principal'] == ap['implementation_principal']
                    and primary['validation_principal'] == ap['validation_principal']
                    and ap['implementation_principal'] != ap['validation_principal']):
                raise ValueError('INDEPENDENT_REPORT_BINDING:' + identity)
            retained = [v for v in primary['results'] if v['status'] != 'PASS']
            if retained:
                pending.append({'work_item_id': identity, 'code': 'RETAINED_FAILURE_DISPOSITION_REQUIRED',
                                'original_report_ref': primary_ref, 'retained_results': retained,
                                'action': 'Keep original FAIL, obtain independent raw-bound supersession/disposition; do not filter it to activate.'})
            for result in primary['results']:
                if result.get('evidence_ref'): store.reference(result['evidence_ref'], candidate)
            # Cumulative accepted pins may include earlier implemented work whose
            # WorkItem did not change in the final repair round. Bind its original
            # bytes from the accepted candidate, as the existing supporting-work
            # contract does; do not limit authority to the last repair delta.
            changed = store.git('diff', '--name-only', baseline['candidate_sha'], candidate,
                                '--', '.agents/work-items').decode().splitlines()
            ids = {identity} | {Path(p).stem for p in changed if re.fullmatch(r'\.agents/work-items/ACI-\d{4}\.json', p)}
            works, workrefs = [], []
            for work_id in sorted(ids):
                path = '.agents/work-items/' + work_id + '.json'
                if path not in store.tree(candidate): continue
                raw = store.at(candidate, path); work = json.loads(raw.decode('utf-8-sig'))
                if work['implementation_principal'] != ap['implementation_principal'] or not work.get('human_gate_record'): continue
                store.reference(work['human_gate_record'], candidate)
                store.material(path, sha(raw), candidate); works.append(work)
                workrefs.append({'work_item_id': work_id, 'candidate_git_blob': store.tree(candidate)[path], 'original_sha256': sha(raw)})
            entries = pin.get('path_bindings') or pin.get('paths') or pin.get('files')
            if isinstance(entries, dict): entries = [{'path': p, **v} for p, v in entries.items()]
            authorized = {}
            for entry in entries:
                path = entry['path']
                if not business(path): continue
                actual = sha(store.at(candidate, path))
                expected = entry.get('git_blob_sha256') or entry.get('git_content_sha256') or entry.get('raw_sha256') or entry.get('sha256')
                if actual != expected: raise ValueError('PIN_BYTE_MISMATCH:' + path)
                if any(allowed(work, path) for work in works): authorized[path] = actual
            records.append({'work_item_id': identity, 'new_record': True, 'candidate_sha': candidate,
                            'acceptance_ref': apref, 'primary_validation_ref': primary_ref,
                            'ancillary_receipts_not_independent_reports': ancillary, 'freeze_ref': freeze_ref,
                            'pin_ref': pinref, 'reviewed_work_items': workrefs, 'acceptance_granted': True,
                            'independent': True, 'authorized_pin_paths': authorized,
                            'acceptance_scope': ap['acceptance_scope'], 'remaining_gates': ap.get('remaining_gates', [])})
        files, control_files = store.hashes(source, business), store.hashes(source, controls)
        old_controls = store.hashes(baseline['candidate_sha'], controls)
        required = sorted(set(baseline['required_items']) | {r['work_item_id'] for r in records})
        coverage_status, coverage_error = 'PASS', None
        try:
            changes = check_coverage(baseline, files, old_controls, control_files, records, required)
        except ValueError as error:
            if not str(error).startswith('UNACCEPTED_SOURCE_BYTE:'): raise
            coverage_status, coverage_error = 'BLOCKED', str(error)
            changes = []
        witnesses = {}
        for record in records:
            for path, digest in record.get('authorized_pin_paths', {}).items():
                witnesses.setdefault(path, {}).setdefault(digest, []).append(record['work_item_id'])
        unaccepted = [{'path': path, 'previous_sha256': baseline['files'].get(path), 'current_sha256': digest,
                       'reason': 'No exact accepted pin witness for current bytes'}
                      for path, digest in sorted(files.items())
                      if digest != baseline['files'].get(path) and not witnesses.get(path, {}).get(digest)]
        if coverage_status == 'BLOCKED':
            changes = [{'path': path, 'previous_sha256': baseline['files'].get(path), 'current_sha256': digest,
                        'accepted_work_item_ids': witnesses.get(path, {}).get(digest, []),
                        'status': 'ACCEPTED_WITNESS' if witnesses.get(path, {}).get(digest) else 'NEEDS_EVIDENCE'}
                       for path, digest in sorted(files.items()) if digest != baseline['files'].get(path)]
        return {'schema_version': '1.0.0', 'work_item_id': 'ACI-0378', 'status': 'INVENTORY_BLOCKED_UNACCEPTED_BYTES' if unaccepted else 'INVENTORY_AWAITING_INDEPENDENT_REVIEW',
                'checked_source': source, 'source_tree': store.git('rev-parse', source + '^{tree}').decode().strip(),
                'evidence_source': evidence_source, 'old_registry_raw_sha256': sha(store.at(evidence_source, BASELINE)),
                'old_selector_raw_sha256': sha(store.at(evidence_source, SELECTOR)),
                'previous_required_items': baseline['required_items'], 'required_items': required,
                'baseline_business_paths': len(baseline['files']), 'files': files, 'controls': control_files,
                'records': records, 'business_changes': changes, 'authority_materials': list(store.materials.values()),
                'coverage_status': coverage_status, 'coverage_error': coverage_error, 'unaccepted_current_paths': unaccepted,
                'activation_authorized': False, 'clinical_activation_authorized': False, 'go_live': 'WITHHELD',
                'contract_reconciliation_required': pending,
                'boundary': 'Software accepted-byte coverage only; not final review, registry activation, source license, clinical cosign, FHIR or production acceptance.'}
    finally:
        store.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('repo', 'source', 'evidence-source', 'custody', 'output'): parser.add_argument('--' + name, required=True)
    args = parser.parse_args()
    result = build_inventory(args.repo, args.source, args.evidence_source, args.custody)
    result['integrity_sha256'] = sha(canonical(result))
    Path(args.output).write_bytes(json.dumps(result, ensure_ascii=False, indent=2).encode() + b'\n')
    print(json.dumps({'status': result['status'], 'business_paths': len(result['files']),
                      'changed_paths': len(result['business_changes']), 'records': len(result['records']),
                      'retained_failure_reconciliations': len(result['contract_reconciliation_required']),
                      'activation_authorized': False}))
