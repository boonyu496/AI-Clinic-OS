"""Check ACI-0382 review evidence against Git. A PASS grants no release authority."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys

sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parents[2]
PACKAGE = '.agents/work-items/evidence/ACI-0382/registry-preparation.json'

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def canonical(value):
    unsigned = dict(value)
    unsigned.pop('integrity_sha256', None)
    return sha(json.dumps(unsigned, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode())

def require(condition, code):
    if not condition:
        raise ValueError(code)

def validate(package, root=ROOT):
    require(canonical(package) == package['integrity_sha256'], 'PACKAGE_HASH')
    require(package['kind'] == 'ACCEPTED_SCOPE_REGISTRY_PREPARATION', 'PACKAGE_KIND')
    require(package['activation_authorized'] is False and package['clinical_activation_authorized'] is False and package['go_live'] == 'WITHHELD', 'PREPARATION_CANNOT_AUTHORIZE')
    require(package['status'] == 'DRAFT_AWAITING_INDEPENDENT_REVIEW_AND_OWNER' and package['activation_blockers'], 'DRAFT_BOUNDARY')
    git = lambda *args: subprocess.check_output(['git', '-c', 'core.longpaths=true', '-C', str(root), *args])
    require(git('rev-parse', package['source_sha'] + '^{tree}').decode().strip() == package['source_tree'], 'SOURCE_TREE')
    spec = importlib.util.spec_from_file_location('historical_inventory', root / '.agents/work-items/evidence/ACI-0378/reconcile_inventory.py')
    original = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(original)
    store = original.GitEvidence(root, package['source_sha'], root / '.agents/work-items/evidence/ACI-0382/custody')
    try:
        inventory_raw = store.at(package['source_sha'], package['prior_inventory_ref']['uri'][7:])
        require(sha(inventory_raw) == package['prior_inventory_ref']['integrity_sha256'], 'ORIGINAL_INVENTORY')
        inventory = json.loads(inventory_raw)
        require(package['accepted_records'] == inventory['records'], 'ORIGINAL_ACCEPTED_RECORDS_CHANGED')
        required = set(inventory['required_items']) | {'ACI-0305', 'ACI-0376', 'ACI-0377', 'ACI-0378', 'ACI-0379', 'ACI-0381', 'ACI-0382'}
        require(package['required_items'] == sorted(required), 'MANDATORY_ITEM_OMISSION')
        require(package['files'] == store.hashes(package['source_sha'], original.business), 'SOURCE_BYTES_OR_PATH_OMISSION')
        require(package['controls'] == store.hashes(package['source_sha'], original.controls), 'CONTROL_BYTES')
        materials = {r['sha256']: r for r in package['authority_materials']}
        require(len(materials) == len(package['authority_materials']), 'DUPLICATE_CUSTODY')
        for retained in inventory['authority_materials']:
            require(retained['sha256'] in materials, 'ORIGINAL_CUSTODY_GRADE_CHANGED')
            if retained['origin']['kind'] == 'HOST_CUSTODY_ORIGINAL':
                require(materials[retained['sha256']]['origin'] == retained['origin'], 'ORIGINAL_CUSTODY_GRADE_CHANGED')
        for entry in materials.values():
            relative = entry['custody_filename']
            require(Path(relative).name == relative and relative.startswith(entry['sha256']), 'CUSTODY_ESCAPE')
            require(sha((root / '.agents/work-items/evidence/ACI-0382/custody' / relative).read_bytes()) == entry['sha256'], 'CUSTODY_BYTES')
            if entry['origin']['kind'] == 'HOST_CUSTODY_ORIGINAL':
                require(entry['origin']['remote_original_independence'] == 'UNVERIFIED', 'HOST_CUSTODY_GRADE')
        def read(ref):
            require(ref['integrity_sha256'] in materials, 'UNBOUND_AUTHORITY_REF')
            entry = materials[ref['integrity_sha256']]
            return json.loads((root / '.agents/work-items/evidence/ACI-0382/custody' / entry['custody_filename']).read_text(encoding='utf-8-sig'))
        def independent(ap, vr, candidate):
            require(canonical(ap) == ap['integrity_sha256'] and canonical(vr) == vr['integrity_sha256'], 'AUTHORITY_SELF_HASH')
            require(ap['acceptance_granted'] is True and ap['acceptance_principal'] == 'project_owner@ai-clinic-os', 'OWNER_ACCEPTANCE')
            require(vr['conclusion'] == 'PASS' and ap['accepted_candidate']['commit_sha'] == candidate == vr['commit_or_tree_ref'], 'EXACT_REVIEW_CANDIDATE')
            require(ap['implementation_principal'] == vr['implementation_principal'] and ap['validation_principal'] == vr['validation_principal'] != vr['implementation_principal'], 'INDEPENDENT_PRINCIPALS')
        added = package['additional_accepted_records']
        require(len(added) == 5 and {r['work_item_id'] for r in added} == {'ACI-0376', 'ACI-0377', 'ACI-0378', 'ACI-0379', 'ACI-0381'}, 'ADDITIONAL_ACCEPTED_RECORD_OMISSION')
        for row in added:
            ap = read(row['acceptance_ref'])
            require(ap['work_item_id'] == row['work_item_id'] and ap['acceptance_granted'] is True, 'ADDITIONAL_ACCEPTANCE_BINDING')
            require(canonical(ap) == ap['integrity_sha256'], 'ADDITIONAL_ACCEPTANCE_SELF_HASH')
            if row['work_item_id'] == 'ACI-0376':
                require(ap['record_type'] == 'OWNER_ACTION_SCOPE_ACCEPTANCE' and row['accepted_scope'] == ap['scope'], 'ACTION_SCOPE_EXPANSION')
            else:
                require(ap['accepted_candidate']['commit_sha'] == row['candidate_sha'] and row['accepted_scope'] == ap.get('acceptance_scope', ap.get('accepted_scope')), 'ADDITIONAL_CANDIDATE_SCOPE')
            if row['work_item_id'] == 'ACI-0381':
                require(row['inclusion'] == 'PARALLEL_CI_REPAIR_ACCEPTED_EVIDENCE_ONLY; no source merge into current line', 'PARALLEL_BRANCH_FALSE_MERGE')
        witnesses = package['supplemental_path_witnesses']
        missing = json.loads(store.at(package['source_sha'], '.agents/work-items/evidence/ACI-0379/scope-repair-package.json'))['cumulative_review_paths']
        require(len(witnesses) == len(missing) == 50 and {w['path'] for w in witnesses} == {w['path'] for w in missing}, 'SUPPLEMENTAL_PATH_OMISSION')
        for w in witnesses:
            ap, vr = read(w['original_acceptance_ref']), read(w['original_validation_ref'])
            independent(ap, vr, w['accepted_candidate'])
            require(w['accepted_work_item_id'] == ap['work_item_id'] == vr['work_item_id'], 'WITNESS_WORK_ITEM')
            require(w['supplemental_status'] == 'DRAFT_AWAITING_INDEPENDENT_REVIEW_AND_OWNER', 'WITNESS_CANNOT_SELF_ACCEPT')
            git('merge-base', '--is-ancestor', w['accepted_candidate'], package['source_sha'])
            require(w['accepted_tree'] == ap['accepted_candidate']['tree_sha'] == git('rev-parse', w['accepted_candidate'] + '^{tree}').decode().strip(), 'WITNESS_TREE')
            require(sha(store.at(w['accepted_candidate'], w['path'])) == w['current_sha256'] == package['files'][w['path']], 'WITNESS_BYTES')
            require(store.tree(package['source_sha'])[w['path']] == w['source_blob'], 'WITNESS_BLOB')
            freeze, pin = read(w['original_freeze_ref']), read(w['original_pin_ref'])
            require(freeze['candidate_sha'] == pin['candidate_sha'] == w['accepted_candidate'] and freeze['candidate_pin_ref'] == w['original_pin_ref'], 'ORIGINAL_FREEZE_PIN')
        require(sum(w['accepted_work_item_id'] == 'ACI-0362' for w in witnesses) == 34, 'WITNESS_GROUP')
        require(sum(w['accepted_work_item_id'] == 'ACI-0370' for w in witnesses) == 16, 'WITNESS_GROUP')
        disposition = read(package['failure_disposition_ref'])
        require(canonical(disposition) == disposition['integrity_sha256'] and disposition['report_id'] == 'VR-037801' and disposition['conclusion'] == 'PASS', 'FAILURE_DISPOSITION')
        vr362 = read(next(w['original_validation_ref'] for w in witnesses if w['accepted_work_item_id'] == 'ACI-0362'))
        require(any(r['status'] == 'FAIL' and r.get('evidence_ref', {}).get('integrity_sha256') == '19e072c0b203e3c980ef1cf7a4fe2d849d877e8e58458a076c7e7f2e78b270ec' for r in vr362['results']) and any(r['status'] == 'PASS' and r.get('evidence_ref', {}).get('integrity_sha256') == 'a384c3fbe8f7e3bf5513889a2896a491a4e7c62f64187586962693fb4ff46b90' for r in vr362['results']), 'RETAINED_FAIL_OR_CORRECTED_PASS_MISSING')
        correction_ref = package['historical_ap_correction_ref']
        correction_raw = (root / correction_ref['uri'][7:]).read_bytes()
        require(sha(correction_raw) == correction_ref['integrity_sha256'], 'CORRECTION_REFERENCE')
        correction = json.loads(correction_raw)
        require(canonical(correction) == correction['integrity_sha256'], 'CORRECTION_SELF_HASH')
        require(correction['acceptance_granted'] is False and correction['owner_signed_at'] is None and correction['owner_signature_ref'] is None, 'CORRECTION_CANNOT_SELF_SIGN')
        legacy = read(correction['original_acceptance_ref'])
        require(legacy['integrity_sha256'] == correction['supplied_invalid_self_hash'] and canonical(legacy) == correction['recomputed_original_self_hash'], 'LEGACY_AP_CHANGED')
        require(legacy['accepted_candidate'] == {k:v for k,v in correction['original_candidate'].items() if k != 'tree_sha'}, 'LEGACY_SCOPE_CHANGED')
        vr305 = read(correction['original_validation_ref'])
        require(canonical(vr305) == correction['validation_reconciliation']['recomputed_validation_self_hash'], 'LEGACY_REPORT_BINDING')
        require(correction['validation_reconciliation']['validation_self_hash_valid'] is False, 'LEGACY_REPORT_FALSE_ACCEPTANCE')
        return {'paths': len(package['files']), 'witnesses': len(witnesses), 'required_items': len(required), 'custody': len(materials), 'release_authorized': False}
    finally:
        store.close()

if __name__ == '__main__':
    try:
        package = json.loads((ROOT / PACKAGE).read_text(encoding='utf-8-sig'))
        result = validate(package)
        if '--require-authorized' in sys.argv:
            raise ValueError('REGISTRY_AWAITING_INDEPENDENT_REVIEW_OWNER_CORRECTION_AND_ACCEPTANCE')
        print('SCOPE_EVIDENCE_PACKAGE=PASS ' + json.dumps(result))
    except Exception as error:
        print('SCOPE_EVIDENCE_PACKAGE=FAIL ' + str(error), file=sys.stderr)
        raise SystemExit(1)
