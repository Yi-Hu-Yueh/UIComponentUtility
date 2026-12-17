import importlib.util
import sys
from pathlib import Path
from decimal import Decimal,ROUND_HALF_UP
import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def erp(tmp_path,monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH',str(tmp_path/'kpi.sqlite3'))
    spec=importlib.util.spec_from_file_location('kpi_test_erp',Path(__file__).resolve().parents[2]/'demos/demo_erp/app.py');module=importlib.util.module_from_spec(spec);sys.modules[spec.name]=module;spec.loader.exec_module(module)
    with TestClient(module.app) as client:yield module,client


def values(response):return {row['id']:row for row in response.json()['values']}
def query():return dict(start='2026-12-01',end='2026-12-31',comparison='previous',sales_target='1000.00')


def test_all_eleven_metrics_independently_match_sqlite(erp):
    module,c=erp;q=query();sales=c.post('/api/kpi/sales',json=q);tasks=c.post('/api/kpi/tasks',json=q);assert sales.status_code==tasks.status_code==200
    with module.database() as db:
        rows=[dict(r) for r in db.execute('SELECT * FROM sales WHERE sale_date BETWEEN ? AND ?',(q['start'],q['end']))]
        task_rows=[dict(r) for r in db.execute('SELECT * FROM gantt_tasks WHERE start_date BETWEEN ? AND ?',(q['start'],q['end']))]
    amount=sum((Decimal(r['amount']) for r in rows),Decimal(0));quantity=sum((Decimal(r['quantity']) for r in rows),Decimal(0));done=sum(r['status']=='done' for r in task_rows)
    expected={'sales_amount':amount,'sales_count':Decimal(len(rows)),'sales_quantity':quantity,'sales_average':(amount/len(rows)).quantize(Decimal('.01'),rounding=ROUND_HALF_UP),'sales_customers':Decimal(len({r['customer_id'] for r in rows})),'sales_achievement':amount/1000,'task_count':Decimal(len(task_rows)),'task_active':Decimal(sum(r['status']=='active' for r in task_rows)),'task_done':Decimal(done),'task_rate':Decimal(done)/len(task_rows),'task_blocked':Decimal(sum(r['status']=='blocked' for r in task_rows))}
    actual={**values(sales),**values(tasks)}
    assert len(actual)==11
    for identity,value in expected.items():assert abs(Decimal(actual[identity]['value'])-value)<Decimal('0.000000000001'),identity
    assert Decimal(actual['sales_amount']['achievement'])==amount/1000
    assert sales.json()['comparison']=={'start':'2026-10-31','end':'2026-11-30'}
    assert '開始日期' in tasks.json()['datePolicy']


def test_exact_money_no_binary_float_or_unsafe_integer_loss(erp):
    module,c=erp
    with module.database() as db:
        db.execute('DELETE FROM sales_notes');db.execute('DELETE FROM sales')
    base=dict(customer_id=1,product_id=1,unit='box',unit_price='999999999.00',quantity='999999999.000',sale_date='2026-12-17')
    assert c.post('/api/sales',json=base).status_code==201
    for price in ['0.01','0.02']:assert c.post('/api/sales',json={**base,'unit_price':price,'quantity':'1.000'}).status_code==201
    result=values(c.post('/api/kpi/sales',json=query()))
    assert result['sales_amount']['value']=='999999998000000001.03'
    assert result['sales_amount']['target']=='1000.00'


def test_dates_undated_all_empty_zero_and_comparison(erp):
    _,c=erp
    filtered=c.post('/api/kpi/sales',json=query()).json();all_data=c.post('/api/kpi/sales',json={'comparison':'previous'}).json()
    assert int(next(r['value'] for r in all_data['values'] if r['id']=='sales_count'))>int(next(r['value'] for r in filtered['values'] if r['id']=='sales_count'))
    assert all_data['comparison'] is None and '全部納入' in all_data['datePolicy'] and '全部排除' in filtered['datePolicy']
    assert any(row['key']=='undated' for row in next(chart['data'] for chart in all_data['charts'] if chart['id']=='sales_month'))
    empty=values(c.post('/api/kpi/sales',json={**query(),'start':'1800-01-01','end':'1800-01-02'}))
    assert empty['sales_amount']['value'] is None and empty['sales_average']['value'] is None and empty['sales_count']['value']=='0'
    zero=values(c.post('/api/kpi/sales',json={**query(),'sales_target':'0'}))
    assert zero['sales_amount']['achievement'] is None and zero['sales_achievement']['value'] is None
    year=c.post('/api/kpi/sales',json={**query(),'start':'2024-02-29','end':'2024-02-29','comparison':'year'}).json()
    assert year['comparison']=={'start':'2023-02-28','end':'2023-02-28'}


def test_previous_values_changes_targets_and_favorability(erp):
    _,c=erp;r=values(c.post('/api/kpi/sales',json=query()));v=r['sales_amount']
    assert v['value']=='61.75' and v['previous']=='98.80' and v['change']=='-37.05' and Decimal(v['changePercent'])==Decimal('-.375')
    assert v['trendDirection']=='down' and v['favorable'] is False
    changed=values(c.post('/api/kpi/sales',json={**query(),'sales_target':'61.75'}))
    assert Decimal(changed['sales_amount']['achievement'])==1
    assert Decimal(changed['sales_achievement']['value'])==1
    none=values(c.post('/api/kpi/sales',json={**query(),'sales_target':None,'comparison':'none'}))
    assert none['sales_amount']['target'] is None and none['sales_amount']['previous'] is None


def test_sources_exact_indicator_chart_ids_and_version(erp):
    module,c=erp;q=query();result=c.post('/api/kpi/sales',json=q).json()
    with module.database() as db:expected_ids={r['id'] for r in db.execute('SELECT id FROM sales WHERE sale_date BETWEEN ? AND ?',(q['start'],q['end']))}
    for metric in result['values']:
        source=c.post('/api/kpi/source',json={'indicator_id':metric['id'],**metric['source']}).json()
        assert len(source['rows'])==2 and {r['id'] for r in source['rows']}==expected_ids
    for chart in result['charts']:
        for bucket in chart['data']:
            source=c.post('/api/kpi/source',json={'indicator_id':chart['id'],**chart['source'],'selection':{'categoryId':bucket['key']}}).json()
            assert {r['id'] for r in source['rows']}==set(bucket['record_ids'])
            assert Decimal(source['summary']['amount'])==Decimal(bucket['value'])
    task_report=c.post('/api/kpi/tasks',json=q).json()
    for metric in task_report['values']:
        source=c.post('/api/kpi/source',json={'indicator_id':metric['id'],**metric['source']}).json()
        expected_status={'task_active':'active','task_done':'done','task_blocked':'blocked'}.get(metric['id'])
        assert not expected_status or all(r['status']==expected_status for r in source['rows'])
    source=result['values'][0]['source'];c.post('/api/sales',json=dict(customer_id=1,product_id=1,unit='box',unit_price='0.10',quantity='0.150',sale_date='2026-12-17'))
    assert c.post('/api/kpi/source',json={'indicator_id':'sales_amount',**source}).status_code==409


def test_actual_crud_refresh_and_no_original_record_changes(erp):
    module,c=erp;q=query();before=values(c.post('/api/kpi/sales',json=q));tasks_before=values(c.post('/api/kpi/tasks',json=q))
    sale=dict(customer_id=1,product_id=1,unit='box',unit_price='0.10',quantity='0.150',sale_date='2026-12-17');created=c.post('/api/sales',json=sale).json();identity=created['id']
    after=values(c.post('/api/kpi/sales',json=q));assert Decimal(after['sales_amount']['value'])==Decimal(before['sales_amount']['value'])+Decimal('.02')
    assert c.put(f'/api/sales/{identity}',json={**sale,'quantity':'0.250'}).status_code==200
    assert Decimal(values(c.post('/api/kpi/sales',json=q))['sales_amount']['value'])==Decimal(before['sales_amount']['value'])+Decimal('.03')
    task=dict(name='KPI臨時測試',start_date='2026-12-17',end_date='2026-12-18',progress=0,status='pending',group_key='test');t=c.post('/api/gantt_tasks',json=task).json()
    assert c.put(f'/api/gantt_tasks/{t["id"]}',json={**task,'status':'done','progress':100}).status_code==200
    current=values(c.post('/api/kpi/tasks',json=q));assert int(current['task_done']['value'])==int(tasks_before['task_done']['value'])+1
    assert c.delete(f'/api/gantt_tasks/{t["id"]}').status_code==204 and c.delete(f'/api/sales/{identity}').status_code==204
    assert values(c.post('/api/kpi/sales',json=q))['sales_amount']['value']==before['sales_amount']['value']
    assert values(c.post('/api/kpi/tasks',json=q))['task_rate']['value']==tasks_before['task_rate']['value']


def test_reject_invalid_input_and_no_sql_formula_execution(erp):
    _,c=erp
    for change in [{'sales_target':'NaN'},{'sales_target':'Infinity'},{'sales_target':'-1'},{'sales_target':'1.001'},{'start':'2026-02-30'},{'start':None},{'start':'2027-01-01'},{'formula':'DROP TABLE sales'},{'sql':'SELECT * FROM sales'}]:assert c.post('/api/kpi/sales',json={**query(),**change}).status_code==422
    assert c.get('/api/gantt_tasks?page_size=100').status_code==200
    assert c.get('/demos/demo_erp/?entity=sales&embedded=1').status_code==200
