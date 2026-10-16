"""Bounded native authentication only. No business endpoints or policy changes."""
from contextlib import contextmanager
import http.client
from http.cookies import SimpleCookie
import os
from pathlib import Path
import re
import signal
import stat
import time
from urllib.parse import urlencode
import permission_execution as execution
from r6.job_contract import canonical, private_read, strict_json, write_new

DECLARED_PASSWORD = Path('/etc/clinic-os/erpnext-admin.env')
PASSWORD_KEY = 'PROD_ERPNEXT_ADMIN_PASSWORD'
HTTP_SECONDS = 12
MAX_RESPONSE_BYTES = 16384
IDENTITY = '/api/method/frappe.auth.get_logged_user'


def password_value(value):
    if not isinstance(value, str) or not 0 < len(value) <= 512 or any(x in value for x in '\r\n\x00'):
        raise ValueError('DECLARED_PASSWORD_FORMAT_REQUIRED')
    return value


def read_declared_password():
    """Called by the authorized host operator only, after the outer gate."""
    if os.geteuid() != 0 or DECLARED_PASSWORD.resolve() != DECLARED_PASSWORD:
        raise ValueError('EXISTING_OPERATOR_AND_DECLARED_PATH_REQUIRED')
    fd = os.open(DECLARED_PASSWORD, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(stream.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o600
                or info.st_nlink != 1 or not 0 < info.st_size <= 8192):
            raise ValueError('PRIVATE_DECLARED_CREDENTIAL_REQUIRED')
        raw = stream.read(8193)
    if len(raw) > 8192:
        raise ValueError('DECLARED_FILE_SIZE_LIMIT')
    values = []
    for line in raw.decode('utf-8-sig').splitlines():
        match = re.fullmatch(r'\s*(?:export\s+)?' + PASSWORD_KEY + r'\s*=\s*(.*?)\s*', line)
        if not match:
            continue
        value = match[1]
        if value.startswith(('"', "'")):
            if len(value) < 2 or value[-1] != value[0]:
                raise ValueError('DECLARED_QUOTING_INVALID')
            value = value[1:-1]
        else:
            value = re.split(r'\s+#', value, 1)[0]
        values.append(password_value(value))
    if len(values) != 1:
        raise ValueError('ONE_DECLARED_PASSWORD_FIELD_REQUIRED')
    return values[0]


@contextmanager
def request_deadline(seconds):
    if seconds <= 0 or signal.getitimer(signal.ITIMER_REAL) != (0.0, 0.0):
        raise ValueError('DEDICATED_UNEXPIRED_AUTH_PROCESS_REQUIRED')
    def expired(*_):
        raise TimeoutError('NATIVE_AUTH_DEADLINE')
    previous = signal.signal(signal.SIGALRM, expired)
    signal.setitimer(signal.ITIMER_REAL, seconds)
    try:
        yield
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous)


def response_sid(headers, allow_guest=False):
    values = []
    count = 0
    for name, value in headers:
        if name.lower() != 'set-cookie':
            continue
        count += len(re.findall(r'(?:^|;)\s*sid\s*=', value, flags=re.I))
        jar = SimpleCookie()
        jar.load(value)
        if 'sid' in jar:
            values.append(jar['sid'].value)
    if count != 1 or len(values) != 1:
        raise ValueError('ONE_UNAMBIGUOUS_NATIVE_SID_REQUIRED')
    sid = values[0]
    if allow_guest and sid == 'Guest':
        return sid
    if not re.fullmatch('[A-Za-z0-9_-]{16,128}', sid):
        raise ValueError('NATIVE_SID_FORMAT_REQUIRED')
    return sid


