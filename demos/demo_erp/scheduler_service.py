"""Minimal equipment fixture and validation, consumed by the ERP's existing CRUD."""
import re
from datetime import datetime,date,time,timedelta
from zoneinfo import ZoneInfo
from fastapi import APIRouter,HTTPException
from pydantic import BaseModel,ConfigDict,Field
from typing import Literal

ZONE=ZoneInfo('Asia/Taipei')
SELECT='''SELECT s.*,r.name AS resource_name,t.name AS task_name FROM scheduler_schedules s
          JOIN scheduler_resources r ON r.id=s.resource_id LEFT JOIN gantt_tasks t ON t.id=s.task_id'''


class Schedule(BaseModel):
    model_config=ConfigDict(extra='forbid')
    resource_id:int=Field(gt=0,strict=True)
    task_id:int|None=Field(default=None,gt=0,strict=True)
    title:str=Field(min_length=1,max_length=160)
    starts_at:str
    ends_at:str
    all_day:bool=Field(default=False,strict=True)
    status:str=Field(default='planned',max_length=80)
    color:str=Field(default='',pattern=r'^(?:#[0-9a-fA-F]{6})?$')
    revision:int|None=Field(default=None,ge=1,strict=True)
    conflict_policy:Literal['allow','reject']='allow'


class Placement(BaseModel):
    model_config=ConfigDict(extra='forbid')
    resource_id:int=Field(gt=0,strict=True)
    starts_at:str
    ends_at:str
    revision:int=Field(ge=1,strict=True)
    action:Literal['move','resize-start','resize-end']='move'
    conflict_policy:Literal['allow','reject']='allow'


def interval(start,end,all_day):
    try:
        def parse(value):
            if all_day:
                if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',value):raise ValueError()
                return datetime.combine(date.fromisoformat(value),time(),ZONE)
            if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})',value):raise ValueError()
            if not value.endswith('Z') and (int(value[-5:-3])>23 or int(value[-2:])>59):raise ValueError()
            parsed=datetime.fromisoformat(value.replace('Z','+00:00'))
            if parsed.utcoffset() is None:raise ValueError()
            return parsed
        a,b=parse(start),parse(end)
        if b<=a:raise ValueError()
        return a.timestamp(),b.timestamp()
    except (ValueError,TypeError,OverflowError):raise HTTPException(422,'起訖時間無效；結束須晚於開始，時間排程須含明確時區，全天排程使用日期。')


def prepare(db,values,previous=None):
    """Called inside the existing save() transaction. Placement fields stay atomic."""
    values=dict(values);expected=values.pop('revision',None);policy=values.pop('conflict_policy','allow');action=values.pop('action',None)
    if previous is not None and expected!=previous['revision']:raise HTTPException(409,'排程已由其他操作更新，請重新整理後再試。')
    combined={**(previous or {}),**values};start,end=interval(combined['starts_at'],combined['ends_at'],bool(combined['all_day']))
    if not db.execute('SELECT 1 FROM scheduler_resources WHERE id=?',(combined['resource_id'],)).fetchone():raise HTTPException(422,'所選資源已不存在。')
    if combined.get('task_id') is not None and not db.execute('SELECT 1 FROM gantt_tasks WHERE id=?',(combined['task_id'],)).fetchone():raise HTTPException(422,'所選關聯任務已不存在。')
    if action=='move' and previous:
        old_start,old_end=interval(previous['starts_at'],previous['ends_at'],bool(previous['all_day']))
        if abs((end-start)-(old_end-old_start))>.0005:raise HTTPException(422,'移動排程須保留原有持續時間。')
    if policy=='reject':
        for row in db.execute('SELECT * FROM scheduler_schedules WHERE resource_id=?',(combined['resource_id'],)):
            if previous and row['id']==previous['id']:continue
            other_start,other_end=interval(row['starts_at'],row['ends_at'],bool(row['all_day']))
            if start<other_end and other_start<end:raise HTTPException(409,f"此示範已選擇拒絕重疊模式，與排程 #{row['id']} 時間重疊。")
    values['revision']=previous['revision']+1 if previous else 1
    return values


def initialize(database):
    with database() as db:
        db.execute('BEGIN IMMEDIATE')
        fresh=not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='scheduler_resources'").fetchone()
        db.execute('''CREATE TABLE IF NOT EXISTS scheduler_resources (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,category TEXT NOT NULL,color TEXT NOT NULL)''')
        db.execute('''CREATE TABLE IF NOT EXISTS scheduler_schedules (id INTEGER PRIMARY KEY AUTOINCREMENT,
          resource_id INTEGER NOT NULL REFERENCES scheduler_resources(id) ON DELETE RESTRICT,
          task_id INTEGER REFERENCES gantt_tasks(id) ON DELETE RESTRICT,title TEXT NOT NULL,
          starts_at TEXT NOT NULL,ends_at TEXT NOT NULL,all_day INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL,color TEXT NOT NULL DEFAULT '',revision INTEGER NOT NULL DEFAULT 1)''')
        if fresh:
            for index,letter in enumerate('ABCD'):
                db.execute('INSERT INTO scheduler_resources(name,category,color) VALUES(?,?,?)',(f'設備 {letter}','加工設備' if index<2 else '檢測設備',['#2563eb','#15803d','#a16207','#7c3aed'][index]))
            ids=[row['id'] for row in db.execute('SELECT id FROM scheduler_resources ORDER BY id')]
            tasks=[row['id'] for row in db.execute('SELECT id FROM gantt_tasks ORDER BY id LIMIT 8')]
            today=datetime.now(ZONE).date();tomorrow=today+timedelta(days=1)
            next_month=(today.replace(day=28)+timedelta(days=4)).replace(day=1);last=next_month-timedelta(days=1)
            def timed(day,hour,minute=0):return datetime.combine(day,time(hour,minute),ZONE).isoformat()
            examples=[(0,'上午加工',timed(today,8,30),timed(today,10,30),False,'planned'),(0,'重疊檢測',timed(today,9,30),timed(today,11),False,'active'),(0,'接續作業',timed(today,10,30),timed(today,12),False,'blocked'),(1,'同步加工',timed(today,8,30),timed(today,10,30),False,'active'),(1,'相鄰不重疊',timed(today,10,30),timed(today,12),False,'done'),(2,'跨日檢測',timed(today,22,30),timed(tomorrow,1,30),False,'planned'),(3,'跨月檢測',timed(last,22),timed(next_month,1,30),False,'planned'),(3,'全天保養',today.isoformat(),(today+timedelta(days=2)).isoformat(),True,'active')]
            for index,(resource,title,start,end,all_day,status) in enumerate(examples):
                task=tasks[index%len(tasks)] if tasks else None
                db.execute('INSERT INTO scheduler_schedules(resource_id,task_id,title,starts_at,ends_at,all_day,status) VALUES(?,?,?,?,?,?,?)',(ids[resource],task,title,start,end,int(all_day),status))


def create_router(database,save):
    initialize(database);router=APIRouter()
    @router.get('/api/scheduler/data')
    def data():
        with database() as db:
            resources=[dict(row) for row in db.execute('SELECT * FROM scheduler_resources ORDER BY id')]
            schedules=[{**dict(row),'all_day':bool(row['all_day'])} for row in db.execute(SELECT+' ORDER BY s.id')]
        return {'resources':resources,'schedules':schedules,'timeZone':'Asia/Taipei','conflictPolicy':'重疊預設允許；時間區間為[start,end)。'}
    @router.patch('/api/scheduler_schedules/{record_id}/placement')
    def placement(record_id:int,value:Placement):return save('scheduler_schedules',value.model_dump(),record_id)
    return router
