"""Smoke-check all published demo entry points against a new temporary database."""
import json
import os
import sys
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main():
    with tempfile.TemporaryDirectory(prefix='aiuicomputil-release-') as temporary:
        os.environ['ERP_DB_PATH'] = str(Path(temporary) / 'demo.sqlite3')
        from demos.demo_erp.app import app
        components = sorted(path.name for path in (ROOT / 'components').iterdir() if path.is_dir())
        assert len(components) == 16
        with TestClient(app) as client:
            urls = ['/catalog.html', '/demos/demo_erp/']
            urls += [f'/demos/demo_erp/{name}.html' for name in components if name != 'lookup-dialog']
            urls += [f'/components/{name}/metadata.js' for name in components]
            urls += ['/api/customers', '/api/products', '/api/gantt_tasks', '/api/scheduler/data', '/api/kpi/config']
            for url in urls:
                response = client.get(url)
                assert response.status_code == 200, (url, response.status_code)
            assert len(client.get('/api/gantt_tasks?page_size=100').json()['rows']) == 39
        print(json.dumps({'result': 'PASS', 'components': len(components), 'httpChecks': len(urls), 'database': 'temporary synthetic data only'}))


if __name__ == '__main__':
    main()
