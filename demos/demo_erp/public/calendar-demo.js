import {createCalendar} from '/components/calendar/calendar.js';
const $=selector=>document.querySelector(selector),dialog=$('#editor'),frame=dialog.querySelector('iframe');
let sequence=0,timer,changes,abort;
function openEditor(id,date){const query=new URLSearchParams({entity:'gantt_tasks',embedded:'1'});if(id!==null)query.set('record_id',id);else query.set('initial_date',date);frame.src='./?'+query;dialog.showModal();}
const calendar=createCalendar({fields:{id:'id',title:'name',start:'start_date',end:'end_date',category:'status'},categories:[{id:'pending',label:'待處理',color:'#718096'},{id:'active',label:'進行中',color:'#2677bd'},{id:'blocked',label:'暫停',color:'#bf7619'},{id:'done',label:'已完成',color:'#25836a'}],labels:{title:'任務月曆'},onSelect:id=>openEditor(id),onCreate:({date})=>openEditor(null,date)});
$('#calendar').append(calendar);$('#display-month').value=calendar.month;calendar.addEventListener('month-change',event=>{$('#display-month').value=event.detail.month;});
async function refresh(){
  const request=++sequence;abort?.abort();abort=new AbortController();$('#summary').textContent='正在讀取任務事件…';
  try{const records=[];for(let page=1;;page++){const response=await fetch(`/api/gantt_tasks?page=${page}&page_size=100&sort=id`,{signal:abort.signal});if(!response.ok)throw new Error();const result=await response.json();records.push(...result.rows);if(records.length>=result.total||!result.rows.length)break;}if(request!==sequence)return;calendar.setRecords(records);$('#summary').textContent=`已載入 ${records.length} 筆實際任務。`;}catch(error){if(request===sequence&&error.name!=='AbortError')$('#summary').textContent='無法讀取事件，請確認服務後重試。';}
}
function scheduleRefresh(){clearTimeout(timer);timer=setTimeout(refresh,60);}
$('#refresh').onclick=refresh;$('#show-month').onclick=()=>{try{calendar.setMonth($('#display-month').value);$('#summary').textContent=`顯示月份：${calendar.month}。`;}catch{$('#summary').textContent='請選擇有效的年與月。';}};
$('#close-editor').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{frame.src='about:blank';});
window.addEventListener('message',event=>{if(event.origin===location.origin&&event.source===frame.contentWindow&&event.data?.type==='erp-record-changed'&&event.data.entity==='gantt_tasks'){dialog.close();scheduleRefresh();}});
function connect(){if(typeof BroadcastChannel==='function'&&!changes){changes=new BroadcastChannel('demo-erp-records');changes.onmessage=event=>{if(event.data?.entity==='gantt_tasks')scheduleRefresh();};}}
connect();window.addEventListener('pageshow',connect);window.addEventListener('pagehide',()=>{abort?.abort();clearTimeout(timer);changes?.close();changes=null;});for(const control of ['#refresh','#display-month','#show-month'])$(control).disabled=false;refresh();
