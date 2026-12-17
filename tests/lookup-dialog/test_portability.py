import importlib.util
import shutil
import sys
from hashlib import sha256
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]


def test_copied_component_is_byte_identical():
    original = ROOT / 'components/lookup-dialog'
    copied = ROOT / 'verification/portable_app/public/components/lookup-dialog'
    assert sorted(p.name for p in original.iterdir()) == sorted(p.name for p in copied.iterdir())
    for source in original.iterdir():
        assert sha256(source.read_bytes()).digest() == sha256((copied / source.name).read_bytes()).digest()


def test_standalone_copy_crud_and_database_persistence(tmp_path, monkeypatch):
    # The whole verification app works outside the repository and has no demo ERP imports.
    standalone = tmp_path / 'standalone'
    shutil.copytree(ROOT / 'verification/portable_app', standalone,
                    ignore=shutil.ignore_patterns('*.sqlite3', '__pycache__', '*.log'))
    monkeypatch.setenv('PORTABLE_DB_PATH', str(standalone / 'own.sqlite3'))
    spec = importlib.util.spec_from_file_location('standalone_equipment', standalone / 'app.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    with TestClient(module.app) as client:
        result = client.get('/api/locations?search=R07&search_fields=code').json()
        location = result['rows'][0]
        assert location['zone'] == 'East' and location['capacity'] == 17
        assert client.get('/api/locations?sort=secret').status_code == 422
        assert len(client.get('/api/locations?page=2&page_size=5').json()['rows']) == 5
        value = {'tag': 'TEST-E', 'label': 'Inspection instrument', 'location_id': location['id']}
        response = client.post('/api/equipment', json=value)
        assert response.status_code == 201
        equipment = response.json()
        assert equipment['location_label'] == location['label']
        assert client.post('/api/equipment', json=value).status_code == 409
        value['label'] = 'Updated instrument'
        assert client.put(f'/api/equipment/{equipment["id"]}', json=value).status_code == 200
        module.initialize()
        assert client.get('/api/equipment').json()[0]['label'] == 'Updated instrument'
        with module.database() as db:
            assert db.execute('SELECT location_id FROM equipment').fetchone()[0] == location['id']
        assert client.get('/components/lookup-dialog/lookup-dialog.js').content == (standalone / 'public/components/lookup-dialog/lookup-dialog.js').read_bytes()
        assert client.get('/app.py').status_code == 404
        assert client.get('/own.sqlite3').status_code == 404
        assert client.delete(f'/api/equipment/{equipment["id"]}').status_code == 204
        assert client.get('/api/equipment').json() == []
