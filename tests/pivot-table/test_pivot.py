import copy
import importlib.util
import json
import sys
from decimal import Decimal, localcontext
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from demos.demo_erp.pivot_engine import aggregate, drill, PivotError

ROOT = Path(__file__).resolve().parents[2]
RECORDS = json.loads((ROOT/'verification/pivot-table-portable/fixture.json').read_text(encoding='utf-8'))
FIELDS = [{'id':'region','label':'地區','type':'text','aggregations':['COUNT','COUNT_DISTINCT']},
          {'id':'kind','label':'類別','type':'text','aggregations':['COUNT','COUNT_DISTINCT']},
          {'id':'when','label':'日期','type':'date','dateGroups':['year','quarter','month','day'],'aggregations':['COUNT','COUNT_DISTINCT']},
          {'id':'value','label':'金額','type':'number','aggregations':['SUM','COUNT','COUNT_DISTINCT','AVG','MIN','MAX'],'format':{'precision':2}},
          {'id':'person','label':'對象','type':'text','aggregations':['COUNT','COUNT_DISTINCT']}]


def configuration(**changes):
    return {'rows':[{'field':'region'},{'field':'kind'}], 'columns':[{'field':'when','group':'year'},{'field':'when','group':'month'}],
            'measures':[{'id':'sum','field':'value','aggregate':'SUM'}], **changes}


def grand(result, measure):
    return next(cell for cell in result['cells'] if cell['row']=='rows:all' and cell['column']=='columns:all' and cell['measure']==measure)


@pytest.mark.parametrize('function,expected', [('SUM','10000000000000010.25'),('COUNT','5'),('COUNT_DISTINCT','5'),('AVG','2000000000000002.05'),('MIN','0'),('MAX','10000000000000000.25')])
def test_all_aggregates_exact_decimal(function, expected):
    result = aggregate(RECORDS,FIELDS,configuration(measures=[{'id':'m','field':'value','aggregate':function}]),id_field='uid')
    assert Decimal(grand(result,'m')['value']) == Decimal(expected)
    assert grand(result,'m')['recordCount'] == 6
    if function=='AVG':
        assert grand(result,'m')['exact']=={'numerator':'10000000000000010.25','denominator':5}


def test_weighted_average_distinct_totals_and_every_drill_path():
    records = RECORDS[:5]
    measures = [{'id':'avg','field':'value','aggregate':'AVG'},{'id':'distinct','field':'person','aggregate':'COUNT_DISTINCT'}]
    result = aggregate(records,FIELDS,configuration(measures=measures),id_field='uid')
    assert Decimal(grand(result,'avg')['value']) == Decimal('2.50')
    assert grand(result,'distinct')['value']=='2'
    assert grand(result,'distinct')['nonNullCount']==4
    for row in result['rows']:
        for column in result['columns']:
            selection = {'rowPath':row['path'],'columnPath':column['path'],'measure':'avg'}
            source = drill(records,FIELDS,result['configuration'],selection)
            cell = next(cell for cell in result['cells'] if cell['row']==row['key'] and cell['column']==column['key'] and cell['measure']=='avg')
            values = [Decimal(record['value']) for record in source if record['value'] is not None]
            assert len(source)==cell['recordCount']
            if values:
                with localcontext() as context:
                    context.prec=80
                    assert Decimal(cell['value'])==sum(values)/len(values)
            else:
                assert cell['value'] is None


def test_zero_null_empty_and_hierarchy_controls():
    result = aggregate(RECORDS,FIELDS,configuration(),id_field='uid')
    assert any(cell['state']=='value' and cell['value'] is not None and Decimal(cell['value'])==0 for cell in result['cells'])
    assert any(cell['state']=='null' and cell['recordCount']>0 and cell['display']=='空值' for cell in result['cells'])
    assert any(cell['state']=='empty' and cell['recordCount']==0 and cell['display']=='—' for cell in result['cells'])
    assert any(node['kind']=='group' and node['depth']==1 for node in result['rows'])
    assert any(node['kind']=='subtotal' and node['depth']==1 for node in result['columns'])
    reduced = aggregate(RECORDS,FIELDS,configuration(subtotals={'rows':False,'columns':False},totals={'rows':False,'columns':False,'grand':False}),id_field='uid')
    assert not any(node['kind'] in ['total','subtotal'] for node in reduced['columns'])
    assert not any(node['kind']=='total' for node in reduced['rows'])
    scalar = aggregate(RECORDS,FIELDS,configuration(rows=[],columns=[]),id_field='uid')
    assert len(scalar['rows'])==len(scalar['columns'])==1


