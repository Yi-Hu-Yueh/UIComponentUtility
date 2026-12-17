"""Read-only KPI adapters: exact business calculations stay in the consuming ERP."""
import calendar
import hashlib
import json
from datetime import date,datetime,timedelta
from decimal import Decimal,InvalidOperation,ROUND_HALF_UP,localcontext
from typing import Literal
from zoneinfo import ZoneInfo
from fastapi import APIRouter,HTTPException
from pydantic import BaseModel,ConfigDict,Field,model_validator

ZONE=ZoneInfo('Asia/Taipei')
SALES_IDS=('sales_amount','sales_count','sales_quantity','sales_average','sales_customers','sales_achievement')
TASK_IDS=('task_count','task_active','task_done','task_rate','task_blocked')
CHARTS={'sales_month':('sales','month'),'sales_product':('sales','product'),'sales_customer':('sales','customer'),'task_status':('tasks','status')}


class ReportQuery(BaseModel):
    model_config=ConfigDict(extra='forbid')
    start:date|None=None
    end:date|None=None
    comparison:Literal['previous','year','none']='previous'
    sales_target:str|None=Field(default='1000.00',max_length=40)

    @model_validator(mode='after')
    def valid(self):
        if (self.start is None)!=(self.end is None) or self.start and self.start>self.end:raise ValueError('請提供完整且有效的日期範圍。')
        if self.sales_target is not None:
            try:
                target=Decimal(self.sales_target)
                if not target.is_finite() or target<0 or target>Decimal('999999999999999999999') or target.as_tuple().exponent< -2:raise ValueError()
            except (InvalidOperation,ValueError):raise ValueError('示範目標須為非負有限金額，最多兩位小數。')
        return self


class SourceQuery(BaseModel):
    model_config=ConfigDict(extra='forbid')
    indicator_id:str
    query:ReportQuery
    version:str=Field(min_length=64,max_length=64)
    selection:dict|None=None


def ratio(a,b):
    if a is None or b is None or b==0:return None
    with localcontext() as ctx:
        ctx.prec=60
        return a/b


def text(value,places=None):
    if value is None:return None
    with localcontext() as ctx:
        ctx.prec=60
        return format(value.quantize(Decimal(places),rounding=ROUND_HALF_UP),'f') if places else format(value.quantize(Decimal('.000000000001'),rounding=ROUND_HALF_UP),'f').rstrip('0').rstrip('.') or '0'


def periods(query):
    current={'start':query.start.isoformat() if query.start else None,'end':query.end.isoformat() if query.end else None}
    previous=None
    if query.start and query.comparison!='none':
        try:
            if query.comparison=='previous':
                end=query.start-timedelta(days=1);start=end-(query.end-query.start)
            else:
                def year_before(d):return d.replace(year=d.year-1,day=min(d.day,calendar.monthrange(d.year-1,d.month)[1]))
                start,end=year_before(query.start),year_before(query.end)
            previous={'start':start.isoformat(),'end':end.isoformat()}
        except (ValueError,OverflowError):raise HTTPException(422,'比較期間超出支援日期範圍。')
    return current,previous


def in_period(rows,window,date_field):
    if window is None:return []
    if window['start'] is None:return rows
    return [r for r in rows if r[date_field] is not None and window['start']<=r[date_field]<=window['end']]


def summarize(group,rows):
    if group=='sales':
        amount=sum((Decimal(r['amount']) for r in rows),Decimal(0)) if rows else None
        quantity=sum((Decimal(r['quantity']) for r in rows),Decimal(0)) if rows else None
        return {'sales_amount':amount,'sales_count':Decimal(len(rows)),'sales_quantity':quantity,'sales_average':ratio(amount,Decimal(len(rows))),'sales_customers':Decimal(len({r['customer_id'] for r in rows}))}
    total=Decimal(len(rows));done=Decimal(sum(r['status']=='done' for r in rows))
    return {'task_count':total,'task_active':Decimal(sum(r['status']=='active' for r in rows)),'task_done':done,'task_rate':ratio(done,total),'task_blocked':Decimal(sum(r['status']=='blocked' for r in rows))}


