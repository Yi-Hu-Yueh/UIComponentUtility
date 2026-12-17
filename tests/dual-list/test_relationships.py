import importlib.util
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def erp(tmp_path, monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH', str(tmp_path / 'relationships.sqlite3'))
    path = Path(__file__).resolve().parents[2] / 'demos/demo_erp/app.py'
    spec = importlib.util.spec_from_file_location('dual_list_erp_test', path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    with TestClient(module.app) as client:
        yield client, module


def test_relationship_save_deduplication_isolation_and_persistence(erp):
    client, module = erp
    path = '/api/relationships/customers/1/products'
    assert len(client.get(path).json()['records']) == 24
    assert client.put(path, json={'product_ids': [1, 2, 2]}).json() == {'associatedIds': [1, 2]}
    assert client.put('/api/relationships/customers/2/products', json={'product_ids': [2, 3]}).status_code == 200
    assert client.get(path).json()['associatedIds'] == [1, 2]
    module.initialize()
    assert client.get(path).json()['associatedIds'] == [1, 2]
    assert client.put(path, json={'product_ids': [3]}).json()['associatedIds'] == [3]
    assert client.get('/api/relationships/customers/2/products').json()['associatedIds'] == [2, 3]
    assert client.put(path, json={'product_ids': []}).json()['associatedIds'] == []


def test_invalid_relationship_writes_are_atomic(erp):
    client, module = erp
    path = '/api/relationships/customers/1/products'
    client.put(path, json={'product_ids': [1]})
    assert client.put(path, json={'product_ids': [2, 999999]}).status_code == 409
    for invalid in [[0], [-1], [True], ['1'], [1.5], None]:
        assert client.put(path, json={'product_ids': invalid}).status_code == 422
    assert client.get(path).json()['associatedIds'] == [1]
    assert client.put('/api/relationships/customers/999999/products', json={'product_ids': [1]}).status_code == 404
    assert client.get('/api/relationships/customers/999999/products').status_code == 404
    with module.database() as db:
        assert db.execute('SELECT COUNT(*) FROM customer_products WHERE customer_id=1').fetchone()[0] == 1


def test_link_lifecycle_preserves_existing_crud(erp):
    client, _ = erp
    customer = client.post('/api/customers', json={'number':'REL-C','name':'測試客戶'}).json()
    product = client.post('/api/products', json={'number':'REL-P','name':'測試產品','unit':'件','reference_price':'1.00'}).json()
    path = f'/api/relationships/customers/{customer["id"]}/products'
    assert client.put(path, json={'product_ids':[product['id']]}).status_code == 200
    assert client.delete(f'/api/products/{product["id"]}').status_code == 204
    assert client.get(path).json()['associatedIds'] == []
    assert client.delete(f'/api/customers/{customer["id"]}').status_code == 204
    assert client.get('/demos/demo_erp/dual-list.html').status_code == 200
    assert client.get('/demos/demo_erp/master-detail.html').status_code == 200
