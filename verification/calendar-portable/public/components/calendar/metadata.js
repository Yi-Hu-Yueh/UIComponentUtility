export default Object.freeze({id:'calendar',name:'行事曆（Calendar）',version:'1.0.0',purpose:'通用月曆：同日多事件、含起訖日的跨日事件、分類圖例、剩餘事件清單、搜尋篩選、日期新增及穩定 ID 選取。',dependencies:['原生 ES 模組、Shadow DOM、HTML dialog；僅載入同目錄 calendar.css，無外部套件、API 或資料庫相依。'],configuration:{fields:'{id,title,start,end,category}：來源資料欄位名稱；日期使用 YYYY-MM-DD，包含開始與結束日。',categories:'[{id,value?,label,color}]；value 預設 id。支援字串、數字、布林或 null 分類值；未知分類自動補入並使用穩定配色。',callbacks:'onCreate({date})：呼叫消費端既有新增表單；onSelect(id,{record,date})：使用原始型別的穩定 ID 開啟既有維護表單。',month:'初始 YYYY-MM，預設今天所在月份。setMonth、previousMonth、nextMonth、goToday 可切換。',today:'可選 YYYY-MM-DD 作為測試或指定基準日；未設定時採使用者本地日期，refresh 時更新。事件日期以 UTC 整數日運算，不因本地時區偏移。',maxEventsPerDay:'每日直接顯示上限，預設3；更多事件在原生對話框顯示完整當日清單。',weekStartsOn:'0（日）或1（一），預設0。',labels:'可覆寫繁體中文標題、按鈕、星期名稱及訊息。',interface:'createCalendar、configure、setRecords、getRecords、setMonth、previousMonth、nextMonth、goToday、setSearch、setCategory(categoryId|null)、showDay、refresh、destroy。新增修改刪除後，消費端重新取得資料再 setRecords。',validation:'日期無效、結束日早於開始日、ID 無效或重複時顯示診斷並排除錯誤事件；同名不同 ID 可獨立選取。',events:'month-change、date-select、event-select。'},usageExample:`import {createCalendar} from './components/calendar/calendar.js';
const calendar=createCalendar({fields:{id:'key',title:'caption',start:'from',end:'until',category:'kind'},
  categories:[{id:'open',label:'處理中',color:'#2677bd'},{id:'closed',label:'完成',color:'#25836a'}],
  onCreate:({date})=>openExistingNewEditor(date),onSelect:id=>openExistingEditor(id)});
document.querySelector('#calendar').append(calendar);
calendar.setRecords([{key:0,caption:'範例事件',from:'2026-12-30',until:'2027-01-02',kind:'open'}]);
calendar.setMonth('2026-12');
// 儲存後重新讀取消費端資料，再 calendar.setRecords(records)。
// calendar.setSearch('範例'); calendar.setCategory('open'); calendar.refresh();
// 移除畫面前呼叫 calendar.destroy()。`,demoUrl:'/demos/demo_erp/calendar.html'});
