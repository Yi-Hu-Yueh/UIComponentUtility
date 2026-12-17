export default Object.freeze({id:'image-hotspot',name:'圖片熱點',version:'1.0.0',purpose:'通用點狀與矩形圖片熱點；支援正規化座標、編輯拖移與調整大小、標籤、記錄關聯、縮放平移及儲存取消。',dependencies:['原生 ES 模組、Shadow DOM、Pointer Events、ResizeObserver、AbortController、同目錄 CSS；無資料庫、ERP、CDN 或外部 API 相依。'],configuration:{image:'{id,src,alt?}；圖片保持原始長寬比例，依實際顯示尺寸與周圍留白換算座標。',hotspots:'[{id,recordId?,type:point|rect,x,y,width?,height?,label?,color?,backgroundColor?,opacity?,description?,marker?}]。座標為0..1；區域不可超出圖片。',fields:'{id,recordId,type,x,y,width,height,label,color,backgroundColor,opacity,description,marker} 全部可映射成不同欄位名稱；穩定字串或數字ID，保留ID0及型別。',callbacks:'onSelect(hotspotId,recordId,{hotspot,imageId})；onSelectRecord({hotspot,imageId}) => Promise<recordId|null>；onOpenRecord(recordId,{hotspotId,hotspot,imageId})；recordInfo(recordId) => {title,fields:[{label,value}]}；onSave({imageId,hotspots,signal}) => Promise<void|{hotspots}>。',saving:'元件維護已儲存快照及尚未儲存草稿；失敗保留草稿、禁止重複送出；取消恢復快照。草稿存在時替換資料必須先儲存／取消或明確 discard。資料庫、關聯驗證與版本衝突由使用端處理。',interface:'createImageHotspot、configure、setImage、setHotspots、getHotspots、setMode、setTool、selectHotspot、addHotspot、updateHotspot、deleteHotspot、pickRecord、openRecord、save、cancel、setLabelsVisible、setZoom、zoomIn、zoomOut、fit、originalView、panBy、getView、normalized、isDirty、refresh、destroy。',view:'height 預設640；zoom為適合畫面的倍數0.1..16。resize與捲動不改正規化座標；圖片與熱點共用幾何座標。',editing:'點選新增點、拖曳新增矩形；選取工具拖移與右下角調整大小；平移工具移動視圖；方向鍵微調，Shift加速；Esc取消目前拖曳。'},usageExample:`import {createImageHotspot} from './components/image-hotspot/image-hotspot.js';
const view=createImageHotspot({image:{id:'floor',src:'./floor.svg'},
 fields:{id:'key',recordId:'assetKey',x:'leftRatio',y:'topRatio'},
 hotspots:[{key:'pin-1',assetKey:0,type:'point',leftRatio:.25,topRatio:.4,label:'位置'}],
 recordInfo:id=>getLocalRecordInformation(id),
 onSelectRecord:async()=>openExistingLookup(),
 onOpenRecord:id=>openExistingEditor(id),
 onSave:async({imageId,hotspots,signal})=>saveYourConfiguration(imageId,hotspots,signal)});
document.querySelector('#image').append(view);
view.setMode('edit'); view.refresh(); // 更新使用端提供的關聯資訊，不替換草稿
// view.cancel(); view.fit(); view.destroy();`,demoUrl:'/demos/demo_erp/image-hotspot.html'});
