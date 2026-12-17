import copy
import importlib.util
import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT=Path(__file__).resolve().parents[2]
URL='/api/image-hotspot/layouts/warehouse-demo'


@pytest.fixture
def client(tmp_path,monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH',str(tmp_path/'hotspot.sqlite3'))
    spec=importlib.util.spec_from_file_location('hotspot_test_erp',ROOT/'demos/demo_erp/app.py')
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    with TestClient(module.app) as client:
        client.erp=module
        yield client


def snapshot(client):
    with client.erp.database() as db:
        return [dict(row) for row in db.execute('SELECT * FROM products ORDER BY id')]


def test_layout_seed_reuses_products_and_duplicate_association(client):
    products=snapshot(client)
    data=client.get(URL).json()
    assert data['image']['id']=='warehouse-demo' and data['revision']==1
    assert len(data['hotspots'])==3
    assert {row['recordId'] for row in data['hotspots']}<={row['id'] for row in products}
    assert data['hotspots'][0]['recordId']==data['hotspots'][2]['recordId']
    assert client.get('/api/image-hotspot/layouts/missing').status_code==404
    assert snapshot(client)==products


def test_save_reload_update_delete_and_product_integrity(client):
    products=snapshot(client)
    initial=client.get(URL).json()
    records=copy.deepcopy(initial['hotspots'])
    records.append({'id':0,'recordId':1,'type':'rect','x':.75,'y':.5,'width':.25,'height':.5,'label':'同名稱','color':'#123abc'})
    result=client.put(URL,json={'revision':1,'hotspots':records})
    assert result.status_code==200
    saved=result.json()
    assert saved['revision']==2 and saved['hotspots'][-1]['id']==0
    assert client.get(URL).json()==saved
    saved['hotspots'][-1].update(x=.2,y=.3,width=.4,height=.2,label='已修改')
    changed=client.put(URL,json={'revision':2,'hotspots':saved['hotspots']}).json()
    assert changed['revision']==3 and changed['hotspots'][-1]['x']==.2
    deleted=client.put(URL,json={'revision':3,'hotspots':initial['hotspots']}).json()
    assert deleted['revision']==4 and len(deleted['hotspots'])==3
    assert snapshot(client)==products


@pytest.mark.parametrize('change',[
    {'x':-0.1},{'y':1.01},{'x':'0.5'},{'x':True},{'type':'polygon'},
    {'type':'rect','width':0,'height':.1},{'type':'rect','width':.9,'height':.9},
    {'color':'url(https://invalid.invalid/)'},{'opacity':1.1},{'recordId':999999},
    {'recordId':True},{'id':''},{'id':True},{'unknown':1}])
def test_invalid_configuration_does_not_write(client,change):
    original=client.get(URL).json()
    records=copy.deepcopy(original['hotspots'])
    records[0].update(change)
    response=client.put(URL,json={'revision':original['revision'],'hotspots':records})
    assert response.status_code==422
    assert client.get(URL).json()==original


def test_revision_conflict_duplicate_ids_empty_layout_and_null_association(client):
    original=client.get(URL).json()
    records=copy.deepcopy(original['hotspots'])
    records[0]['recordId']=None
    response=client.put(URL,json={'revision':1,'hotspots':records})
    assert response.status_code==200
    assert client.put(URL,json={'revision':1,'hotspots':original['hotspots']}).status_code==409
    duplicate=records+[copy.deepcopy(records[0])]
    assert client.put(URL,json={'revision':2,'hotspots':duplicate}).status_code==422
    empty=client.put(URL,json={'revision':2,'hotspots':[]})
    assert empty.status_code==200 and empty.json()['hotspots']==[]
    # Rebuilding routes must not re-seed an intentionally empty saved layout.
    from demos.demo_erp.image_hotspot_service import create_router
    create_router(client.erp.database)
    assert client.get(URL).json()['hotspots']==[]


def test_existing_product_editor_endpoint_updates_information_only(client):
    layout=client.get(URL).json()
    product=client.get('/api/products/1').json()
    changed={key:product[key] for key in ['number','name','unit','reference_price']}
    changed['name']='熱點資訊更新測試'
    assert client.put('/api/products/1',json=changed).status_code==200
    assert client.get('/api/products/1').json()['name']=='熱點資訊更新測試'
    assert client.get(URL).json()==layout
    assert client.get('/demos/demo_erp/image-hotspot.html').status_code==200
    assert client.get('/demos/demo_erp/assets/warehouse-layout.svg').status_code==200
    assert client.get('/components/lookup-dialog/lookup-dialog.js').status_code==200
