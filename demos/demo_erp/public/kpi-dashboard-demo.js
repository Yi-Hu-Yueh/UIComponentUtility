import {createKpiDashboard} from '/components/kpi-dashboard/kpi-dashboard.js';
const $=selector=>document.querySelector(selector),editor=$('#editor'),frame=editor.querySelector('iframe');let dashboard,failNext=false,refreshTimer=null,pendingProviders=new Set();
const preference=key=>{try{return JSON.parse(localStorage.getItem('demo-kpi-'+key)||'null');}catch{return null;}};
const store=(key,value)=>localStorage.setItem('demo-kpi-'+key,JSON.stringify(value));
async function api(path,data,signal){const response=await fetch(path,{method:data?'POST':'GET',headers:{'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{}),signal});const body=await response.json();if(!response.ok)throw new Error(typeof body.detail==='string'?body.detail:'資料驗證失敗，請檢查日期與示範目標。');return body;}
function openEditor(entity,id=null){const query=new URLSearchParams({entity,embedded:'1'});if(id!==null)query.set('record_id',id);$('#editor-title').textContent=entity==='sales'?'銷售記錄維護':'任務維護';frame.src='./?'+query;editor.showModal();}
const info=['value','unit','status','previous','change','changePercent','trendDirection','description','source'];
function definitions(target){return [
 {id:'sales_amount',title:'銷售總金額',provider:'sales',type:'currency',currency:'TWD',precision:2,target,evaluation:{direction:'higher',basis:'achievement',green:'1',yellow:'.8'},description:'依銷售日期歸屬；目標與門檻僅供示範。'},
 {id:'sales_count',title:'銷售筆數',provider:'sales',type:'count',display:[...info,'trend']},
 {id:'sales_quantity',title:'銷售總數量',provider:'sales',type:'decimal',precision:3,display:info,description:'直接加總各筆數量，包含不同單位；不進行單位換算。'},
 {id:'sales_average',title:'平均每筆銷售金額',provider:'sales',type:'currency',currency:'TWD',precision:2,display:info,description:'銷售金額合計／銷售筆數；四捨五入至分。'},
 {id:'sales_customers',title:'不重複交易客戶數',provider:'sales',type:'count',display:info,description:'依客戶穩定ID去重；原始資料顯示所有構成交易。'},
 {id:'sales_achievement',title:'銷售目標達成率',provider:'sales',type:'percentage',precision:2,evaluation:{direction:'higher',green:'1',yellow:'.8'},display:['value','target','achievement','progress','previous','changePercent','trendDirection','favorable','status','description','source'],description:'銷售總金額／目前示範目標；目標0或未設定時不計算。'},
 {id:'task_count',title:'任務總數',provider:'tasks',type:'count',display:info},
 {id:'task_active',title:'進行中任務數',provider:'tasks',type:'count',display:info},
 {id:'task_done',title:'已完成任務數',provider:'tasks',type:'count',display:info},
 {id:'task_rate',title:'任務完成率',provider:'tasks',type:'percentage',precision:2,evaluation:{direction:'higher',green:'.8',yellow:'.5'},display:[...info,'trend','favorable'],description:'依開始日期歸屬的任務，使用目前狀態計算已完成比例。'},
 {id:'task_blocked',title:'暫停任務數',provider:'tasks',type:'count',evaluation:{direction:'lower',green:'1',yellow:'3'},display:[...info,'favorable'],description:'愈低愈好的示範；門檻不是正式業務規則。'}
];}
function reportQuery(filter,indicators){const target=indicators.find(d=>d.id==='sales_amount')?.target??$('#demo-target').value;return {start:filter.start,end:filter.end,comparison:filter.comparison,sales_target:target===''?null:String(target)};}
async function salesProvider({filter,indicators,signal}){if(failNext){failNext=false;throw new Error('銷售資料提供者：模擬載入失敗；本次未取得新資料，請重新整理。');}return api('/api/kpi/sales',reportQuery(filter,indicators),signal);}
async function tasksProvider({filter,indicators,signal}){return api('/api/kpi/tasks',reportQuery(filter,indicators),signal);}
async function sourceProvider({id,result,selection,signal}){return api('/api/kpi/source',{indicator_id:id,query:result.source.query,version:result.source.version,selection},signal);}
function queueRefresh(entity){pendingProviders.add(entity==='gantt_tasks'?'tasks':'sales');clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>{const providers=[...pendingProviders];pendingProviders.clear();dashboard?.refresh({providers});},60);}
$('#target-form').onsubmit=event=>{event.preventDefault();try{const value=$('#demo-target').value;store('target',value);dashboard.setTarget('sales_amount',value);$('#message').textContent='已套用示範目標；業務資料未變更。';}catch(error){$('#message').textContent=error.message;}};
$('#auto-refresh').onchange=event=>dashboard.setAutoRefresh(Number(event.target.value));$('#new-sale').onclick=()=>openEditor('sales');$('#new-task').onclick=()=>openEditor('gantt_tasks');$('#fail-provider').onclick=()=>{failNext=true;dashboard.refresh();};$('#close-editor').onclick=()=>editor.close();editor.onclose=()=>{frame.src='about:blank';};
window.addEventListener('message',event=>{if(event.origin===location.origin&&event.source===frame.contentWindow&&event.data?.type==='erp-record-changed'&&['sales','gantt_tasks'].includes(event.data.entity))queueRefresh(event.data.entity);});
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('demo-erp-records'):null;if(channel)channel.onmessage=event=>{if(['sales','gantt_tasks','customers','products'].includes(event.data?.entity))queueRefresh(event.data.entity);};window.addEventListener('pagehide',()=>{clearTimeout(refreshTimer);channel?.close();dashboard?.destroy();});
try{const config=await api('/api/kpi/config');const target=preference('target')??config.salesTarget;$('#demo-target').value=target;$('#target-notice').textContent=config.targetNotice;
 dashboard=createKpiDashboard({title:'管理指標與統計圖表',timeZone:'Asia/Taipei',filter:preference('filter')??config.initialFilter,layout:preference('layout')??undefined,indicators:definitions(target),providers:{sales:salesProvider,tasks:tasksProvider},providerLabels:{sales:'銷售',tasks:'任務'},charts:[{id:'sales_month',title:'每月銷售趨勢',provider:'sales',type:'line',options:{numberFormat:{style:'currency',currency:'TWD',precision:2}}},{id:'sales_product',title:'各產品銷售金額',provider:'sales',type:'bar',options:{numberFormat:{style:'currency',currency:'TWD',precision:2}}},{id:'sales_customer',title:'各客戶銷售金額',provider:'sales',type:'pie',options:{numberFormat:{style:'currency',currency:'TWD',precision:2}}},{id:'task_status',title:'任務狀態分布',provider:'tasks',type:'doughnut',options:{numberFormat:{precision:0}}}],sourceProvider,onRecordSelect:(id,{context})=>openEditor(context.entity,id),onLayoutChange:layout=>store('layout',layout),onFilterChange:filter=>store('filter',filter)});$('#dashboard').append(dashboard);
}catch(error){$('#message').textContent=error.message;}
