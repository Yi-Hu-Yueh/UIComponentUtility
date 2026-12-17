import {compareValues,evaluateCondition,createConditionalField} from '/components/conditional-field/conditional-field.js';
const assert=(condition,message)=>{if(!condition)throw new Error(message);};
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const fixture=document.querySelector('#fixture');
function setup(){
  const form=document.createElement('form');
  form.innerHTML='<input name="text"><input name="number" type="number"><input name="flag" type="checkbox"><input name="date" type="date"><select name="mode"><option value="basic">基本</option><option value="extended">延伸</option></select><input name="radio" type="radio" value="a"><input name="radio" type="radio" value="b"><select name="multi" multiple><option value="a">甲</option><option value="b">乙</option></select><div data-target><input name="note" value="保留值" required></div><div data-other><input name="other"></div>';
  fixture.append(form);
  const fields={text:{type:'text'},number:{type:'number'},flag:{type:'boolean'},date:{type:'date'},mode:{type:'dropdown'},radio:{type:'radio'},multi:{type:'multiple'},note:{type:'text',container:form.querySelector('[data-target]')},other:{type:'text',container:form.querySelector('[data-other]')}};
  return {form,fields,target:fields.note.container};
}
document.querySelector('#run').onclick=async()=>{
  const results=[];document.querySelector('#run').disabled=true;
  const check=async(name,fn)=>{try{await fn();results.push({name,passed:true});}catch(error){results.push({name,passed:false,error:error.message});}finally{fixture.replaceChildren();}};
  await check('11 種運算子與邊界值',()=>{
    const cases=[['a','eq','a','text',true],['a','eq','b','text',false],['a','ne','b','text',true],['a','ne','a','text',false],['10','gt',9,'number',true],['10','gt',10,'number',false],['10','ge',10,'number',true],['10','lt',11,'number',true],['10','lt',10,'number',false],['10','le',10,'number',true],['重要通知','contains','重要','text',true],['通知','contains','重要','text',false],['b','in',['a','b'],'text',true],['c','in',['a','b'],'text',false],['10','between',[10,20],'number',true],['20','between',[10,20],'number',true],['21','between',[10,20],'number',false],['','is_null',undefined,'text',true],[null,'is_null',undefined,'text',true],[0,'is_null',undefined,'number',false],[false,'is_null',undefined,'boolean',false],['a','is_not_null',undefined,'text',true],['','is_not_null',undefined,'text',false],['not-number','ne',1,'number',false]];
    for(const [actual,op,expected,type,result] of cases)assert(compareValues(actual,op,expected,{type})===result,`${op} ${actual}`);
  });
  await check('數字、布林、日期、下拉、單選及多選型別',()=>{
    const cases=[['2','lt',10,{type:'number'},true],[false,'eq',false,{type:'boolean'},true],['false','eq',false,{type:'boolean'},true],['2026-02-28','lt','2026-03-01',{type:'date'},true],['2026-02-30','eq','2026-02-30',{type:'date'},false],['2026-01-01','between',['2026-01-01','2026-12-31'],{type:'date'},true],['2','eq',2,{type:'dropdown',valueType:'number'},true],['a','eq','a',{type:'radio'},true],[['a','b'],'contains','a',{type:'multiple'},true],[['a'],'in',['a','z'],{type:'multiple'},true],[['b','a'],'eq',['a','b'],{type:'multiple'},true],[['a','a'],'eq',['a','b'],{type:'multiple'},false],[[],'is_null',undefined,{type:'multiple'},true]];
    for(const [actual,op,expected,type,result] of cases)assert(compareValues(actual,op,expected,type)===result,`${type.type} ${op}`);
  });
  await check('巢狀 AND／OR 組合',()=>{
    const fields={a:{type:'number'},b:{type:'boolean'},c:{type:'text'}};
    const rule={all:[{field:'a',op:'ge',value:10},{any:[{field:'b',op:'eq',value:true},{field:'c',op:'contains',value:'重要'}]}]};
    assert(evaluateCondition(rule,{a:'10',b:false,c:'重要'},fields),'巢狀真值錯誤');assert(!evaluateCondition(rule,{a:'9',b:true,c:'重要'},fields),'AND 錯誤');assert(!evaluateCondition(rule,{a:'10',b:false,c:'一般'},fields),'OR 錯誤');
  });
  await check('各種控制項讀值與立即評估',()=>{
    const {form,fields,target}=setup(),control=createConditionalField({form,fields,rules:[{target:'note',when:{field:'mode',op:'eq',value:'extended'}}]});
    assert(target.hidden,'初始未隱藏');form.elements.mode.value='extended';form.elements.mode.dispatchEvent(new Event('change',{bubbles:true}));assert(!target.hidden,'下拉變更未立即評估');
    form.elements.flag.checked=true;form.elements.number.value='12';form.elements.date.value='2026-01-02';form.querySelector('[name=radio][value=b]').checked=true;form.elements.multi.options[0].selected=true;
    const values=control.values();assert(values.flag&&values.number==='12'&&values.date==='2026-01-02'&&values.radio==='b'&&values.multi[0]==='a','控制項讀值錯誤');control.destroy();
  });
  await check('隱藏值保留、表單提交值與重新顯示',()=>{
    const {form,fields,target}=setup(),control=createConditionalField({form,fields,rules:[{target:'note',when:{field:'text',op:'contains',value:'顯示'}}]});
    assert(target.hidden&&form.elements.note.value==='保留值'&&new FormData(form).get('note')==='保留值','隱藏清除或排除值');assert(form.elements.note.required&&!form.elements.note.disabled,'改動原有驗證');
    form.elements.text.value='顯示';form.elements.text.dispatchEvent(new Event('input',{bubbles:true}));assert(!target.hidden&&form.elements.note.value==='保留值','未還原');control.destroy();
  });
  await check('載入已存記錄、取消還原與原生重設',async()=>{
    const {form,fields,target}=setup(),control=createConditionalField({form,fields,rules:[{target:'note',when:{field:'flag',op:'eq',value:true}}]});
    form.elements.flag.checked=true;form.elements.note.value='已存內容';control.evaluate();assert(!target.hidden,'載入評估失敗');
    form.elements.flag.checked=false;control.evaluate();form.elements.note.value='暫存修改';form.elements.flag.checked=true;form.elements.note.value='已存內容';control.evaluate();assert(!target.hidden&&form.elements.note.value==='已存內容','取消還原失敗');
    form.reset();await tick();assert(target.hidden&&form.elements.note.value==='保留值','重設未同步');control.destroy();
  });
  await check('無效運算子、型別、欄位及條件結構拒絕',()=>{
    const bad=[{field:'unknown',op:'eq',value:'x'},{field:'text',op:'execute',value:'x'},{field:'text',op:'eq'},{all:[]},{all:[{field:'text',op:'eq',value:'a'}],any:[]},{field:'number',op:'between',value:[20,10]},{field:'date',op:'eq',value:'2026-02-30'},{field:'flag',op:'eq',value:'yes'},{field:'text',op:'gt',value:'a'},{field:'number',op:'in',value:'1'},{field:'text',op:'is_null',value:null}];
    for(const when of bad){const {form,fields}=setup();let threw=false;try{createConditionalField({form,fields,rules:[{target:'note',when}]});}catch{threw=true;}assert(threw,'無效規則被接受');assert(!form.querySelector('link'),'失敗設定改動 DOM');form.remove();}
  });
  await check('直接、間接與條件物件循環偵測',()=>{
    const cyclic={};cyclic.all=[cyclic];
    for(const rules of [[{target:'note',when:{field:'note',op:'eq',value:'a'}}],[{target:'note',when:{field:'other',op:'eq',value:'a'}},{target:'other',when:{field:'note',op:'ne',value:'b'}}],[{target:'note',when:cyclic}]]){
      const {form,fields}=setup();let threw=false;try{createConditionalField({form,fields,rules});}catch{threw=true;}assert(threw,'循環未偵測');assert(!form.querySelector('link'),'循環設定產生副作用');form.remove();
    }
  });
  await check('實例隔離、自訂控制項與解除事件還原',()=>{
    const a=setup(),b=setup();a.target.hidden=true;
    const rule={target:'note',when:{field:'text',op:'eq',value:'a'}};
    const first=createConditionalField({form:a.form,fields:a.fields,rules:[rule]}),second=createConditionalField({form:b.form,fields:b.fields,rules:[rule]});
    a.form.elements.text.value='a';a.form.elements.text.dispatchEvent(new Event('input',{bubbles:true}));assert(!a.target.hidden&&b.target.hidden,'實例互相影響');
    first.destroy();assert(a.target.hidden&&!a.form.querySelector('link'),'未還原原始狀態');a.form.elements.text.dispatchEvent(new Event('input',{bubbles:true}));second.destroy();
    const c=setup();c.fields.text.getValue=()=> 'a';const custom=createConditionalField({form:c.form,fields:c.fields,rules:[rule]});assert(!c.target.hidden,'自訂讀值失敗');custom.destroy();
  });
  const output=document.querySelector('#result');output.textContent=`${results.filter(result=>result.passed).length}/${results.length} 通過\n`+JSON.stringify(results,null,2);output.dataset.done='true';document.querySelector('#run').disabled=false;
};
