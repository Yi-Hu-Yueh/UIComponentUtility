"""Consuming ERP owns product association, validation and SQLite persistence."""
import json
from pathlib import Path
from typing import Literal
from fastapi import APIRouter,HTTPException
from pydantic import BaseModel,ConfigDict,Field,StrictInt,StrictStr,model_validator


class Point(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True,allow_inf_nan=False)
    x:float=Field(ge=0,le=1)
    y:float=Field(ge=0,le=1)


class Geometry(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True,allow_inf_nan=False)
    x:float|None=Field(default=None,ge=0,le=1)
    y:float|None=Field(default=None,ge=0,le=1)
    width:float|None=Field(default=None,gt=0,le=1)
    height:float|None=Field(default=None,gt=0,le=1)
    x1:float|None=Field(default=None,ge=0,le=1)
    y1:float|None=Field(default=None,ge=0,le=1)
    x2:float|None=Field(default=None,ge=0,le=1)
    y2:float|None=Field(default=None,ge=0,le=1)
    points:list[Point]|None=Field(default=None,min_length=2,max_length=10000)


class Style(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True,allow_inf_nan=False)
    stroke:str=Field(default='#dc2626',pattern=r'^#[0-9a-fA-F]{6}$')
    strokeWidth:float=Field(default=4/420,gt=0,le=1)
    fill:str=Field(default='#facc15',pattern=r'^#[0-9a-fA-F]{6}$')
    fillOpacity:float=Field(default=0,ge=0,le=1)
    textColor:str=Field(default='#dc2626',pattern=r'^#[0-9a-fA-F]{6}$')
    fontSize:float=Field(default=20/420,gt=0,le=1)
    opacity:float=Field(default=1,ge=0,le=1)


class Annotation(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)
    id:StrictStr|StrictInt
    imageId:str=Field(min_length=1,max_length=160)
    recordId:int=Field(gt=0)
    type:Literal['pen','line','arrow','rect','ellipse','text','highlighter']
    geometry:Geometry
    style:Style=Field(default_factory=Style)
    text:str=Field(default='',max_length=2000)
    description:str=Field(default='',max_length=4000)

    @model_validator(mode='after')
    def valid(self):
        if isinstance(self.id,str) and not 1<=len(self.id)<=160 or isinstance(self.id,int) and not abs(self.id)<=9007199254740991:raise ValueError('標註識別碼無效。')
        required={'points'} if self.type in ('pen','highlighter') else {'x1','y1','x2','y2'} if self.type in ('line','arrow') else {'x','y','width','height'}
        g=self.geometry
        if set(g.model_fields_set)!=required or any(getattr(g,k) is None for k in required):raise ValueError('標註幾何欄位不符。')
        if 'width' in required and (g.x+g.width>1+1e-10 or g.y+g.height>1+1e-10):raise ValueError('標註超出圖片範圍。')
        if 'x1' in required and g.x1==g.x2 and g.y1==g.y2:raise ValueError('線段起訖不可相同。')
        if self.type=='text' and not self.text.strip():raise ValueError('文字標註不可空白。')
        return self


class Change(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)
    revision:int=Field(ge=0)
    annotations:list[Annotation]=Field(max_length=2000)

    @model_validator(mode='after')
    def unique(self):
        ids=[(type(r.id),r.id) for r in self.annotations]
        if len(ids)!=len(set(ids)):raise ValueError('標註識別碼不可重複。')
        return self


def create_router(database):
    router=APIRouter()
    with database() as db:db.execute('''CREATE TABLE IF NOT EXISTS image_annotation_sets (
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,image_id TEXT NOT NULL,
        revision INTEGER NOT NULL,annotations TEXT NOT NULL,PRIMARY KEY(product_id,image_id))''')
    def context(db,product_id):
        row=db.execute('SELECT * FROM products WHERE id=?',(product_id,)).fetchone()
        if not row:raise HTTPException(404,'商品已不存在。')
        path=Path(__file__).with_name('public')/'images/card-view'/f'product-{product_id}.svg'
        if product_id not in range(1,7) or not path.is_file():raise HTTPException(422,'此商品沒有卡片清單使用的本地圖片，請選取前六筆示範商品。')
        image={'id':f'product-image-{product_id}','recordId':product_id,'src':f'/demos/demo_erp/images/card-view/product-{product_id}.svg','alt':f"商品 {row['number']} 本地示意圖"}
        return dict(row),image
    def read(db,product_id):
        product,image=context(db,product_id);row=db.execute('SELECT * FROM image_annotation_sets WHERE product_id=? AND image_id=?',(product_id,image['id'])).fetchone()
        return {'product':product,'image':image,'revision':row['revision'] if row else 0,'annotations':json.loads(row['annotations']) if row else []}
    @router.get('/api/image-annotation/products/{product_id}')
    def load(product_id:int):
        with database() as db:return read(db,product_id)
    @router.put('/api/image-annotation/products/{product_id}')
    def save(product_id:int,value:Change):
        with database() as db:
            db.execute('BEGIN IMMEDIATE');current=read(db,product_id)
            if current['revision']!=value.revision:raise HTTPException(409,'標註已由其他操作更新；草稿已保留，請先取消後重新載入。')
            if any(r.recordId!=product_id or r.imageId!=current['image']['id'] for r in value.annotations):raise HTTPException(422,'標註所屬圖片或商品不符。')
            records=[row.model_dump(exclude_none=True) for row in value.annotations]
            encoded=json.dumps(records,ensure_ascii=False,separators=(',',':'))
            db.execute('INSERT INTO image_annotation_sets(product_id,image_id,revision,annotations) VALUES(?,?,?,?) ON CONFLICT(product_id,image_id) DO UPDATE SET revision=excluded.revision,annotations=excluded.annotations',(product_id,current['image']['id'],value.revision+1,encoded))
            return read(db,product_id)
    return router
