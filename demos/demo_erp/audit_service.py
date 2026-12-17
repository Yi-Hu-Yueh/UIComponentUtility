"""Demo-specific allowlists, relationship labels and read-only audit API."""
import json
from datetime import date,timedelta
from fastapi import APIRouter,HTTPException,Query
from demos.demo_erp import audit

FIELDS={
 'customers':{'id':{'label':'記錄ID','type':'number'},'number':{'label':'客戶編號','type':'text'},'name':{'label':'客戶名稱','type':'text'},'contact':{'label':'聯絡人','type':'text'},'telephone':{'label':'電話','type':'text'}},
 'sales':{'id':{'label':'記錄ID','type':'number'},'customer_id':{'label':'客戶','type':'relation'},'product_id':{'label':'商品','type':'relation'},'unit':{'label':'單位','type':'text'},'unit_price':{'label':'實際單價','type':'decimal'},'quantity':{'label':'數量','type':'decimal'},'amount':{'label':'計算金額','type':'currency','currency':'TWD'},'sale_date':{'label':'銷售日期','type':'date'}}
}
ENTITIES={'customers':'客戶','sales':'銷售記錄'}


def unauthenticated_actor():return {'id':None,'name':None,'authenticated':False}


def capture(db,entity,record_id,before,after,*,actor=None):
    if entity not in FIELDS:return None
    snapshot=after if after is not None else before
    name=f"{snapshot['number']} · {snapshot['name']}" if entity=='customers' else f'銷售記錄 #{record_id}'
    def relation_label(connection,field,value):
        table={'customer_id':'customers','product_id':'products'}.get(field)
        row=connection.execute(f'SELECT number,name FROM {table} WHERE id=?',(value,)).fetchone() if table else None
        return f"{row['number']} · {row['name']}" if row else f'記錄 #{value}（已不存在）'
    return audit.record_event(db,entity=entity,record_id=record_id,before=before,after=after,fields=FIELDS[entity],record_name=name,
                              actor=actor if actor is not None else unauthenticated_actor(),source='示範ERP維護API',relation_label=relation_label)


def create_router(database,authorize=None):
    """An authenticated ERP must supply its audit-read authorization callback.

    authorize(entity, record_id_or_None) -> bool. None asks to enumerate histories;
    each listed record is also checked. The current demo has no authentication.
    """
    router=APIRouter()
    with database() as db:audit.initialize(db)
    def permitted(entity,record_id=None):
        if entity not in FIELDS:raise HTTPException(404,'此維護作業未啟用稽核。')
        if authorize is not None and not authorize(entity,record_id):raise HTTPException(403,'沒有檢視此記錄稽核歷史的權限。')
    def literal(value):return '%'+value.replace('\\','\\\\').replace('%','\\%').replace('_','\\_')+'%'

    @router.get('/api/audit/metadata')
    def metadata():
        return {'entities':[{'id':entity,'label':label,'fields':[{'id':name,**info} for name,info in FIELDS[entity].items()]} for entity,label in ENTITIES.items()],
                'actorPolicy':'本示範沒有登入機制；操作者一律標示未驗證身分。','historyPolicy':'僅記錄啟用後成功的實際異動，不補造先前歷史。','datePolicy':'查詢日期範圍使用UTC。'}

    @router.get('/api/audit/events')
    def history(entity:str,record_id:int=Query(...,gt=0),operation:str='',start_date:date|None=None,end_date:date|None=None,
                field:str='',actor:str='',search:str=Query('',max_length=200),page:int=Query(1,ge=1),page_size:int=Query(10,ge=1,le=100)):
        permitted(entity,record_id)
        if operation not in ('','CREATE','UPDATE','DELETE') or (field and field not in FIELDS[entity]):raise HTTPException(422,'不支援此異動類型或欄位。')
        if start_date and end_date and start_date>end_date:raise HTTPException(422,'開始日期不可晚於結束日期。')
        clauses=['entity=?','record_key=?'];parameters=[entity,audit.key(record_id)]
        if operation:clauses.append('operation=?');parameters.append(operation)
        if start_date:clauses.append('substr(occurred_at,1,10)>=?');parameters.append(start_date.isoformat())
        if end_date:clauses.append('substr(occurred_at,1,10)<=?');parameters.append(end_date.isoformat())
        if actor:clauses.append('actor_key=?');parameters.append(actor)
        if field:clauses.append("EXISTS(SELECT 1 FROM json_each(audit_events.changes) AS change WHERE json_extract(change.value,'$.field')=?)");parameters.append(field)
        if search:
            clauses.append("(record_name LIKE ? ESCAPE '\\' OR actor_name LIKE ? ESCAPE '\\' OR source LIKE ? ESCAPE '\\' OR changes LIKE ? ESCAPE '\\')");parameters.extend([literal(search)]*4)
        where=' WHERE '+' AND '.join(clauses)
        with database() as db:
            total=db.execute('SELECT COUNT(*) FROM audit_events'+where,parameters).fetchone()[0]
            rows=db.execute('SELECT * FROM audit_events'+where+' ORDER BY occurred_at DESC,id DESC LIMIT ? OFFSET ?',[*parameters,page_size,(page-1)*page_size]).fetchall()
            actors=[{'id':row['actor_key'],'label':row['actor_name']} for row in db.execute('SELECT DISTINCT actor_key,actor_name FROM audit_events WHERE entity=? AND record_key=? ORDER BY actor_name',(entity,audit.key(record_id)))]
        return {'rows':[audit.event(row) for row in rows],'total':total,'actors':actors,'fieldOptions':[{'id':name,**info} for name,info in FIELDS[entity].items()]}

    @router.get('/api/audit/records')
    def histories(entity:str,search:str=Query('',max_length=200),page:int=Query(1,ge=1),page_size:int=Query(10,ge=1,le=100)):
        permitted(entity)
        with database() as db:
            rows=db.execute('''SELECT e.*, counts.event_count FROM audit_events e JOIN
               (SELECT record_key,MAX(id) AS last_id,COUNT(*) AS event_count FROM audit_events WHERE entity=? GROUP BY record_key) counts
               ON e.id=counts.last_id ORDER BY e.occurred_at DESC,e.id DESC''',(entity,)).fetchall()
        # This demo has no users. A consuming ERP can hide unauthorized records here.
        rows=[row for row in rows if (authorize is None or authorize(entity,json.loads(row['record_key']))) and (not search or search.casefold() in (row['record_name']+' '+row['record_key']).casefold())]
        return {'rows':[{'entity':entity,'recordId':json.loads(row['record_key']),'recordName':row['record_name'],'eventCount':row['event_count'],'timestamp':row['occurred_at'],'deleted':row['operation']=='DELETE'} for row in rows[(page-1)*page_size:page*page_size]],'total':len(rows)}

    return router
