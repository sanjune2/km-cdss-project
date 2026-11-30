import os
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from uuid import uuid4

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))


@unittest.skipUnless(os.getenv('HANUI_RUN_POSTGRES_TESTS')=='1','requires migrated test PostgreSQL')
class SchemaIntegrityTests(unittest.TestCase):
    def setUp(self):
        from database import engine
        from sqlalchemy import text
        from sqlalchemy.exc import IntegrityError
        self.engine,self.text,self.integrity_error=engine,text,IntegrityError
        self.connection=engine.connect()
        self.transaction=self.connection.begin()
        self.addCleanup(self.connection.close)
        self.addCleanup(lambda: self.transaction.rollback() if self.transaction.is_active else None)
        self.clinic=self.sql('''INSERT INTO "CLINIC" ("CLINIC_NM","ADDRESS","PHONE","STATUS_CD","CREATED_AT")
            VALUES ('synthetic','synthetic','000','ACTIVE',CURRENT_TIMESTAMP) RETURNING "CLINIC_UNIQN"''').scalar_one()
        self.author=self.account('schema-test@example.invalid')

    def sql(self,query,**values):
        return self.connection.execute(self.text(query),values)

    def account(self,email):
        return self.sql('''INSERT INTO "ACCOUNT" ("CLINIC_UNIQN","EMAIL","PASSWORD_HASH","NAME","ROLE_CD","STATUS_CD")
            VALUES (:clinic,:email,'synthetic','synthetic','DESK','ACTIVE') RETURNING "ACCOUNT_UNIQN"''',
            clinic=self.clinic,email=email).scalar_one()

    def test_normalized_email_is_unique(self):
        with self.assertRaises(self.integrity_error),self.connection.begin_nested():
            self.account(' SCHEMA-TEST@example.invalid ')

    def test_invitation_token_is_unique(self):
        query='''INSERT INTO "INVITATION" ("CLINIC_UNIQN","EMAIL","ROLE_CD","TOKEN_HASH","INVITED_BY","EXPIRES_AT")
                 VALUES (:clinic,'invite@example.invalid','DESK','synthetic-token',:author,CURRENT_TIMESTAMP+interval '1 day')'''
        self.sql(query,clinic=self.clinic,author=self.author)
        with self.assertRaises(self.integrity_error),self.connection.begin_nested():
            self.sql(query,clinic=self.clinic,author=self.author)

    def test_session_token_is_unique(self):
        query='''INSERT INTO "LOGIN_SESSION" ("ACCOUNT_UNIQN","TOKEN_HASH","EXPIRES_AT")
                 VALUES (:author,'synthetic-token',CURRENT_TIMESTAMP+interval '1 day')'''
        self.sql(query,author=self.author)
        with self.assertRaises(self.integrity_error),self.connection.begin_nested():
            self.sql(query,author=self.author)

    @unittest.skipUnless(os.getenv('HANUI_RUN_CONCURRENCY_TESTS')=='1','isolated audit DB only')
    def test_duplicate_requests_on_two_connections_share_one_committed_result(self):
        from request_guards import replay_request,remember_request
        if self.engine.url.host not in ('127.0.0.1','localhost') or not self.engine.url.database.endswith('_audit'):
            self.fail('Concurrency fixture requires a dedicated loopback *_audit database')
        # Committed fixtures are scoped to their generated IDs and always removed.
        self.transaction.commit()
        barrier=Barrier(2)
        executions=[]
        key=str(uuid4())
        def worker():
            barrier.wait(timeout=5)
            with self.engine.begin() as connection:
                connection.execute(self.text("SET LOCAL statement_timeout='5s'"))
                result=replay_request(connection,self.author,'concurrency-test',key,{'value':1})
                if result is None:
                    result={'result':str(uuid4())}
                    executions.append(result)
                    remember_request(connection,self.author,'concurrency-test',key,{'value':1},result)
                return result
        try:
            with ThreadPoolExecutor(max_workers=2) as pool:
                results=list(pool.map(lambda _:worker(),range(2)))
            self.assertEqual(results[0],results[1])
            self.assertEqual(len(executions),1)
        finally:
            with self.engine.begin() as connection:
                connection.execute(self.text('DELETE FROM "API_REQUEST_DEDUP" WHERE "ACCOUNT_UNIQN"=:id'),{'id':self.author})
                connection.execute(self.text('DELETE FROM "ACCOUNT" WHERE "ACCOUNT_UNIQN"=:id'),{'id':self.author})
                connection.execute(self.text('DELETE FROM "CLINIC" WHERE "CLINIC_UNIQN"=:id'),{'id':self.clinic})
            self.transaction=self.connection.begin()