class NativeAuthentication:
    def __init__(self, directory, observation_id):
        self.directory = Path(directory)
        self.session_file = self.directory / 'session.json'
        self.correlation = observation_id
        self.sid, self.file_identity, self.logout_ok = None, None, False
        self.requests = []

    def call(self, operation, deadline_epoch, password=None):
        prior = [x['operation'] for x in self.requests]
        if (operation not in ('login', 'identity', 'logout', 'verify') or operation in prior or len(prior) >= 4
                or (operation == 'login' and prior) or (operation != 'login' and not self.sid)
                or (operation == 'identity' and 'logout' in prior) or (operation == 'verify' and not self.logout_ok)):
            raise ValueError('AUTHENTICATION_OPERATION_NOT_PERMITTED')
        if operation == 'login':
            password_value(password)
        remaining = min(HTTP_SECONDS, deadline_epoch - time.time())
        row = {'operation': operation, 'method': 'POST' if operation in ('login', 'logout') else 'GET',
               'status': 0, 'request_may_have_reached_server': False, 'response_bytes': 0, 'accepted': False}
        self.requests.append(row)
        with request_deadline(remaining):
            connection = http.client.HTTPConnection('127.0.0.1', 8000, timeout=min(8, remaining))
            try:
                path = '/api/method/' + operation if operation in ('login', 'logout') else IDENTITY
                headers = {'Host': 'erp.internal', 'Accept': 'application/json', 'X-Correlation-Id': self.correlation}
                if self.sid:
                    headers['Cookie'] = 'sid=' + self.sid
                body = None
                if operation == 'login':
                    body = urlencode({'usr': 'Administrator', 'pwd': password}).encode()
                    headers['Content-Type'] = 'application/x-www-form-urlencoded'
                elif operation == 'logout':
                    body = b''  # no user/force parameters, Origin, or CSRF bypass
                row['request_may_have_reached_server'] = True
                connection.request(row['method'], path, body=body, headers=headers)
                response = connection.getresponse()
                row['status'] = response.status
                response_headers = response.getheaders()
                if sum(len(k.encode()) + len(v.encode()) for k, v in response_headers) > MAX_RESPONSE_BYTES:
                    raise ValueError('AUTH_HEADER_LIMIT')
                if operation == 'login':
                    self.sid = response_sid(response_headers)
                    raw = canonical({'sid': self.sid})
                    write_new(self.session_file, raw)  # retain SID before body/status parsing
                    info = self.session_file.lstat()
                    self.file_identity = (info.st_dev, info.st_ino)
                    execution._sync_dir(self.directory)
                    if private_read(self.session_file, MAX_RESPONSE_BYTES) != raw:
                        raise ValueError('NATIVE_SID_READBACK_FAILED')
                expected_status = 403 if operation == 'verify' else 200
                if response.status != expected_status:
                    raise ValueError('NATIVE_AUTH_HTTP_REFUSED')
                if 'application/json' not in (response.getheader('Content-Type') or '').lower():
                    raise ValueError('NATIVE_AUTH_JSON_REQUIRED')
                raw = response.read(MAX_RESPONSE_BYTES + 1)
                row['response_bytes'] = len(raw)
                if len(raw) > MAX_RESPONSE_BYTES:
                    raise ValueError('NATIVE_AUTH_RESPONSE_LIMIT')
                value = strict_json(raw)
                if not isinstance(value, dict):
                    raise ValueError('NATIVE_AUTH_OBJECT_REQUIRED')
                if operation == 'login' and (value.get('message') != 'Logged In' or value.get('verification') is not None):
                    raise ValueError('NATIVE_LOGIN_NOT_CONFIRMED')
                if operation == 'identity' and value.get('message') != 'Administrator':
                    raise ValueError('NATIVE_ADMIN_IDENTITY_REQUIRED')
                if operation == 'verify' and (value.get('exc_type') != 'PermissionError' or value.get('message') == 'Administrator'
                                              or response_sid(response_headers, True) != 'Guest'):
                    raise ValueError('EXPECTED_GUEST_DENIAL_REQUIRED')
                row['accepted'] = True
                if operation == 'logout':
                    self.logout_ok = True
            finally:
                connection.close()

    def remove_own_copy(self):
        if self.file_identity is None:
            return not self.session_file.exists() and not self.session_file.is_symlink()
        info = self.session_file.lstat()
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != 1000 or info.st_nlink != 1
                or (info.st_dev, info.st_ino) != self.file_identity
                or private_read(self.session_file, MAX_RESPONSE_BYTES) != canonical({'sid': self.sid})):
            return False
        self.session_file.unlink()
        execution._sync_dir(self.directory)
        return True
