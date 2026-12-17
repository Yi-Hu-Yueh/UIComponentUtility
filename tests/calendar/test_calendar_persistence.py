import importlib.util
import sys
from pathlib import Path

from fastapi.testclient import TestClient


def test_calendar_reuses_task_crud_and_stable_ids(tmp_path, monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH', str(tmp_path / 'calendar.sqlite3'))
    spec = importlib.util.spec_from_file_location('calendar_test_erp', Path(__file__).resolve().parents[2] / 'demos/demo_erp/app.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    with TestClient(module.app) as client:
        baseline = client.get('/api/gantt_tasks?page_size=100').json()['rows']
        value = {'name': '同名事件', 'start_date': '2026-12-31', 'end_date': '2027-01-02', 'progress': 25, 'status': 'active', 'group_key': 'A'}
        first = client.post('/api/gantt_tasks', json=value).json()
        second = client.post('/api/gantt_tasks', json=value).json()
        assert first['id'] != second['id'] and first['name'] == second['name']
        saved = client.put(f'/api/gantt_tasks/{second["id"]}', json={**value, 'start_date': '2024-02-29', 'end_date': '2024-03-02', 'status': 'done'}).json()
        module.initialize()
        assert client.get(f'/api/gantt_tasks/{second["id"]}').json() == saved
        assert client.get(f'/api/gantt_tasks/{first["id"]}').json() == first
        assert client.put(f'/api/gantt_tasks/{second["id"]}', json={**value, 'start_date': '2026-02-30'}).status_code == 422
        assert client.get(f'/api/gantt_tasks/{second["id"]}').json() == saved
        for record in [first, second]:
            assert client.delete(f'/api/gantt_tasks/{record["id"]}').status_code == 204
            assert client.get(f'/api/gantt_tasks/{record["id"]}').status_code == 404
        assert client.get('/api/gantt_tasks?page_size=100').json()['rows'] == baseline
        for path in ['calendar.html', 'gantt.html', 'kanban.html']:
            assert client.get('/demos/demo_erp/' + path).status_code == 200
