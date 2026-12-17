import {createDualList} from '/components/dual-list/dual-list.js';
const parentSelect=document.querySelector('#parent'), message=document.querySelector('#message');
async function api(path,options={}) {
  const response=await fetch(path,{...options,headers:{'Content-Type':'application/json'}});
  if(!response.ok) {const body=await response.json();throw new Error(typeof body.detail==='string' && /[\u3400-\u9fff]/.test(body.detail) ? body.detail : '無法完成操作，請重新載入後重試。');}
  return response.json();
}
const selector=createDualList({fields:[{key:'number',label:'產品編號'},{key:'name',label:'產品名稱'},{key:'unit',label:'單位'}],labels:{title:'客戶產品關聯',available:'可選產品',associated:'已關聯產品'},
  dataProvider:({parent,signal})=>api(`/api/relationships/customers/${parent.id}/products`,{signal}),
  saveProvider:({parent,associatedIds,signal})=>api(`/api/relationships/customers/${parent.id}/products`,{method:'PUT',signal,body:JSON.stringify({product_ids:associatedIds})})});
document.querySelector('#workspace').append(selector);
selector.addEventListener('busy-change',event=>{parentSelect.disabled=event.detail.busy;});
let current;
parentSelect.onchange=()=>{
  if(selector.dirty && !confirm('切換客戶將放棄未儲存的關聯變更，確定切換？')) {parentSelect.value=String(current);return;}
  current=Number(parentSelect.value); selector.load({id:current});
};
try {
  const customers=[];
  for(let page=1;;page++) {const result=await api(`/api/customers?page=${page}&page_size=100&sort=number`);customers.push(...result.rows);if(customers.length>=result.total||!result.rows.length)break;}
  parentSelect.replaceChildren(...customers.map(row=>{const option=document.createElement('option');option.value=row.id;option.textContent=`${row.number} ${row.name}`;return option;}));
  if(customers.length) {current=customers[0].id;await selector.load({id:current});}
  else {parentSelect.disabled=true;message.textContent='尚無客戶，請先在客戶維護新增資料。';}
} catch(error) {parentSelect.disabled=true;message.textContent='無法載入客戶，請確認服務後重新整理。';}
