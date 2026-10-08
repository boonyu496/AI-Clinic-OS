"""ACI-0326: read two pinned local public files; never activate a catalog."""
import argparse
import collections
import hashlib
import json
import pathlib
import xml.etree.ElementTree as ET
import zipfile

XLSX_SHA = 'f2162bdbdd34dca39bd84a51f507962f9b5bad58bdc89a1e8ac41edd495de226'
PREVIEW_SHA = 'c3b07265bbd27cdff2ff472f3bf7e1fc9af7e34a45ad861e83ab496a521c49a5'
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}


def pinned(path, expected):
    if path.stat().st_size > 16 * 1024 * 1024:
        raise ValueError('SOURCE_TOO_LARGE')
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected:
        raise ValueError('SOURCE_HASH_MISMATCH')
    return raw


def rows(workbook):
    with zipfile.ZipFile(workbook) as z:
        if sum(x.file_size for x in z.infolist()) > 96 * 1024 * 1024:
            raise ValueError('WORKBOOK_UNCOMPRESSED_TOO_LARGE')
        strings = [''.join(t.text or '' for t in si.findall('.//m:t', NS))
                   for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', NS)]
        rels = {r.attrib['Id']: r.attrib['Target'] for r in
                ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))}
        result = {}
        for sheet in ET.fromstring(z.read('xl/workbook.xml')).findall('m:sheets/m:sheet', NS):
            target = rels[sheet.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']]
            target = target.lstrip('/') if target.startswith('/') else 'xl/' + target
            parsed = []
            for row in ET.fromstring(z.read(target)).findall('m:sheetData/m:row', NS):
                cells = {}
                for cell in row.findall('m:c', NS):
                    value = cell.find('m:v', NS)
                    value = value.text if value is not None else ''
                    if cell.attrib.get('t') == 's':
                        value = strings[int(value)]
                    elif cell.attrib.get('t') == 'inlineStr':
                        value = ''.join(t.text or '' for t in cell.findall('.//m:t', NS))
                    cells[''.join(x for x in cell.attrib['r'] if x.isalpha())] = value
                parsed.append({'sourceRow': int(row.attrib['r']), 'cells': cells})
            result[sheet.attrib['name']] = parsed
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--workbook', type=pathlib.Path, required=True)
    parser.add_argument('--preview', type=pathlib.Path, required=True)
    parser.add_argument('--output', type=pathlib.Path, required=True)
    args = parser.parse_args()
    pinned(args.workbook, XLSX_SHA)
    original = json.loads(pinned(args.preview, PREVIEW_SHA))
    payload = {k: v for k, v in original.items() if k != 'contentSha256'}
    digest = hashlib.sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True,
                                     separators=(',', ':'), allow_nan=False).encode()).hexdigest()
    if digest != original['contentSha256']:
        raise ValueError('PREVIEW_CONTENT_HASH_MISMATCH')
    sheets = rows(args.workbook)
    header = sheets['2.0'][0]['cells']
    if [header.get(k) for k in 'ABC'] != ['主要编码', '附加编码', '疾病名称']:
        raise ValueError('MAIN_HEADER_MISMATCH')
    current = [{'mainCode': r['cells'].get('A', ''), 'additionalCode': r['cells'].get('B', ''),
                'display': r['cells'].get('C', ''), 'sourceRow': r['sourceRow']}
               for r in sheets['2.0'][1:]]
    fields = ['mainCode', 'additionalCode', 'display', 'sourceRow']
    old = [{k: r[k] for k in fields} for r in original['entries']]
    keys = collections.Counter((r['mainCode'], r['additionalCode']) for r in current)
    old_keys = {(r['mainCode'], r['additionalCode']) for r in old}
    exact = current == old
    result = {
        'work_item_id': 'ACI-0326', 'classification': 'NO_PATIENT_DATA',
        'comparison_scope': 'ordered main sheet only; not full workbook or retirement equivalence',
        'download_sha256': XLSX_SHA, 'download_bytes': args.workbook.stat().st_size,
        'baseline_preview_raw_sha256': PREVIEW_SHA, 'baseline_content_sha256': digest,
        'baseline_dataset_version': original['source']['datasetVersion'],
        'system': original['system'], 'original_rows': len(old), 'download_rows': len(current),
        'primary_rows': sum(bool(r['mainCode']) for r in current),
        'additional_only_rows': sum(not r['mainCode'] for r in current),
        'same_ordered_main_rows': exact,
        'added_code_tuples': len(set(keys) - old_keys),
        'removed_code_tuples': len(old_keys - set(keys)),
        'changed_positions': sum(a != b for a, b in zip(old, current)) + abs(len(old) - len(current)),
        'duplicate_code_tuples': sum(v > 1 for v in keys.values()),
        'sheet_rows_including_headers': {k: len(v) for k, v in sheets.items()},
        'example_exact_k04_code': next(r['mainCode'] for r in current if r['mainCode'] == 'K04.000'),
        'version_verdict': 'SAME_2021_MAIN_DATA_NOT_2022_PROOF' if exact else 'UNREVIEWED_DIFFERENCES',
        'formal_catalog_activation_allowed': False,
    }
    with args.output.open('x', encoding='utf8', newline='\n') as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