@pytest.mark.parametrize('group,expected', [('year','2024'),('quarter','2026-Q4'),('month','2026-12'),('day','2024-02-29')])
def test_date_groupings_ranges_and_undated_preservation(group,expected):
    original = copy.deepcopy(RECORDS)
    result = aggregate(RECORDS,FIELDS,configuration(columns=[{'field':'when','group':group}]),id_field='uid')
    assert any(node['path'] and node['path'][-1]['value']==expected for node in result['columns'])
    assert any(node['path'] and node['path'][-1]['value'] is None for node in result['columns'])
    bounded = aggregate(RECORDS,FIELDS,configuration(dateRange={'field':'when','start':'2026-12-31','end':'2027-01-02'}),id_field='uid')
    assert bounded['recordCount']==3
    including = aggregate(RECORDS,FIELDS,configuration(dateRange={'field':'when','start':'2026-12-31','end':'2027-01-02','includeNull':True}),id_field='uid')
    assert including['recordCount']==4 and RECORDS==original


def test_filters_sort_and_empty_selected_values():
    result = aggregate(RECORDS,FIELDS,configuration(filters=[{'field':'region','values':['北區']}],sort={'axis':'rows','by':'measure','measure':'sum','direction':'desc'}),id_field='uid')
    assert result['recordCount']==3
    assert result['rows'][1]['label']=='乙'
    empty = aggregate(RECORDS,FIELDS,configuration(filters=[{'field':'region','values':[]}]),id_field='uid')
    assert empty['recordCount']==0 and all(cell['state']=='empty' for cell in empty['cells'])
    with pytest.raises(PivotError):
        aggregate(RECORDS+[RECORDS[0]],FIELDS,configuration(),id_field='uid')


