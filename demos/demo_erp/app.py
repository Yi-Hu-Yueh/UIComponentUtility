"""Run from the project root: python -m uvicorn demos.demo_erp.app:app --port 8010.

SQLite stores decimal values as text. All writes and amount calculations belong
to this ERP; the independently copied lookup component is read-only.
"""
import os
import json
import sqlite3
from datetime import date, timedelta
from contextlib import contextmanager
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator, model_validator

ROOT = Path(__file__).resolve().parents[2]
DB_PATH = Path(os.environ.get('ERP_DB_PATH', str(Path(__file__).with_name('erp.sqlite3'))))
app = FastAPI(title='Independent demonstration ERP')


@contextmanager
def database():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute('PRAGMA foreign_keys=ON')
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def initialize():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with database() as db:
        db.executescript('''
          CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL, contact TEXT NOT NULL, telephone TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL, unit TEXT NOT NULL, reference_price TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS sales (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
            product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
            unit TEXT NOT NULL, unit_price TEXT NOT NULL, quantity TEXT NOT NULL, amount TEXT NOT NULL,
            sale_date TEXT);
          CREATE TABLE IF NOT EXISTS initialization (version INTEGER PRIMARY KEY);
          CREATE TABLE IF NOT EXISTS sales_notes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
            note TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS customer_products (
            customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
            product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
            PRIMARY KEY (customer_id, product_id));
          CREATE TABLE IF NOT EXISTS conditional_examples (
            id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, payload TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS gantt_tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
            start_date TEXT NOT NULL, end_date TEXT NOT NULL,
            progress REAL NOT NULL, status TEXT NOT NULL, group_key TEXT NOT NULL);
        ''')
        if 'sale_date' not in {row['name'] for row in db.execute('PRAGMA table_info(sales)')}:
            # Historical records had no date: preserve NULL rather than inventing one.
            db.execute('ALTER TABLE sales ADD COLUMN sale_date TEXT')
        if not db.execute('SELECT 1 FROM initialization WHERE version=1').fetchone():
            # Fictional seed records are persisted once, never substituted in JavaScript.
            db.executemany('INSERT INTO customers(number,name,contact,telephone) VALUES(?,?,?,?)',
                           [(f'C{i:03}', f'Demo Customer {i:02}', f'Contact {i:02}', f'02-5550-{i:04}') for i in range(1, 25)])
            db.executemany('INSERT INTO products(number,name,unit,reference_price) VALUES(?,?,?,?)',
                           [(f'P{i:03}', f'Demo Product {i:02}', 'box' if i % 2 else 'piece', f'{Decimal(i) * Decimal("12.35"):.2f}') for i in range(1, 25)])
            db.execute('INSERT INTO initialization VALUES(1)')
        if not db.execute('SELECT 1 FROM initialization WHERE version=2').fetchone():
            customers = db.execute('SELECT id FROM customers ORDER BY id LIMIT 2').fetchall()
            product = db.execute('SELECT id,unit,reference_price FROM products ORDER BY id LIMIT 1').fetchone()
            if product:
                for customer in customers:
                    for index in range(2):
                        sale_id = db.execute('INSERT INTO sales(customer_id,product_id,unit,unit_price,quantity,amount) VALUES(?,?,?,?,?,?)',
                                             (customer['id'], product['id'], product['unit'], product['reference_price'], '1.000', product['reference_price'])).lastrowid
                        db.execute('INSERT INTO sales_notes(sale_id,note) VALUES(?,?)', (sale_id, f'三層示範備註 {index + 1}'))
            db.execute('INSERT INTO initialization VALUES(2)')
        if not db.execute('SELECT 1 FROM initialization WHERE version=3').fetchone():
            today = date.today()
            rows = []
            for index in range(36):
                start = today + timedelta(days=-150 + index * 8)
                status = ['pending', 'active', 'blocked', 'done'][index % 4]
                progress = {'pending': 0, 'active': 35, 'blocked': 60, 'done': 100}[status]
                rows.append((f'示範任務 {index + 1:02}', start.isoformat(), (start + timedelta(days=index % 12)).isoformat(), progress, status, 'ABCD'[index % 4]))
            rows.extend([
                ('單日任務', today.isoformat(), today.isoformat(), 50, 'active', 'A'),
                ('跨月任務', date(today.year, 1, 29).isoformat(), date(today.year, 2, 3).isoformat(), 75, 'active', 'B'),
                ('跨年任務', date(today.year, 12, 28).isoformat(), date(today.year + 1, 1, 4).isoformat(), 20, 'active', 'C'),
            ])
            db.executemany('INSERT INTO gantt_tasks(name,start_date,end_date,progress,status,group_key) VALUES(?,?,?,?,?,?)', rows)
            db.execute('INSERT INTO initialization VALUES(3)')
        if not db.execute('SELECT 1 FROM initialization WHERE version=4').fetchone():
            customers = db.execute('SELECT id FROM customers ORDER BY id LIMIT 2').fetchall()
            products = db.execute('SELECT id,unit,reference_price FROM products ORDER BY id LIMIT 2').fetchall()
            if customers and products:
                today = date.today()
                month_index = today.year * 12 + today.month - 1
                for offset in range(3):
                    year, month = divmod(month_index - offset, 12)
                    for index, product in enumerate(products):
                        quantity = Decimal(offset + index + 1)
                        amount = (Decimal(product['reference_price']) * quantity).quantize(Decimal('.01'), rounding=ROUND_HALF_UP)
                        db.execute('INSERT INTO sales(customer_id,product_id,unit,unit_price,quantity,amount,sale_date) VALUES(?,?,?,?,?,?,?)',
                                   (customers[index % len(customers)]['id'],product['id'],product['unit'],product['reference_price'],format(quantity,'.3f'),format(amount,'.2f'),date(year,month+1,10+index).isoformat()))
            db.execute('INSERT INTO initialization VALUES(4)')


