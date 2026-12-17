import {createDualList} from '/components/dual-list/dual-list.js';
const tick=()=>new Promise(resolve=>setTimeout(resolve,20));
const assert=(value,message)=>{if(!value)throw new Error(message);};
const rows=Array.from({length:40},(_,i)=>({key:i,title:i<2?'相同名稱':`記錄 ${i}`}));
const config=(overrides={})=>({idField:'key',fields:[{key:'title',label:'名稱'}],dataProvider:async()=>({records:rows,associatedIds:[2]}),saveProvider:async({associatedIds})=>({associatedIds}),...overrides});
const pane=(component,side)=>component.shadowRoot.querySelector(`[data-side="${side}"]`);
const options=(component,side)=>[...pane(component,side).querySelectorAll('[role=option]')];
const action=(component,name)=>component.shadowRoot.querySelector(`[data-action="${name}"]`).click();
const filter=(component,side,text)=>{const input=pane(component,side).querySelector('input');input.value=text;input.dispatchEvent(new Event('input'));};
document.querySelector('#run').onclick=async()=>{
  document.querySelector('#run').disabled=true;
  const fixture=document.querySelector('#fixture'),results=[];
  const setup=async(overrides={})=>{const component=createDualList(config(overrides));fixture.append(component);await component.load({key:'A'});
    const stylesheet=component.shadowRoot.querySelector('link');
    if(!stylesheet.sheet) await new Promise((resolve,reject)=>{stylesheet.addEventListener('load',resolve,{once:true});stylesheet.addEventListener('error',()=>reject(new Error('元件樣式載入失敗')),{once:true});});
    return component;};
  const check=async(name,fn)=>{try{await fn();results.push({name,passed:true});}catch(error){results.push({name,passed:false,error:error.message});}finally{fixture.replaceChildren();}};
  await check('穩定識別碼、單選、多選與雙向移動',async()=>{
    const c=await setup();options(c,'available')[0].click();options(c,'available')[1].click();
    assert(c.selected.available.size===2,'未多選');action(c,'add');assert(c.members.has(0)&&c.members.has(1)&&c.members.size===3,'使用名稱或位置識別');
    options(c,'associated')[0].click();action(c,'remove');assert(!c.members.has(0)&&c.members.has(1),'反向移動失敗');
    c.transfer('available',[0,0,0]);assert(c.members.size===3,'產生重複關聯');
  });
  await check('獨立篩選與全部顯示移動',async()=>{
    const c=await setup();filter(c,'available','相同');filter(c,'associated','記錄 2');action(c,'addAll');
    assert(c.members.size===3&&options(c,'associated').length===1,'篩選跨側污染或移動隱藏記錄');
    action(c,'removeAll');assert(!c.members.has(2)&&c.members.has(0)&&c.members.has(1),'移除全部未限制顯示記錄');
    assert(pane(c,'available').querySelector('input').value==='相同','另一側篩選被清除');
  });
  await check('Shift 與鍵盤多選、選取樣式及計數',async()=>{
    const c=await setup();const items=options(c,'available');items[0].click();items[2].dispatchEvent(new MouseEvent('click',{shiftKey:true}));
    assert(c.selected.available.size===3&&items[2].getAttribute('aria-selected')==='true','Shift 或樣式失敗');
    assert(pane(c,'available').querySelector('.count').textContent.includes('選取 3 筆'),'計數失敗');
    items[2].dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true}));assert(c.selected.available.size===2,'鍵盤失敗');
  });
  await check('拖放多筆、反向拖放與外部拖放拒絕',async()=>{
    const c=await setup();options(c,'available')[0].click();options(c,'available')[1].click();
    const data=new DataTransfer();options(c,'available')[0].dispatchEvent(new DragEvent('dragstart',{dataTransfer:data,bubbles:true}));
    pane(c,'associated').querySelector('ul').dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}));
    assert(c.members.has(0)&&c.members.has(1),'多筆拖放失敗');
    const back=new DataTransfer();options(c,'associated')[0].dispatchEvent(new DragEvent('dragstart',{dataTransfer:back,bubbles:true}));
    pane(c,'available').querySelector('ul').dispatchEvent(new DragEvent('drop',{dataTransfer:back,bubbles:true,cancelable:true}));assert(!c.members.has(0),'反向拖放失敗');
    const count=c.members.size;pane(c,'associated').querySelector('ul').dispatchEvent(new DragEvent('drop',{dataTransfer:new DataTransfer(),bubbles:true}));assert(c.members.size===count,'外部資料被接受');
  });
  await check('取消、儲存基準與失敗後保留待存變更',async()=>{
    let calls=0,fail=false;
    const c=await setup({saveProvider:async({associatedIds})=>{calls++;if(fail)throw new Error('預期儲存錯誤');return {associatedIds};}});
    c.transfer('available',[0]);c.cancel();assert(!c.dirty&&c.members.size===1&&calls===0,'取消寫入或未還原');
    c.transfer('available',[0]);await c.save();assert(calls===1&&!c.dirty,'儲存失敗');c.transfer('associated',[0]);c.cancel();assert(c.members.has(0),'未恢復新儲存基準');
    c.transfer('available',[1]);fail=true;await c.save();assert(c.dirty&&c.members.has(1)&&c.shadowRoot.querySelector('.status').textContent==='預期儲存錯誤','失敗丟失變更');
  });
  await check('父記錄隔離與非同步過期載入',async()=>{
    const pending=[],saved=[];
    const c=createDualList(config({dataProvider:({parent})=>new Promise(resolve=>pending.push({parent,resolve})),saveProvider:async({parent,associatedIds})=>{saved.push(parent);return {associatedIds};}}));fixture.append(c);
    const a=c.load({key:'A'}),b=c.load({key:'B'});pending[1].resolve({records:rows,associatedIds:[1]});await b;pending[0].resolve({records:rows,associatedIds:[2]});await a;
    assert(c.parent.key==='B'&&c.members.has(1)&&!c.members.has(2),'過期資料污染父記錄');c.transfer('available',[0]);await c.save();assert(saved[0].key==='B','儲存錯誤父記錄');
  });
  await check('兩側獨立捲動與元件實例隔離',async()=>{
    const c=await setup(),d=await setup();c.transfer('available',rows.slice(0,20).map(row=>row.key));
    const left=pane(c,'available').querySelector('ul'),right=pane(c,'associated').querySelector('ul');left.scrollTop=100;right.scrollTop=170;
    assert(left.scrollTop>0&&right.scrollTop>0,'清單無法獨立捲動');const position=right.scrollTop;filter(c,'available','記錄 3');assert(right.scrollTop===position,'左側搜尋改變右側捲動');
    assert(d.members.size===1,'實例狀態污染');
  });
  await check('無效識別碼與不存在關聯不會啟用儲存',async()=>{
    const c=await setup({dataProvider:async()=>({records:[{key:1},{key:1}],associatedIds:[]})});assert(!c.loaded&&c.shadowRoot.querySelector('.save').disabled,'重複識別碼被接受');
    c.config.dataProvider=async()=>({records:rows,associatedIds:[999]});await c.load({key:'B'});assert(!c.loaded,'未知關聯被接受');
  });
  const result=document.querySelector('#result');result.textContent=`${results.filter(r=>r.passed).length}/${results.length} 通過\n`+JSON.stringify(results,null,2);result.dataset.done='true';document.querySelector('#run').disabled=false;
};
