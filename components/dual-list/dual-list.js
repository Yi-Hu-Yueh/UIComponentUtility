// Standalone package. The caller owns entities, relationship rules and persistence.
export const zhTWLabels = Object.freeze({title:'雙清單關聯選取', available:'可選記錄', associated:'已關聯記錄',
  search:'搜尋', add:'加入選取 →', remove:'← 移除選取', addAll:'全部顯示加入 →', removeAll:'← 全部顯示移除',
  save:'儲存關聯', cancel:'取消變更', loading:'正在載入關聯…', ready:'點選或按空白鍵選取，可多選並拖放；Shift 可連續選取。',
  empty:'沒有符合的記錄。', count:'顯示 {shown}／共 {total} 筆・選取 {selected} 筆',
  saved:'關聯已儲存。', cancelled:'已取消變更，恢復上次儲存的關聯。', error:'操作失敗，請確認連線後重試。',
  initial:'請先選擇父記錄。', retry:'重新載入', invalid:'資料來源的記錄識別碼或關聯資料無效。'});

export class DualList extends HTMLElement {
  constructor() {
    super(); this.attachShadow({mode:'open'});
    this.shadowRoot.innerHTML = `<link rel="stylesheet" href="${new URL('./dual-list.css',import.meta.url)}"><section>
      <h2></h2><p class="hint"></p><div class="layout"><div class="pane" data-side="available"></div>
      <div class="transfers"></div><div class="pane" data-side="associated"></div></div>
      <footer><button class="save"></button><button class="cancel"></button><button class="retry"></button></footer>
      <p class="status" role="status" aria-live="polite"></p></section>`;
    this.$ = selector=>this.shadowRoot.querySelector(selector);
    this.sequence=0; this.token=crypto.randomUUID(); this.records=[]; this.members=new Set(); this.baseline=new Set();
    this.selected={available:new Set(),associated:new Set()}; this.filters={available:'',associated:''}; this.anchors={};
  }

