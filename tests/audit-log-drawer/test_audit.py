import importlib.util
import json
import sqlite3
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from demos.demo_erp import audit,audit_service

ROOT=Path(__file__).resolve().parents[2]


@pytest.fixture
def client(tmp_path,monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH',str(tmp_path/'audit.sqlite3'))
    spec=importlib.util.spec_from_file_location('audit_test_erp',ROOT/'demos/demo_erp/app.py')
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    with TestClient(module.app) as client:
        client.erp=module
        yield client


def events(client,entity,id,**query):
    response=client.get('/api/audit/events',params={'entity':entity,'record_id':id,**query})
    assert response.status_code==200,response.text
    return response.json()


def customer(client,number='AUDIT-TEST'):
    data={'number':number,'name':'稽核測試客戶','contact':'原聯絡人','telephone':''}
    response=client.post('/api/customers',json=data);assert response.status_code==201
    return response.json()


def persisted(client,entity,id):
    with client.erp.database() as db:
        row=db.execute('SELECT * FROM '+entity+' WHERE id=?',(id,)).fetchone()
        return dict(row) if row else None


def test_customer_real_crud_no_change_and_deleted_history(client):
    assert events(client,'customers',1)['total']==0 # no invented past events
    row=customer(client);id=row['id'];created=events(client,'customers',id)['rows'][0]
    assert created['operation']=='CREATE' and created['previousValues']=={}
    assert created['newValues']==persisted(client,'customers',id)==row
    assert created['authenticated'] is False and created['actorId'] is None
    assert created['actorName']=='未驗證身分（示範無登入）'
    values={name:row[name] for name in ['number','name','contact','telephone']};values.update(name='已修改客戶',contact='新聯絡人')
    response=client.put('/api/customers/'+str(id),json={**values,'before':{'name':'假的之前'},'actor':'假的使用者'})
    assert response.status_code==200
    update=events(client,'customers',id)['rows'][0]
    assert update['operation']=='UPDATE' and update['previousValues']==row and update['newValues']==persisted(client,'customers',id)
    assert {item['field'] for item in update['changes']}=={'name','contact'}
    assert update['changes'][0]['before']=={'present':True,'value':row['name']}
    assert update['actorId'] is None
    assert client.put('/api/customers/'+str(id),json=values).status_code==200
    assert events(client,'customers',id)['total']==2
    before=persisted(client,'customers',id)
    assert client.delete('/api/customers/'+str(id)).status_code==204
    history=events(client,'customers',id)
    assert [item['operation'] for item in history['rows']]==['DELETE','UPDATE','CREATE']
    assert history['rows'][0]['previousValues']==before and history['rows'][0]['newValues']=={}
    assert persisted(client,'customers',id) is None
    assert client.get('/api/audit/records',params={'entity':'customers','search':str(id)}).json()['rows'][0]['deleted']


def test_sales_calculation_null_and_relation_ids_are_actual_persisted_values(client):
    person=customer(client)
    payload={'customer_id':person['id'],'product_id':1,'unit':'box','unit_price':'0.10','quantity':'0.150','sale_date':None}
    response=client.post('/api/sales',json=payload);assert response.status_code==201
    id=response.json()['id'];before=persisted(client,'sales',id)
    assert before['amount']=='0.02'
    payload.update(unit_price='2.35',quantity='3.125',sale_date='2026-12-17')
    assert client.put('/api/sales/'+str(id),json=payload).status_code==200
    after=persisted(client,'sales',id);event=events(client,'sales',id)['rows'][0]
    assert after['amount']=='7.34' and event['previousValues']==before and event['newValues']==after
    assert {item['field'] for item in event['changes']}=={'unit_price','quantity','amount','sale_date'}
    amount=next(item for item in event['changes'] if item['field']=='amount')
    assert amount['before']['value']=='0.02' and amount['after']['value']=='7.34'
    create=events(client,'sales',id)['rows'][1]
    relation=next(item for item in create['changes'] if item['field']=='customer_id')
    assert relation['after']['value']==person['id'] and 'AUDIT-TEST' in relation['afterLabel']
    assert client.put('/api/sales/'+str(id),json=payload).status_code==200
    assert events(client,'sales',id)['total']==2


@pytest.mark.parametrize('operation',['CREATE','UPDATE','DELETE'])
def test_audit_insert_failure_rolls_back_entire_business_transaction(client,operation):
    row=customer(client);id=row['id']
    with client.erp.database() as db:
        before=[dict(item) for item in db.execute('SELECT * FROM customers ORDER BY id')]
        logs=[dict(item) for item in db.execute('SELECT * FROM audit_events ORDER BY id')]
        db.execute("CREATE TRIGGER audit_test_failure AFTER INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'test audit failure'); END")
    if operation=='CREATE':response=client.post('/api/customers',json={'number':'MUST-ROLLBACK','name':'不可儲存'})
    elif operation=='UPDATE':response=client.put('/api/customers/'+str(id),json={'number':row['number'],'name':'不可儲存','contact':'','telephone':''})
    else:response=client.delete('/api/customers/'+str(id))
    assert response.status_code==500 and '整筆異動已回復' in response.json()['detail']
    with client.erp.database() as db:
        assert [dict(item) for item in db.execute('SELECT * FROM customers ORDER BY id')]==before
        assert [dict(item) for item in db.execute('SELECT * FROM audit_events ORDER BY id')]==logs


def test_validation_constraint_failures_and_audit_crud_protection(client):
    first=customer(client);count=events(client,'customers',first['id'])['total']
    assert client.post('/api/customers',json={'number':first['number'],'name':'重複'}).status_code==409
    assert client.put('/api/customers/'+str(first['id']),json={'number':'','name':''}).status_code==422
    assert events(client,'customers',first['id'])['total']==count
    for method,url in [('get','/api/audit_events'),('get','/api/audit_events/1'),('post','/api/audit_events'),('put','/api/audit_events/1'),('delete','/api/audit_events/1')]:
        assert getattr(client,method)(url).status_code in [404,405]
    assert events(client,'customers',first['id'])['total']==count
    assert client.get('/api/audit/events',params={'entity':'products','record_id':1}).status_code==404
    assert client.get('/api/audit/events',params={'entity':'customers','record_id':first['id'],'field':'password'}).status_code==422


def test_search_filters_pagination_record_isolation_and_authorization_hook(client):
    first=customer(client,'AUDIT-A');second=customer(client,'AUDIT-B');id=first['id']
    for index in range(4):
        assert client.put('/api/customers/'+str(id),json={'number':'AUDIT-A','name':'修改'+str(index),'contact':'原聯絡人','telephone':''}).status_code==200
    page=events(client,'customers',id,page_size=2);assert page['total']==5 and len(page['rows'])==2
    next_page=events(client,'customers',id,page_size=2,page=2)
    assert {row['id'] for row in page['rows']}.isdisjoint(row['id'] for row in next_page['rows'])
    assert events(client,'customers',second['id'])['total']==1
    assert events(client,'customers',id,operation='UPDATE',field='name',actor='unauthenticated')['total']==4
    assert events(client,'customers',id,search='修改3')['total']==1
    day=page['rows'][0]['timestamp'][:10]
    assert events(client,'customers',id,start_date=day,end_date=day)['total']==5
    assert events(client,'customers',id,end_date='2000-01-01')['total']==0
    secured=FastAPI();secured.include_router(audit_service.create_router(client.erp.database,authorize=lambda entity,rid:rid!=id))
    with TestClient(secured) as allowed:
        assert allowed.get('/api/audit/events',params={'entity':'customers','record_id':id}).status_code==403
        listing=allowed.get('/api/audit/records',params={'entity':'customers'}).json()
        assert all(row['recordId']!=id for row in listing['rows'])


def test_generic_types_missing_sensitive_redaction_and_relation_label_equality():
    db=sqlite3.connect(':memory:');db.row_factory=sqlite3.Row;audit.initialize(db);db.execute('BEGIN')
    before={'null':None,'empty':'','zero':0,'false':False,'removed':None,'typed':False,'relation':1,'secret':'old-secret','password':'old-password','payload':{'token':'old-token','safe':'yes'}}
    after={'null':None,'empty':'','zero':0,'false':False,'added':None,'typed':0,'relation':2,'secret':'new-secret','password':'new-password','payload':{'token':'new-token','safe':'yes'}}
    id=audit.record_event(db,entity='fixture',record_id=0,before=before,after=after,fields={'relation':{'type':'relation'}},record_name='明確測試樣本',actor={'authenticated':True,'id':'test-context','name':'測試上下文'},source='unit-test',exclude_fields={'password'},relation_label=lambda *args:'同一顯示名稱')
    row=db.execute('SELECT * FROM audit_events WHERE id=?',(id,)).fetchone();event=audit.event(row)
    assert {item['field'] for item in event['changes']}=={'removed','added','typed','relation','secret','payload'}
    typed=next(item for item in event['changes'] if item['field']=='typed');assert typed['before']['value'] is False and type(typed['after']['value']) is int
    assert next(item for item in event['changes'] if item['field']=='added')['before']=={'present':False}
    relation=next(item for item in event['changes'] if item['field']=='relation');assert relation['beforeLabel']==relation['afterLabel'] and relation['before']['value']!=relation['after']['value']
    raw=' '.join(str(row[name]) for name in ['changes','before_values','after_values'])
    assert all(secret not in raw for secret in ['old-secret','new-secret','old-password','new-password','old-token','new-token'])
    assert 'password' not in event['previousValues'] and event['previousValues']['payload']['token']==audit.REDACTED
    assert audit.record_event(db,entity='fixture',record_id=0,before=after,after=dict(after),fields={},record_name='樣本',actor={'authenticated':False},source='test') is None
    db.rollback();assert db.execute('SELECT COUNT(*) FROM audit_events').fetchone()[0]==0
