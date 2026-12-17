import importlib.util
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH', str(tmp_path / 'kanban.sqlite3'))
    spec = importlib.util.spec_from_file_location('kanban_test_erp', Path(__file__).resolve().parents[2] / 'demos/demo_erp/app.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    with TestClient(module.app) as connection:
        yield connection


def test_forward_reverse_preserve_other_fields_and_existing_editor(client):
    original = client.get('/api/gantt_tasks/1').json()
    url = '/api/gantt_tasks/1/category'
    moved = client.patch(url, json={'field': 'status', 'previous': original['status'], 'value': 'done'})
    assert moved.status_code == 200
    assert moved.json() == {**original, 'status': 'done'}
    assert client.get('/api/gantt_tasks/1').json() == moved.json()
    restored = client.patch(url, json={'field': 'status', 'previous': 'done', 'value': original['status']})
    assert restored.json() == original
    assert client.get('/demos/demo_erp/kanban.html').status_code == 200
    assert client.get('/demos/demo_erp/?entity=gantt_tasks&embedded=1&record_id=1').status_code == 200


def test_grouping_is_not_limited_to_workflow_status(client):
    original = client.get('/api/gantt_tasks/2').json()
    for field, value in [('group_key', '任意群組'), ('status', '自訂分類')]:
        result = client.patch('/api/gantt_tasks/2/category', json={'field': field, 'previous': original[field], 'value': value})
        assert result.status_code == 200
        original[field] = value
        assert result.json() == original


def test_stale_missing_invalid_and_unrelated_field_requests_do_not_write(client):
    original = client.get('/api/gantt_tasks/1').json()
    for body, code in [({'field': 'status', 'previous': 'stale', 'value': 'done'}, 409),
                       ({'field': 'name', 'previous': original['name'], 'value': '修改'}, 422),
                       ({'field': 'group_key', 'previous': original['group_key'], 'value': 'x' * 81}, 422)]:
        assert client.patch('/api/gantt_tasks/1/category', json=body).status_code == code
        assert client.get('/api/gantt_tasks/1').json() == original
    assert client.patch('/api/gantt_tasks/99999/category', json={'field': 'status', 'previous': '', 'value': 'done'}).status_code == 404


def test_new_edit_delete_tasks_and_category_changes_share_same_storage(client):
    value = {'name': '看板測試', 'start_date': '2026-12-31', 'end_date': '2027-01-02', 'progress': 35, 'status': 'active', 'group_key': 'B'}
    created = client.post('/api/gantt_tasks', json=value)
    assert created.status_code == 201
    task = created.json()
    url = f'/api/gantt_tasks/{task["id"]}'
    moved = client.patch(url + '/category', json={'field': 'status', 'previous': 'active', 'value': 'done'}).json()
    assert moved['progress'] == 35
    edited = client.put(url, json={**value, 'name': '已修改', 'status': 'blocked'}).json()
    assert client.get(url).json() == edited
    assert edited['id'] == task['id'] and edited['progress'] == 35
    assert client.delete(url).status_code == 204
    assert client.get(url).status_code == 404
