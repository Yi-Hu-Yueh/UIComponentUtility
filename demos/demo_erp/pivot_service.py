"""Sales adapter: metadata allowlist, existing SQLite read access, no new CRUD."""
from fastapi import APIRouter, HTTPException
from .pivot_engine import PivotError, aggregate, drill, field_options, version


def create_router(database, source_sql):
    router = APIRouter()

    def source():
        with database() as db:
            records = [dict(row) for row in db.execute(source_sql + ' ORDER BY s.id')]
        for record in records:
            value = record['sale_date']
            record['sale_year'] = value[:4] if value else None
            record['sale_month'] = value[:7] if value else None
        counts = ['COUNT','COUNT_DISTINCT']
        numbers = ['SUM','COUNT','COUNT_DISTINCT','AVG','MIN','MAX']
        def labels(key,name):
            return [{'value':identity,'label':label} for identity,label in sorted({(row[key],row[name]) for row in records})]
        fields = [
            {'id':'customer_id','label':'客戶','type':'text','aggregations':counts,'valueLabels':labels('customer_id','customer_name')},
            {'id':'product_id','label':'商品','type':'text','aggregations':counts,'valueLabels':labels('product_id','product_name')},
            {'id':'sale_date','label':'銷售日期','type':'date','dateGroups':['year','quarter','month','day'],'defaultGroup':'month','aggregations':counts,'nullLabel':'未註記日期'},
            {'id':'sale_year','label':'年','type':'text','aggregations':counts,'nullLabel':'未註記日期'},
            {'id':'sale_month','label':'銷售月份','type':'text','aggregations':counts,'nullLabel':'未註記日期'},
            {'id':'quantity','label':'數量','type':'number','aggregations':numbers,'format':{'precision':3}},
            {'id':'unit_price','label':'單價','type':'number','aggregations':numbers,'format':{'precision':2,'style':'currency','currency':'TWD'}},
            {'id':'amount','label':'銷售金額','type':'number','aggregations':numbers,'format':{'precision':2,'style':'currency','currency':'TWD'}},
            {'id':'id','label':'銷售記錄','type':'number','aggregations':counts,'format':{'precision':0}}
        ]
        return records,fields

    def run(operation):
        try:
            return operation()
        except PivotError as error:
            raise HTTPException(422,str(error)) from error

    @router.get('/api/pivot/metadata')
    def metadata():
        records,fields = source()
        return {'fields':field_options(records,fields),'sourceCount':len(records),'sourceFields':[{'id':key,'label':label} for key,label in [('id','記錄編號'),('sale_date','銷售日期'),('customer_name','客戶'),('product_name','商品'),('unit','單位'),('unit_price','單價'),('quantity','數量'),('amount','金額')]]}

    @router.post('/api/pivot/query')
    def query(payload: dict):
        if set(payload) != {'configuration'}:
            raise HTTPException(422,'分析請求格式無效。')
        records,fields = source()
        return run(lambda:aggregate(records,fields,payload['configuration']))

    @router.post('/api/pivot/source')
    def sources(payload: dict):
        if set(payload) != {'configuration','selection','version'}:
            raise HTTPException(422,'來源查詢格式無效。')
        records,fields = source()
        if payload['version'] != version(records):
            raise HTTPException(409,'來源資料已更新，請重新整理分析後重試。')
        selected = run(lambda:drill(records,fields,payload['configuration'],payload['selection']))
        return {'records':selected,'version':version(records),'total':len(selected)}

    return router
