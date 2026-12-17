// Standalone display component. The caller owns records, editing and persistence.
const DAY=86400000;
export function parseDay(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value ? time/DAY : null;
}
const iso=day=>new Date(day*DAY).toISOString().slice(0,10);
const localToday=()=>{const now=new Date();return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;};
const monthStart=day=>parseDay(iso(day).slice(0,7)+'-01');
const weekStart=day=>day-((new Date(day*DAY).getUTCDay()+6)%7);
const nextMonth=(day,count=1)=>{const date=new Date(day*DAY);date.setUTCMonth(date.getUTCMonth()+count,1);return date.getTime()/DAY;};

// Coordinates use UTC calendar days, never local elapsed hours. End dates are inclusive.
export function taskGeometry(start,end,origin,pixelsPerDay) {
  return {left:(start-origin)*pixelsPerDay,width:(end-start+1)*pixelsPerDay};
}
export function buildTimeline(start,end,scale) {
  if(!['day','week','month'].includes(scale)||!Number.isInteger(start)||!Number.isInteger(end)||end<start)throw new TypeError('時間軸日期或刻度無效。');
  const first=scale==='month'?monthStart(start):scale==='week'?weekStart(start):start;
  const last=scale==='month'?nextMonth(monthStart(end)):scale==='week'?weekStart(end)+7:end+1;
  const days=last-first;
  // Bound DOM and CSS dimensions for very long ranges without restricting record dates.
  const pixelsPerDay=Math.min({day:36,week:12,month:5}[scale],10000000/days);
  const ticks=[];
  if(scale==='month') {
    const months=(new Date((last-1)*DAY).getUTCFullYear()-new Date(first*DAY).getUTCFullYear())*12+new Date((last-1)*DAY).getUTCMonth()-new Date(first*DAY).getUTCMonth()+1;
    const step=Math.max(1,Math.ceil(months/1500));
    for(let day=first;day<last;day=nextMonth(day,step))ticks.push({day,label:iso(day).slice(0,7),end:Math.min(last,nextMonth(day,step))});
  } else {
    const unit=scale==='week'?7:1,step=unit*Math.max(1,Math.ceil(days/unit/1500));
    for(let day=first;day<last;day+=step)ticks.push({day,label:scale==='week'?`${iso(day)} 起`:iso(day).slice(5),end:Math.min(last,day+step)});
  }
  return {first,last,days,pixelsPerDay,width:days*pixelsPerDay,ticks};
}

