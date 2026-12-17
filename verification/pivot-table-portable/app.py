"""Independent local provider; only own fixture, metadata and copied generic helper."""
import importlib.util
import json
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles

ROOT=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('independent_pivot_engine',ROOT/'provider_engine.py')
engine=importlib.util.module_from_spec(spec)
spec.loader.exec_module(engine)
app=FastAPI()


def source():
    return json.loads((ROOT/'fixture.json').read_text(encoding='utf-8'))


FIELDS=[{'id':'region','label':'地區','type':'text','aggregations':['COUNT','COUNT_DISTINCT']},{'id':'kind','label':'類別','type':'text','aggregations':['COUNT','COUNT_DISTINCT']},{'id':'when','label':'日期','type':'date','dateGroups':['year','quarter','month','day'],'defaultGroup':'month','aggregations':['COUNT','COUNT_DISTINCT']},{'id':'value','label':'數值','type':'number','aggregations':list(engine.FUNCTIONS),'format':{'precision':2}},{'id':'units','label':'件數','type':'number','aggregations':list(engine.FUNCTIONS),'format':{'precision':3}},{'id':'person','label':'對象','type':'text','aggregations':['COUNT','COUNT_DISTINCT']},{'id':'uid','label':'記錄','type':'number','aggregations':['COUNT','COUNT_DISTINCT']}]


@app.get('/api/metadata')
def metadata():
    return {'fields':engine.field_options(source(),FIELDS),'sourceFields':[{'id':key,'label':label} for key,label in [('uid','識別碼'),('region','地區'),('kind','類別'),('when','日期'),('value','數值'),('units','件數'),('person','對象')]]}


@app.post('/api/query')
def query(payload:dict):
    try:return engine.aggregate(source(),FIELDS,payload['configuration'],id_field='uid')
    except (engine.PivotError,KeyError) as error:raise HTTPException(422,str(error)) from error


@app.post('/api/source')
def sources(payload:dict):
    records=source()
    if payload.get('version')!=engine.version(records):raise HTTPException(409,'來源版本已改變。')
    try:rows=engine.drill(records,FIELDS,payload['configuration'],payload['selection'])
    except (engine.PivotError,KeyError) as error:raise HTTPException(422,str(error)) from error
    return {'records':rows,'version':engine.version(records),'total':len(rows)}


app.mount('/',StaticFiles(directory=ROOT/'public',html=True),name='independent-ui')