  configure({idField='id', fields, dataProvider, saveProvider, labels={}}) {
    if (!fields?.length || fields.some(field=>!field.key || !field.label) || typeof dataProvider!=='function' || typeof saveProvider!=='function') throw new TypeError('請提供顯示欄位、dataProvider 與 saveProvider。');
    if (this.busy) throw new Error('請等待目前操作完成。');
    this.config={idField,fields:fields.map(field=>({...field})),dataProvider,saveProvider}; this.labels={...zhTWLabels,...labels};
    this.$('h2').textContent=this.labels.title; this.$('.hint').textContent=this.labels.ready;
    this.$('.save').textContent=this.labels.save; this.$('.save').onclick=()=>this.save();
    this.$('.cancel').textContent=this.labels.cancel; this.$('.cancel').onclick=()=>this.cancel();
    this.$('.retry').textContent=this.labels.retry; this.$('.retry').onclick=()=>this.load(this.parent);
    this.$('.transfers').replaceChildren(...[['available',false,'add'],['associated',false,'remove'],['available',true,'addAll'],['associated',true,'removeAll']].map(([side,all,label])=>{
      const button=document.createElement('button'); button.textContent=this.labels[label]; button.dataset.action=label;
      button.onclick=()=>this.transfer(side,all ? this.visible(side).map(row=>this.id(row)) : [...this.selected[side]]); return button;
    }));
    for (const side of ['available','associated']) {
      const pane=this.$(`[data-side="${side}"]`), heading=document.createElement('h3'), label=document.createElement('label');
      heading.textContent=this.labels[side]; label.textContent=`${this.labels.search}：${this.labels[side]}`;
      const input=document.createElement('input'); input.type='search';
      input.oninput=()=>{this.filters[side]=input.value; this.selected[side].clear(); delete this.anchors[side]; this.render();}; label.append(input);
      const count=document.createElement('p'); count.className='count'; count.setAttribute('aria-live','polite');
      const list=document.createElement('ul'); list.setAttribute('role','listbox'); list.setAttribute('aria-label',this.labels[side]); list.setAttribute('aria-multiselectable','true'); list.tabIndex=0;
      list.ondragover=event=>{if(this.dragState && this.dragState.side!==side && !this.busy) {event.preventDefault();event.dataTransfer.dropEffect='move';}};
      list.ondrop=event=>{
        event.preventDefault();
        if (!this.dragState || event.dataTransfer.getData('application/x-dual-list')!==this.token || this.dragState.side===side) return;
        this.transfer(this.dragState.side,this.dragState.ids); this.dragState=null;
      };
      pane.replaceChildren(heading,label,count,list);
    }
    this.$('.status').textContent=this.labels.initial; this.render(); return this;
  }
  id(row) { return row[this.config.idField]; }
  get dirty() { return this.members.size!==this.baseline.size || [...this.members].some(id=>!this.baseline.has(id)); }
  text(key,values) { return this.labels[key].replace(/\{(\w+)\}/g,(match,key)=>values[key]??match); }
  visible(side) {
    const search=this.filters[side].trim().toLocaleLowerCase();
    return this.records.filter(row=>this.members.has(this.id(row))===(side==='associated') && (!search || this.config.fields.some(field=>this.display(row,field).toLocaleLowerCase().includes(search))));
  }
  display(row,field) { return String(field.format ? field.format(row[field.key],row) : row[field.key]??''); }
  validate(records,ids) {
    if (!Array.isArray(records) || !Array.isArray(ids)) throw new Error(this.labels.invalid);
    const known=new Set();
    for (const row of records) {
      const id=row?.[this.config.idField];
      if (!['string','number'].includes(typeof id) || id==='' || (typeof id==='number' && !Number.isFinite(id)) || known.has(id)) throw new Error(this.labels.invalid);
      known.add(id);
    }
    if (ids.some(id=>!known.has(id))) throw new Error(this.labels.invalid);
    return new Set(ids);
  }
  busyState(value) {
    this.busy=value; this.setAttribute('aria-busy',String(value)); this.render();
    this.dispatchEvent(new CustomEvent('busy-change',{detail:{busy:value}}));
  }
  async load(parent) {
    const sequence=++this.sequence; this.abort?.abort(); this.abort=new AbortController();
    this.parent=structuredClone(parent); this.loaded=false; this.records=[]; this.members=new Set(); this.baseline=new Set(); this.clearSelection();
    this.filters={available:'',associated:''}; this.shadowRoot.querySelectorAll('input').forEach(input=>{input.value='';});
    this.busyState(true); this.$('.status').textContent=this.labels.loading;
    try {
      const result=await this.config.dataProvider({parent:structuredClone(this.parent),signal:this.abort.signal});
      if (sequence!==this.sequence) return;
      this.members=this.validate(result.records,result.associatedIds); this.baseline=new Set(this.members); this.records=structuredClone(result.records); this.loaded=true;
      this.$('.status').textContent=this.labels.ready;
    } catch(error) {if(sequence===this.sequence) this.showError(error);}
    finally {if(sequence===this.sequence) this.busyState(false);}
  }
  clearSelection() { this.selected={available:new Set(),associated:new Set()}; this.anchors={}; this.dragState=null; }
  transfer(side,ids) {
    if (this.busy || !this.loaded) return;
    const allowed=new Set(this.visible(side).map(row=>this.id(row)));
    for (const id of ids) if(allowed.has(id)) {if(side==='available') this.members.add(id); else this.members.delete(id);}
    this.clearSelection(); this.render(); this.dispatchEvent(new CustomEvent('selection-change',{detail:{associatedIds:[...this.members]}}));
  }
  choose(side,index,event) {
    const rows=this.visible(side), id=this.id(rows[index]), selected=this.selected[side];
    if (event.shiftKey && this.anchors[side]!==undefined) {
      for(let i=Math.min(index,this.anchors[side]);i<=Math.max(index,this.anchors[side]);i++) selected.add(this.id(rows[i]));
    } else {if(selected.has(id)) selected.delete(id); else selected.add(id); this.anchors[side]=index;}
    this.selectionStyle(side);
  }
  selectionStyle(side) {
    const pane=this.$(`[data-side="${side}"]`), rows=this.visible(side);
    [...pane.querySelectorAll('[role="option"]')].forEach((option,index)=>option.setAttribute('aria-selected',String(this.selected[side].has(this.id(rows[index])))));
    pane.querySelector('.count').textContent=this.text('count',{shown:rows.length,total:this.records.filter(row=>this.members.has(this.id(row))===(side==='associated')).length,selected:this.selected[side].size});
    this.buttons();
  }
  buttons() {
    const disabled=this.busy || !this.loaded;
    this.$('.save').disabled=disabled || !this.dirty; this.$('.cancel').disabled=disabled || !this.dirty;
    this.$('.retry').disabled=this.busy || this.parent===undefined;
    for (const [key,side,all] of [['add','available',false],['remove','associated',false],['addAll','available',true],['removeAll','associated',true]]) this.$(`[data-action="${key}"]`).disabled=disabled || !(all?this.visible(side).length:this.selected[side].size);
  }
  render() {
    if (!this.config) return;
    for (const side of ['available','associated']) {
      const pane=this.$(`[data-side="${side}"]`); if(!pane.querySelector('ul')) continue;
      const list=pane.querySelector('ul'), scrollTop=list.scrollTop; pane.querySelector('input').disabled=this.busy || !this.loaded;
      list.setAttribute('aria-disabled',String(this.busy || !this.loaded));
      list.replaceChildren(...this.visible(side).map((row,index)=>{
        const option=document.createElement('li'); option.setAttribute('role','option'); option.tabIndex=this.busy?-1:0; option.draggable=!this.busy;
        for(const field of this.config.fields) {const span=document.createElement('span');span.textContent=this.display(row,field);span.setAttribute('aria-label',`${field.label}：${span.textContent}`);option.append(span);}
        option.onclick=event=>{if(!this.busy) this.choose(side,index,event);};
        option.onkeydown=event=>{
          if(this.busy) return;
          if([' ','Enter'].includes(event.key)) {event.preventDefault();this.choose(side,index,event);}
          else if(['ArrowUp','ArrowDown','Home','End'].includes(event.key)) {
            event.preventDefault();const options=[...list.children];const next=event.key==='Home'?0:event.key==='End'?options.length-1:Math.max(0,Math.min(options.length-1,index+(event.key==='ArrowDown'?1:-1)));options[next]?.focus();
          } else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='a') {event.preventDefault();this.visible(side).forEach(row=>this.selected[side].add(this.id(row)));this.selectionStyle(side);}
        };
        option.ondragstart=event=>{
          if(this.busy) {event.preventDefault();return;}
          const id=this.id(row);if(!this.selected[side].has(id)) {this.selected[side].clear();this.selected[side].add(id);this.selectionStyle(side);}
          this.dragState={side,ids:[...this.selected[side]]};event.dataTransfer.setData('application/x-dual-list',this.token);event.dataTransfer.effectAllowed='move';
        };
        option.ondragend=()=>{this.dragState=null;}; return option;
      }));
      if(!list.children.length) {const empty=document.createElement('li');empty.textContent=this.labels.empty;empty.className='empty';list.append(empty);}
      list.scrollTop=scrollTop;
      this.selectionStyle(side);
    }
    this.buttons();
  }
  cancel() {
    if(this.busy || !this.loaded) return;
    this.members=new Set(this.baseline);this.clearSelection();this.render();this.$('.status').textContent=this.labels.cancelled;
  }
  showError(error) {this.$('.status').textContent=/[\u3400-\u9fff]/.test(error?.message||'') ? error.message : this.labels.error;}
  async save() {
    if(this.busy || !this.loaded || !this.dirty) return;
    const sequence=this.sequence, parent=structuredClone(this.parent), ids=[...this.members];
    this.busyState(true);
    try {
      const result=await this.config.saveProvider({parent,associatedIds:ids,signal:this.abort.signal});
      if(sequence!==this.sequence) return;
      this.members=this.validate(this.records,result.associatedIds);this.baseline=new Set(this.members);this.clearSelection();this.$('.status').textContent=this.labels.saved;
      this.dispatchEvent(new CustomEvent('relationships-saved',{detail:{parent,associatedIds:[...this.members]}}));
    } catch(error) {if(sequence===this.sequence) this.showError(error);}
    finally {if(sequence===this.sequence) this.busyState(false);}
  }
  disconnectedCallback() {++this.sequence;this.abort?.abort();this.busy=false;}
}
if(!customElements.get('erp-dual-list')) customElements.define('erp-dual-list',DualList);
export const createDualList=config=>document.createElement('erp-dual-list').configure(config);