initialize()


def decimal_text(value, places, *, positive=False):
    try:
        number = Decimal(str(value))
        if not number.is_finite() or number < 0 or number > Decimal('999999999') or (positive and number == 0):
            raise ValueError('Number outside supported range')
        rounded = number.quantize(Decimal(places), rounding=ROUND_HALF_UP)
        if number != rounded:
            raise ValueError(f'Use at most {abs(Decimal(places).as_tuple().exponent)} decimal places')
        return format(rounded, 'f')
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(str(exc) or 'Invalid decimal number') from exc


class Customer(BaseModel):
    number: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=120)
    contact: str = Field(default='', max_length=120)
    telephone: str = Field(default='', max_length=40)

    @field_validator('number', 'name', 'contact', 'telephone', mode='before')
    @classmethod
    def trim(cls, value):
        return value.strip() if isinstance(value, str) else value


class GanttTask(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    start_date: date
    end_date: date
    progress: float = Field(ge=0, le=100, allow_inf_nan=False)
    status: str = Field(default='', max_length=80)
    group_key: str = Field(default='', max_length=80)

    @field_validator('name', 'status', 'group_key', mode='before')
    @classmethod
    def trim(cls, value):
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode='after')
    def valid_range(self):
        if self.end_date < self.start_date:
            raise ValueError('結束日期不可早於開始日期。')
        return self


class TaskCategoryChange(BaseModel):
    field: Literal['status', 'group_key']
    value: str = Field(max_length=80)
    previous: str = Field(max_length=80)


