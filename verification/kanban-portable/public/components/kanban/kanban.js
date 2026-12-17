// Standalone categorical board; the caller owns persistence, validation and workflow.
const valueKey=value=>`${typeof value}:${JSON.stringify(value)}`;
const validId=id=>['string','number'].includes(typeof id)&&id!==''&&(typeof id!=='number'||Number.isFinite(id));
const validValue=value=>value===null||['string','boolean'].includes(typeof value)||(typeof value==='number'&&Number.isFinite(value));
export class Kanban extends HTMLElement{
  constructor(){
    super();this.attachShadow({mode:'open'});
    this.shadowRoot.innerHTML=`<link rel="stylesheet" href="${new URL('./kanban.css',import.meta.url)}"><section><h2></h2><label class="search-label"><span></span><input type="search"></label><p class="message" role="status" aria-live="polite"></p><div class="columns" tabindex="0" role="region" aria-label="看板，可水平捲動"></div></section>`;
    this.$=selector=>this.shadowRoot.querySelector(selector);this.records=new Map();this.pending=new Map();this.search='';this.destroyed=false;this.token=`kanban-${Math.random().toString(36).slice(2)}`;
  }
  ensure(){if(this.destroyed)throw new Error('此看板已移除。');}
  configure({fields={},columns,displayFields=[],onMove,onSelect,onCreate,filter=null,height=530,columnWidth=300,labels={}}){
    this.ensure();if(this.pending.size)throw new Error('請等待移動儲存完成後再變更設定。');
    const mapping={id:'id',title:'title',column:'column',description:'description',date:'date',priority:'priority',assignee:'assignee',image:'image',...fields};
    if(Object.values(mapping).some(field=>typeof field!=='string'||!field)||!Array.isArray(columns)||!columns.length||!Array.isArray(displayFields)||displayFields.some(field=>!field.key||!field.label||(field.format!==undefined&&typeof field.format!=='function'))||typeof onMove!=='function'||[onSelect,onCreate,filter].some(callback=>callback!=null&&typeof callback!=='function')||!Number.isFinite(height)||height<180||!Number.isFinite(columnWidth)||columnWidth<180)throw new TypeError('看板欄位、欄定義、尺寸或回呼設定無效。');
    const ids=new Set(),values=new Set();const normalized=columns.map((column,index)=>{const value=Object.hasOwn(column,'value')?column.value:column.id;
      if(!validId(column.id)||ids.has(column.id)||!validValue(value)||values.has(valueKey(value))||typeof column.label!=='string'||!column.label||(column.color&&!CSS.supports('color',column.color))||(column.order!==undefined&&!Number.isFinite(column.order)))throw new TypeError('看板欄必須具有唯一識別碼、分類值與名稱。');ids.add(column.id);values.add(valueKey(value));return {...column,value,order:column.order??index,color:column.color||'#2677bd'};});
    this.config={fields:mapping,columns:normalized.sort((a,b)=>a.order-b.order),displayFields:displayFields.map(field=>({...field})),onMove,onSelect,onCreate,filter,height,columnWidth};
    this.labels={title:'看板',search:'搜尋卡片',add:'新增',open:'開啟記錄',move:'移動',destination:'目的欄',empty:'此欄沒有符合的卡片。',count:'顯示 {shown}／共 {total} 筆',saving:'正在儲存移動…',saved:'移動已儲存。',error:'儲存失敗，已還原原欄位。',invalid:'記錄識別碼重複、分類值或資料格式無效，資料未更新。',other:'其他值',ungrouped:'未分類',date:'日期',priority:'優先度',assignee:'負責人',...labels};
    this.$('h2').textContent=this.labels.title;this.$('.search-label span').textContent=this.labels.search;this.$('input').setAttribute('aria-label',this.labels.search);this.$('input').value=this.search;this.$('input').oninput=()=>this.setSearch(this.$('input').value);this.$('.columns').style.setProperty('--column-width',`${columnWidth}px`);this.$('.columns').style.setProperty('--column-height',`${height}px`);this.$('.message').textContent='';this.render();return this;
  }
  setRecords(records){
    this.ensure();if(!this.config)throw new Error('請先設定看板。');
    try{
      if(!Array.isArray(records))throw new Error();const next=new Map();
      for(const record of records){const id=record?.[this.config.fields.id],value=record?.[this.config.fields.column]??null;if(!validId(id)||next.has(id)||!validValue(value)||typeof record[this.config.fields.title]!=='string')throw new Error();next.set(id,structuredClone(record));}
      // A stale refresh must not overwrite a move still awaiting persistence.
      for(const id of this.pending.keys())if(this.records.has(id))next.set(id,this.records.get(id));
      this.records=next;this.$('.message').textContent='';this.render();return true;
    }catch{this.$('.message').textContent=this.labels.invalid;this.$('.message').className='message error';return false;}
  }
  getRecords(){this.ensure();return [...this.records.values()].map(record=>structuredClone(record));}
  setSearch(text){this.ensure();this.search=String(text);this.$('input').value=this.search;this.render();}
  setFilter(predicate){this.ensure();if(predicate!==null&&typeof predicate!=='function')throw new TypeError('篩選器必須是函式或 null。');this.config.filter=predicate;this.render();}
  refresh(){this.ensure();this.render();}
  columns(){
    const result=this.config.columns.map(column=>({...column})),known=new Set(result.map(column=>valueKey(column.value))),ids=new Set(result.map(column=>column.id));
    for(const record of this.records.values()){const value=record[this.config.fields.column]??null;if(!known.has(valueKey(value))){let id=`auto:${valueKey(value)}`;while(ids.has(id))id='_'+id;ids.add(id);known.add(valueKey(value));result.push({id,value,label:value===null?this.labels.ungrouped:`${this.labels.other}：${String(value)}`,color:'#637d94',order:result.length});}}
    return result;
  }
  matches(record){const fields=this.config.fields,query=this.search.trim().toLocaleLowerCase(),keys=[fields.id,fields.title,fields.description,fields.date,fields.priority,fields.assignee,...this.config.displayFields.map(field=>field.key)];return (!query||keys.some(field=>String(record[field]??'').toLocaleLowerCase().includes(query)))&&(!this.config.filter||this.config.filter(structuredClone(record)));}
  message(text,error=false){this.$('.message').textContent=text;this.$('.message').className=error?'message error':'message';}
  select(id){if(this.pending.has(id)||performance.now()<(this.suppressClickUntil||0))return;const record=this.records.get(id);this.config.onSelect?.(id,{record:structuredClone(record)});this.dispatchEvent(new CustomEvent('record-select',{detail:{id,record:structuredClone(record)}}));}
  clearDrag(){this.dragState=null;this.shadowRoot.querySelectorAll('.dragging,.drop-target').forEach(node=>node.classList.remove('dragging','drop-target'));}
  async moveRecord(id,columnId){
    this.ensure();if(this.pending.has(id))return false;
    const original=this.records.get(id),column=this.columns().find(column=>column.id===columnId);if(!original||!column)throw new TypeError('找不到記錄或目的欄。');
    const field=this.config.fields.column,from=original[field]??null;if(valueKey(from)===valueKey(column.value))return false;
    const snapshot=structuredClone(original),abort=new AbortController(),operation={snapshot,abort};this.pending.set(id,operation);
    this.records.set(id,{...original,[field]:column.value});this.message(this.labels.saving);this.render();this.dispatchEvent(new CustomEvent('pending-change',{detail:{pending:this.pending.size}}));
    try{
      const saved=await this.config.onMove({id,field,from,to:column.value,columnId:column.id,record:structuredClone(snapshot),signal:abort.signal});
      if(this.destroyed)return false;
      if(!saved||saved[this.config.fields.id]!==id||valueKey(saved[field]??null)!==valueKey(column.value))throw new Error('儲存回傳的記錄識別碼或分類值不正確。');
      this.records.set(id,structuredClone(saved));this.message(this.labels.saved);this.dispatchEvent(new CustomEvent('record-moved',{detail:{id,field,from,to:column.value,record:structuredClone(saved)}}));return true;
    }catch(error){
      if(this.destroyed)return false;const reason=String(error?.message??error??'');this.records.set(id,snapshot);this.message(`${this.labels.error} ${/[\u3400-\u9fff]/.test(reason)?reason:''}`,true);this.dispatchEvent(new CustomEvent('move-failed',{detail:{id,field,from,to:column.value,message:reason}}));return false;
    }finally{if(!this.destroyed){this.pending.delete(id);this.render();this.dispatchEvent(new CustomEvent('pending-change',{detail:{pending:this.pending.size}}));}}
  }
  imageUrl(value){if(typeof value!=='string'||!value)return null;try{const url=new URL(value,document.baseURI);return ['http:','https:'].includes(url.protocol)||(url.protocol==='data:'&&/^data:image\/(png|jpeg|gif|webp);base64,/i.test(value))?url.href:null;}catch{return null;}}
  render(){
    if(!this.config||this.destroyed)return;this.clearDrag();const board=this.$('.columns'),left=board.scrollLeft,positions=new Map([...board.children].map(column=>[column.dataset.valueKey,column.querySelector('.cards')?.scrollTop||0]));
    let filtered;try{filtered=[...this.records.values()].filter(record=>this.matches(record));}catch{this.message('篩選器執行失敗，請檢查設定。',true);return;}
    const definitions=this.columns();board.replaceChildren(...definitions.map(column=>{
      const wrapper=document.createElement('section');wrapper.className='column';wrapper.dataset.columnId=String(column.id);wrapper.dataset.valueKey=valueKey(column.value);wrapper.style.setProperty('--column-color',column.color);
      const header=document.createElement('header'),heading=document.createElement('h3');heading.textContent=column.label;
      const cards=filtered.filter(record=>valueKey(record[this.config.fields.column]??null)===valueKey(column.value)),total=[...this.records.values()].filter(record=>valueKey(record[this.config.fields.column]??null)===valueKey(column.value)).length;
      const count=document.createElement('span');count.className='count';count.setAttribute('aria-live','polite');count.textContent=this.labels.count.replace('{shown}',cards.length).replace('{total}',total);header.append(heading,count);
      if(this.config.onCreate){const add=document.createElement('button');add.className='add';add.textContent=this.labels.add;add.setAttribute('aria-label',`${this.labels.add}：${column.label}`);add.onclick=async()=>{add.disabled=true;try{await this.config.onCreate({columnId:column.id,value:column.value,field:this.config.fields.column});}catch{if(!this.destroyed)this.message('無法開啟新增操作，請重試。',true);}finally{add.disabled=false;}};header.append(add);}
      const body=document.createElement('div');body.className='cards';body.tabIndex=0;body.setAttribute('role','region');body.setAttribute('aria-label',`${column.label}卡片，可垂直捲動`);body.replaceChildren(...cards.map(record=>this.card(record,column,definitions)));if(!cards.length){const empty=document.createElement('p');empty.className='empty';empty.textContent=this.labels.empty;body.append(empty);}
      const validDrop=()=>this.dragState&&!this.pending.has(this.dragState.id)&&valueKey(this.dragState.from)!==valueKey(column.value);
      wrapper.ondragover=event=>{if(validDrop()){event.preventDefault();event.dataTransfer.dropEffect='move';wrapper.classList.add('drop-target');}};
      wrapper.ondragleave=event=>{if(!wrapper.contains(event.relatedTarget))wrapper.classList.remove('drop-target');};
      wrapper.ondrop=event=>{event.preventDefault();if(!validDrop()||event.dataTransfer.getData('application/x-aiui-kanban')!==this.token)return;const id=this.dragState.id;this.clearDrag();this.suppressClickUntil=performance.now()+350;this.moveRecord(id,column.id);};
      wrapper.append(header,body);return wrapper;
    }));board.scrollLeft=left;for(const column of board.children)column.querySelector('.cards').scrollTop=positions.get(column.dataset.valueKey)||0;
  }
  card(record,column,columns){
    const fields=this.config.fields,id=record[fields.id],pending=this.pending.has(id),card=document.createElement('article');card.className='card';card.dataset.recordId=String(id);card.draggable=!pending;card.tabIndex=0;card.setAttribute('role','group');card.setAttribute('aria-label',record[fields.title]);card.setAttribute('aria-busy',String(pending));
    card.onclick=event=>{if(!event.target.closest('button,select'))this.select(id);};card.onkeydown=event=>{if(event.target===card&&['Enter',' '].includes(event.key)){event.preventDefault();this.select(id);}};
    card.ondragstart=event=>{if(this.pending.has(id)){event.preventDefault();return;}this.dragState={id,from:record[fields.column]??null};card.classList.add('dragging');event.dataTransfer.setData('application/x-aiui-kanban',this.token);event.dataTransfer.effectAllowed='move';};card.ondragend=()=>this.clearDrag();
    const image=this.imageUrl(record[fields.image]);if(image){const img=document.createElement('img');img.src=image;img.alt=record[fields.title];img.loading='lazy';img.draggable=false;img.onerror=()=>img.remove();card.append(img);}
    const title=document.createElement('button');title.className='card-title';title.textContent=record[fields.title];title.disabled=pending;title.onclick=()=>this.select(id);card.append(title);
    if(record[fields.description]){const description=document.createElement('p');description.className='description';description.textContent=record[fields.description];card.append(description);}
    const list=document.createElement('dl');
    for(const [field,label,format]of [[fields.date,this.labels.date],[fields.priority,this.labels.priority],[fields.assignee,this.labels.assignee],...this.config.displayFields.map(field=>[field.key,field.label,field.format])]){
      if(record[field]===undefined||record[field]===null||record[field]==='')continue;const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=format?format(record[field],structuredClone(record)):String(record[field]);list.append(dt,dd);
    }card.append(list);
    const actions=document.createElement('div');actions.className='actions';const select=document.createElement('select');select.setAttribute('aria-label',`${this.labels.destination}：${record[fields.title]}`);select.disabled=pending;
    for(const target of columns){const option=document.createElement('option');option.value=valueKey(target.value);option.textContent=target.label;option.selected=valueKey(target.value)===valueKey(column.value);select.append(option);}
    const move=document.createElement('button');move.textContent=this.labels.move;move.disabled=true;select.onchange=()=>{move.disabled=this.pending.has(id)||select.value===valueKey(column.value);};move.onclick=()=>{const target=columns.find(target=>valueKey(target.value)===select.value);this.moveRecord(id,target.id);};actions.append(select,move);card.append(actions);
    if(pending){const status=document.createElement('p');status.className='saving';status.textContent=this.labels.saving;card.append(status);}return card;
  }
  destroy(){if(this.destroyed)return;this.destroyed=true;for(const operation of this.pending.values())operation.abort.abort();this.pending.clear();this.records.clear();this.config=null;this.shadowRoot.replaceChildren();this.remove();}
}
if(!customElements.get('erp-kanban'))customElements.define('erp-kanban',Kanban);
export const createKanban=config=>document.createElement('erp-kanban').configure(config);
