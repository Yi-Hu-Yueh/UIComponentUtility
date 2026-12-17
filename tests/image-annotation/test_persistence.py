import importlib.util
import sys
from pathlib import Path
import json
import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def erp(tmp_path,monkeypatch):
    monkeypatch.setenv('ERP_DB_PATH',str(tmp_path/'annotation.sqlite3'))
    spec=importlib.util.spec_from_file_location('annotation_test_erp',Path(__file__).resolve().parents[2]/'demos/demo_erp/app.py');module=importlib.util.module_from_spec(spec);sys.modules[spec.name]=module;spec.loader.exec_module(module)
    with TestClient(module.app) as client:yield module,client


def annotation(kind='rect',identity='one',product=1):
    geometry={'points':[{'x':.1,'y':.2},{'x':.4,'y':.5}]} if kind in ('pen','highlighter') else {'x1':.1,'y1':.2,'x2':.4,'y2':.5} if kind in ('line','arrow') else {'x':.1,'y':.2,'width':.3,'height':.2}
    return {'id':identity,'imageId':f'product-image-{product}','recordId':product,'type':kind,'geometry':geometry,'style':{'stroke':'#ff0000','strokeWidth':.01,'fill':'#ffff00','fillOpacity':.2,'textColor':'#ff0000','fontSize':.04,'opacity':.28 if kind=='highlighter' else 1},'text':'繁體中文示範' if kind=='text' else '', 'description':'功能示範，並非實際商品瑕疵。'}


def test_context_minimal_storage_all_shapes_and_reload(erp):
    module,c=erp
    initial=c.get('/api/image-annotation/products/1').json();assert initial['revision']==0 and initial['annotations']==[]
    assert initial['image']['src']=='/demos/demo_erp/images/card-view/product-1.svg' and initial['product']['id']==1
    with module.database() as db:assert db.execute('SELECT COUNT(*) FROM image_annotation_sets').fetchone()[0]==0
    rows=[annotation(kind,identity=index) for index,kind in enumerate(['pen','line','arrow','rect','ellipse','text','highlighter'])]
    saved=c.put('/api/image-annotation/products/1',json={'revision':0,'annotations':rows});assert saved.status_code==200
    assert saved.json()['annotations']==rows and saved.json()['revision']==1
    assert c.get('/api/image-annotation/products/1').json()==saved.json()
    with module.database() as db:assert json.loads(db.execute('SELECT annotations FROM image_annotation_sets WHERE product_id=1').fetchone()[0])==rows


def test_image_and_record_isolation_with_stable_ids(erp):
    _,c=erp
    first=c.put('/api/image-annotation/products/1',json={'revision':0,'annotations':[annotation(identity=0)]}).json()
    second=c.put('/api/image-annotation/products/2',json={'revision':0,'annotations':[annotation(identity=0,product=2)]}).json()
    assert first['annotations'][0]['recordId']==1 and second['annotations'][0]['recordId']==2
    assert c.get('/api/image-annotation/products/1').json()==first
    assert c.put('/api/image-annotation/products/2',json={'revision':1,'annotations':[annotation()]}).status_code==422
    assert c.get('/api/image-annotation/products/2').json()==second


def test_invalid_bounds_sizes_types_and_duplicate_ids_rollback(erp):
    _,c=erp;row=annotation();saved=c.put('/api/image-annotation/products/1',json={'revision':0,'annotations':[row]}).json()
    cases=[{**row,'geometry':{'x':.9,'y':.2,'width':.3,'height':.2}},{**row,'geometry':{'x':-1,'y':.2,'width':.3,'height':.2}},{**row,'geometry':{'x':.2,'y':.2,'width':0,'height':.2}},{**row,'style':{**row['style'],'strokeWidth':0}},{**row,'style':{**row['style'],'fontSize':1.1}},{**row,'type':'unsupported'},{**row,'id':True},{**row,'geometry':{**row['geometry'],'screenX':100}},{**annotation('text'),'text':'  '},{**annotation('line'),'geometry':{'x1':.1,'y1':.1,'x2':.1,'y2':.1}}]
    for invalid in cases:assert c.put('/api/image-annotation/products/1',json={'revision':1,'annotations':[invalid]}).status_code==422
    assert c.put('/api/image-annotation/products/1',json={'revision':1,'annotations':[row,row]}).status_code==422
    assert c.get('/api/image-annotation/products/1').json()==saved


def test_stale_revision_atomic_replace_and_empty_save(erp):
    _,c=erp;row=annotation();first=c.put('/api/image-annotation/products/1',json={'revision':0,'annotations':[row]}).json()
    assert c.put('/api/image-annotation/products/1',json={'revision':0,'annotations':[]}).status_code==409
    assert c.get('/api/image-annotation/products/1').json()==first
    updated={**row,'geometry':{'x':.4,'y':.3,'width':.4,'height':.3}}
    assert c.put('/api/image-annotation/products/1',json={'revision':1,'annotations':[updated]}).json()['annotations']==[updated]
    assert c.put('/api/image-annotation/products/1',json={'revision':2,'annotations':[]}).json()['annotations']==[]
    assert c.get('/api/image-annotation/products/2').json()['revision']==0


def test_unavailable_images_and_original_products_images_unchanged(erp):
    module,c=erp
    before=c.get('/api/products?page_size=100').json()
    path=Path(module.__file__).with_name('public')/'images/card-view/product-1.svg';content=path.read_bytes()
    assert c.get('/api/image-annotation/products/999').status_code==404
    assert c.get('/api/image-annotation/products/20').status_code==422
    c.put('/api/image-annotation/products/1',json={'revision':0,'annotations':[annotation()]})
    assert c.get('/api/products?page_size=100').json()==before and path.read_bytes()==content
    assert c.get('/demos/demo_erp/card-view.html').status_code==200
    assert c.get('/demos/demo_erp/image-annotation.html').status_code==200
