import importlib.util
import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient


def test_conditional_record_save_edit_hidden_values_and_persistence(tmp_path, monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH', str(tmp_path / 'conditional.sqlite3'))
    spec = importlib.util.spec_from_file_location('conditional_test_erp', Path(__file__).resolve().parents[2] / 'demos/demo_erp/app.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    with TestClient(module.app) as client:
        value = {'title':'條件驗證','text_value':'重要','number_value':'12.5','boolean_value':True,'date_value':'2026-02-28','dropdown_value':'extended','radio_value':'priority','multiple_value':['email','sms'],'single_note':'隱藏時仍保留','and_note':'AND'}
        response = client.post('/api/conditional_examples', json=value)
        assert response.status_code == 201
        record = response.json()
        value.update(dropdown_value='basic',boolean_value=False,text_value='')
        saved = client.put(f'/api/conditional_examples/{record["id"]}', json=value).json()
        assert json.loads(saved['payload'])['single_note'] == '隱藏時仍保留'
        module.initialize()
        assert client.get(f'/api/conditional_examples/{record["id"]}').json() == saved
        for key, invalid in [('title',' '),('number_value','NaN'),('number_value','Infinity'),('date_value','2026-02-30'),('boolean_value','false')]:
            bad = {**value, key:invalid}
            assert client.put(f'/api/conditional_examples/{record["id"]}',json=bad).status_code == 422
        assert client.get(f'/api/conditional_examples/{record["id"]}').json() == saved
        assert client.get('/api/conditional_examples').json()['rows'][0] == saved
        assert client.delete(f'/api/conditional_examples/{record["id"]}').status_code == 204
        assert client.get(f'/api/conditional_examples/{record["id"]}').status_code == 404
        assert client.get('/demos/demo_erp/conditional-field.html').status_code == 200
