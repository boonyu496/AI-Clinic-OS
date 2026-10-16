"""GET-only ERP reader, restricted to this observation over container loopback."""
import http.client
import re
import time
from urllib.parse import quote, urlencode
from native_permission_metadata import IDENTITY, METADATA, CONFIGURATION, MAX_RESPONSE_BYTES
from native_configuration import APPS, COUNT, USER_PERMISSION_FIELDS
from permission_projection import CONTRACT_DOCTYPES
from r6.job_contract import canonical, strict_json

MAX_REQUESTS = 64
MAX_TOTAL_BYTES = 32 * 1024 * 1024
MAX_SECONDS = 120


class PermissionNativeReader:
    def __init__(self, inputs, sid, correlation_id, deadline_epoch):
        if (not isinstance(sid, str) or not re.fullmatch(r'[A-Za-z0-9_-]{16,128}', sid)
                or not re.fullmatch(r'aci0411_permission_[a-f0-9]{24}', correlation_id)
                or type(deadline_epoch) not in (int, float)
                or not time.time() < deadline_epoch <= time.time() + MAX_SECONDS):
            raise ValueError('PERMISSION_READER_BINDING_INVALID')
        self.user = inputs['subject_user']
        self.item_names = [x['item_code'] for x in inputs['items']]
        self.docs = {('/api/resource/' + quote(dt, safe='') + '/' + quote(name, safe='')): (dt, name)
                     for dt, names in [('User', [self.user]), ('Item', self.item_names)] for name in names}
        self._sid, self.correlation_id = sid, correlation_id
        self.deadline, self.started = deadline_epoch, time.monotonic()
        self.requests, self.total_bytes = [], 0

    def remaining(self):
        remaining = min(self.deadline - time.time(), MAX_SECONDS - (time.monotonic() - self.started))
        if remaining <= 0:
            raise ValueError('PERMISSION_OBSERVATION_DEADLINE')
        return remaining

    def _allowed(self, path, params):
        if path in (IDENTITY, APPS):
            return params is None
        if path in (METADATA, CONFIGURATION):
            return isinstance(params, dict) and set(params) == {'doctype'} and params['doctype'] in CONTRACT_DOCTYPES
        if path in self.docs:
            return params is None
        filters = [['user', '=', self.user]]
        if path == COUNT:
            return params == {'doctype': 'User Permission', 'filters': filters}
        if path == '/api/resource/User%20Permission':
            return params == {'filters': filters, 'fields': USER_PERMISSION_FIELDS,
                              'order_by': 'name asc', 'limit_start': 0, 'limit_page_length': 100}
        return False

    def read(self, path, params=None, operation='PERMISSION_EVIDENCE_GET'):
        if not self._allowed(path, params):
            raise ValueError('PERMISSION_REQUEST_NOT_ALLOWLISTED')
        if len(self.requests) >= MAX_REQUESTS:
            raise ValueError('PERMISSION_REQUEST_BUDGET')
        remaining = self.remaining()
        encoded = {k: canonical(v).decode() if isinstance(v, (dict, list)) else v for k, v in (params or {}).items()}
        target = path + ('?' + urlencode(encoded) if params else '')
        record = {'operation': operation, 'method': 'GET', 'status': 0}
        self.requests.append(record)
        connection = http.client.HTTPConnection('127.0.0.1', 8000, timeout=min(8, remaining))
        try:
            connection.request('GET', target, headers={'Host': 'erp.internal', 'Cookie': 'sid=' + self._sid,
                                                       'Accept': 'application/json', 'X-Correlation-Id': self.correlation_id})
            response = connection.getresponse()
            record['status'] = response.status
            # HTTPConnection never follows redirects. Do not read an error body.
            if response.status != 200:
                raise ValueError('PERMISSION_NATIVE_HTTP_REFUSED')
            if 'application/json' not in (response.getheader('Content-Type') or '').lower():
                raise ValueError('PERMISSION_NATIVE_JSON_REQUIRED')
            raw = response.read(MAX_RESPONSE_BYTES + 1)
            self.total_bytes += len(raw)
            if len(raw) > MAX_RESPONSE_BYTES or self.total_bytes > MAX_TOTAL_BYTES:
                raise ValueError('PERMISSION_RESPONSE_BYTE_BUDGET')
            self.remaining()
            body = strict_json(raw)
            if not isinstance(body, dict):
                raise ValueError('PERMISSION_NATIVE_OBJECT_REQUIRED')
            return {'status': 200, 'body': body}
        except Exception:
            # Never expose native bodies, cookies, URL parameters or exception text.
            raise ValueError('PERMISSION_NATIVE_READ_FAILED') from None
        finally:
            connection.close()

    def doc(self, doctype, name, operation):
        path = '/api/resource/' + quote(doctype, safe='') + '/' + quote(name, safe='')
        if self.docs.get(path) != (doctype, name):
            raise ValueError('PERMISSION_DOCUMENT_NOT_ALLOWLISTED')
        result = self.read(path, operation=operation)
        doc = result['body'].get('data')
        if not isinstance(doc, dict) or doc.get('doctype') != doctype or doc.get('name') != name:
            raise ValueError('PERMISSION_NATIVE_DOCUMENT_IDENTITY')
        return {'status': 200, 'doc': doc}

    def rows(self, doctype, filters, fields, operation):
        if doctype != 'User Permission' or filters != [['user', '=', self.user]] or fields != USER_PERMISSION_FIELDS:
            raise ValueError('PERMISSION_ROW_QUERY_NOT_ALLOWLISTED')
        count = self.read(COUNT, {'doctype': doctype, 'filters': filters}, operation + '_COUNT')['body'].get('message')
        # The accepted original configuration is empty. A newly nonempty set
        # requires native expansion review; do not read arbitrary linked rules.
        if type(count) is not int or count != 0:
            raise ValueError('PERMISSION_NONEMPTY_OR_INVALID_USER_PERMISSION')
        rows = self.read('/api/resource/User%20Permission',
                         {'filters': filters, 'fields': fields, 'order_by': 'name asc',
                          'limit_start': 0, 'limit_page_length': 100}, operation + '_LIST')['body'].get('data')
        if rows != []:
            raise ValueError('PERMISSION_COUNT_LIST_DRIFT')
        return {'doctype': doctype, 'filters': filters, 'count_status': 200, 'count': 0, 'rows': [],
                'page_statuses': [200], 'global_absence_proven': False}
