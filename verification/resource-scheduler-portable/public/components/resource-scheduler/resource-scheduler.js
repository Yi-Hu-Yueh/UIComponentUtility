import {MINUTE,DAY,addDays,addMonths,validDate,localDate,localDateTime,fromLocal,zonedISO,instant,period,overlaps,layoutLanes,snappedDelta} from './time.js';

const key=id=>`${typeof id}:${id}`;
const validId=id=>(typeof id==='string'&&id.length>0)||(typeof id==='number'&&Number.isFinite(id));
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const color=value=>/^#[0-9a-f]{6}$/i.test(value??'')?value:'#2563eb';
const defaults={previous:'上一期間',next:'下一期間',today:'今天',date:'日期選擇',search:'資源搜尋',category:'資源分類',all:'全部分類',resource:'資源',refresh:'重新整理',create:'新增排程',adjust:'調整時間與資源',day:'日',week:'週',month:'月',loading:'資料載入中…',empty:'沒有符合條件的資源。',noSchedules:'此期間沒有排程。',saving:'儲存中…',saved:'排程已儲存並重新整理。',cancelled:'已取消，原排程未變更。',conflicts:'時間重疊提示',noConflicts:'此期間沒有同一資源的時間重疊。',readonly:'唯讀模式',start:'開始時間',end:'結束時間（不包含）',save:'儲存調整',cancel:'取消',allDay:'全天',legend:'排程狀態圖例',timeZone:'時區',warn:'此排程與同一資源的其他排程重疊，仍要儲存嗎？',busy:'請等候目前儲存完成。',select:'請先點選一筆排程。'};

