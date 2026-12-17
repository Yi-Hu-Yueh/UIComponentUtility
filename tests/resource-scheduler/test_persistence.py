import importlib.util
import sys
from pathlib import Path
import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def erp(tmp_path,monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH',str(tmp_path/'scheduler.sqlite3'))
    spec=importlib.util.spec_from_file_location('scheduler_test_erp',Path(__file__).resolve().parents[2]/'demos/demo_erp/app.py')
    module=importlib.util.module_from_spec(spec);sys.modules[spec.name]=module;spec.loader.exec_module(module)
    with TestClient(module.app) as client:yield module,client


def value(**changes):
    return dict(resource_id=1,task_id=1,title='測試用排程',starts_at='2026-12-31T23:07:12.345+08:00',ends_at='2027-01-01T01:37:12.345+08:00',all_day=False,status='custom',color='#123456',**changes)


def test_minimal_seed_and_existing_tasks_unchanged(erp):
    module,client=erp
    before=client.get('/api/gantt_tasks?page_size=100').json()
    data=client.get('/api/scheduler/data').json()
    assert len(data['resources'])==4 and len(data['schedules'])==8 and data['timeZone']=='Asia/Taipei'
    module.scheduler_service.initialize(module.database)
    assert client.get('/api/scheduler/data').json()==data
    assert client.get('/api/gantt_tasks?page_size=100').json()==before


def test_crud_lookup_and_reload(erp):
    _,c=erp
    r=c.post('/api/scheduler_schedules',json=value());assert r.status_code==201;r=r.json()
    assert r['task_name'] and r['resource_name']=='設備 A'
    assert c.get('/api/scheduler_resources?search=A&search_fields=name').json()['total']==1
    saved=c.put(f'/api/scheduler_schedules/{r["id"]}',json={**value(),'title':'修改後','revision':r['revision']}).json()
    assert saved['title']=='修改後' and saved['revision']==2
    assert c.get(f'/api/scheduler_schedules/{r["id"]}').json()==saved
    assert c.delete(f'/api/scheduler_schedules/{r["id"]}').status_code==204
    assert c.get(f'/api/scheduler_schedules/{r["id"]}').status_code==404


def test_atomic_move_precision_duration_and_unrelated_fields(erp):
    module,c=erp;r=c.post('/api/scheduler_schedules',json=value()).json()
    changed=dict(resource_id=2,starts_at='2027-01-01T00:07:12.345+08:00',ends_at='2027-01-01T02:37:12.345+08:00',revision=1,action='move')
    response=c.patch(f'/api/scheduler_schedules/{r["id"]}/placement',json=changed);assert response.status_code==200;saved=response.json()
    assert all(saved[k]==r[k] for k in ('id','title','task_id','status','color','all_day'))
    with module.database() as db:raw=dict(db.execute('SELECT * FROM scheduler_schedules WHERE id=?',(r['id'],)).fetchone())
    assert all(raw[k]==changed[k] for k in ('resource_id','starts_at','ends_at'))
    assert saved['revision']==2
    bad={**changed,'revision':2,'ends_at':'2027-01-01T02:38:12.345+08:00'}
    assert c.patch(f'/api/scheduler_schedules/{r["id"]}/placement',json=bad).status_code==422
    assert c.get(f'/api/scheduler_schedules/{r["id"]}').json()==saved


def test_half_open_conflicts_and_configurable_rejection(erp):
    _,c=erp
    first={**value(),'starts_at':'2027-02-01T09:00:00+08:00','ends_at':'2027-02-01T10:00:00+08:00'}
    assert c.post('/api/scheduler_schedules',json=first).status_code==201
    adjacent={**first,'starts_at':'2027-02-01T10:00:00+08:00','ends_at':'2027-02-01T11:00:00+08:00','conflict_policy':'reject'}
    assert c.post('/api/scheduler_schedules',json=adjacent).status_code==201
    assert c.post('/api/scheduler_schedules',json={**first,'resource_id':2,'conflict_policy':'reject'}).status_code==201
    assert c.post('/api/scheduler_schedules',json={**first,'conflict_policy':'reject'}).status_code==409
    assert c.post('/api/scheduler_schedules',json=first).status_code==201


def test_failure_stale_revision_and_validation_roll_back(erp):
    _,c=erp;r=c.post('/api/scheduler_schedules',json=value()).json();url=f'/api/scheduler_schedules/{r["id"]}/placement'
    placement={k:r[k] for k in ('resource_id','starts_at','ends_at','revision')}
    for change,code in [({'resource_id':999},422),({'revision':999},409),({'starts_at':'2027-02-30T00:00:00+08:00'},422),({'ends_at':r['starts_at']},422),({'starts_at':'2026-12-31T23:07'},422),({'starts_at':'2026-12-31T23:07:12+08:60'},422),({'unapproved':'field'},422)]:
        assert c.patch(url,json={**placement,**change}).status_code==code
        assert c.get(f'/api/scheduler_schedules/{r["id"]}').json()==r


def test_all_day_explicit_offsets_cross_year_and_resize(erp):
    _,c=erp
    r=c.post('/api/scheduler_schedules',json={**value(),'all_day':True,'starts_at':'2026-12-31','ends_at':'2027-01-02'}).json()
    assert r['starts_at']=='2026-12-31'
    for action,start,end in [('resize-start','2026-12-30','2027-01-02'),('resize-end','2026-12-30','2027-01-03')]:
        result=c.patch(f'/api/scheduler_schedules/{r["id"]}/placement',json=dict(resource_id=1,starts_at=start,ends_at=end,revision=r['revision'],action=action))
        assert result.status_code==200;r=result.json()
    assert c.post('/api/scheduler_schedules',json={**value(),'all_day':True}).status_code==422
    # Same instant as Taipei, not browser/server local time.
    assert c.post('/api/scheduler_schedules',json={**value(),'starts_at':'2026-12-31T15:07:12.345Z'}).status_code==201


def test_failed_conflict_restores_resource_and_both_times(erp):
    _,c=erp
    r=c.post('/api/scheduler_schedules',json=value()).json()
    other=c.post('/api/scheduler_schedules',json={**value(),'resource_id':2}).json()
    result=c.patch(f'/api/scheduler_schedules/{r["id"]}/placement',json=dict(resource_id=2,starts_at=other['starts_at'],ends_at=other['ends_at'],revision=1,action='move',conflict_policy='reject'))
    assert result.status_code==409 and '重疊' in result.json()['detail']
    assert c.get(f'/api/scheduler_schedules/{r["id"]}').json()==r


def test_related_existing_crud_and_audit_unchanged(erp):
    module,c=erp
    before=c.get('/api/scheduler/data').json()['resources'];tasks=c.get('/api/gantt_tasks?page_size=100').json()
    r=c.post('/api/scheduler_schedules',json=value()).json();c.delete(f'/api/scheduler_schedules/{r["id"]}')
    assert c.get('/api/scheduler/data').json()['resources']==before
    assert c.get('/api/gantt_tasks?page_size=100').json()==tasks
    assert c.get('/demos/demo_erp/?entity=scheduler_schedules&embedded=1').status_code==200
    with module.database() as db:assert db.execute('SELECT COUNT(*) FROM audit_events').fetchone()[0]==0