class Product(BaseModel):
    number: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=120)
    unit: str = Field(min_length=1, max_length=30)
    reference_price: str

    @field_validator('number', 'name', 'unit', mode='before')
    @classmethod
    def trim(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator('reference_price')
    @classmethod
    def price(cls, value):
        return decimal_text(value, '.01')


class Sale(BaseModel):
    sale_date: date | None = None
    customer_id: int = Field(gt=0)
    product_id: int = Field(gt=0)
    unit: str = Field(min_length=1, max_length=30)
    unit_price: str
    quantity: str

    @field_validator('unit')
    @classmethod
    def trim_unit(cls, value):
        value = value.strip()
        if not value:
            raise ValueError('Unit is required')
        return value

    @field_validator('unit_price')
    @classmethod
    def price(cls, value):
        return decimal_text(value, '.01')

    @field_validator('quantity')
    @classmethod
    def quantity_value(cls, value):
        return decimal_text(value, '.001', positive=True)


class SalesNote(BaseModel):
    sale_id: int = Field(gt=0)
    note: str = Field(min_length=1, max_length=500)

    @field_validator('note', mode='before')
    @classmethod
    def trim(cls, value):
        return value.strip() if isinstance(value, str) else value


class ProductRelationships(BaseModel):
    product_ids: list[Annotated[int, Field(strict=True, gt=0)]]


class ConditionalExample(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    text_value: str = ''
    number_value: str = ''
    boolean_value: bool = Field(default=False, strict=True)
    date_value: date | None = None
    dropdown_value: str = 'basic'
    radio_value: str = ''
    multiple_value: list[str] = Field(default_factory=list)
    single_note: str = ''
    and_note: str = ''
    or_note: str = ''
    number_note: str = ''
    date_note: str = ''
    multiple_note: str = ''
    null_note: str = ''

    @field_validator('title', mode='before')
    @classmethod
    def trim(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator('number_value')
    @classmethod
    def finite_number(cls, value):
        if value == '':
            return value
        try:
            if not Decimal(value).is_finite():
                raise ValueError('請輸入有限數字。')
        except InvalidOperation as exc:
            raise ValueError('數字格式無效。') from exc
        return value


@app.get('/api/relationships/customers/{customer_id}/products')
def customer_products(customer_id: int):
    with database() as db:
        db.execute('BEGIN')
        if not db.execute('SELECT 1 FROM customers WHERE id=?', (customer_id,)).fetchone():
            raise HTTPException(404, '找不到客戶記錄。')
        return {'records': [dict(row) for row in db.execute('SELECT * FROM products ORDER BY number,id')],
                'associatedIds': [row[0] for row in db.execute('SELECT product_id FROM customer_products WHERE customer_id=? ORDER BY product_id', (customer_id,))]}


@app.put('/api/relationships/customers/{customer_id}/products')
def save_customer_products(customer_id: int, value: ProductRelationships):
    # Replace one parent's complete relationship set atomically; never alter other parents.
    ids = sorted(set(value.product_ids))
    with database() as db:
        db.execute('BEGIN IMMEDIATE')
        if not db.execute('SELECT 1 FROM customers WHERE id=?', (customer_id,)).fetchone():
            raise HTTPException(404, '找不到客戶記錄。')
        known_ids = {row[0] for row in db.execute('SELECT id FROM products')}
        if not set(ids).issubset(known_ids):
            raise HTTPException(409, '部分產品已不存在，請重新載入後再選取。')
        db.execute('DELETE FROM customer_products WHERE customer_id=?', (customer_id,))
        db.executemany('INSERT INTO customer_products(customer_id,product_id) VALUES(?,?)', [(customer_id, product_id) for product_id in ids])
    return {'associatedIds': ids}


FIELDS = {
    'scheduler_resources': ['id', 'name', 'category', 'color'],
    'scheduler_schedules': ['id','resource_id','task_id','title','starts_at','ends_at','all_day','status','color','revision','resource_name','task_name'],
    'gantt_tasks': ['id', 'name', 'start_date', 'end_date', 'progress', 'status', 'group_key'],
    'conditional_examples': ['id', 'title', 'payload'],
    'sales_notes': ['id', 'sale_id', 'note'],
    'customers': ['id', 'number', 'name', 'contact', 'telephone'],
    'products': ['id', 'number', 'name', 'unit', 'reference_price'],
    'sales': ['id', 'customer_id', 'product_id', 'customer_name', 'product_name', 'unit', 'unit_price', 'quantity', 'amount', 'sale_date'],
}
SALES_SELECT = '''SELECT s.*, c.name AS customer_name, p.name AS product_name
                  FROM sales s JOIN customers c ON c.id=s.customer_id
                  JOIN products p ON p.id=s.product_id'''

from demos.demo_erp.pivot_service import create_router
app.include_router(create_router(database, SALES_SELECT))
from demos.demo_erp.image_hotspot_service import create_router as create_hotspot_router
app.include_router(create_hotspot_router(database))
from demos.demo_erp import audit_service
app.include_router(audit_service.create_router(database))
from demos.demo_erp import scheduler_service
app.include_router(scheduler_service.create_router(database, lambda entity, values, record_id=None: save(entity, values, record_id)))
from demos.demo_erp import kpi_service
app.include_router(kpi_service.create_router(database, SALES_SELECT))
from demos.demo_erp import image_annotation_service
app.include_router(image_annotation_service.create_router(database))


@app.get('/api/statistics/sales/summary')
def sales_statistics(start_date: date | None = None, end_date: date | None = None):
    if start_date and end_date and start_date > end_date:
        raise HTTPException(422, '開始日期不可晚於結束日期。')
    clauses, parameters = [], []
    if start_date:
        clauses.append('s.sale_date>=?')
        parameters.append(start_date.isoformat())
    if end_date:
        clauses.append('s.sale_date<=?')
        parameters.append(end_date.isoformat())
    with database() as db:
        rows = [dict(row) for row in db.execute(SALES_SELECT + (' WHERE ' + ' AND '.join(clauses) if clauses else '') + ' ORDER BY s.id', parameters)]
    # Decimal aggregation belongs to this ERP; the chart receives ready-to-display values.
    def aggregate(field, label_field, prefix):
        buckets = {}
        for row in rows:
            identity = row[field] if field != 'month' else (row['sale_date'][:7] if row['sale_date'] else 'undated')
            label = row[label_field] if label_field else ('未註記日期' if identity == 'undated' else identity)
            item = buckets.setdefault(identity, {'key':f'{prefix}:{identity}', 'label':label, 'amount':Decimal(0), 'record_ids':[]})
            item['amount'] += Decimal(row['amount'])
            item['record_ids'].append(row['id'])
        return [{**item, 'amount':format(item['amount'],'.2f')} for _, item in sorted(buckets.items(),key=lambda pair:str(pair[0]))]
    customers = aggregate('customer_id','customer_name','c')
    products = aggregate('product_id','product_name','p')
    months = aggregate('month',None,'m')
    product_names = {row['product_id']:row['product_name'] for row in rows}
    series = [{'id':identity,'field':f'p_{identity}','label':label,'recordIdsField':f'ids_{identity}'} for identity,label in sorted(product_names.items())]
    stacked = []
    for month in months:
        item = {'key':month['key'],'label':month['label'],'record_ids':month['record_ids']}
        for product in series:
            related = [row for row in rows if row['id'] in month['record_ids'] and row['product_id'] == product['id']]
            item[product['field']] = format(sum((Decimal(row['amount']) for row in related),Decimal(0)),'.2f')
            item[product['recordIdsField']] = [row['id'] for row in related]
        stacked.append(item)
    return {'sourceRows':rows,'totalAmount':format(sum((Decimal(row['amount']) for row in rows),Decimal(0)),'.2f'),
            'charts':{'customer':customers,'product':products,'month':months,'stacked':stacked},'productSeries':series,
            'datePolicy':'未填日期的既有記錄歸入「未註記日期」；套用日期範圍時不納入。'}


def known(entity):
    if entity not in FIELDS:
        raise HTTPException(404, 'Unknown maintenance operation')


@app.get('/api/{entity}')
def list_records(entity: str, search: str = Query('', max_length=200), search_fields: str = '',
                 sort: str = 'id', direction: str = 'asc', page: int = Query(1, ge=1),
                 page_size: int = Query(10, ge=1, le=100), parent_id: int | None = Query(None, gt=0)):
    known(entity)
    fields = search_fields.split(',') if search_fields else [field for field in FIELDS[entity] if field != 'id']
    if sort not in FIELDS[entity] or direction not in ('asc', 'desc') or any(field not in FIELDS[entity] for field in fields):
        raise HTTPException(422, 'Unsupported sort or search field')
    base = SALES_SELECT if entity == 'sales' else scheduler_service.SELECT if entity == 'scheduler_schedules' else f'SELECT * FROM {entity}'
    where = ''
    parameters = []
    if search:
        where = ' WHERE ' + ' OR '.join(f'CAST("{field}" AS TEXT) LIKE ? ESCAPE \'\\\'' for field in fields)
        escaped = search.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
        parameters = [f'%{escaped}%'] * len(fields)
    if parent_id is not None:
        parent_field = {'sales': 'customer_id', 'sales_notes': 'sale_id'}.get(entity)
        if not parent_field:
            raise HTTPException(422, '此資料不支援父記錄篩選。')
        where = (f' WHERE ({where[7:]}) AND ' if where else ' WHERE ') + f'{parent_field}=?'
        parameters.append(parent_id)
    # Field names and direction are allowlisted; only values are supplied by callers.
    with database() as db:
        source = f'({base}) AS records'
        total = db.execute(f'SELECT COUNT(*) FROM {source}{where}', parameters).fetchone()[0]
        expression = f'CAST("{sort}" AS NUMERIC)' if sort in ('reference_price', 'unit_price', 'quantity', 'amount') else f'"{sort}"'
        rows = db.execute(f'SELECT * FROM {source}{where} ORDER BY {expression} {direction}, id ASC LIMIT ? OFFSET ?',
                          [*parameters, page_size, (page - 1) * page_size]).fetchall()
        return {'rows': [dict(row) for row in rows], 'total': total}


@app.get('/api/{entity}/{record_id}')
def read_record(entity: str, record_id: int):
    known(entity)
    with database() as db:
        query = (SALES_SELECT if entity == 'sales' else scheduler_service.SELECT) + ' WHERE s.id=?' if entity in ('sales','scheduler_schedules') else f'SELECT * FROM {entity} WHERE id=?'
        row = db.execute(query, (record_id,)).fetchone()
        if row is None:
            raise HTTPException(404, 'Record not found')
        return dict(row)


def save(entity, values, record_id=None):
    if entity == 'sales':
        values['amount'] = format((Decimal(values['unit_price']) * Decimal(values['quantity'])).quantize(Decimal('.01'), rounding=ROUND_HALF_UP), '.2f')
    with database() as db:
        audited = entity in audit_service.FIELDS
        previous = None
        if audited or entity == 'scheduler_schedules':
            db.execute('BEGIN IMMEDIATE')
            if record_id is not None:
                row = db.execute(f'SELECT * FROM {entity} WHERE id=?', (record_id,)).fetchone()
                if row is None:
                    raise HTTPException(404, 'Record not found')
                previous = dict(row)
        if entity == 'scheduler_schedules':
            values = scheduler_service.prepare(db, values, previous)
        try:
            if record_id is None:
                columns = ','.join(values)
                cursor = db.execute(f'INSERT INTO {entity} ({columns}) VALUES ({",".join("?" for _ in values)})', list(values.values()))
                record_id = cursor.lastrowid
            else:
                cursor = db.execute(f'UPDATE {entity} SET {",".join(f"{key}=?" for key in values)} WHERE id=?', [*values.values(), record_id])
                if cursor.rowcount == 0:
                    raise HTTPException(404, 'Record not found')
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, 'Duplicate number or selected record no longer exists') from exc
        if audited:
            persisted = dict(db.execute(f'SELECT * FROM {entity} WHERE id=?', (record_id,)).fetchone())
            try:
                audit_service.capture(db, entity, record_id, previous, persisted)
            except sqlite3.Error as exc:
                raise HTTPException(500, '稽核紀錄寫入失敗，整筆異動已回復。') from exc
    return read_record(entity, record_id)


@app.post('/api/customers', status_code=201)
def create_customer(value: Customer): return save('customers', value.model_dump())


@app.post('/api/scheduler_schedules', status_code=201)
def create_schedule(value: scheduler_service.Schedule): return save('scheduler_schedules', value.model_dump())


@app.put('/api/scheduler_schedules/{record_id}')
def update_schedule(record_id: int, value: scheduler_service.Schedule): return save('scheduler_schedules', value.model_dump(), record_id)


@app.post('/api/gantt_tasks', status_code=201)
def create_gantt_task(value: GanttTask): return save('gantt_tasks', value.model_dump(mode='json'))


@app.put('/api/gantt_tasks/{record_id}')
def update_gantt_task(record_id: int, value: GanttTask): return save('gantt_tasks', value.model_dump(mode='json'), record_id)


@app.patch('/api/gantt_tasks/{record_id}/category')
def move_task_category(record_id: int, change: TaskCategoryChange):
    # Field names are allowlisted by the request model; no workflow transitions are imposed.
    with database() as db:
        db.execute('BEGIN IMMEDIATE')
        row = db.execute('SELECT * FROM gantt_tasks WHERE id=?', (record_id,)).fetchone()
        if row is None:
            raise HTTPException(404, '記錄已不存在，請重新載入。')
        if row[change.field] != change.previous:
            raise HTTPException(409, '記錄已由其他操作更新，請重新載入。')
        db.execute(f'UPDATE gantt_tasks SET {change.field}=? WHERE id=?', (change.value, record_id))
        saved = dict(db.execute('SELECT * FROM gantt_tasks WHERE id=?', (record_id,)).fetchone())
    return saved


def save_conditional_example(value, record_id=None):
    return save('conditional_examples', {'title': value.title, 'payload': json.dumps(value.model_dump(mode='json'), ensure_ascii=False)}, record_id)


@app.post('/api/conditional_examples', status_code=201)
def create_conditional_example(value: ConditionalExample): return save_conditional_example(value)


@app.put('/api/conditional_examples/{record_id}')
def update_conditional_example(record_id: int, value: ConditionalExample): return save_conditional_example(value, record_id)


@app.put('/api/customers/{record_id}')
def update_customer(record_id: int, value: Customer): return save('customers', value.model_dump(), record_id)


@app.post('/api/products', status_code=201)
def create_product(value: Product): return save('products', value.model_dump())


@app.put('/api/products/{record_id}')
def update_product(record_id: int, value: Product): return save('products', value.model_dump(), record_id)


@app.post('/api/sales', status_code=201)
def create_sale(value: Sale): return save('sales', value.model_dump(mode='json'))


@app.post('/api/sales_notes', status_code=201)
def create_sales_note(value: SalesNote): return save('sales_notes', value.model_dump())


@app.put('/api/sales_notes/{record_id}')
def update_sales_note(record_id: int, value: SalesNote): return save('sales_notes', value.model_dump(), record_id)


@app.put('/api/sales/{record_id}')
def update_sale(record_id: int, value: Sale):
    values = value.model_dump(mode='json')
    if 'sale_date' not in value.model_fields_set:
        values['sale_date'] = read_record('sales', record_id)['sale_date']
    return save('sales', values, record_id)


@app.delete('/api/{entity}/{record_id}', status_code=204)
def delete_record(entity: str, record_id: int):
    known(entity)
    with database() as db:
        audited = entity in audit_service.FIELDS
        previous = None
        if audited:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute(f'SELECT * FROM {entity} WHERE id=?', (record_id,)).fetchone()
            if row is None:
                raise HTTPException(404, 'Record not found')
            previous = dict(row)
        try:
            if db.execute(f'DELETE FROM {entity} WHERE id=?', (record_id,)).rowcount == 0:
                raise HTTPException(404, 'Record not found')
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, 'This record is used by a sales record') from exc
        if audited:
            try:
                audit_service.capture(db, entity, record_id, previous, None)
            except sqlite3.Error as exc:
                raise HTTPException(500, '稽核紀錄寫入失敗，整筆異動已回復。') from exc


@app.get('/')
def home(): return RedirectResponse('/catalog.html')


@app.get('/catalog.html')
def catalog(): return FileResponse(ROOT / 'catalog.html')


app.mount('/components', StaticFiles(directory=ROOT / 'components'), name='components')
app.mount('/component-tests', StaticFiles(directory=ROOT / 'tests/lookup-dialog/public', html=True), name='component-tests')
app.mount('/dual-list-tests', StaticFiles(directory=ROOT / 'tests/dual-list/public', html=True), name='dual-list-tests')
app.mount('/conditional-field-tests', StaticFiles(directory=ROOT / 'tests/conditional-field/public', html=True), name='conditional-field-tests')
app.mount('/gantt-tests', StaticFiles(directory=ROOT / 'tests/gantt/public', html=True), name='gantt-tests')
app.mount('/statistical-chart-tests', StaticFiles(directory=ROOT / 'tests/statistical-chart/public', html=True), name='statistical-chart-tests')
app.mount('/kanban-tests', StaticFiles(directory=ROOT / 'tests/kanban/public', html=True), name='kanban-tests')
# Only public UI files are served; SQLite databases and Python source are not exposed.
app.mount('/demos/demo_erp', StaticFiles(directory=Path(__file__).with_name('public'), html=True), name='erp-ui')
