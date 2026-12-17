export default Object.freeze({id:'gantt',name:'甘特圖',version:'1.0.0',purpose:'以日、週、月時間軸呈現任務、包含結束日的區間、進度、狀態與可收合群組；點選以穩定 ID 開啟呼叫端編輯器。',
  dependencies:['現代瀏覽器：ES 模組、Shadow DOM、CSS sticky；無外部套件相依'],
  configuration:{fields:'{id,name,start,end,progress,status,group} 對應來源欄位名稱。日期為有效 YYYY-MM-DD，進度為 0–100。',groups:'[{id,label}]；可指定群組順序與名稱，未定義群組依記錄補入。',statusColors:'{狀態識別碼: {label,color}} 或 {狀態識別碼: CSS色碼}。',onTaskClick:'(stableId,{record}) => void；呼叫端開啟既有編輯器。',scale:'day／week／month；週從星期一開始，月寬依實際天數。',today:'可選 YYYY-MM-DD；預設使用本地今天，圖表範圍包含今天。',height:'捲動視窗高度，預設 520',labelWidth:'固定任務名稱區寬度，預設 320',labels:'可覆寫繁體中文標題與操作文字。',lifecycle:'createGantt(config) 建立；setTasks(records) 載入或儲存後刷新；setScale(scale) 切換刻度；scrollToToday() 移至今天。無任何自動排程或資料庫存取。'},
  usageExample:`import {createGantt} from './components/gantt/gantt.js';
const chart=createGantt({fields:{id:'key',name:'title',start:'from',end:'to',progress:'percent',status:'state',group:'section'},
  groups:[{id:'A',label:'第一組'}],statusColors:{active:{label:'進行中',color:'#2675bf'}},
  onTaskClick:(id)=>openExistingEditor(id)});
document.querySelector('#chart').append(chart);
chart.setTasks(records); // 編輯器成功新增、修改或刪除後重新讀取資料，再呼叫 setTasks。
chart.scrollToDate('2026-12-01'); // 可選：指定初始觀看日期；不會改動任務日期。
// 無效日期／進度／識別碼顯示診斷並略過該記錄；其他有效記錄仍可操作。`,
  demoUrl:'/demos/demo_erp/gantt.html'});
