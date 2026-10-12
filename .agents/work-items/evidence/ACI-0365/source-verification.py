import hashlib, json
from pathlib import Path
from collections import Counter
import openpyxl
import os

data = Path(os.environ.get('ACI0365_DATA_DIR', 'D:/Knowledge/AI-Clinic-OS/reference-data/diagnosis/nhc-2.0-2022-summary'))
book = data / '疾病分类与代码国家临床版2.0（2022汇总版）.xlsx'
preview = json.loads((data / 'ACI-0365-draft-preview.json').read_text(encoding='utf-8'))
old = json.loads(Path(os.environ.get('ACI0324_TEST_PREVIEW_PATH', 'C:/Temp/aci0324-full-draft-preview.json')).read_text(encoding='utf-8'))
wb = openpyxl.load_workbook(book, read_only=True, data_only=True)
rows = list(wb['2.0（2022汇总版）'].values)
assert rows[0] == ('疾病诊断编码', '疾病名称')
assert len(rows)-1 == len(preview['entries']) == 35867
for row_no, (source, parsed) in enumerate(zip(rows[1:], preview['entries']), 2):
    assert source == (parsed['mainCode'], parsed['display']), (row_no, source, parsed)
    assert parsed['sourceRow'] == row_no
    assert parsed['additionalCode'] == ''
current = {row['mainCode']: row for row in preview['entries']}
assert len(current) == 35867
additions = list(wb['2022新增'].values)[1:]
renames = list(wb['2022修改名称'].values)[1:]
assert len(additions) == 5 and len(renames) == 2
for code, display in additions: assert current[code]['display'] == display
for code, previous, display in renames: assert current[code]['display'] == display
wb.close()

# Compare literal identities; concatenation is only a comparison key, not a
# clinical replacement/retirement inference. Preserve every old original row.
def literal_key(row):
    return row['mainCode'] + ('+' + row['additionalCode'] if row['mainCode'] and row['additionalCode'] else row['additionalCode'])
prior = {}
for row in old['entries']: prior.setdefault(literal_key(row), []).append(row)
both = current.keys() & prior.keys()
renamed = [code for code in sorted(both) if all(current[code]['display'] != row['display'] for row in prior[code])]
diff = {
    'comparison_kind': 'LITERAL_RAW_CODES_NOT_CLINICAL_RETIREMENT_OR_EQUIVALENCE',
    'old_rows': len(old['entries']), 'old_retirement_rows_preserved': len(old['retirements']),
    'new_rows': len(current), 'old_role_counts': dict(Counter(row['kind'] for row in old['entries'])),
    'identical_code_and_name': sum(any(current[c]['display'] == row['display'] for row in prior[c]) for c in both),
    'same_literal_code_name_changed': len(renamed),
    'new_literal_codes': sorted(current.keys()-prior.keys()),
    'old_literal_codes_not_in_summary': sorted(prior.keys()-current.keys()),
    'changed_name_codes': renamed,
    'new_retirement_mapping': 'NOT_SUPPLIED_DO_NOT_INFER',
}
(data/'ACI-0365-full-version-comparison.json').write_text(json.dumps(diff, ensure_ascii=False, indent=2)+'\n',encoding='utf-8')
receipt = {
    'result': 'PASS', 'method': 'independent_reader_openpyxl_full_row_equality',
    'source_sha256': hashlib.sha256(book.read_bytes()).hexdigest(),
    'preview_content_sha256': preview['contentSha256'], 'equal_source_rows': 35867,
    'new_sheet_rows_verified_against_main': 5, 'renamed_sheet_rows_verified_against_main': 2,
    'comparison': {k: v for k,v in diff.items() if not isinstance(v,list)},
    'new_literal_codes_count': len(diff['new_literal_codes']),
    'old_literal_codes_not_in_summary_count': len(diff['old_literal_codes_not_in_summary']),
    'clinical_activation': False, 'final_independent_acceptance': False,
}
out=Path(__file__).resolve().parent
out.mkdir(parents=True,exist_ok=True)
(out/'full-source-verification.json').write_text(json.dumps(receipt, ensure_ascii=False,indent=2)+'\n',encoding='utf-8',newline='\n')
print(json.dumps(receipt,ensure_ascii=False))