def metric(ids,current,previous,target):
    values=[]
    for identity in ids:
        value=current.get(identity);prior=previous.get(identity);goal=target if identity=='sales_amount' else Decimal(1) if identity=='sales_achievement' and target is not None and target!=0 else None
        change=value-prior if value is not None and prior is not None else None
        percentage=ratio(change,abs(prior) if prior is not None else None)
        achievement=ratio(value,goal)
        direction='up' if change is not None and change>0 else 'down' if change is not None and change<0 else 'flat' if change==0 else None
        # Favorability is explicit, independent of the numeric trend direction.
        preference='lower' if identity=='task_blocked' else 'higher' if identity in ('sales_amount','sales_achievement','task_rate') else 'none'
        favorable=None if change is None or change==0 or preference=='none' else change<0 if preference=='lower' else change>0
        places='.01' if identity in ('sales_amount','sales_average') else '.001' if identity=='sales_quantity' else None
        values.append({'id':identity,'value':text(value,places),'previous':text(prior,places),'target':text(goal,'.01') if identity=='sales_amount' else text(goal),'change':text(change,places),'changePercent':text(percentage),'achievement':text(achievement),'trendDirection':direction,'favorable':favorable})
    return values


def buckets(rows,field,label_field=None,amount_field='amount'):
    grouped={}
    for row in rows:
        identity=(row['sale_date'][:7] if row['sale_date'] else 'undated') if field=='month' else row[field]
        label=('未註記日期' if identity=='undated' else identity) if not label_field else row[label_field]
        entry=grouped.setdefault(identity,{'key':identity,'label':str(label),'value':Decimal(0),'record_ids':[]})
        entry['value']+=Decimal(row[amount_field]) if amount_field else 1;entry['record_ids'].append(row['id'])
    return [{**v,'value':text(v['value'],'.01' if amount_field else None)} for _,v in sorted(grouped.items(),key=lambda item:(item[0]=='undated',str(item[0])))]


def snapshot(db,group,sales_select):
    return [dict(r) for r in db.execute((sales_select+' ORDER BY s.id') if group=='sales' else 'SELECT * FROM gantt_tasks ORDER BY id')]


def version(group,rows,query):
    raw=json.dumps({'group':group,'rows':rows,'query':query.model_dump(mode='json')},ensure_ascii=False,sort_keys=True,separators=(',',':'))
    return hashlib.sha256(raw.encode()).hexdigest()


def report(db,group,query,sales_select):
    rows=snapshot(db,group,sales_select);current_period,comparison=periods(query);field='sale_date' if group=='sales' else 'start_date'
    current_rows=in_period(rows,current_period,field);previous_rows=in_period(rows,comparison,field)
    current=summarize(group,current_rows);previous=summarize(group,previous_rows) if comparison else {};target=Decimal(query.sales_target) if query.sales_target is not None else None
    if group=='sales':
        current['sales_achievement']=ratio(current['sales_amount'],target);previous['sales_achievement']=ratio(previous.get('sales_amount'),target)
    values=metric(SALES_IDS if group=='sales' else TASK_IDS,current,previous,target)
    source={'version':version(group,rows,query),'query':query.model_dump(mode='json')}
    if group=='sales':
        charts=[{'id':'sales_month','data':buckets(current_rows,'month')},{'id':'sales_product','data':buckets(current_rows,'product_id','product_name')},{'id':'sales_customer','data':buckets(current_rows,'customer_id','customer_name')}]
        trends={}
        for month in sorted({r['sale_date'][:7] for r in current_rows if r['sale_date']}):
            selected=[r for r in current_rows if r['sale_date'] and r['sale_date'].startswith(month)];trends[month]=summarize('sales',selected)
    else:
        charts=[{'id':'task_status','data':buckets(current_rows,'status',amount_field=None)}]
        names={'pending':'待開始','active':'進行中','blocked':'暫停','done':'已完成'}
        for row in charts[0]['data']:row['label']=names.get(row['key'],row['key'])
        trends={month:summarize('tasks',[r for r in current_rows if r['start_date'].startswith(month)]) for month in sorted({r['start_date'][:7] for r in current_rows})}
    for item in values:
        item['source']=source;item['sourceCount']=len(source_rows(item['id'],current_rows));item['trend']=[{'key':month,'label':month,'value':text(summary[item['id']],'.01' if item['id'] in ('sales_amount','sales_average') else None)} for month,summary in trends.items() if summary.get(item['id']) is not None]
    for item in charts:item['source']=source
    undated=sum(row.get('sale_date') is None for row in rows) if group=='sales' else 0
    return {'values':values,'charts':charts,'period':current_period,'comparison':comparison,'comparisonLabel':{'previous':'前一等長期間','year':'去年同期','none':'不比較'}[query.comparison] if comparison else '不比較（全部資料或未啟用）','datePolicy':f'銷售依銷售日期（含起訖）；無日期共{undated}筆，'+('本次全部納入並歸入未註記日期。' if not query.start else '本次日期篩選全部排除。') if group=='sales' else '任務依開始日期（含起訖）歸屬期間；完成率是該批任務目前已完成筆數／該批總數，不代表歷史當日狀態。','asOf':datetime.now(ZONE).isoformat()}


