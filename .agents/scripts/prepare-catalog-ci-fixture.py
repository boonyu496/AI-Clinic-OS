"""Recover the pinned public original into ephemeral test custody, never Git/artifacts."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request

SOURCE = 'https://doc.hqms.org.cn/mjz/' + urllib.parse.quote('门（急）诊诊疗信息页数据报告相关资料包.rar')
ARCHIVE_SHA256 = '3a876c7dbbb6298ffdee951dcc70e6d382cace0455d7146a8e2918d0fdb8bc4d'
ARCHIVE_BYTES = 181072274
WORKBOOK_SHA256 = 'b047f0d9fe0de45778891cd16712e58bafb9ae72d7b85bf950304cb7816d1623'
WORKBOOK_BYTES = 993594
MEMBER = '门（急）诊诊疗信息页数据报告相关资料包(医院）/疾病分类与代码国家临床版2.0（2022汇总版）.xlsx'


class OfficialRedirects(urllib.request.HTTPRedirectHandler):
    def __init__(self, host='doc.hqms.org.cn'):
        super().__init__()
        self.host = host

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urlparse(newurl)
        if target.scheme != 'https' or target.hostname != self.host or target.username or target.password:
            raise ValueError('CATALOG_SOURCE_REDIRECT_REJECTED')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def copy_verified(stream, destination, size, digest):
    """Bound bytes before publishing them; preserve an existing destination."""
    destination = Path(destination)
    if destination.exists() or destination.is_symlink():
        raise FileExistsError('CATALOG_DESTINATION_EXISTS')
    descriptor, pending = tempfile.mkstemp(prefix='catalog-pending-', dir=destination.parent)
    try:
        with os.fdopen(descriptor, 'wb') as output:
            total, h = 0, hashlib.sha256()
            while True:
                chunk = stream.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > size:
                    raise ValueError('CATALOG_SOURCE_SIZE_MISMATCH')
                h.update(chunk)
                output.write(chunk)
        if total != size or h.hexdigest() != digest:
            raise ValueError('CATALOG_SOURCE_HASH_OR_SIZE_MISMATCH')
        os.link(pending, destination)  # Exclusive publication, including concurrent writers.
    finally:
        Path(pending).unlink()


def prepare(destination):
    destination = Path(destination).absolute()
    if destination.exists() or destination.is_symlink():
        raise ValueError('CATALOG_DESTINATION_EXISTS')
    destination.parent.mkdir(parents=True, exist_ok=True)
    custody_url = os.environ.get('CATALOG_CI_FIXTURE_URL')
    if custody_url:
        target = validate_custody_url(custody_url, os.environ.get('CATALOG_CI_CUSTODY_CONFIRMED'))
        with urllib.request.build_opener(OfficialRedirects(target.hostname)).open(custody_url, timeout=60) as response:
            if response.status != 200:
                raise ValueError('CATALOG_CUSTODY_HTTP_STATUS')
            copy_verified(response, destination, WORKBOOK_BYTES, WORKBOOK_SHA256)
        os.chmod(destination, 0o600)
        print('CATALOG_CI_ORIGINAL=PASS source=APPROVED_PRIVATE_TEST_CUSTODY sha256=' + WORKBOOK_SHA256 + ' license_status=PENDING_REVIEW clinical_activation=false')
        return
    with tempfile.TemporaryDirectory(prefix='catalog-ci-', dir=destination.parent) as folder:
        archive, workbook = Path(folder) / 'source.rar', Path(folder) / 'catalog.xlsx'
        request = urllib.request.Request(SOURCE, headers={'User-Agent': 'AI-Clinic-OS-pinned-source-test'})
        with urllib.request.build_opener(OfficialRedirects()).open(request, timeout=60) as response:
            if response.status != 200:
                raise ValueError('CATALOG_SOURCE_HTTP_STATUS')
            copy_verified(response, archive, ARCHIVE_BYTES, ARCHIVE_SHA256)
        # Only a single member of the exact hash-bound archive is read. Nothing is executed.
        with workbook.open('xb') as output:
            extractor = 'tar' if os.name == 'nt' else 'bsdtar'
            subprocess.run([extractor, '-xOf', str(archive), MEMBER], stdout=output,
                           stderr=subprocess.PIPE, check=True, timeout=60)
        with workbook.open('rb') as original:
            copy_verified(original, destination, WORKBOOK_BYTES, WORKBOOK_SHA256)
    os.chmod(destination, 0o600)
    print('CATALOG_CI_ORIGINAL=PASS sha256=' + WORKBOOK_SHA256 + ' bytes=' + str(WORKBOOK_BYTES) + ' license_status=PENDING_REVIEW clinical_activation=false')


def validate_custody_url(url, confirmed):
    target = urllib.parse.urlparse(url)
    if confirmed != 'true':
        raise ValueError('CATALOG_TEST_CUSTODY_OWNER_CONFIRMATION_REQUIRED')
    if target.scheme != 'https' or not target.hostname or target.username or target.password or target.fragment or target.hostname in ('localhost', '127.0.0.1', '::1'):
        raise ValueError('CATALOG_TEST_CUSTODY_URL_REJECTED')
    return target


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: prepare-catalog-ci-fixture.py <ephemeral-destination>')
    try:
        prepare(sys.argv[1])
    except Exception as error:
        # No external content, environment values, credentials or stack traces in CI output.
        print('CATALOG_CI_ORIGINAL=FAIL ' + type(error).__name__, file=sys.stderr)
        raise SystemExit(1)
