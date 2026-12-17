"""Independent entry point: python -m uvicorn verification.portable_app.app:app --port 8011.

This application only serves its own public directory and its own database.
It can be copied out of this repository and started from its own directory with
python -m uvicorn app:app --port 8011.
"""
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

HERE = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get('PORTABLE_DB_PATH', str(HERE / 'equipment.sqlite3')))
app = FastAPI(title='Independent equipment maintenance')


@contextmanager
def database():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def initialize():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with database() as db:
        db.executescript('''
          CREATE TABLE IF NOT EXISTS locations (
            id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL,
            label TEXT NOT NULL, zone TEXT NOT NULL, capacity INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS equipment (
            id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT UNIQUE NOT NULL,
            label TEXT NOT NULL, location_id INTEGER NOT NULL REFERENCES locations(id));
          CREATE TABLE IF NOT EXISTS initialization (version INTEGER PRIMARY KEY);
        ''')
        if not db.execute('SELECT 1 FROM initialization').fetchone():
            db.executemany('INSERT INTO locations(code,label,zone,capacity) VALUES(?,?,?,?)',
                           [(f'R{i:02}', f'Equipment Room {i:02}', 'East' if i % 2 else 'West', 10 + i) for i in range(1, 17)])
            db.execute('INSERT INTO initialization VALUES(1)')


initialize()


@app.get('/api/locations')
def locations(search: str = Query('', max_length=200), search_fields: str = 'code,label,zone',
              sort: str = 'code', direction: str = 'asc', page: int = Query(1, ge=1),
              page_size: int = Query(5, ge=1, le=100)):
    fields = search_fields.split(',')
    allowed = {'id', 'code', 'label', 'zone', 'capacity'}
    if sort not in allowed or direction not in {'asc', 'desc'} or any(f not in allowed for f in fields):
        raise HTTPException(422, 'Invalid lookup fields')
    escaped = search.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
    where = ' WHERE ' + ' OR '.join(f'CAST({f} AS TEXT) LIKE ? ESCAPE \'\\\'' for f in fields)
    parameters = [f'%{escaped}%'] * len(fields)
    with database() as db:
        total = db.execute('SELECT COUNT(*) FROM locations' + where, parameters).fetchone()[0]
        rows = db.execute(f'SELECT * FROM locations{where} ORDER BY {sort} {direction}, id ASC LIMIT ? OFFSET ?',
                          [*parameters, page_size, (page - 1) * page_size]).fetchall()
        return {'rows': [dict(row) for row in rows], 'total': total}


SELECT_EQUIPMENT = '''SELECT e.*, l.label AS location_label, l.zone, l.capacity
                      FROM equipment e JOIN locations l ON l.id=e.location_id'''


@app.get('/api/equipment')
def equipment():
    with database() as db:
        return [dict(row) for row in db.execute(SELECT_EQUIPMENT + ' ORDER BY e.id DESC')]


@app.get('/api/equipment/{record_id}')
def get_equipment(record_id: int):
    with database() as db:
        row = db.execute(SELECT_EQUIPMENT + ' WHERE e.id=?', (record_id,)).fetchone()
        if row is None:
            raise HTTPException(404, 'Equipment not found')
        return dict(row)


class Equipment(BaseModel):
    tag: str = Field(min_length=1, max_length=40)
    label: str = Field(min_length=1, max_length=120)
    location_id: int = Field(gt=0)

    @field_validator('tag', 'label', mode='before')
    @classmethod
    def trim(cls, value):
        return value.strip() if isinstance(value, str) else value


def save(value, record_id=None):
    with database() as db:
        try:
            if record_id is None:
                record_id = db.execute('INSERT INTO equipment(tag,label,location_id) VALUES(?,?,?)',
                                       (value.tag, value.label, value.location_id)).lastrowid
            elif db.execute('UPDATE equipment SET tag=?,label=?,location_id=? WHERE id=?',
                            (value.tag, value.label, value.location_id, record_id)).rowcount == 0:
                raise HTTPException(404, 'Equipment not found')
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, 'Duplicate tag or unavailable location') from exc
    return get_equipment(record_id)


@app.post('/api/equipment', status_code=201)
def create_equipment(value: Equipment): return save(value)


@app.put('/api/equipment/{record_id}')
def update_equipment(record_id: int, value: Equipment): return save(value, record_id)


@app.delete('/api/equipment/{record_id}', status_code=204)
def delete_equipment(record_id: int):
    with database() as db:
        if db.execute('DELETE FROM equipment WHERE id=?', (record_id,)).rowcount == 0:
            raise HTTPException(404, 'Equipment not found')


app.mount('/', StaticFiles(directory=HERE / 'public', html=True), name='independent-ui')
