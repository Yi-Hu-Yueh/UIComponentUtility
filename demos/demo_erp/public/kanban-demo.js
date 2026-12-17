import {createKanban} from '/components/kanban/kanban.js';
const $=selector=>document.querySelector(selector),dialog=$('#editor'),frame=dialog.querySelector('iframe');
let rows=[],configuredField=null,sequence=0,timer,changes,abort;
const definitions={status:[{id:'pending',label:'待處理',color:'#718096',order:0},{id:'active',label:'進行中',color:'#2677bd',order:1},{id:'blocked',label:'暫停',color:'#bf7619',order:2},{id:'done',label:'已完成',color:'#25836a',order:3}],group_key:['A','B','C','D'].map((id,index)=>({id,label:`專案 ${id}`,color:['#2677bd','#238575','#9b59a6','#d07524'][index],order:index}))};
async function api(path,options={}){const response=await fetch(path,{...options,headers:{'Content-Type':'application/json'}});if(!response.ok){const data=await response.json();throw new Error(typeof data.detail==='string'&&/[\u3400-\u9fff]/.test(data.detail)?data.detail:'無法完成操作，請重新載入後重試。');}return response.json();}
function announce(){if(typeof BroadcastChannel==='function'){const channel=new BroadcastChannel('demo-erp-records');channel.postMessage({type:'erp-record-changed',entity:'gantt_tasks'});channel.close();}}
function openEditor(id,initial){const query=new URLSearchParams({entity:'gantt_tasks',embedded:'1'});if(id!==null)query.set('record_id',id);else{query.set('initial_field',initial.field);query.set('initial_value',initial.value??'');}frame.src='./?'+query;dialog.showModal();}
const board=createKanban({fields:{id:'id',title:'name',column:'status',date:'end_date'},columns:definitions.status,onMove:move});$('#board').append(board);
async function move({id,field,from,to,signal}){
  if($('#simulate-failure').checked){$('#simulate-failure').checked=false;await new Promise(resolve=>setTimeout(resolve,400));throw new Error('模擬儲存失敗，資料庫未變更。');}
  const saved=await api(`/api/gantt_tasks/${id}/category`,{method:'PATCH',signal,body:JSON.stringify({field,value:to,previous:from??''})});announce();return saved;
}
function display(){const field=$('#grouping').value,otherField=field==='status'?'group_key':'status';if(configuredField!==field){board.configure({fields:{id:'id',title:'name',column:field,date:'end_date'},columns:definitions[field],displayFields:[{key:'start_date',label:'開始日期'},{key:'progress',label:'進度',format:value=>`${value}%`},{key:otherField,label:field==='status'?'專案群組':'狀態',format:value=>definitions[otherField].find(column=>column.id===value)?.label??value}],labels:{title:field==='status'?'依任務狀態分類':'依專案群組分類',date:'結束日期'},onMove:move,onSelect:id=>openEditor(id),onCreate:column=>openEditor(null,column)});configuredField=field;}board.setRecords(rows);}
async function refresh(){
  if(board.pending.size){scheduleRefresh();return;}const request=++sequence;abort?.abort();abort=new AbortController();$('#summary').textContent='正在讀取任務記錄…';
  try{const records=[];for(let page=1;;page++){const result=await api(`/api/gantt_tasks?page=${page}&page_size=100&sort=id`,{signal:abort.signal});records.push(...result.rows);if(records.length>=result.total||!result.rows.length)break;}if(request!==sequence)return;rows=records;display();$('#summary').textContent=`已載入 ${records.length} 筆實際任務。`;}catch(error){if(request===sequence&&error.name!=='AbortError')$('#summary').textContent='無法讀取記錄，請確認服務後重試。';}
}
function scheduleRefresh(){clearTimeout(timer);timer=setTimeout(refresh,60);}
board.addEventListener('pending-change',event=>{$('#grouping').disabled=$('#refresh').disabled=event.detail.pending>0;});
$('#grouping').onchange=display;$('#refresh').onclick=refresh;$('#close-editor').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{frame.src='about:blank';});
window.addEventListener('message',event=>{if(event.origin===location.origin&&event.source===frame.contentWindow&&event.data?.type==='erp-record-changed'&&event.data.entity==='gantt_tasks'){dialog.close();scheduleRefresh();}});
function connect(){if(typeof BroadcastChannel==='function'&&!changes){changes=new BroadcastChannel('demo-erp-records');changes.onmessage=event=>{if(event.data?.entity==='gantt_tasks')scheduleRefresh();};}}
connect();window.addEventListener('pageshow',connect);window.addEventListener('pagehide',()=>{abort?.abort();clearTimeout(timer);changes?.close();changes=null;});refresh();
