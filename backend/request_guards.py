"""Version checks and transaction-scoped replay protection for clinical writes."""
import hashlib
import json
import re

from fastapi import HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy import text


def consultation_etag(record):
    diagnosis = record.get('diagnosis', {})
    values = [record['id'], record.get('updatedAt'), record.get('symptoms') or '',
              record.get('consultationText') or '', record.get('additionalNotes'),
              diagnosis.get('diseaseSearchId'), diagnosis.get('selectedDiseaseId'),
              diagnosis.get('manualDiseaseText')]
    digest = hashlib.sha256(json.dumps(values, ensure_ascii=False).encode()).hexdigest()
    return f'"consultation-{digest}"'


def consultation_response(record):
    return JSONResponse({'record': record}, headers={'ETag': consultation_etag(record), 'Cache-Control': 'no-store'})


def validate_consultation_version(connection, case_id, account, expected, reader):
    if expected is not None:
        # The caller already holds the consultation/visit row lock.
        if expected != consultation_etag(reader(connection, case_id, account)):
            raise HTTPException(409, '다른 화면에서 상담 내용이 변경됐습니다. 최신 내용을 확인한 뒤 다시 저장해주세요.')


def request_fingerprint(payload):
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False,
                                     separators=(',', ':')).encode()).hexdigest()


def replay_request(connection, account_id, operation, key, payload):
    if key is None:
        return None
    if not re.fullmatch(r'[A-Za-z0-9._:-]{8,128}', key):
        raise HTTPException(400, '중복 요청 식별키 형식이 올바르지 않습니다.')
    scope = f'{account_id}:{operation}:{key}'
    lock_id = int.from_bytes(hashlib.sha256(scope.encode()).digest()[:8], 'big', signed=True)
    connection.execute(text('SELECT pg_advisory_xact_lock(:id)'), {'id': lock_id})
    row = connection.execute(text('''
        SELECT "REQUEST_HASH", "RESPONSE_JSON" FROM "API_REQUEST_DEDUP"
        WHERE "ACCOUNT_UNIQN"=:account AND "OPERATION"=:operation AND "REQUEST_KEY"=:key
    '''), {'account': account_id, 'operation': operation, 'key': key}).mappings().first()
    if row is not None:
        if row['REQUEST_HASH'] != request_fingerprint(payload):
            raise HTTPException(409, '같은 요청 식별키로 다른 내용을 저장할 수 없습니다.')
        return row['RESPONSE_JSON']
    return None


def remember_request(connection, account_id, operation, key, payload, response):
    if key is not None:
        connection.execute(text('''
            INSERT INTO "API_REQUEST_DEDUP" ("ACCOUNT_UNIQN", "OPERATION", "REQUEST_KEY",
                                            "REQUEST_HASH", "RESPONSE_JSON")
            VALUES (:account,:operation,:key,:hash,CAST(:response AS jsonb))
        '''), {'account': account_id, 'operation': operation, 'key': key,
               'hash': request_fingerprint(payload), 'response': json.dumps(response, ensure_ascii=False)})
