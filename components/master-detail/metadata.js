export default Object.freeze({id:'master-detail', name:'三層主從資料維護', version:'1.0.0',
  purpose:'在同一頁逐筆維護主檔、明細與子明細，支援各記錄獨立展開與儲存。',
  dependencies:['現代瀏覽器：ES 模組、Shadow DOM；無框架相依'],
  configuration:{title:'畫面標題', labels:'可覆寫操作文字', levels:'一至三層，每層提供 name、fields、list、save、remove、可選 idField 與 recordLabel',
    fields:'[{key, label, type?, required?, readOnly?, min?, max?, step?, maxLength?, default?, render?}]；render(context) 回傳具有 value 的表單控制項',
    adapters:'list({parent}) => Promise<records>；save({values,record,parent}) => Promise<savedRecord>；remove({record,parent}) => Promise<void>。新增時 record 為 null；子記錄的 parent 為實際父記錄。由 adapter 驗證關聯、權限與業務規則。'},
  usageExample:`import {createMasterDetail} from './components/master-detail/master-detail.js';
// 每層連接應用程式自己的 API；子記錄由 adapter 使用 parent 的識別碼建立關聯。
document.querySelector('#workspace').append(createMasterDetail({title:'資料維護', levels}));
// 預設使用自然頁面垂直捲動；每個展開分支自行讀取資料，儲存不重繪其他記錄。`,
  demoUrl:'/demos/demo_erp/master-detail.html'});