def source_rows(identity,rows):
    status={'task_active':'active','task_done':'done','task_blocked':'blocked'}.get(identity)
    return [r for r in rows if r['status']==status] if status else rows


def create_router(database,sales_select):
    router=APIRouter()
    @router.get('/api/kpi/config')
    def configuration():
        with database() as db:
            latest=db.execute('SELECT MAX(sale_date) FROM sales WHERE sale_date IS NOT NULL').fetchone()[0]
        d=date.fromisoformat(latest) if latest else datetime.now(ZONE).date()
        return {'initialFilter':{'preset':'custom','start':d.replace(day=1).isoformat(),'end':d.replace(day=calendar.monthrange(d.year,d.month)[1]).isoformat(),'comparison':'previous'},'salesTarget':'1000.00','targetNotice':'目標與門檻僅供示範，並非正式業務目標；不儲存至資料庫。'}
    @router.post('/api/kpi/sales')
    def sales(query:ReportQuery):
        with database() as db:
            db.execute('BEGIN');return report(db,'sales',query,sales_select)
    @router.post('/api/kpi/tasks')
    def tasks(query:ReportQuery):
        with database() as db:
            db.execute('BEGIN');return report(db,'tasks',query,sales_select)
    @router.post('/api/kpi/source')
    def sources(request:SourceQuery):
        identity=request.indicator_id
        group='sales' if identity in SALES_IDS else 'tasks' if identity in TASK_IDS else CHARTS[identity][0] if identity in CHARTS else None
        if group is None:raise HTTPException(422,'不支援的指標或圖表識別碼。')
        with database() as db:
            db.execute('BEGIN');rows=snapshot(db,group,sales_select)
        if version(group,rows,request.query)!=request.version:raise HTTPException(409,'來源資料已更新，請先重新整理儀表板再追查。')
        window,_=periods(request.query);rows=in_period(rows,window,'sale_date' if group=='sales' else 'start_date');rows=source_rows(identity,rows)
        if request.selection is not None:
            if identity not in CHARTS or set(request.selection)!={'categoryId'}:raise HTTPException(422,'圖表來源選取格式無效。')
            category=request.selection['categoryId'];dimension=CHARTS[identity][1]
            def category_of(row):return (row['sale_date'][:7] if row['sale_date'] else 'undated') if dimension=='month' else row[{'product':'product_id','customer':'customer_id','status':'status'}[dimension]]
            rows=[r for r in rows if type(category_of(r)) is type(category) and category_of(r)==category]
        fields=[{'key':key,'label':label,'type':kind} for key,label,kind in ([('id','記錄編號','count'),('sale_date','銷售日期','text'),('customer_name','客戶','text'),('product_name','產品','text'),('unit','單位','text'),('quantity','數量','decimal'),('amount','金額','currency')] if group=='sales' else [('id','記錄編號','count'),('name','任務名稱','text'),('start_date','開始日期','text'),('end_date','結束日期','text'),('status','狀態識別碼','text'),('progress','進度百分比','number')])]
        for field in fields:
            if field['key']=='quantity':field['precision']=3
        return {'rows':rows,'fields':fields,'total':len(rows),'recordIdField':'id','context':{'entity':'sales' if group=='sales' else 'gantt_tasks'},'version':request.version,'summary':{'amount':text(sum((Decimal(r['amount']) for r in rows),Decimal(0)),'.01')} if group=='sales' else {}}
    return router
