"""Targeted API checks use temporary SQLite files, leaving owner demo data alone."""
import importlib.util
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def erp(tmp_path, monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH', str(tmp_path / 'erp.sqlite3'))
    spec = importlib.util.spec_from_file_location('isolated_erp', ROOT / 'demos/demo_erp/app.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    with TestClient(module.app) as client:
        yield client, module


def test_customer_product_crud_and_persistence(erp):
    client, module = erp
    customer = {'number': 'TEST-C', 'name': 'Targeted customer', 'contact': 'Test contact', 'telephone': '000-TEST'}
    product = {'number': 'TEST-P', 'name': 'Targeted product', 'unit': 'pack', 'reference_price': '0.10'}
    for entity, value in [('customers', customer), ('products', product)]:
        response = client.post(f'/api/{entity}', json=value)
        assert response.status_code == 201
        saved = response.json()
        assert client.post(f'/api/{entity}', json=value).status_code == 409
        value['name'] = 'Updated name'
        assert client.put(f'/api/{entity}/{saved["id"]}', json=value).json()['name'] == 'Updated name'
        module.initialize()  # restart-style initialization must not reset or reseed business data
        assert client.get(f'/api/{entity}/{saved["id"]}').json()['name'] == 'Updated name'
        with module.database() as db:
            assert db.execute(f'SELECT name FROM {entity} WHERE id=?', (saved['id'],)).fetchone()[0] == 'Updated name'
        assert client.delete(f'/api/{entity}/{saved["id"]}').status_code == 204
        assert client.get(f'/api/{entity}/{saved["id"]}').status_code == 404
        assert client.put(f'/api/{entity}/{saved["id"]}', json=value).status_code == 404


def test_lookup_search_sort_page_and_allowlists(erp):
    client, _ = erp
    first = client.get('/api/customers?page_size=5&sort=number&direction=asc').json()
    second = client.get('/api/customers?page_size=5&page=2&sort=number&direction=asc').json()
    assert first['total'] == 24
    assert {r['id'] for r in first['rows']}.isdisjoint(r['id'] for r in second['rows'])
    selected = client.get('/api/customers?search=C012&search_fields=number').json()
    assert len(selected['rows']) == 1 and selected['rows'][0]['name'] == 'Demo Customer 12'
    assert client.get('/api/customers?search=C012&search_fields=name').json()['total'] == 0
    assert client.get('/api/products?search=%25').json()['total'] == 0  # literal wildcard, not SQL pattern
    prices = client.get('/api/products?sort=reference_price&direction=desc').json()['rows']
    assert prices[0]['number'] == 'P024'
    for query in ['sort=unknown', 'search_fields=name,secret', 'direction=invalid', 'page=0', 'page_size=101']:
        assert client.get('/api/customers?' + query).status_code == 422
    assert client.get('/api/unknown').status_code == 404


def test_sales_decimal_crud_integrity_and_readonly_lookup(erp):
    client, module = erp
    value = {'customer_id': 1, 'product_id': 1, 'unit': 'box', 'unit_price': '0.10', 'quantity': '0.150', 'amount': '999'}
    response = client.post('/api/sales', json=value)
    assert response.status_code == 201
    sale = response.json()
    assert sale['amount'] == '0.02'  # Decimal 0.015 rounds HALF_UP; client amount is ignored.
    assert sale['customer_name'] == 'Demo Customer 01'
    assert client.delete('/api/customers/1').status_code == 409
    assert client.delete('/api/products/1').status_code == 409
    value.update(unit_price='12.35', quantity='3')
    assert client.put(f'/api/sales/{sale["id"]}', json=value).json()['amount'] == '37.05'
    module.initialize()
    assert client.get(f'/api/sales/{sale["id"]}').json()['quantity'] == '3.000'
    before = client.get('/api/sales').json()
    client.get('/api/customers?search=Contact&sort=name')
    client.get('/api/products?search=box&sort=unit')
    assert client.get('/api/sales').json() == before
    value['customer_id'] = 99999
    assert client.post('/api/sales', json=value).status_code == 409
    assert client.delete(f'/api/sales/{sale["id"]}').status_code == 204
    assert client.get(f'/api/sales/{sale["id"]}').status_code == 404


@pytest.mark.parametrize('field,value', [('unit_price', 'NaN'), ('unit_price', '-1'), ('unit_price', '1.001'), ('quantity', '0'), ('quantity', 'Infinity'), ('quantity', '0.0001')])
def test_invalid_decimals_rejected(erp, field, value):
    client, _ = erp
    body = {'customer_id': 1, 'product_id': 1, 'unit': 'box', 'unit_price': '1', 'quantity': '1'}
    body[field] = value
    assert client.post('/api/sales', json=body).status_code == 422


def test_private_files_not_served(erp):
    client, _ = erp
    for path in ['/demos/demo_erp/app.py', '/demos/demo_erp/erp.sqlite3']:
        assert client.get(path).status_code == 404
    assert client.get('/catalog.html').status_code == 200
    assert client.get('/demos/demo_erp/').status_code == 200


def test_three_level_crud_parent_isolation_and_integrity(erp):
    client, module = erp
    parents = [client.post('/api/customers', json={'number':f'TREE-{i}','name':f'階層客戶{i}'}).json() for i in range(2)]
    sales = [client.post('/api/sales', json={'customer_id':parent['id'],'product_id':1,'unit':'box','unit_price':'0.10','quantity':'0.15'}).json() for parent in parents]
    notes = [client.post('/api/sales_notes', json={'sale_id':sale['id'],'note':f'子記錄{i}'}).json() for i,sale in enumerate(sales)]
    for index, parent in enumerate(parents):
        assert [row['id'] for row in client.get(f'/api/sales?parent_id={parent["id"]}').json()['rows']] == [sales[index]['id']]
        assert client.get(f'/api/sales?parent_id={parent["id"]}&search=NO-MATCH').json()['total'] == 0
        assert client.get(f'/api/sales_notes?parent_id={sales[index]["id"]}').json()['rows'] == [notes[index]]
        assert sales[index]['amount'] == '0.02'
    assert client.delete(f'/api/sales/{sales[0]["id"]}').status_code == 409
    assert client.post('/api/sales_notes',json={'sale_id':999999,'note':'失效父記錄'}).status_code == 409
    assert client.post('/api/sales_notes',json={'sale_id':sales[0]['id'],'note':'   '}).status_code == 422
    moved = client.put(f'/api/sales_notes/{notes[0]["id"]}',json={'sale_id':sales[1]['id'],'note':'已修改及重新關聯'}).json()
    assert moved['note'] == '已修改及重新關聯'
    assert client.get(f'/api/sales_notes?parent_id={sales[0]["id"]}').json()['total'] == 0
    module.initialize()
    assert client.get(f'/api/sales_notes/{notes[0]["id"]}').json() == moved
    for note in notes:
        assert client.delete(f'/api/sales_notes/{note["id"]}').status_code == 204
    for sale in sales:
        assert client.delete(f'/api/sales/{sale["id"]}').status_code == 204
    for parent in parents:
        assert client.delete(f'/api/customers/{parent["id"]}').status_code == 204
