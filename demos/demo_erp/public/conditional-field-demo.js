import {createConditionalField} from '/components/conditional-field/conditional-field.js';
const form=document.querySelector('#example'), message=document.querySelector('#message');
const names=['title','text_value','number_value','boolean_value','date_value','dropdown_value','radio_value','multiple_value','single_note','and_note','or_note','number_note','date_note','multiple_note','null_note'];
const fieldTypes={number_value:'number',boolean_value:'boolean',date_value:'date',dropdown_value:'dropdown',radio_value:'radio',multiple_value:'multiple'};
const fields=Object.fromEntries(names.map(name=>[name,{type:fieldTypes[name]||'text',container:form.querySelector(`[data-target="${name}"]`)}]));
const rules=[
  {target:'single_note',when:{field:'dropdown_value',op:'eq',value:'extended'}},
  {target:'and_note',when:{all:[{field:'boolean_value',op:'eq',value:true},{field:'number_value',op:'ge',value:10}]}},
  {target:'or_note',when:{any:[{field:'radio_value',op:'eq',value:'priority'},{field:'text_value',op:'contains',value:'重要'}]}},
  {target:'number_note',when:{field:'number_value',op:'between',value:[10,20]}},
  {target:'date_note',when:{field:'date_value',op:'ge',value:'2026-01-01'}},
  {target:'multiple_note',when:{field:'multiple_value',op:'contains',value:'email'}},
  {target:'null_note',when:{field:'text_value',op:'is_null'}}
];
const controller=createConditionalField({form,fields,rules,onChange:({visibility})=>{document.querySelector('#visibility').textContent=`目前顯示 ${Object.values(visibility).filter(Boolean).length}／${rules.length} 個條件欄位。`;}});
let recordId=null, snapshot=null, sequence=0;
function capture(){const values=controller.values();values.date_value=values.date_value||null;values.radio_value=values.radio_value||'';return values;}
function fill(values){
  for(const name of names){const controls=form.querySelectorAll(`[name="${name}"]`);for(const control of controls){
    if(control.type==='checkbox')control.checked=!!values[name];
    else if(control.type==='radio')control.checked=control.value===values[name];
    else if(control.multiple)for(const option of control.options)option.selected=(values[name]||[]).includes(option.value);
    else control.value=values[name]??'';
    control.setCustomValidity('');
  }}controller.evaluate();
}
function show(text,error=false){message.textContent=text;message.classList.toggle('error',error);}
async function api(path,options={}){
  const response=await fetch(path,{...options,headers:{'Content-Type':'application/json'}});
  if(!response.ok)throw new Error(response.status===422?'請檢查記錄名稱、數字與日期格式。':response.status===404?'記錄已不存在，請重新載入。':'操作失敗，請確認服務後重試。');
  return response.json();
}
async function loadList(){
  const request=++sequence;
  try{const rows=[];for(let page=1;;page++){const result=await api(`/api/conditional_examples?page=${page}&page_size=100&sort=id&direction=desc`);rows.push(...result.rows);if(rows.length>=result.total||!result.rows.length)break;}
    if(request!==sequence)return;
    document.querySelector('#records').replaceChildren(...rows.map(row=>{const li=document.createElement('li'),button=document.createElement('button');button.textContent=`編輯 #${row.id}：${row.title}`;
      button.onclick=async()=>{try{const saved=await api(`/api/conditional_examples/${row.id}`);recordId=saved.id;snapshot=JSON.parse(saved.payload);fill(snapshot);document.querySelector('#heading').textContent=`編輯記錄 #${recordId}`;show('已載入記錄，並依儲存值重新評估條件。');}catch(error){show(error.message,true);}};li.append(button);return li;}));
  }catch(error){if(request===sequence)show(error.message,true);}
}
function fresh(){recordId=null;form.reset();queueMicrotask(()=>{snapshot=capture();document.querySelector('#heading').textContent='新增示範記錄';show('');});}
form.onsubmit=async event=>{
  event.preventDefault();const controls=[...form.elements];controls.forEach(control=>{control.disabled=true;});document.querySelector('#records').inert=true;
  try{const saved=await api(`/api/conditional_examples${recordId?'/'+recordId:''}`,{method:recordId?'PUT':'POST',body:JSON.stringify(capture())});recordId=saved.id;snapshot=JSON.parse(saved.payload);fill(snapshot);document.querySelector('#heading').textContent=`編輯記錄 #${recordId}`;show(`記錄 #${recordId} 已儲存（包含隱藏欄位值）。`);await loadList();}
  catch(error){show(error.message,true);}finally{controls.forEach(control=>{control.disabled=false;});document.querySelector('#records').inert=false;}
};
document.querySelector('#cancel').onclick=()=>{fill(snapshot);show('已取消變更，恢復上次載入或儲存的值及顯示狀態。');};
document.querySelector('#new').onclick=fresh;document.querySelector('#refresh').onclick=loadList;
form.addEventListener('invalid',event=>event.target.setCustomValidity('請檢查此欄位的必填、格式或長度。'),true);
form.addEventListener('input',event=>event.target.setCustomValidity?.(''));
form.addEventListener('reset',()=>queueMicrotask(()=>{form.querySelectorAll('input,select').forEach(control=>control.setCustomValidity(''));show('已重設為預設值，尚未儲存。');}));
snapshot=capture();loadList();
