"""Demo-owned layout persistence; product maintenance remains in the existing ERP."""
import json
from typing import Literal
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr, model_validator

IMAGE_ID = 'warehouse-demo'
IMAGE = {'id': IMAGE_ID, 'src': '/demos/demo_erp/assets/warehouse-layout.svg', 'alt': '原創倉庫示意配置圖；僅供元件操作展示'}


class Hotspot(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, allow_inf_nan=False)
    id: StrictStr | StrictInt
    recordId: int | None = Field(default=None, gt=0)
    type: Literal['point', 'rect']
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    width: float | None = Field(default=None, gt=0, le=1)
    height: float | None = Field(default=None, gt=0, le=1)
    label: str = Field(default='', max_length=240)
    color: str = Field(default='#2563eb', pattern=r'^#[0-9a-fA-F]{6}$')
    backgroundColor: str = Field(default='#60a5fa', pattern=r'^#[0-9a-fA-F]{6}$')
    opacity: float = Field(default=.2, ge=0, le=1)
    description: str = Field(default='', max_length=4000)
    marker: str = Field(default='●', max_length=16)

    @model_validator(mode='after')
    def valid_geometry(self):
        if isinstance(self.id, str) and (not self.id or len(self.id) > 160):
            raise ValueError('熱點識別碼無效。')
        if self.type == 'rect' and (self.width is None or self.height is None or self.x + self.width > 1 + 1e-10 or self.y + self.height > 1 + 1e-10):
            raise ValueError('區域大小無效或超出圖片。')
        return self


class LayoutChange(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    revision: int = Field(ge=1)
    hotspots: list[Hotspot]

    @model_validator(mode='after')
    def unique_ids(self):
        keys = [(type(row.id), row.id) for row in self.hotspots]
        if len(keys) != len(set(keys)):
            raise ValueError('熱點識別碼不可重複。')
        return self


def create_router(database):
    router = APIRouter()
    with database() as db:
        db.execute('CREATE TABLE IF NOT EXISTS image_hotspot_layouts (image_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, hotspots TEXT NOT NULL)')
        if not db.execute('SELECT 1 FROM image_hotspot_layouts WHERE image_id=?', (IMAGE_ID,)).fetchone():
            products = [row['id'] for row in db.execute('SELECT id FROM products ORDER BY id LIMIT 2')]
            hotspots = []
            if products:
                hotspots = [
                    {'id':'location-a','recordId':products[0],'type':'point','x':.22,'y':.30,'label':'A 區商品位置','color':'#2563eb','marker':'●','description':'點選查看實際商品資料。'},
                    {'id':'location-b','recordId':products[-1],'type':'rect','x':.58,'y':.26,'width':.22,'height':.23,'label':'B 區商品範圍','color':'#15803d','backgroundColor':'#4ade80','opacity':.22,'description':'可在編輯模式拖移及調整區域大小。'},
                    {'id':'location-c','recordId':products[0],'type':'point','x':.29,'y':.69,'label':'同商品另一位置','color':'#a16207','marker':'◆','description':'同一商品可關聯多個熱點。'}]
            db.execute('INSERT INTO image_hotspot_layouts VALUES(?,?,?)', (IMAGE_ID,1,json.dumps(hotspots,ensure_ascii=False)))

    def read(db, image_id):
        row = db.execute('SELECT * FROM image_hotspot_layouts WHERE image_id=?', (image_id,)).fetchone()
        if not row:
            raise HTTPException(404,'找不到圖片配置。')
        return {'image': IMAGE, 'revision': row['revision'], 'hotspots': json.loads(row['hotspots'])}

    @router.get('/api/image-hotspot/layouts/{image_id}')
    def get_layout(image_id: str):
        with database() as db:
            return read(db,image_id)

    @router.put('/api/image-hotspot/layouts/{image_id}')
    def save_layout(image_id: str, value: LayoutChange):
        with database() as db:
            current = read(db,image_id)
            if current['revision'] != value.revision:
                raise HTTPException(409,'配置已由其他視窗更新；尚未儲存的變更已保留，請先取消後重新載入。')
            ids = {row.recordId for row in value.hotspots if row.recordId is not None}
            known = {row['id'] for row in db.execute('SELECT id FROM products')}
            if ids - known:
                raise HTTPException(422,'關聯商品已不存在，請重新選取。')
            records = [row.model_dump(exclude_none=True) for row in value.hotspots]
            cursor = db.execute('UPDATE image_hotspot_layouts SET hotspots=?,revision=revision+1 WHERE image_id=? AND revision=?', (json.dumps(records,ensure_ascii=False),image_id,value.revision))
            if cursor.rowcount != 1:
                raise HTTPException(409,'配置已更新，請重新載入。')
            return read(db,image_id)

    return router
