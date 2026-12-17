import {createResourceScheduler} from '/components/resource-scheduler/resource-scheduler.js';
const $=selector=>document.querySelector(selector),dialog=$('#editor');
async function api(path,options={}){const response=await fetch(path,{...options,headers:{'Content-Type':'application/json'}});if(!response.ok){const body=await response.json();throw new Error(typeof body.detail==='string'?body.detail:'資料驗證失敗，請檢查資源及時間。');}return response.json();}
function openEditor(parameters){const query=new URLSearchParams({entity:'scheduler_schedules',embedded:'1',conflict_mode:scheduler.getState().conflictMode,...parameters});dialog.querySelector('iframe').src='./?'+query;dialog.showModal();}
async function savePlacement(change){return api(`/api/scheduler_schedules/${change.id}/placement`,{method:'PATCH',body:JSON.stringify({resource_id:change.resourceId,starts_at:change.start,ends_at:change.end,revision:change.record.revision,action:change.action,conflict_policy:change.conflictMode==='validate'?'reject':'allow'})});}
const scheduler=createResourceScheduler({timeZone:'Asia/Taipei',view:'day',snap:30,height:370,
 resourceFields:{id:'id',name:'name',category:'category',color:'color'},
 scheduleFields:{id:'id',resourceId:'resource_id',title:'title',start:'starts_at',end:'ends_at',status:'status',color:'color',recordId:'task_id',allDay:'all_day'},
 statusColors:{planned:{label:'預定',color:'#2563eb'},active:{label:'進行中',color:'#15803d'},blocked:{label:'暫停',color:'#a16207'},done:{label:'完成',color:'#7c3aed'}},
 dataProvider:({signal})=>api('/api/scheduler/data',{signal}),onMove:savePlacement,onResize:savePlacement,
 onCreate:({resourceId,start,end})=>openEditor({initial_resource:resourceId,initial_start:start,initial_end:end}),
 onSelect:(id,{record})=>{if(scheduler.getState().readOnly){$('#message').textContent=`唯讀：${record.title} #${id}，${record.starts_at} → ${record.ends_at}`;return;}openEditor({record_id:id});}
});
$('#scheduler').append(scheduler);$('#conflict-mode').onchange=event=>scheduler.setConflictMode(event.target.value);$('#read-only').onchange=event=>scheduler.setReadOnly(event.target.checked);
$('#close-editor').onclick=()=>dialog.close();dialog.onclose=()=>scheduler.refresh();
window.addEventListener('message',event=>{if(event.origin===location.origin&&event.source===dialog.querySelector('iframe').contentWindow&&event.data?.type==='erp-record-changed'&&event.data.entity==='scheduler_schedules')scheduler.refresh();});
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('demo-erp-records'):null;if(channel)channel.onmessage=event=>{if(event.data?.entity==='scheduler_schedules')scheduler.refresh();};window.addEventListener('pagehide',()=>{channel?.close();scheduler.destroy();});