export class Gantt extends HTMLElement {
  constructor(){
    super();this.attachShadow({mode:'open'});
    this.shadowRoot.innerHTML=`<link rel="stylesheet" href="${new URL('./gantt.css',import.meta.url)}"><section><h2></h2><div class="toolbar"><label><span class="scale-label"></span><select aria-label="時間刻度"></select></label><button class="today-button"></button></div><p class="range"></p><div class="legend" aria-label="狀態圖例"></div><p class="diagnostics" role="status" aria-live="polite"></p><div class="viewport" tabindex="0" role="region" aria-label="甘特圖，可水平與垂直捲動"><div class="grid"></div></div></section>`;
    this.$=selector=>this.shadowRoot.querySelector(selector);this.collapsed=new Set();this.tasks=[];this.errors=[];
  }
  configure({fields={},groups=[],statusColors={},onTaskClick,scale='week',today=localToday(),height=520,labelWidth=320,labels={}}={}){
    if(!['day','week','month'].includes(scale)||parseDay(today)===null||!Number.isFinite(height)||height<100||!Number.isFinite(labelWidth)||labelWidth<100||!Array.isArray(groups)||(onTaskClick!==undefined&&typeof onTaskClick!=='function'))throw new TypeError('甘特圖設定無效。');
    const mapping={id:'id',name:'name',start:'start',end:'end',progress:'progress',status:'status',group:'group',...fields};
    if(Object.values(mapping).some(key=>typeof key!=='string'||!key))throw new TypeError('欄位映射必須是欄位識別碼。');
    const ids=new Set();
    for(const group of groups){if(!group||!['string','number'].includes(typeof group.id)||group.id===''||(typeof group.id==='number'&&!Number.isFinite(group.id))||ids.has(group.id)||typeof group.label!=='string')throw new TypeError('群組定義必須具有唯一識別碼與名稱。');ids.add(group.id);}
    for(const status of Object.values(statusColors)){const color=typeof status==='string'?status:status?.color;if(typeof color!=='string'||!CSS.supports('color',color))throw new TypeError('狀態色彩設定無效。');}
    this.config={fields:mapping,groups:groups.map(group=>({...group})),statusColors:structuredClone(statusColors),onTaskClick,today,height,labelWidth};this.scale=scale;
    this.labels={title:'甘特圖',scale:'時間刻度',day:'日',week:'週',month:'月',today:'今天',goToday:'移至今天',task:'任務／日期／進度／狀態',empty:'尚無可顯示的任務。',ungrouped:'未分組',unknown:'未設定',invalid:'下列記錄無法顯示：',...labels};
    this.$('h2').textContent=this.labels.title;this.$('.scale-label').textContent=this.labels.scale;
    this.$('select').setAttribute('aria-label',this.labels.scale);
    this.$('select').replaceChildren(...['day','week','month'].map(value=>{const option=document.createElement('option');option.value=value;option.textContent=this.labels[value];return option;}));this.$('select').value=scale;
    this.$('select').onchange=()=>this.setScale(this.$('select').value);
    this.$('.today-button').textContent=this.labels.goToday;this.$('.today-button').onclick=()=>this.scrollToToday();
    this.$('.viewport').style.height=`${height}px`;this.collapsed.clear();this.setTasks([]);return this;
  }
  setTasks(records){
    if(!this.config||!Array.isArray(records))throw new TypeError('請先設定元件並提供任務陣列。');
    const field=this.config.fields,seen=new Set(),duplicates=new Set();this.tasks=[];this.errors=[];
    for(const record of records){
      const id=record?.[field.id],name=String(record?.[field.name]??this.labels.unknown),start=parseDay(record?.[field.start]),end=parseDay(record?.[field.end]);
      const rawProgress=record?.[field.progress]??0,progress=typeof rawProgress==='number'||(typeof rawProgress==='string'&&rawProgress.trim()!=='')?Number(rawProgress):NaN;
      const group=record?.[field.group]===''?null:record?.[field.group]??null,status=record?.[field.status]===''?null:record?.[field.status]??null;
      if(!['string','number'].includes(typeof id)||id===''||(typeof id==='number'&&!Number.isFinite(id))) {this.errors.push(`${name}：記錄識別碼無效。`);continue;}
      if(seen.has(id)){duplicates.add(id);this.errors.push(`${name}：記錄識別碼重複。`);continue;}seen.add(id);
      if(start===null||end===null||end<start){this.errors.push(`${name}：日期無效或結束日早於開始日。`);continue;}
      if(!Number.isFinite(progress)||progress<0||progress>100){this.errors.push(`${name}：進度必須介於 0 與 100。`);continue;}
      if([group,status].some(value=>value!==null&&(!['number','string'].includes(typeof value)||(typeof value==='number'&&!Number.isFinite(value))))){this.errors.push(`${name}：群組或狀態識別碼無效。`);continue;}
      this.tasks.push({id,name,start,end,progress,group,status,record:structuredClone(record)});
    }
    this.tasks=this.tasks.filter(task=>!duplicates.has(task.id));this.render();
  }
  setScale(scale){if(!['day','week','month'].includes(scale))throw new TypeError('不支援的時間刻度。');this.scale=scale;this.$('select').value=scale;this.render();}
  status(value){const entry=this.config.statusColors[value];return {label:typeof entry==='object'?entry.label??String(value):value===null?this.labels.unknown:String(value),color:typeof entry==='string'?entry:entry?.color??'#637d94'};}
  choose(task){this.config.onTaskClick?.(task.id,{record:structuredClone(task.record)});this.dispatchEvent(new CustomEvent('task-select',{detail:{id:task.id,record:structuredClone(task.record)}}));}
  scrollToDate(value){const day=parseDay(value);if(day===null)throw new TypeError('捲動目標日期無效。');this.$('.viewport').scrollLeft=Math.max(0,(day-this.timeline.first)*this.timeline.pixelsPerDay-80);}
  scrollToToday(){this.scrollToDate(this.config.today);}
  render(){
    const viewport=this.$('.viewport'),left=viewport.scrollLeft,top=viewport.scrollTop,today=parseDay(this.config.today);
    let start=today-7,end=today+7;for(const task of this.tasks){start=Math.min(start,task.start-2);end=Math.max(end,task.end+2);}
    start=Math.max(parseDay('0000-01-01'),start);end=Math.min(parseDay('9999-12-31'),end);
    const timeline=this.timeline=buildTimeline(start,end,this.scale),width=this.config.labelWidth,grid=this.$('.grid');
    grid.style.setProperty('--names',`${width}px`);grid.style.setProperty('--timeline',`${timeline.width}px`);grid.style.width=`${width+timeline.width}px`;grid.replaceChildren();
    this.$('.range').textContent=`${iso(timeline.first)} ～ ${iso(timeline.last-1)}`;
    const statuses=new Map(Object.entries(this.config.statusColors));for(const task of this.tasks)if(!statuses.has(String(task.status)))statuses.set(String(task.status),this.status(task.status));
    this.$('.legend').replaceChildren(...[...statuses].map(([key,value])=>{const item=document.createElement('span'),swatch=document.createElement('i'),entry=this.status(key);swatch.style.background=typeof value==='object'?value.color:entry.color;item.append(swatch,document.createTextNode(typeof value==='object'?value.label??key:entry.label));return item;}));
    this.$('.diagnostics').textContent=this.errors.length?`${this.labels.invalid} ${this.errors.join(' ')}`:'';
    const lines=document.createElement('div');lines.className='lines';lines.style.left=`${width}px`;lines.style.width=`${timeline.width}px`;
    for(const tick of timeline.ticks){const line=document.createElement('i');line.style.left=`${(tick.day-timeline.first)*timeline.pixelsPerDay}px`;lines.append(line);}grid.append(lines);
    const header=document.createElement('div');header.className='row header';const corner=document.createElement('div');corner.className='name corner';corner.textContent=this.labels.task;
    const timeHeader=document.createElement('div');timeHeader.className='time-header';
    for(const tick of timeline.ticks){const cell=document.createElement('span');cell.textContent=tick.label;cell.title=iso(tick.day);cell.style.left=`${(tick.day-timeline.first)*timeline.pixelsPerDay}px`;cell.style.width=`${(tick.end-tick.day)*timeline.pixelsPerDay}px`;timeHeader.append(cell);}
    const todayHead=document.createElement('b');todayHead.className='today-head';todayHead.textContent=this.labels.today;todayHead.style.left=`${(today-timeline.first)*timeline.pixelsPerDay}px`;timeHeader.append(todayHead);header.append(corner,timeHeader);grid.append(header);
    const groups=new Map(this.config.groups.map(group=>[group.id,{label:group.label,tasks:[]} ]));
    for(const task of this.tasks){if(!groups.has(task.group))groups.set(task.group,{label:task.group===null?this.labels.ungrouped:String(task.group),tasks:[]});groups.get(task.group).tasks.push(task);}
    for(const [id,group] of groups){
      const row=document.createElement('div');row.className='row group-row';const name=document.createElement('div');name.className='name';const toggle=document.createElement('button');toggle.className='group-toggle';toggle.setAttribute('aria-expanded',String(!this.collapsed.has(id)));toggle.textContent=`${this.collapsed.has(id)?'▸':'▾'} ${group.label}（${group.tasks.length}）`;
      toggle.onclick=()=>{if(this.collapsed.has(id))this.collapsed.delete(id);else this.collapsed.add(id);this.render();};name.append(toggle);row.append(name,document.createElement('div'));grid.append(row);
      if(this.collapsed.has(id))continue;
      for(const task of group.tasks){
        const row=document.createElement('div');row.className='row task-row';row.dataset.taskId=String(task.id);const name=document.createElement('div');name.className='name';
        const button=document.createElement('button');button.className='task-name';button.textContent=task.name;button.onclick=()=>this.choose(task);
        const meta=document.createElement('small');meta.textContent=`${iso(task.start)} ～ ${iso(task.end)} · ${task.progress}% · ${this.status(task.status).label}`;name.append(button,meta);
        const plot=document.createElement('div');plot.className='plot';const bar=document.createElement('button');bar.className='bar';const position=taskGeometry(task.start,task.end,timeline.first,timeline.pixelsPerDay);
        bar.style.left=`${position.left}px`;bar.style.width=`${position.width}px`;bar.style.setProperty('--status',this.status(task.status).color);
        bar.setAttribute('aria-label',`${task.name}，${iso(task.start)} 至 ${iso(task.end)}，${task.progress}%，${this.status(task.status).label}`);bar.title=bar.getAttribute('aria-label');bar.onclick=()=>this.choose(task);
        const progress=document.createElement('span');progress.className='progress';progress.style.width=`${task.progress}%`;const label=document.createElement('span');label.className='bar-label';label.textContent=`${task.name} ${task.progress}%`;bar.append(progress,label);plot.append(bar);row.append(name,plot);grid.append(row);
      }
    }
    if(!this.tasks.length){const row=document.createElement('div');row.className='empty';row.textContent=this.labels.empty;grid.append(row);}
    const marker=document.createElement('div');marker.className='today-marker';marker.title=`${this.labels.today} ${this.config.today}`;marker.setAttribute('aria-label',marker.title);marker.style.left=`${width+(today-timeline.first)*timeline.pixelsPerDay}px`;grid.append(marker);
    viewport.scrollLeft=left;viewport.scrollTop=top;
  }
}
if(!customElements.get('erp-gantt'))customElements.define('erp-gantt',Gantt);
export const createGantt=config=>document.createElement('erp-gantt').configure(config);
