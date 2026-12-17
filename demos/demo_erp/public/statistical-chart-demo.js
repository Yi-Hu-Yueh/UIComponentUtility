import {createStatisticalChart,formatValue} from '/components/statistical-chart/statistical-chart.js';
const $=selector=>document.querySelector(selector),dialog=$('#editor'),frame=dialog.querySelector('iframe');
let payload=null,request=0,abort,timer,channel,selectedIds=null,selectionLabel='';
const chart=createStatisticalChart({categoryField:'label',categoryIdField:'key',series:[{field:'amount',label:'銷售金額'}]});$('#chart').append(chart);
const reports={customer:{title:'客戶銷售金額',type:'bar',data:'customer',category:'客戶'},product:{title:'產品銷售金額',type:'horizontal',data:'product',category:'產品'},month:{title:'月份銷售金額',type:'line',data:'month',category:'月份'},distribution:{title:'產品銷售分布',type:'pie',data:'product',category:'產品'},stacked:{title:'每月產品銷售金額',type:'stacked',data:'stacked',category:'月份'}};
let configuredReport=null,configuredSeries='';
function displayChart(){
  if(!payload)return;const mode=$('#report').value,report=reports[mode];
  const series=mode==='stacked'&&payload.productSeries.length?payload.productSeries:[{id:'amount',field:'amount',label:'銷售金額'}],signature=JSON.stringify(series);
  if(configuredReport!==mode||configuredSeries!==signature){const type=configuredReport===mode?chart.getType():report.type;chart.configure({title:report.title,type,categoryField:'label',categoryIdField:'key',recordIdsField:'record_ids',series,numberFormat:{precision:2},axisLabels:{category:report.category,value:'銷售金額'},height:380,onElementClick:selection=>{
      selectedIds=new Set(selection.recordIds);selectionLabel=`${selection.category}／${selection.seriesLabel}`;renderSources();$('#source-heading').scrollIntoView({behavior:'smooth',block:'start'});
    }});configuredReport=mode;configuredSeries=signature;}
  chart.setData(payload.charts[report.data]);
}
function renderSources(){
  const rows=payload?.sourceRows.filter(row=>!selectedIds||selectedIds.has(row.id))||[];
  $('#source-heading').textContent=`實際來源資料：${selectedIds?selectionLabel:'目前日期範圍全部記錄'}（${rows.length} 筆）`;
  $('#source-rows').replaceChildren(...rows.map(row=>{const tr=document.createElement('tr');for(const field of ['id','sale_date','customer_name','product_name','unit','unit_price','quantity','amount']){const td=document.createElement('td');if(field==='id'){const button=document.createElement('button');button.textContent=`編輯 ${row.id}`;button.onclick=()=>openEditor(row.id);td.append(button);}else td.textContent=row[field]??'未註記日期';tr.append(td);}return tr;}));
  if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=8;td.textContent='沒有符合的來源記錄。';tr.append(td);$('#source-rows').append(tr);}
}
async function refresh(){
  const start=$('#start-date').value,end=$('#end-date').value;if(start&&end&&start>end){$('#summary').textContent='開始日期不可晚於結束日期。';return;}
  const sequence=++request;abort?.abort();abort=new AbortController();$('#summary').textContent='正在讀取實際銷售資料…';
  try{const query=new URLSearchParams();if(start)query.set('start_date',start);if(end)query.set('end_date',end);const response=await fetch('/api/statistics/sales/summary?'+query,{signal:abort.signal});if(!response.ok)throw new Error();const result=await response.json();if(sequence!==request)return;
    payload=result;selectedIds=null;displayChart();renderSources();$('#date-policy').textContent=result.datePolicy;$('#summary').textContent=`來源 ${result.sourceRows.length} 筆・銷售金額合計 ${formatValue(result.totalAmount,{precision:2})}`;
  }catch(error){if(sequence===request&&error.name!=='AbortError')$('#summary').textContent='無法載入統計資料，請確認服務後重試。';}
}
function scheduleRefresh(){clearTimeout(timer);timer=setTimeout(refresh,40);}
function openEditor(id){const query=new URLSearchParams({entity:'sales',embedded:'1'});if(id!==null)query.set('record_id',id);frame.src='./?'+query;dialog.showModal();}
$('#filters').onsubmit=event=>{event.preventDefault();refresh();};$('#report').onchange=()=>{selectedIds=null;displayChart();renderSources();};$('#refresh').onclick=refresh;$('#clear-dates').onclick=()=>{$('#start-date').value=$('#end-date').value='';refresh();};$('#show-all').onclick=()=>{selectedIds=null;renderSources();};$('#new-sale').onclick=()=>openEditor(null);$('#close-editor').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{frame.src='about:blank';});
window.addEventListener('message',event=>{if(event.origin===location.origin&&event.source===frame.contentWindow&&event.data?.type==='erp-record-changed'&&event.data.entity==='sales'){dialog.close();scheduleRefresh();}});
function connect(){if(typeof BroadcastChannel==='function'&&!channel){channel=new BroadcastChannel('demo-erp-records');channel.onmessage=event=>{if(['sales','customers','products'].includes(event.data?.entity))scheduleRefresh();};}}
connect();window.addEventListener('pageshow',()=>{connect();});window.addEventListener('pagehide',()=>{abort?.abort();clearTimeout(timer);channel?.close();channel=null;});
refresh();
