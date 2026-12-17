// This file travels with the component. No registry or ERP dependency is required.
export default Object.freeze({
  id: 'lookup-dialog', name: '查詢選取視窗', version: '1.0.0',
  purpose: '選取一筆 API 記錄，將完整欄位帶回呼叫端表單。',
  dependencies: ['現代瀏覽器：ES 模組、Shadow DOM、HTML dialog、AbortController'],
  configuration: {
    labels: '可覆寫介面文字；支援 {page}、{pages}、{total}、{error} 佔位符，預設繁體中文',
    title: '視窗標題', columns: '[{key, label, sortable?: boolean, format?: function}]',
    searchFields: '可搜尋欄位的鍵值陣列', idField: '穩定的字串或數字識別碼，預設為 id',
    pageSize: '每頁 1 至 100 筆，預設 10 筆',
    dataProvider: 'async ({search, searchFields, sort: {key, direction}, page, pageSize, signal}) => ({rows, total})'
  },
  usageExample: `import { createLookupDialog } from './components/lookup-dialog/lookup-dialog.js';
const lookup = createLookupDialog({title: '選取記錄', idField: 'id',
  columns: [{key: 'label', label: '名稱'}], searchFields: ['label'],
  dataProvider: async ({search, page, pageSize, sort, signal}) => {
    const query = new URLSearchParams({search, page, page_size: pageSize,
      sort: sort.key, direction: sort.direction});
    const response = await fetch('/api/records?' + query, {signal});
    if (!response.ok) throw new Error('無法載入記錄');
    return response.json();
  }});
const record = await lookup.open(); // 取消時回傳 null；確認時回傳獨立的完整記錄副本
if (record) form.elements.record_id.value = record.id; // 欄位映射由呼叫端決定
// 移除使用畫面時呼叫 lookup.destroy()。`,
  demoUrl: '/demos/demo_erp/'
});
