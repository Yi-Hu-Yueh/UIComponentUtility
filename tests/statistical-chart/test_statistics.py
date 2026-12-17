import importlib.util
import sqlite3
import sys
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]


def load_app(path, monkeypatch, name):
    monkeypatch.setenv('ERP_DB_PATH', str(path))
    spec = importlib.util.spec_from_file_location(name, ROOT / 'demos/demo_erp/app.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def erp(tmp_path, monkeypatch):
    module = load_app(tmp_path / 'statistics.sqlite3', monkeypatch, 'statistics_test_erp')
    with TestClient(module.app) as client:
        yield client, module


def test_all_chart_aggregates_match_actual_sqlite(erp):
    client, module = erp
    result = client.get('/api/statistics/sales/summary').json()
    with module.database() as db:
        rows = [dict(row) for row in db.execute('SELECT * FROM sales')]
    assert result['totalAmount'] == format(sum((Decimal(row['amount']) for row in rows),Decimal(0)),'.2f')
    assert {row['id'] for row in result['sourceRows']} == {row['id'] for row in rows}
    for chart, field in [('customer','customer_id'),('product','product_id')]:
        for item in result['charts'][chart]:
            identifier = int(item['key'].split(':')[1])
            related = [row for row in rows if row[field] == identifier]
            assert Decimal(item['amount']) == sum(Decimal(row['amount']) for row in related)
            assert set(item['record_ids']) == {row['id'] for row in related}
    for item in result['charts']['stacked']:
        for series in result['productSeries']:
            related = [row for row in rows if row['id'] in item['record_ids'] and row['product_id'] == series['id']]
            assert Decimal(item[series['field']]) == sum((Decimal(row['amount']) for row in related),Decimal(0))
            assert set(item[series['recordIdsField']]) == {row['id'] for row in related}
    assert len([row for row in rows if row['sale_date']]) == 6
    assert any(item['label'] == '未註記日期' for item in result['charts']['month'])


def test_inclusive_date_filter_and_actual_crud_refresh(erp):
    client, _ = erp
    body = {'customer_id':1,'product_id':1,'unit':'件','unit_price':'0.10','quantity':'0.150','sale_date':'2001-01-31'}
    first = client.post('/api/sales',json=body).json()
    second = client.post('/api/sales',json={**body,'sale_date':'2001-02-01','unit_price':'0.20','quantity':'2'}).json()
    url = '/api/statistics/sales/summary?start_date=2001-01-31&end_date=2001-02-01'
    result = client.get(url).json()
    assert result['totalAmount'] == '0.42'
    assert {row['id'] for row in result['sourceRows']} == {first['id'],second['id']}
    assert client.get('/api/statistics/sales/summary?start_date=2001-01-31&end_date=2001-01-31').json()['totalAmount'] == '0.02'
    update = {**body,'unit_price':'0.30','quantity':'1'}
    del update['sale_date']
    assert client.put(f'/api/sales/{first["id"]}',json=update).json()['sale_date'] == '2001-01-31'
    assert client.get(url).json()['totalAmount'] == '0.70'
    assert client.delete(f'/api/sales/{first["id"]}').status_code == 204
    assert client.get(url).json()['totalAmount'] == '0.40'
    assert client.put(f'/api/sales/{second["id"]}',json={**body,'sale_date':None}).status_code == 200
    assert client.get(url).json()['sourceRows'] == []
    assert client.get('/api/statistics/sales/summary?start_date=2001-02-01&end_date=2001-01-31').status_code == 422
    assert client.get('/api/statistics/sales/summary?start_date=invalid').status_code == 422


def test_legacy_migration_preserves_undated_business_records(tmp_path, monkeypatch):
    path = tmp_path / 'legacy.sqlite3'
    with sqlite3.connect(path) as db:
        db.executescript('''CREATE TABLE customers(id INTEGER PRIMARY KEY,number TEXT,name TEXT,contact TEXT,telephone TEXT);
          CREATE TABLE products(id INTEGER PRIMARY KEY,number TEXT,name TEXT,unit TEXT,reference_price TEXT);
          CREATE TABLE sales(id INTEGER PRIMARY KEY,customer_id INTEGER,product_id INTEGER,unit TEXT,unit_price TEXT,quantity TEXT,amount TEXT);
          CREATE TABLE initialization(version INTEGER PRIMARY KEY);
          INSERT INTO initialization VALUES(1),(2),(3),(4);
          INSERT INTO customers VALUES(1,'C','既有客戶','',''); INSERT INTO products VALUES(1,'P','既有產品','件','0.12');
          INSERT INTO sales VALUES(7,1,1,'件','0.12','1.000','0.12');''')
    module = load_app(path,monkeypatch,'statistics_legacy_erp')
    with TestClient(module.app) as client:
        row = client.get('/api/sales/7').json()
        assert row['sale_date'] is None and row['amount'] == '0.12'
        result = client.get('/api/statistics/sales/summary').json()
        assert result['charts']['month'] == [{'key':'m:undated','label':'未註記日期','amount':'0.12','record_ids':[7]}]
        module.initialize()
        assert client.get('/api/sales/7').json() == row
        assert client.get('/api/statistics/sales/summary?start_date=2000-01-01').json()['sourceRows'] == []
