export default Object.freeze({id:'statistical-chart',name:'統計圖表',version:'1.0.0',purpose:'以六種圖表呈現 ERP 提供的已彙總資料，支援多數列、提示、點擊回呼、切換類型與響應式尺寸。',dependencies:['原生 SVG、ES 模組、Shadow DOM、ResizeObserver、Intl.NumberFormat；僅使用同目錄 CSS，無第三方程式庫、CDN 或外部 API。'],
  configuration:{type:'bar／horizontal／line／pie／doughnut／stacked',categoryField:'分類名稱欄位',categoryIdField:'穩定分類識別碼欄位；預設 categoryField，不可重複。元件不合併分類。',series:'[{id?,field,label,color?,format?,recordIdsField?}]；數值支援有限數字或十進位數字字串。',numberFormat:'{locale?,style?:decimal|currency|percent,currency?,precision?:0..20}；數列 format 可覆寫。percent 將 0.25 顯示為 25%。',axisLabels:'{category,value}；橫條圖自動交換軸向。',categoryColors:'可選 {分類識別碼:色碼}；未指定時以 ID 決定穩定色彩，刷新／重新排序不變。圓餅分類使用此色彩，直條／折線數列使用數列色彩。',legend:'預設 true；點選數列圖例可顯示／隱藏數列。',height:'圖表顯示區高度，預設 360px；大量橫條可垂直捲動。',width:'數字像素或 CSS 寬度，預設 100%；大量分類可水平捲動，長名稱折行／省略並保留完整提示。',onElementClick:'({categoryId,category,seriesId,recordIds,value,rawValue,formattedValue,record}) => void',onHover:'與 onElementClick 相同資料；onError 可接收資料驗證訊息。',recordIdsField:'可選來源記錄 ID 陣列欄位；各數列可指定自己的 recordIdsField。',lifecycle:'createStatisticalChart(config) 初始化；configure(config) 重設設定；setData(records) 替換資料；setType(type) 切換；toggleSeries(id) 切換數列；refresh() 重繪現有資料，不自行取得資料；destroy() 移除觀察器、動畫工作、資料與節點。',pie:'圓餅／甜甜圈一次呈現一個可選數列；負值顯示不相容訊息，零值保留圖例但不繪製扇形。全零顯示空狀態。'},
  usageExample:`import {createStatisticalChart} from './components/statistical-chart/statistical-chart.js';
const chart=createStatisticalChart({title:'分類統計',type:'bar',categoryField:'label',categoryIdField:'key',
  series:[{id:'total',field:'total',label:'合計',color:'#2677bd'}],
  numberFormat:{style:'currency',currency:'TWD',precision:2},axisLabels:{category:'分類',value:'金額'},
  onElementClick:({categoryId,recordIds})=>openSourceList(categoryId,recordIds)});
document.querySelector('#chart').append(chart);
chart.setData(preAggregatedRecords); // 由 ERP 負責計算、過濾及彙總。
chart.setType('line'); // 不重新載入頁面。
const currentType=chart.getType(); // 取得目前類型，供資料來源切換時保留設定。
// 移除畫面前呼叫 chart.destroy()；複製此目錄即可在另一個 HTTP 服務使用。`,demoUrl:'/demos/demo_erp/statistical-chart.html'});