export function createResourceScheduler(options={}){
  let config={timeZone:'UTC',view:'day',snap:30,height:380,labelWidth:210,minRowHeight:88,readOnly:false,conflictMode:'display',resourceFields:{},scheduleFields:{},resourceDisplayFields:[],statusColors:{},resources:[],schedules:[],...options};
  let labels={...defaults,...options.labels},rf={id:'id',name:'name',category:'category',color:'color',...config.resourceFields},sf={id:'id',resourceId:'resourceId',title:'title',start:'start',end:'end',status:'status',color:'color',recordId:'recordId',allDay:'allDay',...config.scheduleFields};
  let date=config.date??localDate(Date.now(),config.timeZone),view=config.view,snap=config.snap,resources=[],schedules=[],normalized=[],diagnostics=[],search='',category='',selected=null,pending=false,loading=false,destroyed=false,sequence=0,loadController=null,gesture=null,ghost=null,refreshQueued=false;
  let range,ppm,width,tracks=new Map(),timer;
  if(!validDate(date)||!['day','week','month'].includes(view)||![15,30,60].includes(snap)||!['display','warn','validate'].includes(config.conflictMode))throw new TypeError('排程設定無效。');
  new Intl.DateTimeFormat('zh-TW',{timeZone:config.timeZone});
  const host=node('section');host.className='resource-scheduler';const root=host.attachShadow({mode:'open'});
  const css=node('link');css.rel='stylesheet';css.href=new URL('./resource-scheduler.css',import.meta.url).href;root.append(css);
  const toolbar=node('div',undefined,'toolbar'),filters=node('div',undefined,'toolbar filters'),legend=node('div',undefined,'legend'),status=node('p',undefined,'status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const viewport=node('div',undefined,'viewport');viewport.tabIndex=0;viewport.setAttribute('aria-label','資源與時間排程表');viewport.style.height=config.height+'px';
  const grid=node('div',undefined,'grid');viewport.append(grid);
  const notes=node('div',undefined,'notes'),conflictBox=node('details',undefined,'conflict-box');conflictBox.open=true;
  const adjustment=node('dialog');adjustment.setAttribute('aria-label',labels.adjust);
  root.append(toolbar,filters,legend,status,viewport,notes,conflictBox,adjustment);
  const button=(text,handler,parent=toolbar)=>{const b=node('button',text);b.type='button';b.onclick=handler;parent.append(b);return b;};
  const previousButton=button(labels.previous,()=>navigate(-1)),todayButton=button(labels.today,()=>setDate(localDate(Date.now(),config.timeZone))),nextButton=button(labels.next,()=>navigate(1));
  const dateLabel=node('label',labels.date),dateInput=node('input');dateInput.type='date';dateInput.value=date;dateLabel.append(dateInput);toolbar.append(dateLabel);dateInput.onchange=()=>{try{setDate(dateInput.value);}catch(error){message(error.message,true);}};
  const viewButtons=new Map(['day','week','month'].map(value=>[value,button(labels[value],()=>setView(value))]));
  const refreshButton=button(labels.refresh,()=>refresh()),createButton=button(labels.create,()=>createAt(firstResource(),range.start)),adjustButton=button(labels.adjust,()=>showAdjustment());
  const searchLabel=node('label',labels.search),searchInput=node('input');searchInput.type='search';searchInput.placeholder=labels.search;searchLabel.append(searchInput);filters.append(searchLabel);searchInput.oninput=()=>{if(gesture)cancelGesture();search=searchInput.value;render();};
  const categoryLabel=node('label',labels.category),categorySelect=node('select');categoryLabel.append(categorySelect);filters.append(categoryLabel);categorySelect.onchange=()=>{if(gesture)cancelGesture();category=categorySelect.value;render();};
  const intervalLabel=node('label','時間間隔'),intervalSelect=node('select');for(const minutes of [15,30,60]){const o=node('option',`${minutes} 分鐘`);o.value=minutes;intervalSelect.append(o);}intervalSelect.value=snap;intervalSelect.onchange=()=>setIntervalMinutes(Number(intervalSelect.value));intervalLabel.append(intervalSelect);filters.append(intervalLabel);
  filters.append(node('span',`${labels.timeZone}：${config.timeZone}`));
  function message(text,error=false){status.textContent=text;status.classList.toggle('error',error);}
  function emit(type,detail){host.dispatchEvent(new CustomEvent(type,{detail}));}
  function firstResource(){return visibleResources()[0]?.[rf.id];}
  function visibleResources(){return resources.filter(row=>(!category||key(row[rf.category])===category)&&(!search||[row[rf.name],row[rf.category],...config.resourceDisplayFields.map(f=>row[f.key])].some(v=>String(v??'').toLocaleLowerCase().includes(search.toLocaleLowerCase()))));}
  function normalize(){
    diagnostics=[];const ids=new Set(),resourceIds=new Set();resources=resources.filter(row=>{const id=row[rf.id];if(!validId(id)||resourceIds.has(key(id))){diagnostics.push('資源識別碼無效或重複。');return false;}resourceIds.add(key(id));return true;});
    normalized=[];
    for(const raw of schedules){try{const id=raw[sf.id],resourceId=raw[sf.resourceId],allDay=raw[sf.allDay]===true||raw[sf.allDay]===1;if(!validId(id)||ids.has(key(id)))throw new TypeError('排程識別碼無效或重複。');ids.add(key(id));if(!resourceIds.has(key(resourceId)))throw new TypeError(`排程 ${id} 的資源不存在。`);const start=instant(raw[sf.start],allDay,config.timeZone),end=instant(raw[sf.end],allDay,config.timeZone);if(end<=start)throw new TypeError(`排程 ${id} 的結束須晚於開始。`);normalized.push({id,resourceId,start,end,allDay,raw});}catch(error){diagnostics.push(error.message);}}
  }
  function replaceData(data){if(!data||!Array.isArray(data.resources)||!Array.isArray(data.schedules))throw new TypeError('資料來源須回傳資源與排程陣列。');resources=data.resources.map(row=>({...row}));schedules=data.schedules.map(row=>({...row}));normalize();render();}
  function displayTime(record){return record.allDay?`${record.raw[sf.start]} → ${record.raw[sf.end]}（${labels.allDay}，結束日不包含）`:`${localDateTime(record.start,config.timeZone)} → ${localDateTime(record.end,config.timeZone)} ${config.timeZone}`;}
  function title(record){return String(record.raw[sf.title]??record.id);}
  function currentRecord(id){return normalized.find(record=>key(record.id)===key(id));}
  function selectable(record){selected=record.id;render();config.onSelect?.(record.id,{record:{...record.raw},recordId:record.raw[sf.recordId]});emit('schedule-select',{id:record.id,recordId:record.raw[sf.recordId]});}
  function refreshControls(){
    for(const [value,b]of viewButtons){b.setAttribute('aria-pressed',String(value===view));b.disabled=pending;}
    for(const b of [previousButton,nextButton,todayButton,dateInput,intervalSelect,refreshButton])b.disabled=pending;
    createButton.disabled=pending||config.readOnly||firstResource()===undefined||!config.onCreate;adjustButton.disabled=pending||config.readOnly||selected===null;
    host.setAttribute('aria-busy',String(pending||loading));
  }
  function render(){
    if(destroyed)return;
    range=period(date,view,config.timeZone);ppm=view==='day'?1.2:view==='week'?14/60:80/(24*60);width=(range.end-range.start)/MINUTE*ppm;
    const oldX=viewport.scrollLeft,oldY=viewport.scrollTop;grid.style.width=(config.labelWidth+width)+'px';grid.style.setProperty('--label-width',config.labelWidth+'px');grid.replaceChildren();tracks=new Map();
    const header=node('div',undefined,'timeline-header'),corner=node('div',labels.resource,'corner');header.append(corner);const ticks=node('div',undefined,'ticks');ticks.style.width=width+'px';header.append(ticks);grid.append(header);
    let day=range.first;
    while(day<range.last){const start=fromLocal(day+'T00:00:00',config.timeZone),next=fromLocal(addDays(day,1)+'T00:00:00',config.timeZone),x=(start-range.start)/MINUTE*ppm,w=(next-start)/MINUTE*ppm;const tick=node('div',`${day.slice(5)} ${['日','一','二','三','四','五','六'][new Date(day+'T00:00:00Z').getUTCDay()]}`,'date-tick');tick.style.left=x+'px';tick.style.width=w+'px';ticks.append(tick);day=addDays(day,1);}
    const step=view==='day'?60:view==='week'?360:1440;
    for(let ms=range.start;ms<range.end;ms+=step*MINUTE){const tick=node('span',view==='month'?localDate(ms,config.timeZone).slice(-2):localDateTime(ms,config.timeZone).slice(11,16),'sub-tick');tick.style.left=(ms-range.start)/MINUTE*ppm+'px';ticks.append(tick);}
    const visible=visibleResources(),allConflicts=[];
    for(const resource of visible){
      const resourceId=resource[rf.id],records=normalized.filter(r=>key(r.resourceId)===key(resourceId)&&r.start<range.end&&range.start<r.end),layout=layoutLanes(records);
      const row=node('div',undefined,'resource-row');row.dataset.resourceKey=key(resourceId);row.style.height=Math.max(config.minRowHeight,layout.laneCount*32+12)+'px';
      const label=node('div',undefined,'resource-label');label.style.borderLeftColor=color(resource[rf.color]);label.append(node('strong',String(resource[rf.name]??resourceId)),node('small',String(resource[rf.category]??'')));
      for(const field of config.resourceDisplayFields)label.append(node('small',`${field.label??field.key}：${field.format?field.format(resource[field.key],resource):resource[field.key]??''}`));
      const track=node('div',undefined,'track');track.style.width=width+'px';track.style.setProperty('--step',((view==='day'?snap:view==='week'?360:1440)*ppm)+'px');track.dataset.resourceKey=key(resourceId);tracks.set(key(resourceId),{element:track,row,resourceId});
      for(const conflict of layout.conflicts){const overlap=node('div',undefined,'overlap');overlap.style.left=(Math.max(conflict.start,range.start)-range.start)/MINUTE*ppm+'px';overlap.style.width=(Math.min(conflict.end,range.end)-Math.max(conflict.start,range.start))/MINUTE*ppm+'px';overlap.title=`時間重疊：${conflict.ids.map(id=>title(currentRecord(id))).join('、')}`;track.append(overlap);allConflicts.push({...conflict,resourceId});}
      for(const record of records){const b=node('div',undefined,'schedule');b.tabIndex=0;b.setAttribute('role','button');b.setAttribute('aria-label',`${title(record)}；${displayTime(record)}`);b.dataset.id=String(record.id);b.dataset.key=key(record.id);b.dataset.start=record.raw[sf.start];b.dataset.end=record.raw[sf.end];b.dataset.lane=layout.lanes.get(record.id);b.classList.toggle('selected',key(record.id)===key(selected));b.classList.toggle('conflicting',layout.conflicts.some(c=>c.ids.some(id=>key(id)===key(record.id))));b.classList.toggle('readonly',config.readOnly);
        b.style.left=(Math.max(record.start,range.start)-range.start)/MINUTE*ppm+'px';b.style.width=Math.max(.5,(Math.min(record.end,range.end)-Math.max(record.start,range.start))/MINUTE*ppm)+'px';b.style.top=(6+layout.lanes.get(record.id)*32)+'px';
        const spec=config.statusColors[record.raw[sf.status]],fill=record.raw[sf.color]||((typeof spec==='object'?spec?.color:spec))||resource[rf.color];b.style.background=color(fill);b.title=`${title(record)} (#${record.id})\n${resource[rf.name]}\n${displayTime(record)}\n${typeof spec==='object'?spec.label:record.raw[sf.status]??''}`;
        const left=node('span',undefined,'handle start'),caption=node('span',(record.allDay?labels.allDay+' · ':'')+title(record),'caption'),right=node('span',undefined,'handle end');left.dataset.action='resize-start';right.dataset.action='resize-end';left.setAttribute('aria-label','調整開始時間');right.setAttribute('aria-label','調整結束時間');left.hidden=config.readOnly||record.start<range.start;right.hidden=config.readOnly||record.end>range.end;b.append(left,caption,right);
        b.onpointerdown=event=>beginGesture(event,record);b.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();selectable(record);}else if(event.key==='F2'&&!config.readOnly){selected=record.id;showAdjustment();}};track.append(b);
      }
      track.onclick=event=>{if(event.target===track&&!pending&&!config.readOnly){const rect=track.getBoundingClientRect(),elapsed=Math.floor((event.clientX-rect.left)/ppm/snap)*snap;createAt(resourceId,range.start+elapsed*MINUTE);}};
      row.append(label,track);grid.append(row);
    }
    const categories=new Map(resources.filter(r=>r[rf.category]!==undefined).map(r=>[key(r[rf.category]),String(r[rf.category]??'未分類')]));categorySelect.replaceChildren();const all=node('option',labels.all);all.value='';categorySelect.append(all);for(const[k,label]of categories){const o=node('option',label);o.value=k;categorySelect.append(o);}categorySelect.value=category;
    legend.replaceChildren(node('strong',labels.legend));for(const [id,spec]of Object.entries(config.statusColors)){const item=node('span',typeof spec==='object'?spec.label:id);item.style.setProperty('--color',color(typeof spec==='object'?spec.color:spec));legend.append(item);}
    notes.replaceChildren();if(config.readOnly)notes.append(node('p',labels.readonly));notes.append(node('p',`${range.first} → ${range.last}（結束不包含） · ${snap} 分鐘吸附；移動以原時間加上吸附差量，保留既有秒數。全天以完整日期移動。`));if(!visible.length)notes.append(node('p',labels.empty));else if(!normalized.some(r=>tracks.has(key(r.resourceId))&&r.start<range.end&&range.start<r.end))notes.append(node('p',labels.noSchedules));for(const error of diagnostics)notes.append(node('p',error,'error'));
    conflictBox.replaceChildren(node('summary',`${labels.conflicts}（${allConflicts.length}）`));if(!allConflicts.length)conflictBox.append(node('p',labels.noConflicts));for(const c of allConflicts){const p=node('p',`${resources.find(r=>key(r[rf.id])===key(c.resourceId))?.[rf.name]}：${localDateTime(c.start,config.timeZone)}–${localDateTime(c.end,config.timeZone)} `);for(const id of c.ids){const r=currentRecord(id);button(`${title(r)} #${id}`,()=>selectable(r),p);}conflictBox.append(p);}
    viewport.scrollLeft=oldX;viewport.scrollTop=oldY;refreshControls();drawNow();
  }
  function drawNow(){root.querySelectorAll('.now-marker').forEach(n=>n.remove());const now=Date.now();if(!range||now<range.start||now>=range.end)return;const x=(now-range.start)/MINUTE*ppm;for(const target of [root.querySelector('.ticks'),...Array.from(tracks.values(),t=>t.element)]){const marker=node('div',undefined,'now-marker');marker.style.left=x+'px';marker.title=`現在：${localDateTime(now,config.timeZone)}`;target?.append(marker);}}
  function createAt(resourceId,start){if(pending||config.readOnly||resourceId===undefined)return;const args={resourceId,start:zonedISO(start,config.timeZone),end:zonedISO(start+60*MINUTE,config.timeZone),allDay:false};config.onCreate?.(args);emit('schedule-create',args);}
  function beginGesture(event,record){if(event.button!==0||pending)return;event.preventDefault();selected=record.id;if(config.readOnly){selectable(record);return;}const action=event.target.dataset.action??'move';gesture={pointer:event.pointerId,action,record,x:event.clientX,y:event.clientY,scrollX:viewport.scrollLeft,moved:false,candidate:record};viewport.setPointerCapture(event.pointerId);root.querySelectorAll('.schedule').forEach(b=>b.classList.toggle('selected',b.dataset.key===key(record.id)));refreshControls();}
  function makeCandidate(record,resourceId,start,end){if(end<=start)throw new TypeError('結束時間須晚於開始時間。');if(!resources.some(r=>key(r[rf.id])===key(resourceId)))throw new TypeError('資源不存在。');const raw={...record.raw,[sf.resourceId]:resourceId,[sf.start]:record.allDay?localDate(start,config.timeZone):zonedISO(start,config.timeZone),[sf.end]:record.allDay?localDate(end,config.timeZone):zonedISO(end,config.timeZone)};return {...record,resourceId,start,end,raw};}
  function drawGhost(candidate){ghost?.remove();root.querySelectorAll('.resource-row.target').forEach(n=>n.classList.remove('target'));const target=tracks.get(key(candidate.resourceId));if(!target)return;target.row.classList.add('target');ghost=node('div',title(candidate),'ghost');ghost.style.left=(candidate.start-range.start)/MINUTE*ppm+'px';ghost.style.width=(candidate.end-candidate.start)/MINUTE*ppm+'px';ghost.style.top='6px';target.element.append(ghost);message(`${displayTime(candidate)} · ${resources.find(r=>key(r[rf.id])===key(candidate.resourceId))?.[rf.name]}`);}
  viewport.onpointermove=event=>{
    if(!gesture||event.pointerId!==gesture.pointer)return;const g=gesture,dx=event.clientX-g.x+viewport.scrollLeft-g.scrollX,dy=event.clientY-g.y;if(!g.moved&&Math.hypot(dx,dy)<4)return;g.moved=true;
    let delta=g.record.allDay?Math.round(dx/(1440*ppm))*DAY:snappedDelta(dx,ppm,snap),resourceId=g.record.resourceId;
    if(g.action==='move')for(const t of tracks.values()){const rect=t.element.getBoundingClientRect();if(event.clientY>=rect.top&&event.clientY<rect.bottom){resourceId=t.resourceId;break;}}
    try{let start=g.record.start+(g.action==='resize-end'?0:delta),end=g.record.end+(g.action==='resize-start'?0:delta);
      if(g.record.allDay){const days=delta/DAY;start=g.action==='resize-end'?g.record.start:fromLocal(addDays(g.record.raw[sf.start],days)+'T00:00:00',config.timeZone);end=g.action==='resize-start'?g.record.end:fromLocal(addDays(g.record.raw[sf.end],days)+'T00:00:00',config.timeZone);}
      g.candidate=makeCandidate(g.record,resourceId,start,end);drawGhost(g.candidate);
    }catch(error){g.candidate=null;message(error.message,true);ghost?.remove();}
    const box=viewport.getBoundingClientRect();if(event.clientX>box.right-24)viewport.scrollLeft+=12;else if(event.clientX<box.left+config.labelWidth+16)viewport.scrollLeft-=12;if(event.clientY>box.bottom-20)viewport.scrollTop+=8;else if(event.clientY<box.top+70)viewport.scrollTop-=8;
  };
  viewport.onpointerup=event=>{if(!gesture||gesture.pointer!==event.pointerId)return;const g=gesture;gesture=null;try{viewport.releasePointerCapture(event.pointerId);}catch{}ghost?.remove();ghost=null;root.querySelectorAll('.resource-row.target').forEach(n=>n.classList.remove('target'));if(!g.moved){selectable(g.record);return;}if(g.candidate)commit(g.record,g.candidate,g.action);else render();};
  function cancelGesture(){if(!gesture)return;const pointer=gesture.pointer;gesture=null;try{viewport.releasePointerCapture(pointer);}catch{}ghost?.remove();ghost=null;message(labels.cancelled);render();}
  viewport.onpointercancel=cancelGesture;root.addEventListener('keydown',event=>{if(event.key==='Escape')cancelGesture();});
  async function commit(before,candidate,action){
    if(destroyed)return false;if(pending){message(labels.busy,true);return false;}if(config.readOnly){message(labels.readonly,true);return false;}
    if(before.resourceId===candidate.resourceId&&before.start===candidate.start&&before.end===candidate.end){render();return false;}
    const callback=action==='move'?config.onMove:config.onResize;if(typeof callback!=='function'){message('尚未設定非同步儲存回呼。',true);render();return false;}
    const conflicts=normalized.filter(r=>key(r.id)!==key(before.id)&&key(r.resourceId)===key(candidate.resourceId)&&overlaps(r,candidate));
    pending=true;loadController?.abort();sequence++;loading=false;refreshControls();let saved=false;
    try{
      if(config.conflictMode==='warn'&&conflicts.length){const accepted=await(config.onConflictWarning?config.onConflictWarning({record:{...candidate.raw},conflicts:conflicts.map(r=>({...r.raw}))}):globalThis.confirm(labels.warn));if(!accepted){message(labels.cancelled);return false;}}
      drawGhost(candidate);message(labels.saving);
      const result=await callback({id:before.id,resourceId:candidate.resourceId,start:candidate.raw[sf.start],end:candidate.raw[sf.end],action,record:{...before.raw},previous:{resourceId:before.resourceId,start:before.raw[sf.start],end:before.raw[sf.end]},conflicts:conflicts.map(r=>({...r.raw})),conflictMode:config.conflictMode});
      if(destroyed)return false;
      if(!result||key(result[sf.id])!==key(before.id))throw new TypeError('儲存回呼須回傳具有相同穩定 ID 的完整已儲存記錄。');
      const resultDay=result[sf.allDay]===true||result[sf.allDay]===1,a=instant(result[sf.start],resultDay,config.timeZone),b=instant(result[sf.end],resultDay,config.timeZone);if(b<=a||!resources.some(r=>key(r[rf.id])===key(result[sf.resourceId])))throw new TypeError('儲存回應的資源或時間無效，請重新整理。');
      schedules=schedules.map(r=>key(r[sf.id])===key(before.id)?{...r,...result}:r);normalize();saved=true;emit('schedule-saved',{id:before.id,action,record:{...result}});
    }catch(error){if(!destroyed){message(error.message||String(error),true);emit('schedule-error',{id:before.id,error:error.message});}return false;}
    finally{pending=false;ghost?.remove();ghost=null;if(!destroyed)render();}
    if(saved&&!destroyed){if(config.dataProvider){const loaded=await refresh();message(loaded?labels.saved:'排程已儲存，但重新整理失敗；'+status.textContent,!loaded);}else message(labels.saved);}
    if(refreshQueued&&!destroyed){refreshQueued=false;await refresh();}return saved;
  }
  async function refresh(){
    if(destroyed)return false;if(pending){refreshQueued=true;return false;}if(!config.dataProvider){normalize();render();return true;}const request=++sequence;loadController?.abort();loadController=new AbortController();loading=true;refreshControls();message(labels.loading);
    try{const data=await config.dataProvider({signal:loadController.signal});if(destroyed||request!==sequence)return false;replaceData(data);message('已載入最新資料。');return true;}catch(error){if(!destroyed&&request===sequence&&error.name!=='AbortError')message(error.message||String(error),true);return false;}finally{if(request===sequence){loading=false;refreshControls();}}
  }
  function setDate(value){if(!validDate(value))throw new TypeError('日期無效。');if(pending)return;cancelGesture();date=value;dateInput.value=value;render();emit('period-change',{date,view});}
  function navigate(direction){setDate(view==='month'?addMonths(date,direction):addDays(date,direction*(view==='week'?7:1)));}
  function setView(value){if(!['day','week','month'].includes(value))throw new TypeError('檢視方式無效。');if(pending)return;cancelGesture();view=value;render();emit('period-change',{date,view});}
  function setIntervalMinutes(value){if(![15,30,60].includes(value))throw new TypeError('時間間隔須為15、30或60分鐘。');if(pending)return;cancelGesture();snap=value;intervalSelect.value=value;render();}
  function showAdjustment(id=selected){
    const record=currentRecord(id);if(!record){message(labels.select,true);return;}if(pending||config.readOnly)return;selected=id;adjustment.replaceChildren(node('h2',labels.adjust),node('p',`${title(record)} #${id} · ${config.timeZone}`));
    const form=node('form'),resourceLabel=node('label',labels.resource),select=node('select');for(const resource of resources){const o=node('option',String(resource[rf.name]??resource[rf.id]));o.value=key(resource[rf.id]);select.append(o);}select.value=key(record.resourceId);resourceLabel.append(select);form.append(resourceLabel);
    const inputs={};for(const [field,label]of [['start',labels.start],['end',labels.end]]){const l=node('label',label),i=node('input');i.type=record.allDay?'date':'datetime-local';i.step=record.allDay?'1':'.001';i.required=true;i.value=record.allDay?record.raw[sf[field]]:localDateTime(record[field],config.timeZone);l.append(i);form.append(l);inputs[field]=i;}
    const actions=node('div',undefined,'toolbar'),save=node('button',labels.save);save.type='submit';actions.append(save);button(labels.cancel,()=>adjustment.close(),actions);form.append(actions);
    form.onsubmit=event=>{event.preventDefault();try{const start=record.allDay?instant(inputs.start.value,true,config.timeZone):fromLocal(inputs.start.value,config.timeZone),end=record.allDay?instant(inputs.end.value,true,config.timeZone):fromLocal(inputs.end.value,config.timeZone),resource=resources.find(r=>key(r[rf.id])===select.value),candidate=makeCandidate(record,resource[rf.id],start,end);adjustment.close();commit(record,candidate,end-start===record.end-record.start?'move':'resize-end');}catch(error){message(error.message,true);}};adjustment.append(form);adjustment.showModal();
  }
  Object.assign(host,{
    refresh,setDate,setView,setInterval:setIntervalMinutes,previous:()=>navigate(-1),next:()=>navigate(1),goToday:()=>setDate(localDate(Date.now(),config.timeZone)),showAdjustment,
    setResources(value){if(pending)throw new Error(labels.busy);replaceData({resources:value,schedules});},setSchedules(value){if(pending)throw new Error(labels.busy);replaceData({resources,schedules:value});},setData(value){if(pending)throw new Error(labels.busy);replaceData(value);},
    setSearch(value){cancelGesture();search=String(value);searchInput.value=search;render();},setCategory(value){cancelGesture();category=value===null?'':key(value);render();},
    setReadOnly(value){cancelGesture();config.readOnly=Boolean(value);render();},setConflictMode(value){if(!['display','warn','validate'].includes(value))throw new TypeError('重疊處理設定無效。');config.conflictMode=value;},
    getState:()=>({date,view,snap,readOnly:config.readOnly,conflictMode:config.conflictMode,pending,loading,selected,diagnostics:[...diagnostics]}),getResources:()=>resources.map(r=>({...r})),getSchedules:()=>schedules.map(r=>({...r})),
    async moveSchedule(id,{resourceId,start,end}){const r=currentRecord(id);if(!r)throw new TypeError('找不到排程。');const a=instant(start,r.allDay,config.timeZone),b=instant(end,r.allDay,config.timeZone);if(b-a!==r.end-r.start)throw new TypeError('移動須保留原持續時間。');return commit(r,makeCandidate(r,resourceId,a,b),'move');},
    async resizeSchedule(id,{start,end}){const r=currentRecord(id);if(!r)throw new TypeError('找不到排程。');return commit(r,makeCandidate(r,r.resourceId,instant(start,r.allDay,config.timeZone),instant(end,r.allDay,config.timeZone)),'resize-end');},
    destroy(){destroyed=true;sequence++;loadController?.abort();cancelGesture();clearInterval(timer);if(adjustment.open)adjustment.close();host.remove();}
  });
  replaceData({resources:config.resources,schedules:config.schedules});timer=globalThis.setInterval(drawNow,60000);if(config.dataProvider)refresh();return host;
}
