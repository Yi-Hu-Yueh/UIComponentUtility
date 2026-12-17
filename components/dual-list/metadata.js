export default Object.freeze({id:'dual-list',name:'雙清單關聯選取',version:'1.0.0',
  purpose:'以穩定識別碼維護多對多關聯，支援多選、雙向移動、拖放、獨立搜尋、儲存與取消。',
  dependencies:['現代瀏覽器：ES 模組、Shadow DOM、HTML Drag and Drop；無框架相依'],
  configuration:{idField:'穩定字串或數字識別碼欄位，預設 id',fields:'[{key,label,format?}] 顯示及搜尋欄位',labels:'可覆寫繁體中文介面文字',
    dataProvider:'async ({parent,signal}) => ({records,associatedIds})；應提供完整候選資料與該父記錄的已儲存識別碼',
    saveProvider:'async ({parent,associatedIds,signal}) => ({associatedIds})；呼叫端負責原子儲存、權限與關聯完整性'},
  usageExample:`import {createDualList} from './components/dual-list/dual-list.js';
const selector = createDualList({idField:'key',fields:[{key:'title',label:'名稱'}],dataProvider,saveProvider});
document.querySelector('#workspace').append(selector);
await selector.load(parentRecord); // 切換父記錄會載入獨立關聯；呼叫端可用 selector.dirty 提醒未儲存變更
// selector.cancel() 恢復上次成功載入或儲存的關聯，不寫入資料庫。
// 全部移動僅作用於目前該側篩選後顯示的記錄；搜尋會清除此側的選取狀態。
// 可監聽 busy-change、selection-change、relationships-saved 事件。`,
  demoUrl:'/demos/demo_erp/dual-list.html'});
