import {createMasterDetail} from '/components/master-detail/master-detail.js';
const tick = () => new Promise(resolve=>setTimeout(resolve,30));
const assert = (condition,message) => { if (!condition) throw new Error(message); };
document.querySelector('#run').onclick = async () => {
  const results = [], fixture = document.querySelector('#fixture');
  const check = async (name,fn) => { try { await fn(); results.push({name,passed:true}); } catch(error) { results.push({name,passed:false,error:error.message}); } finally { fixture.replaceChildren(); } };
  const makeLevel = (depth, calls) => ({name:`第${depth+1}層`, fields:[{key:'label',label:'名稱',required:true}],
    list:async({parent}) => [{id:parent ? parent.id*10+1:1,label:'甲'},{id:parent ? parent.id*10+2:2,label:'乙'}],
    save:async({values,record,parent})=>{calls.push({depth,parent,values});return {...values,id:record?.id??99};}, remove:async()=>{}});
  for (const count of [1,2,3]) await check(`${count}層呈現與展開收合`,async()=>{
    const calls=[], component=createMasterDetail({levels:Array.from({length:count},(_,i)=>makeLevel(i,calls))}); fixture.append(component); await tick();
    let card=component.shadowRoot.querySelector('article');
    for (let depth=1;depth<count;depth++) { const branch=card.querySelector(':scope > details'); branch.open=true; await tick(); assert(branch.querySelectorAll(':scope > .children > .records > article').length===2,'子記錄未呈現'); branch.open=false; await tick(); assert(!branch.open,'未收合'); branch.open=true; await tick(); card=branch.querySelector('article'); }
    assert(!card.querySelector('details'),'末層不應有下一層');
  });
  await check('父記錄隔離、自動關聯與逐筆儲存',async()=>{
    const calls=[], component=createMasterDetail({levels:[makeLevel(0,calls),makeLevel(1,calls),makeLevel(2,calls)]}); fixture.append(component); await tick();
    const roots=[...component.shadowRoot.querySelectorAll('.root > .records > article')];
    for (const card of roots) card.querySelector('details').open=true;
    await tick();
    const first=roots[0].querySelector('.children article'), second=roots[1].querySelector('.children article');
    assert(first.querySelector('h4').textContent.includes('11') && second.querySelector('h4').textContent.includes('21'),'父資料混用');
    second.querySelector('input').value='尚未儲存';
    first.querySelector('input').value='單筆修改'; first.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true})); await tick();
    assert(calls.length===1 && calls[0].parent.id===1,'錯誤父關聯或批次儲存'); assert(second.querySelector('input').value==='尚未儲存','其他表單被重設');
    roots[0].querySelector('.children > button').click();
    const draft=roots[0].querySelector('.children > .records > article:last-child'); draft.querySelector('input').value='新增'; draft.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true})); await tick();
    assert(calls.at(-1).parent.id===1 && calls.at(-1).values.label==='新增','新增未綁定父記錄');
  });
  await check('過期讀取不覆寫新結果',async()=>{
    const pending=[], level={...makeLevel(0,[]),list:()=>new Promise(resolve=>pending.push(resolve))};
    const component=createMasterDetail({levels:[level]}); fixture.append(component); component.refresh();
    pending[1]([{id:2,label:'最新'}]); await tick(); pending[0]([{id:1,label:'過期'}]); await tick();
    assert(component.shadowRoot.querySelector('input').value==='最新','過期結果覆寫');
  });
  const passed=results.filter(r=>r.passed).length;
  const output=document.querySelector('#result'); output.textContent=`${passed}/${results.length} 通過\n`+JSON.stringify(results,null,2); output.dataset.done='true';
};
