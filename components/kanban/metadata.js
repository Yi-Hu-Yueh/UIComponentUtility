export default Object.freeze({id:'kanban',name:'看板',version:'1.0.0',purpose:'依任意分類欄位呈現卡片，支援雙向拖曳、非滑鼠移動、非同步儲存與失敗還原。',dependencies:['原生 ES 模組、Shadow DOM、HTML Drag and Drop、AbortController；僅使用同目錄 CSS，無外部套件。'],
configuration:{fields:'{id,title,column,description?,date?,priority?,assignee?,image?} 來源欄位名稱；只有 id、title、column 為必要資料。',columns:'[{id,label,value?,color?,order?}]；value 預設 id，可為字串、數字、布林或 null。不限制分類是狀態欄。未設定的資料分類自動補入欄位。',displayFields:'[{key,label,format?}] 額外顯示資訊。',onMove:'async ({id,field,from,to,columnId,record,signal}) => savedRecord；必須回傳原 ID 及目的分類值。呼叫端負責 API、業務驗證與持久化，元件不提交其他欄位。',onSelect:'(id,{record}) => void，開啟呼叫端的既有編輯器。',onCreate:'({columnId,value,field}) => void，開啟新增操作；成功後由呼叫端重新取得記錄並 setRecords。',filter:'可選 (record) => boolean；也可呼叫 setFilter。',height:'各欄高度，預設 530px；欄頭固定在各自捲動區外。',columnWidth:'各欄寬度，預設 300px；窄螢幕下自動調整。',labels:'可覆寫繁體中文標題與操作文字。',lifecycle:'createKanban(config)、configure(config)、setRecords(records)、getRecords()、moveRecord(id,columnId)、setSearch(text)、setFilter(predicate|null)、refresh()、destroy()。儲存中的卡片不重複提交，失敗還原原記錄；資料刷新不覆蓋尚未完成的移動。',events:'pending-change、record-moved、move-failed、record-select。destroy 會中止待處理的 signal 並清除資料與節點。'},
usageExample:`import {createKanban} from './components/kanban/kanban.js';
const board=createKanban({fields:{id:'key',title:'caption',column:'stage'},
  columns:[{id:'left',value:'L',label:'待處理',color:'#718096'},{id:'right',value:'R',label:'處理中',color:'#2677bd'}],
  onMove:({id,field,to,signal})=>updateOneField(id,field,to,signal),
  onSelect:id=>openExistingEditor(id),onCreate:({field,value})=>openNewEditor(field,value)});
document.querySelector('#board').append(board);
board.setRecords(records); // 新增、修改或刪除成功後重新讀取資料，再替換。
// board.moveRecord(stableId,'right') 是拖曳以外的程式介面；畫面也提供目的欄選單。
// 移除畫面前呼叫 board.destroy()。`,demoUrl:'/demos/demo_erp/kanban.html'});
