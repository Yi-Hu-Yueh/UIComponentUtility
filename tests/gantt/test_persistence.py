import importlib.util
import sys
from pathlib import Path

from fastapi.testclient import TestClient


def test_tasks_crud_date_ranges_progress_and_persistence(tmp_path, monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH', str(tmp_path / 'gantt.sqlite3'))
    spec = importlib.util.spec_from_file_location('gantt_test_erp', Path(__file__).resolve().parents[2] / 'demos/demo_erp/app.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    with TestClient(module.app) as client:
        assert client.get('/api/gantt_tasks?page_size=100').json()['total'] == 39
        value = {'name':'驗收任務','start_date':'2026-12-31','end_date':'2027-01-01','progress':25,'status':'active','group_key':'A'}
        response = client.post('/api/gantt_tasks',json=value)
        assert response.status_code == 201
        task = response.json()
        assert task['end_date'] == '2027-01-01'
        value.update(start_date='2024-02-29',end_date='2024-02-29',progress=100,group_key='B')
        saved = client.put(f'/api/gantt_tasks/{task["id"]}',json=value).json()
        assert saved['start_date'] == saved['end_date'] == '2024-02-29'
        module.initialize()
        assert client.get(f'/api/gantt_tasks/{task["id"]}').json() == saved
        assert client.get('/api/gantt_tasks?page_size=100').json()['total'] == 40
        for changed in [{'end_date':'2024-02-28'},{'start_date':'2025-02-29'},{'progress':101},{'progress':-1},{'progress':'NaN'},{'name':'  '}]:
            assert client.put(f'/api/gantt_tasks/{task["id"]}',json={**value,**changed}).status_code == 422
        assert client.get(f'/api/gantt_tasks/{task["id"]}').json() == saved
        assert client.delete(f'/api/gantt_tasks/{task["id"]}').status_code == 204
        assert client.get(f'/api/gantt_tasks/{task["id"]}').status_code == 404
        assert client.get('/demos/demo_erp/gantt.html').status_code == 200
        assert client.get('/demos/demo_erp/?entity=gantt_tasks&embedded=1').status_code == 200
