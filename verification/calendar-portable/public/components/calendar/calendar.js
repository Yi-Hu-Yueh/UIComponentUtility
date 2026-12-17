// Standalone month calendar. The consuming application owns editing and persistence.
const DAY=86400000,MIN=Date.parse('0001-01-01T00:00:00Z')/DAY,MAX=Date.parse('9999-12-31T00:00:00Z')/DAY;
export function parseDay(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
  const time=Date.parse(value+'T00:00:00Z'),day=time/DAY;
  return Number.isFinite(time)&&day>=MIN&&day<=MAX&&new Date(time).toISOString().slice(0,10)===value?day:null;
}
export const formatDay=day=>Number.isInteger(day)&&day>=MIN&&day<=MAX?new Date(day*DAY).toISOString().slice(0,10):null;
const localToday=()=>{const date=new Date();return `${String(date.getFullYear()).padStart(4,'0')}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;};
const validId=id=>(typeof id==='string'&&id!=='')||(typeof id==='number'&&Number.isFinite(id));
const validValue=value=>value===null||typeof value==='string'||typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value));
const key=value=>`${typeof value}:${JSON.stringify(value)}`;
export function buildMonth(month,weekStartsOn=0){
  if(typeof month!=='string'||!/^\d{4}-\d{2}$/.test(month)||parseDay(month+'-01')===null||![0,1].includes(weekStartsOn))throw new TypeError('月份或星期起始設定無效。');
  const first=parseDay(month+'-01'),offset=(new Date(first*DAY).getUTCDay()-weekStartsOn+7)%7;
  return Array.from({length:42},(_,index)=>{const day=first-offset+index,date=formatDay(day);return {day,date,inMonth:date?.startsWith(month)??false};});
}
function shiftedMonth(month,delta){const [year,part]=month.split('-').map(Number),index=year*12+part-1+delta,nextYear=Math.floor(index/12);return nextYear<1||nextYear>9999?null:`${String(nextYear).padStart(4,'0')}-${String(index%12+1).padStart(2,'0')}`;}
const palette=['#2677bd','#25836a','#a86025','#9954a1','#b43d58','#537b37','#6361bb'];
function automaticColor(value){let hash=0;for(const char of key(value))hash=(hash*31+char.charCodeAt(0))>>>0;return palette[hash%palette.length];}

export class Calendar extends HTMLElement{
  constructor(){
    super();this.attachShadow({mode:'open'});this.events=[];this.errors=[];this.search='';this.categoryId=null;this.destroyed=false;
    this.shadowRoot.innerHTML=`<link rel="stylesheet" href="${new URL('./calendar.css',import.meta.url)}"><section><h2></h2><div class="navigation"><button class="previous"></button><h3 class="month" aria-live="polite"></h3><button class="next"></button><button class="today-button"></button></div><div class="filters"><label class="search-label"><span></span><input type="search"></label><label class="category-label"><span></span><select></select></label></div><div class="legend" role="group"></div><p class="diagnostics" role="status" aria-live="polite"></p><div class="weekdays" aria-hidden="true"></div><div class="grid" role="group"></div></section><dialog aria-labelledby="day-title"><div class="dialog-heading"><h3 id="day-title"></h3><button class="close"></button></div><p class="day-count"></p><div class="day-events"></div></dialog>`;
    this.$=selector=>this.shadowRoot.querySelector(selector);
    this.$('.close').onclick=()=>this.$('dialog').close();this.$('dialog').addEventListener('close',()=>{this.openDate=null;});
  }
  ensure(){if(this.destroyed)throw new Error('此行事曆已移除。');if(!this.config)throw new Error('請先設定行事曆。');}
  configure({fields={},categories=[],onCreate,onSelect,month,today,weekStartsOn=0,maxEventsPerDay=3,labels={}}={}){
    if(this.destroyed)throw new Error('此行事曆已移除。');
    const mapping={id:'id',title:'title',start:'start',end:'end',category:'category',...fields},day=today??localToday(),initialMonth=month??day.slice(0,7);
    buildMonth(initialMonth,weekStartsOn);
    if(parseDay(day)===null||Object.values(mapping).some(value=>typeof value!=='string'||!value)||!Array.isArray(categories)||[onCreate,onSelect].some(value=>value!=null&&typeof value!=='function')||!Number.isInteger(maxEventsPerDay)||maxEventsPerDay<1||maxEventsPerDay>20)throw new TypeError('行事曆欄位、事件上限或回呼設定無效。');
    const ids=new Set(),values=new Set(),normalized=categories.map(category=>{
      const value=Object.hasOwn(category,'value')?category.value:category.id;
      if(!validId(category.id)||ids.has(category.id)||!validValue(value)||values.has(key(value))||typeof category.label!=='string'||!category.label||typeof category.color!=='string'||!CSS.supports('color',category.color))throw new TypeError('分類必須具有唯一識別碼、分類值、名稱與有效色彩。');
      ids.add(category.id);values.add(key(value));return {...category,value};
    });
    const saved=this.events.map(event=>event.record);this.$('dialog').close();this.openDate=null;
    this.config={fields:mapping,categories:normalized,onCreate,onSelect,today:day,automaticToday:today===undefined,weekStartsOn,maxEventsPerDay};this.month=initialMonth;this.categoryId=null;
    this.labels={title:'行事曆',previous:'上一月',next:'下一月',today:'回到今天',todayMark:'今天',search:'搜尋事件',category:'事件分類',all:'全部分類',legend:'分類圖例',weekdays:['日','一','二','三','四','五','六'],add:'新增事件',more:'另有 {count} 筆',close:'關閉當日事件',empty:'此月沒有符合的事件。',emptyDay:'當日沒有符合的事件。',invalid:'下列記錄無法顯示：',uncategorized:'未分類',other:'其他分類',count:'共 {count} 筆事件',...labels};
    if(!Array.isArray(this.labels.weekdays)||this.labels.weekdays.length!==7)throw new TypeError('星期名稱必須有七項。');
    this.$('h2').textContent=this.labels.title;this.$('.previous').textContent=this.labels.previous;this.$('.next').textContent=this.labels.next;this.$('.today-button').textContent=this.labels.today;
    this.$('.previous').onclick=()=>this.previousMonth();this.$('.next').onclick=()=>this.nextMonth();this.$('.today-button').onclick=()=>this.goToday();
    this.$('.search-label span').textContent=this.labels.search;this.$('input').value=this.search;this.$('input').oninput=()=>this.setSearch(this.$('input').value);
    this.$('.category-label span').textContent=this.labels.category;this.$('select').onchange=()=>{const category=this.categories().find(category=>key(category.id)===this.$('select').value);this.setCategory(category?.id??null);};
    this.$('.close').textContent=this.labels.close;this.$('.legend').setAttribute('aria-label',this.labels.legend);
    this.setRecords(saved);return this;
  }
  setRecords(records){
    this.ensure();if(!Array.isArray(records))throw new TypeError('事件資料必須是陣列。');
    const fields=this.config.fields,seen=new Set(),duplicates=new Set(),events=[],errors=[];
    for(const record of records){
      const id=record?.[fields.id],title=record?.[fields.title],start=parseDay(record?.[fields.start]),end=parseDay(record?.[fields.end]),category=record?.[fields.category]??null;
      if(!validId(id)){errors.push('事件識別碼無效。');continue;}
      if(seen.has(id)){duplicates.add(id);errors.push(`識別碼 ${id} 重複。`);continue;}seen.add(id);
      if(typeof title!=='string'||!title||start===null||end===null||end<start||!validValue(category)){errors.push(`識別碼 ${id}：名稱、日期範圍或分類值無效。`);continue;}
      events.push({id,title,start,end,category,record:structuredClone(record)});
    }
    this.events=events.filter(event=>!duplicates.has(event.id)).sort((a,b)=>a.start-b.start||a.end-b.end||key(a.id).localeCompare(key(b.id)));this.errors=errors;
    if(this.categoryId!==null&&!this.categories().some(category=>category.id===this.categoryId))this.categoryId=null;
    this.refresh();return !errors.length;
  }
  getRecords(){this.ensure();return this.events.map(event=>structuredClone(event.record));}
  categories(){
    const result=this.config.categories.map(category=>({...category})),values=new Set(result.map(category=>key(category.value))),ids=new Set(result.map(category=>category.id));
    for(const event of this.events)if(!values.has(key(event.category))){let id=`auto:${key(event.category)}`;while(ids.has(id))id='_'+id;ids.add(id);values.add(key(event.category));result.push({id,value:event.category,label:event.category===null?this.labels.uncategorized:`${this.labels.other}：${event.category}`,color:automaticColor(event.category)});}
    return result;
  }
  setMonth(month){this.ensure();buildMonth(month,this.config.weekStartsOn);this.$('dialog').close();this.openDate=null;this.month=month;this.refresh();this.dispatchEvent(new CustomEvent('month-change',{detail:{month}}));}
  previousMonth(){this.ensure();const month=shiftedMonth(this.month,-1);if(month)this.setMonth(month);}
  nextMonth(){this.ensure();const month=shiftedMonth(this.month,1);if(month)this.setMonth(month);}
  goToday(){this.ensure();if(this.config.automaticToday)this.config.today=localToday();this.setMonth(this.config.today.slice(0,7));}
  setSearch(value){this.ensure();this.search=String(value);this.$('input').value=this.search;this.refresh();}
  setCategory(id){this.ensure();if(id!==null&&!this.categories().some(category=>category.id===id))throw new TypeError('找不到事件分類。');this.categoryId=id;this.refresh();}
  filteredEvents(){const query=this.search.trim().toLocaleLowerCase(),category=this.categories().find(category=>category.id===this.categoryId);return this.events.filter(event=>(!category||key(category.value)===key(event.category))&&(!query||[event.title,String(event.id),formatDay(event.start),formatDay(event.end)].some(value=>value.toLocaleLowerCase().includes(query))));}
  create(date){if(!this.config.onCreate)return;try{this.config.onCreate({date});this.dispatchEvent(new CustomEvent('date-select',{detail:{date}}));}catch{this.$('.diagnostics').textContent='無法開啟新增操作，請重試。';}}
  select(event,date){this.$('dialog').close();this.openDate=null;const context={record:structuredClone(event.record),date};try{this.config.onSelect?.(event.id,context);this.dispatchEvent(new CustomEvent('event-select',{detail:{id:event.id,...context}}));}catch{this.$('.diagnostics').textContent='無法開啟事件，請重試。';}}
  eventButton(event,date,full=false){
    const category=this.categories().find(category=>key(category.value)===key(event.category)),button=document.createElement('button');button.className=full?'event full-event':'event';button.dataset.recordId=String(event.id);button.dataset.recordType=typeof event.id;button.style.setProperty('--category-color',category.color);button.textContent=event.title;
    const description=`${event.title}，${formatDay(event.start)} 至 ${formatDay(event.end)}，${category.label}`;button.title=description;button.setAttribute('aria-label',description);button.onclick=()=>this.select(event,date);
    if(full){const detail=document.createElement('small');detail.textContent=`${formatDay(event.start)} ～ ${formatDay(event.end)} · ${category.label}`;button.append(detail);}return button;
  }
  showDay(date){this.ensure();if(parseDay(date)===null)throw new TypeError('日期無效。');this.openDate=date;this.renderDay();if(!this.$('dialog').open)this.$('dialog').showModal();}
  renderDay(){const date=this.openDate,day=parseDay(date),events=this.filteredEvents().filter(event=>event.start<=day&&event.end>=day);this.$('#day-title').textContent=date;this.$('.day-count').textContent=this.labels.count.replace('{count}',events.length);this.$('.day-events').replaceChildren(...events.map(event=>this.eventButton(event,date,true)));if(!events.length){const empty=document.createElement('p');empty.textContent=this.labels.emptyDay;this.$('.day-events').append(empty);}}
  refresh(){
    this.ensure();if(this.config.automaticToday)this.config.today=localToday();
    const categories=this.categories(),events=this.filteredEvents(),cells=buildMonth(this.month,this.config.weekStartsOn),[year,month]=this.month.split('-');this.$('.month').textContent=`${Number(year)} 年 ${Number(month)} 月`;this.$('.grid').setAttribute('aria-label',`${Number(year)} 年 ${Number(month)} 月日期`);
    this.$('.previous').disabled=!shiftedMonth(this.month,-1);this.$('.next').disabled=!shiftedMonth(this.month,1);
    const all=document.createElement('option');all.value='';all.textContent=this.labels.all;this.$('select').replaceChildren(all,...categories.map(category=>{const option=document.createElement('option');option.value=key(category.id);option.textContent=category.label;return option;}));this.$('select').value=this.categoryId===null?'':key(this.categoryId);
    this.$('.legend').replaceChildren(...categories.map(category=>{const button=document.createElement('button'),swatch=document.createElement('i');button.className='legend-item';button.setAttribute('aria-pressed',String(category.id===this.categoryId));swatch.style.background=category.color;button.append(swatch,document.createTextNode(category.label));button.onclick=()=>this.setCategory(this.categoryId===category.id?null:category.id);return button;}));
    this.$('.weekdays').replaceChildren(...Array.from({length:7},(_,index)=>{const label=document.createElement('span');label.textContent=this.labels.weekdays[(index+this.config.weekStartsOn)%7];return label;}));
    let matching=0;this.$('.grid').replaceChildren(...cells.map(({day,date,inMonth})=>{
      const cell=document.createElement('section');cell.className=`day${inMonth?'':' outside'}`;if(!date){cell.setAttribute('aria-hidden','true');return cell;}cell.dataset.date=date;
      const today=date===this.config.today;if(today)cell.classList.add('today');const heading=document.createElement('div');heading.className='date-heading';const number=document.createElement('button');number.className='date';number.textContent=String(Number(date.slice(-2)));number.setAttribute('aria-label',`${this.labels.add}：${date}`);number.title=date;number.disabled=!this.config.onCreate;if(today){number.setAttribute('aria-current','date');const mark=document.createElement('span');mark.className='today-mark';mark.textContent=this.labels.todayMark;heading.append(mark);}number.onclick=()=>this.create(date);heading.prepend(number);cell.append(heading);
      const related=events.filter(event=>event.start<=day&&event.end>=day);if(inMonth)matching+=related.length;const list=document.createElement('div');list.className='events';list.append(...related.slice(0,this.config.maxEventsPerDay).map(event=>this.eventButton(event,date)));cell.append(list);
      if(related.length>this.config.maxEventsPerDay){const more=document.createElement('button');more.className='more';more.textContent=this.labels.more.replace('{count}',related.length-this.config.maxEventsPerDay);more.setAttribute('aria-label',`${date}：${more.textContent}`);more.onclick=()=>this.showDay(date);cell.append(more);}return cell;
    }));
    this.$('.diagnostics').textContent=[this.errors.length?`${this.labels.invalid} ${this.errors.join(' ')}`:'',matching?'':this.labels.empty].filter(Boolean).join(' ');if(this.openDate)this.renderDay();
  }
  destroy(){if(this.destroyed)return;this.$('dialog').close();this.destroyed=true;this.openDate=null;this.events=[];this.errors=[];this.config=null;this.shadowRoot.replaceChildren();this.remove();}
}
if(!customElements.get('erp-calendar'))customElements.define('erp-calendar',Calendar);
export const createCalendar=config=>document.createElement('erp-calendar').configure(config);
