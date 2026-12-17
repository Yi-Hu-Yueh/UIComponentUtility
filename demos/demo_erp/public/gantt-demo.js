import {createGantt} from '/components/gantt/gantt.js';
const dialog=document.querySelector('#editor'),frame=dialog.querySelector('iframe'),message=document.querySelector('#message');
function openEditor(id) {
  const query=new URLSearchParams({entity:'gantt_tasks',embedded:'1'});if(id!==null)query.set('record_id',id);
  frame.src='./?'+query;dialog.showModal();
}
const chart=createGantt({fields:{id:'id',name:'name',start:'start_date',end:'end_date',progress:'progress',status:'status',group:'group_key'},
  groups:[{id:'A',label:'專案 A'},{id:'B',label:'專案 B'},{id:'C',label:'專案 C'},{id:'D',label:'專案 D'}],
  statusColors:{pending:{label:'待開始',color:'#718096'},active:{label:'進行中',color:'#2677bd'},blocked:{label:'暫停',color:'#bf7619'},done:{label:'已完成',color:'#25836a'}},
  onTaskClick:id=>openEditor(id)});
document.querySelector('#chart').append(chart);
let requestSequence=0,initialView=true;
async function refreshChart(){
  const sequence=++requestSequence;message.textContent='正在載入任務…';
  try{const rows=[];for(let page=1;;page++){const response=await fetch(`/api/gantt_tasks?page=${page}&page_size=100&sort=id`);if(!response.ok)throw new Error();const result=await response.json();rows.push(...result.rows);if(rows.length>=result.total||!result.rows.length)break;}
    if(sequence!==requestSequence)return;chart.setTasks(rows);
    if(initialView&&rows.length){chart.scrollToDate(rows[0].start_date);initialView=false;}
    message.textContent=`已載入 ${rows.length} 筆任務。`;
  }catch{if(sequence===requestSequence)message.textContent='無法載入任務，請確認服務後重試。';}
}
document.querySelector('#new-task').onclick=()=>openEditor(null);
document.querySelector('#refresh').onclick=refreshChart;
document.querySelector('#close-editor').onclick=()=>dialog.close();
dialog.addEventListener('close',()=>{frame.src='about:blank';});
window.addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==frame.contentWindow||event.data?.type!=='erp-record-changed'||event.data.entity!=='gantt_tasks')return;
  dialog.close();scheduleRefresh();
});
let refreshTimer,changes;
function scheduleRefresh(){clearTimeout(refreshTimer);refreshTimer=setTimeout(refreshChart,40);}
function connectChanges(){if(typeof BroadcastChannel==='function'&&!changes){changes=new BroadcastChannel('demo-erp-records');changes.onmessage=event=>{if(event.data?.entity==='gantt_tasks')scheduleRefresh();};}}
connectChanges();window.addEventListener('pageshow',connectChanges);window.addEventListener('pagehide',()=>{clearTimeout(refreshTimer);changes?.close();changes=null;});
refreshChart();
