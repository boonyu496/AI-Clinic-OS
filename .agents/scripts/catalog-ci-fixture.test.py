import hashlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest
import urllib.request

spec = importlib.util.spec_from_file_location('fixture', Path(__file__).with_name('prepare-catalog-ci-fixture.py'))
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)


class CustodyTests(unittest.TestCase):
    def test_exact_original_byte_copy(self):
        data = b'pinned test bytes\x00\r\n'
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'out'
            fixture.copy_verified(io.BytesIO(data), path, len(data), hashlib.sha256(data).hexdigest())
            self.assertEqual(path.read_bytes(), data)

    def test_wrong_hash_short_truncated_and_oversize_rejected(self):
        for data, size, digest in [(b'bad', 3, '0' * 64), (b'a', 2, hashlib.sha256(b'a').hexdigest()), (b'abc', 2, hashlib.sha256(b'abc').hexdigest())]:
            with self.subTest(size=size), tempfile.TemporaryDirectory() as folder:
                path = Path(folder) / 'out'
                with self.assertRaises(ValueError):
                    fixture.copy_verified(io.BytesIO(data), path, size, digest)
                self.assertFalse(path.exists())
                self.assertEqual(list(Path(folder).iterdir()), [])

    def test_original_is_never_overwritten(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'out'
            path.write_bytes(b'original')
            with self.assertRaises(FileExistsError):
                fixture.copy_verified(io.BytesIO(b'new'), path, 3, hashlib.sha256(b'new').hexdigest())
            self.assertEqual(path.read_bytes(), b'original')

    def test_insecure_or_cross_host_redirects_rejected(self):
        for target in ['http://doc.hqms.org.cn/file', 'https://example.com/file', 'https://doc.hqms.org.cn.example.com/file']:
            with self.subTest(target=target), self.assertRaises(ValueError):
                fixture.OfficialRedirects().redirect_request(urllib.request.Request(fixture.SOURCE), None, 302, 'redirect', {}, target)

    def test_same_official_https_redirect_allowed(self):
        request = fixture.OfficialRedirects().redirect_request(urllib.request.Request(fixture.SOURCE), None, 302, 'redirect', {}, 'https://doc.hqms.org.cn/file')
        self.assertEqual(request.full_url, 'https://doc.hqms.org.cn/file')

    def test_private_custody_requires_explicit_test_use_and_secure_url(self):
        with self.assertRaises(ValueError):
            fixture.validate_custody_url('https://custody.example.invalid/file', None)
        for url in ['http://custody.example.invalid/file', 'https://user:password@custody.example.invalid/file', 'https://127.0.0.1/file', 'https://custody.example.invalid/file#fragment']:
            with self.subTest(url=url), self.assertRaises(ValueError):
                fixture.validate_custody_url(url, 'true')
        self.assertEqual(fixture.validate_custody_url('https://custody.example.invalid/file?temporary=synthetic', 'true').hostname, 'custody.example.invalid')

    def test_private_custody_redirect_cannot_send_link_to_another_host(self):
        with self.assertRaises(ValueError):
            fixture.OfficialRedirects('custody.example.invalid').redirect_request(urllib.request.Request('https://custody.example.invalid/file'), None, 302, 'redirect', {}, 'https://example.com/file')


if __name__ == '__main__':
    unittest.main()
