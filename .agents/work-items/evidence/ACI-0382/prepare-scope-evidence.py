"""Prepare an append-only review package. This never signs or activates a scope."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys

sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parents[4]
BASE = '92eb05ace588a1a88d65309220b825c88d17654b'
EV = ROOT / '.agents/work-items/evidence/ACI-0382'
spec = importlib.util.spec_from_file_location('original_inventory', ROOT / '.agents/work-items/evidence/ACI-0378/reconcile_inventory.py')
original = importlib.util.module_from_spec(spec)
spec.loader.exec_module(original)

def seal(value):
    value.pop('integrity_sha256', None)
    value['integrity_sha256'] = hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    return value

def write(name, value):
    (EV / name).write_text(json.dumps(seal(value), ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')

def build():
    store = original.GitEvidence(ROOT, BASE, EV / 'custody')
    try:
        inventory = json.loads(store.at(BASE, '.agents/work-items/evidence/ACI-0378/inventory.json'))
        package = json.loads(store.at(BASE, '.agents/work-items/evidence/ACI-0379/scope-repair-package.json'))
        original.self_hash(inventory)
        original.self_hash(package)
        materials = {}
        for entry in inventory['authority_materials']:
            raw = store.at(BASE, '.agents/work-items/evidence/ACI-0378/custody/' + entry['custody_filename'])
            assert original.sha(raw) == entry['sha256']
            (EV / 'custody').mkdir(parents=True, exist_ok=True)
            (EV / 'custody' / entry['custody_filename']).write_bytes(raw)
            materials[entry['sha256']] = entry
        def material(ref, origin=None):
            # Some accepted historical pins were retained as digest-named custody
            # originals. Preserve that provenance instead of inventing a Git path.
            if ref['integrity_sha256'] in materials:
                entry = materials[ref['integrity_sha256']]
                raw = (EV / 'custody' / entry['custody_filename']).read_bytes()
                assert original.sha(raw) == ref['integrity_sha256']
                return json.loads(raw.decode('utf-8-sig')) if ref['uri'].endswith('.json') else None, dict(ref)
            try:
                parsed, normalized = store.reference(ref, origin)
            except ValueError as error:
                if not str(error).startswith(('RAW_REFERENCE_MISMATCH:', 'MISSING_ORIGINAL_METADATA:')):
                    raise
                host = Path('D:/chengxu/Clinic Management System') / ref['uri'][7:]
                raw = host.read_bytes()
                assert original.sha(raw) == ref['integrity_sha256'], 'HOST_ORIGINAL_HASH_MISMATCH'
                filename = ref['integrity_sha256'] + host.suffix
                (EV / 'custody' / filename).write_bytes(raw)
                materials[ref['integrity_sha256']] = {'original_uri': ref['uri'], 'sha256': ref['integrity_sha256'], 'origin': {'kind': 'HOST_CUSTODY_ORIGINAL', 'path': ref['uri'][7:], 'remote_original_independence': 'UNVERIFIED'}, 'custody_filename': filename}
                return json.loads(raw.decode('utf-8-sig')) if host.suffix == '.json' else None, dict(ref)
            return parsed, normalized
        report378, report378ref = store.material('.agents/work-items/validation-reports/ACI-0378-VR-037801.json')
        original.self_hash(report378)
        assert report378['conclusion'] == 'PASS' and report378['validation_principal'] != report378['implementation_principal']
        for r in report378['evidence']: material(r)
        groups = {}
        for number in (362, 370):
            identity = f'ACI-{number:04d}'
            ap, apref = store.material(f'.agents/work-items/approvals/{identity}-owner-final-acceptance.json')
            original.self_hash(ap)
            freeze, freezeref = store.material(f'.agents/work-items/evidence/{identity}-accepted-freeze.json')
            pin, pinref = material(freeze['candidate_pin_ref'], ap['accepted_candidate']['commit_sha'])
            vr, vrref = next((value, ref) for ref in ap['accepted_validation_chain'] for value, _ in [material(ref)] if value.get('report_id') == ap['accepted_candidate']['validation_report'])
            original.self_hash(vr)
            assert vr['conclusion'] == 'PASS' and vr['commit_or_tree_ref'] == ap['accepted_candidate']['commit_sha']
            assert vr['validation_principal'] == ap['validation_principal'] != ap['implementation_principal']
            for result in vr['results']:
                if result.get('evidence_ref'): material(result['evidence_ref'])
            candidate = ap['accepted_candidate']['commit_sha']
            subprocess.run(['git', '-C', str(ROOT), 'merge-base', '--is-ancestor', candidate, BASE], check=True)
            assert store.git('rev-parse', candidate + '^{tree}').decode().strip() == ap['accepted_candidate']['tree_sha']
            groups[number] = {'candidate': candidate, 'ap': ap, 'apref': apref, 'vrref': vrref, 'freeze_ref': freezeref, 'pin_ref': pinref, 'pin': pin}
        witnesses = []
        for missing in package['cumulative_review_paths']:
            path = missing['path']
            digest = original.sha(store.at(BASE, path))
            assert digest == missing['current_sha256']
            eligible = [number for number, group in groups.items() if path in store.tree(group['candidate']) and original.sha(store.at(group['candidate'], path)) == digest]
            assert eligible, 'NO_ACCEPTED_TREE:' + path
            number = 362 if 362 in eligible else 370
            group = groups[number]
            witnesses.append({'path': path, 'current_sha256': digest, 'source_blob': store.tree(BASE)[path], 'accepted_work_item_id': f'ACI-{number:04d}', 'accepted_candidate': group['candidate'], 'accepted_tree': group['ap']['accepted_candidate']['tree_sha'], 'original_acceptance_ref': group['apref'], 'original_validation_ref': group['vrref'], 'original_freeze_ref': group['freeze_ref'], 'original_pin_ref': group['pin_ref'], 'supplemental_status': 'DRAFT_AWAITING_INDEPENDENT_REVIEW_AND_OWNER', 'authority_boundary': 'Byte witness within the original accepted tree; no new behaviour or clinical approval'})
        assert len(witnesses) == 50
        assert sum(w['accepted_work_item_id'] == 'ACI-0362' for w in witnesses) == 34
        files = store.hashes(BASE, original.business)
        assert len(files) == 937 and set(inventory['files']) == set(files)
        changed = [p for p in files if files[p] != inventory['files'][p]]
        assert changed == ['apps/doctor-web/src/App.test.tsx']
        ap379, ap379ref = store.material('.agents/work-items/approvals/ACI-0379-owner-final-acceptance.json')
        assert next(v['integrity_sha256'] for v in ap379['accepted_path_bindings'] if v['path'] == changed[0]) == files[changed[0]]
        additional = []
        for number, authority in [(377, BASE), (378, BASE), (379, BASE), (381, '266849d937d143d3a8a7039bc4a08e4bfe2ebdd5')]:
            ap, apref = store.material(f'.agents/work-items/approvals/ACI-{number:04d}-owner-final-acceptance.json', origin=authority)
            original.self_hash(ap)
            for r in ap['accepted_validation_chain']: material(r, authority)
            if ap.get('authorization_source_ref'): material(ap['authorization_source_ref'], authority)
            additional.append({'work_item_id': ap['work_item_id'], 'candidate_sha': ap['accepted_candidate']['commit_sha'], 'acceptance_ref': apref, 'accepted_scope': ap.get('acceptance_scope', ap.get('accepted_scope')), 'inclusion': 'PARALLEL_CI_REPAIR_ACCEPTED_EVIDENCE_ONLY; no source merge into current line' if number == 381 else 'ACCEPTED_GOVERNANCE_OR_SOFTWARE_IN_CURRENT_LINE'})
        action, actionref = store.material('.agents/work-items/evidence/ACI-0373-0379-owner-closeout/ACI-0376-nine-ref-owner-acceptance.json')
        additional.append({'work_item_id': 'ACI-0376', 'acceptance_ref': actionref, 'accepted_scope': action['scope'], 'inclusion': 'NINE_REF_ACTION_RECEIPT; not a software candidate'})
        legacy, legacyref = store.material('.agents/work-items/approvals/ACI-0305-owner-final-acceptance.json')
        supplied = legacy['integrity_sha256']
        unsigned = dict(legacy)
        unsigned.pop('integrity_sha256')
        calculated = original.sha(original.canonical(unsigned))
        vr305, vr305ref = material(legacy['accepted_validation_chain'][0])
        for r in vr305['evidence']: material(r)
        vr_unsigned = dict(vr305)
        vr_supplied = vr_unsigned.pop('integrity_sha256')
        vr_calculated = original.sha(original.canonical(vr_unsigned))
        tracked_vr = store.at(BASE, vr305ref['uri'][7:])
        host_vr = (EV / 'custody' / (vr305ref['integrity_sha256'] + '.json')).read_bytes()
        assert json.loads(tracked_vr) == vr305
        assert tracked_vr.replace(b'\r\n', b'\n') == host_vr.replace(b'\r\n', b'\n')
        candidate305 = legacy['accepted_candidate']['commit_sha']
        assert store.git('rev-parse', candidate305 + '^').decode().strip() == legacy['accepted_candidate']['parent_sha']
        correction = {'schema_version': '1.0.0', 'receipt_id': 'AP-030501-CORRECTION-DRAFT-ACI0382', 'status': 'DRAFT_AWAITING_OWNER_SIGNATURE', 'original_acceptance_ref': legacyref, 'original_acceptance_id': 'AP-030501', 'supplied_invalid_self_hash': supplied, 'recomputed_original_self_hash': calculated, 'original_candidate': {**legacy['accepted_candidate'], 'tree_sha': store.git('rev-parse', candidate305 + '^{tree}').decode().strip()}, 'original_validation_ref': vr305ref, 'original_owner_authorization': legacy['authorization_source'], 'proposed_correction': 'Confirm only the additional correct canonical digest and original byte identity; preserve AP-030501 acceptance object/scope/decision and all history. No new clinical or release authorization.', 'recording_clerk': 'codex@host', 'acceptance_principal': 'project_owner@ai-clinic-os', 'owner_signed_at': None, 'owner_signature_ref': None, 'acceptance_granted': False, 'activation_authorized': False, 'go_live': 'WITHHELD'}
        assert supplied != calculated
        correction['validation_reconciliation'] = {'declared_original_raw_hash': vr305ref['integrity_sha256'], 'tracked_copy_raw_hash': original.sha(tracked_vr), 'tracked_copy_diff': 'CRLF_LF_ONLY; semantic JSON identical', 'supplied_validation_self_hash': vr_supplied, 'recomputed_validation_self_hash': vr_calculated, 'validation_self_hash_valid': vr_supplied == vr_calculated, 'acceptance_implementation_principal': legacy['implementation_principal'], 'validation_implementation_principal': vr305['implementation_principal'], 'candidate_work_item_implementation_principal': json.loads(store.at(candidate305, '.agents/work-items/ACI-0305.json'))['implementation_principal'], 'required_action': 'Non-implementer append a raw-bound reconciliation for report self hash and principal conflict before owner signs the corrective receipt. Preserve originals; do not replace old report.'}
        write('AP-030501-correction-draft.json', correction)
        required = sorted(set(package['required_items']) | {r['work_item_id'] for r in additional} | {'ACI-0382'})
        registry = {'schema_version': '1.0.0', 'kind': 'ACCEPTED_SCOPE_REGISTRY_PREPARATION', 'work_item_id': 'ACI-0382', 'status': 'DRAFT_AWAITING_INDEPENDENT_REVIEW_AND_OWNER', 'source_sha': BASE, 'source_tree': store.git('rev-parse', BASE + '^{tree}').decode().strip(), 'predecessor_registry_ref': {'uri': 'repo://.agents/work-items/evidence/ACI-0353-accepted-scope-v2.json', 'integrity_sha256': original.sha(store.at(BASE, '.agents/work-items/evidence/ACI-0353-accepted-scope-v2.json'))}, 'prior_inventory_ref': {'uri': 'repo://.agents/work-items/evidence/ACI-0378/inventory.json', 'integrity_sha256': original.sha(store.at(BASE, '.agents/work-items/evidence/ACI-0378/inventory.json'))}, 'required_items': required, 'accepted_records': inventory['records'], 'additional_accepted_records': additional, 'files': files, 'controls': store.hashes(BASE, original.controls), 'supplemental_path_witnesses': witnesses, 'accepted_test_successor': {'path': changed[0], 'integrity_sha256': files[changed[0]], 'acceptance_ref': ap379ref}, 'failure_disposition_ref': report378ref, 'historical_ap_correction_ref': {'uri': 'repo://.agents/work-items/evidence/ACI-0382/AP-030501-correction-draft.json', 'integrity_sha256': original.sha((EV / 'AP-030501-correction-draft.json').read_bytes())}, 'authority_materials': list({**materials, **store.materials}.values()), 'activation_authorized': False, 'clinical_activation_authorized': False, 'go_live': 'WITHHELD', 'activation_blockers': ['REGISTRY_SELF_INDEPENDENT_REVIEW_AND_OWNER_ACCEPTANCE', 'SUPPLEMENTAL_PIN_REVIEW_AND_APPLICABLE_OWNER_BINDING', 'AP030501_OWNER_CORRECTIVE_SIGNATURE', 'NEW_REGISTRY_CONTRACT_AND_SOURCE_ACCEPTANCE; existing v2 guard requires an accepted inventory source', 'CURRENT_SOURCE_RELEASE_SCOPE_UNKNOWN_BEHAVIOR_PATH'], 'boundary': 'Reviewable preparation only; not registered with selector and not an executable v2 registry. An accepted successor must bind supplemental evidence and retained-failure disposition without rewriting old contracts.'}
        registry['activation_blockers'].insert(2, 'VR030504_PLACEHOLDER_HASH_AND_IMPLEMENTATION_PRINCIPAL_RECONCILIATION')
        write('registry-preparation.json', registry)
        print(json.dumps({'business_paths': len(files), 'original_accepted_records': len(inventory['records']), 'supplemental_paths': len(witnesses), 'scribe': 34, 'catalog': 16, 'required_items': len(required), 'materials': len(registry['authority_materials']), 'activation': False}))
    finally:
        store.close()

if __name__ == '__main__':
    build()