@pytest.fixture
def erp(tmp_path,monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH',str(tmp_path/'pivot.sqlite3'))
    spec=importlib.util.spec_from_file_location('isolated_pivot_erp',ROOT/'demos/demo_erp/app.py')
    module=importlib.util.module_from_spec(spec);sys.modules[spec.name]=module;spec.loader.exec_module(module)
    with TestClient(module.app) as client:
        yield client,module


def test_sqlite_independent_cell_values_and_sources(erp):
    client,module=erp
    measures=[{'id':function,'field':'amount','aggregate':function} for function in ['SUM','COUNT','COUNT_DISTINCT','AVG','MIN','MAX']]
    requested={'rows':[{'field':'customer_id'},{'field':'product_id'}],'columns':[{'field':'sale_year'},{'field':'sale_month'}],'measures':measures}
    response=client.post('/api/pivot/query',json={'configuration':requested});assert response.status_code==200
    result=response.json()
    rows={node['key']:node for node in result['rows']};columns={node['key']:node for node in result['columns']}
    expressions={'customer_id':'s.customer_id','product_id':'s.product_id','sale_year':'substr(s.sale_date,1,4)','sale_month':'substr(s.sale_date,1,7)'}
    for cell in result['cells']:
        path=rows[cell['row']]['path']+columns[cell['column']]['path']
        where=' AND '.join(expressions[item['field']]+' IS ?' for item in path)
        with module.database() as db:
            raw=[dict(record) for record in db.execute('SELECT s.id,s.amount FROM sales s'+(' WHERE '+where if where else '')+' ORDER BY s.id',[item['value'] for item in path])]
        numbers=[Decimal(record['amount']) for record in raw]
        with localcontext() as context:
            context.prec=80
            expected={'SUM':lambda:sum(numbers),'COUNT':lambda:Decimal(len(numbers)),'COUNT_DISTINCT':lambda:Decimal(len(set(numbers))),'AVG':lambda:sum(numbers)/len(numbers),'MIN':lambda:min(numbers),'MAX':lambda:max(numbers)}[cell['measure']]() if numbers else None
        assert (Decimal(cell['value']) if cell['value'] is not None else None)==expected
        assert cell['recordCount']==len(raw)
        if cell['measure']=='SUM':
            source=client.post('/api/pivot/source',json={'configuration':result['configuration'],'version':result['version'],'selection':{'rowPath':rows[cell['row']]['path'],'columnPath':columns[cell['column']]['path'],'measure':'SUM'}})
            assert source.status_code==200
            assert [record['id'] for record in source.json()['records']]==[record['id'] for record in raw]
    assert client.get('/api/pivot/metadata').status_code==200


@pytest.mark.parametrize('change',[
    {'rows':[{'field':'amount); DROP TABLE sales; --'}]},
    {'measures':[{'id':'x','field':'customer_id','aggregate':'SUM'}]},
    {'measures':[{'id':'x','field':'amount','aggregate':'STDDEV'}]},
    {'columns':[{'field':'sale_date','group':'invalid'}]},
    {'rows':[{'field':'customer_id'},{'field':'customer_id'}]},
    {'measures':[]},
    {'dateRange':{'field':'sale_date','start':'2027-01-01','end':'2026-01-01'}},
    {'sort':{'by':'measure','measure':'not-existing'}}
    ,{'rows':[{'field':[]}]}
    ,{'measures':[{'id':'bad','field':{},'aggregate':'SUM'}]}
    ,{'sort':{'by':'measure','measure':[]}}
    ,{'dateRange':{'field':[]}}
])
def test_api_rejects_unallowed_requests_without_writing(erp,change):
    client,module=erp
    before=client.get('/api/sales?page_size=100').json()
    request={'rows':[{'field':'customer_id'}],'columns':[{'field':'product_id'}],'measures':[{'id':'sum','field':'amount','aggregate':'SUM'}],**change}
    assert client.post('/api/pivot/query',json={'configuration':request}).status_code==422
    assert client.get('/api/sales?page_size=100').json()==before


def test_crud_refresh_version_and_source_path_validation(erp):
    client,module=erp
    config={'rows':[{'field':'customer_id'}],'columns':[{'field':'sale_month'}],'measures':[{'id':'sum','field':'amount','aggregate':'SUM'}],'filters':[{'field':'product_id','values':[1]}]}
    initial=client.post('/api/pivot/query',json={'configuration':config}).json()
    value={'customer_id':1,'product_id':1,'unit':'box','unit_price':'0.10','quantity':'0.150','sale_date':'2026-12-31'}
    created=client.post('/api/sales',json=value);assert created.status_code==201
    identity=created.json()['id'];assert created.json()['amount']=='0.02'
    stale={'configuration':config,'version':initial['version'],'selection':{'rowPath':[],'columnPath':[],'measure':'sum'}}
    assert client.post('/api/pivot/source',json=stale).status_code==409
    newer=client.post('/api/pivot/query',json={'configuration':config}).json()
    assert Decimal(grand(newer,'sum')['value'])-Decimal(grand(initial,'sum')['value'])==Decimal('0.02')
    assert newer['configuration']==initial['configuration']
    bad={**stale,'version':newer['version'],'selection':{'rowPath':[{'field':'unit_price','group':None,'value':'0.10'}],'columnPath':[],'measure':'sum'}}
    assert client.post('/api/pivot/source',json=bad).status_code==422
    assert client.put(f'/api/sales/{identity}',json={**value,'unit_price':'0','quantity':'1'}).json()['amount']=='0.00'
    module.initialize()
    assert client.get(f'/api/sales/{identity}').json()['amount']=='0.00'
    assert client.delete(f'/api/sales/{identity}').status_code==204
    restored=client.post('/api/pivot/query',json={'configuration':config}).json()
    assert restored['cells']==initial['cells']
