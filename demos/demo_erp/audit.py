"""Reusable transaction-local audit recorder. No commit, business SQL or identity guessing."""
import json
from datetime import datetime, timezone
from decimal import Decimal

DEFAULT_REDACT=frozenset({'password','password_hash','passwd','token','access_token','refresh_token','secret','api_key','authorization'})
REDACTED='[已遮蔽]'
MISSING=object()


def initialize(db):
    db.executescript('''CREATE TABLE IF NOT EXISTS audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, record_key TEXT NOT NULL,
      record_name TEXT NOT NULL, operation TEXT NOT NULL CHECK(operation IN ('CREATE','UPDATE','DELETE')),
      occurred_at TEXT NOT NULL, actor_key TEXT NOT NULL, actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL, authenticated INTEGER NOT NULL, source TEXT NOT NULL,
      changes TEXT NOT NULL, before_values TEXT NOT NULL, after_values TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS idx_audit_record ON audit_events(entity,record_key,occurred_at DESC,id DESC);''')


def key(value):
    if isinstance(value,bool) or not isinstance(value,(str,int)) or value=='':
        raise ValueError('稽核記錄識別碼必須是穩定字串或整數。')
    return json.dumps(value,ensure_ascii=False,separators=(',',':'))


def same(left,right):
    if left is MISSING or right is MISSING:return left is right
    if type(left) is not type(right):return False
    if isinstance(left,dict):return left.keys()==right.keys() and all(same(left[name],right[name]) for name in left)
    if isinstance(left,(list,tuple)):return len(left)==len(right) and all(same(a,b) for a,b in zip(left,right))
    return left==right


def cleaned(value,redact,exclude):
    if isinstance(value,dict):
        return {name:REDACTED if str(name).casefold() in redact else cleaned(item,redact,exclude) for name,item in value.items() if str(name).casefold() not in exclude}
    if isinstance(value,(list,tuple)):return [cleaned(item,redact,exclude) for item in value]
    if isinstance(value,Decimal):return format(value,'f')
    if isinstance(value,datetime):return value.isoformat()
    return value


def record_event(db,*,entity,record_id,before,after,fields,record_name,actor,source,
                 redact_fields=(),exclude_fields=(),relation_label=None):
    """Caller reads persisted snapshots and holds its business write transaction.

    Actor must come from the consuming ERP's authentication context. This helper
    never reads client headers/claims and never commits the caller's transaction.
    Missing snapshots/keys remain distinct from present null/empty/zero/false.
    """
    if not db.in_transaction:raise RuntimeError('稽核必須與業務寫入共用交易。')
    if before is None and after is None:raise ValueError('稽核缺少異動快照。')
    if not isinstance(actor,dict) or type(actor.get('authenticated')) is not bool:raise ValueError('必須明確提供操作者驗證狀態。')
    operation='CREATE' if before is None else 'DELETE' if after is None else 'UPDATE'
    previous={} if before is None else dict(before);current={} if after is None else dict(after)
    redact=DEFAULT_REDACT|{name.casefold() for name in redact_fields}|{name.casefold() for name,config in fields.items() if config.get('redact')}
    exclude={name.casefold() for name in exclude_fields}|{name.casefold() for name,config in fields.items() if config.get('exclude')}
    changes=[]
    for name in dict.fromkeys([*previous,*current]):
        if name.casefold() in exclude:continue
        old=previous.get(name,MISSING);new=current.get(name,MISSING)
        if same(old,new):continue
        info=fields.get(name,{})
        def tagged(value):
            if value is MISSING:return {'present':False}
            if name.casefold() in redact:return {'present':True,'value':REDACTED,'redacted':True}
            return {'present':True,'value':cleaned(value,redact,exclude)}
        change={'field':name,'label':info.get('label',name),'type':info.get('type','text'),'before':tagged(old),'after':tagged(new)}
        if info.get('currency'):change['currency']=info['currency']
        if relation_label and info.get('type')=='relation' and name.casefold() not in redact:
            for side,value in [('beforeLabel',old),('afterLabel',new)]:
                if value is not MISSING and value is not None:change[side]=relation_label(db,name,value)
        changes.append(change)
    if not changes:return None
    authenticated=actor['authenticated']
    actor_id=actor.get('id') if authenticated else None
    if authenticated and actor_id is None:raise ValueError('已驗證操作者必須提供真實識別碼。')
    actor_name=str(actor.get('name') or actor_id) if authenticated else '未驗證身分（示範無登入）'
    actor_key='actor:'+key(actor_id) if authenticated else 'unauthenticated'
    payload=(entity,key(record_id),record_name,operation,datetime.now(timezone.utc).isoformat(timespec='microseconds'),actor_key,
             json.dumps(actor_id,ensure_ascii=False),actor_name,int(authenticated),source,
             json.dumps(changes,ensure_ascii=False),json.dumps(cleaned(previous,redact,exclude),ensure_ascii=False),json.dumps(cleaned(current,redact,exclude),ensure_ascii=False))
    cursor=db.execute('INSERT INTO audit_events(entity,record_key,record_name,operation,occurred_at,actor_key,actor_id,actor_name,authenticated,source,changes,before_values,after_values) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',payload)
    return cursor.lastrowid


def event(row):
    return {'id':row['id'],'entity':row['entity'],'recordId':json.loads(row['record_key']),'recordName':row['record_name'],
            'operation':row['operation'],'timestamp':row['occurred_at'],'actorId':json.loads(row['actor_id']),
            'actorName':row['actor_name'],'authenticated':bool(row['authenticated']),'source':row['source'],
            'changes':json.loads(row['changes']),'previousValues':json.loads(row['before_values']),'newValues':json.loads(row['after_values'])}
