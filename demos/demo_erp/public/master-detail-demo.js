import {createMasterDetail} from '/components/master-detail/master-detail.js';
import {createLookupDialog, zhTWLabels} from '/components/lookup-dialog/lookup-dialog.js';

async function api(path, options = {}) {
  const response = await fetch(path, {...options, headers: {'Content-Type':'application/json'}});
  if (!response.ok) {
    throw new Error(response.status === 409 ? '編號重複、父記錄不存在，或此記錄仍有子記錄；請先處理子記錄。' :
      response.status === 422 ? '請檢查必填欄位、單價與數量格式。' : response.status === 404 ? '記錄已不存在，請重新載入。' : '無法完成操作，請確認連線後重試。');
  }
  return response.status === 204 ? null : response.json();
}
// Fetch every page using the ERP's existing paginated CRUD interface.
async function list(entity, parameters = {}) {
  const rows = [];
  for (let page = 1; ; page++) {
    const result = await api(`/api/${entity}?` + new URLSearchParams({...parameters, page, page_size:100}));
    rows.push(...result.rows);
    if (rows.length >= result.total || !result.rows.length) return rows;
  }
}
function adapter(entity, parentField) {
  return {
    list: ({parent}) => list(entity, parentField ? {parent_id: parent.id} : {}),
    save: ({values, record, parent}) => api(`/api/${entity}${record ? '/' + record.id : ''}`, {
      method: record ? 'PUT' : 'POST', body:JSON.stringify({...values, ...(parentField ? {[parentField]:parent.id} : {})})}),
    remove: ({record}) => api(`/api/${entity}/${record.id}`, {method:'DELETE'})
  };
}
const lookup = createLookupDialog({title:'選取產品', labels:zhTWLabels,
  columns:[{key:'number',label:'產品編號'},{key:'name',label:'產品名稱'},{key:'unit',label:'單位'},{key:'reference_price',label:'參考單價'}],
  searchFields:['number','name'], dataProvider:({search,sort,page,pageSize,signal}) => api('/api/products?' + new URLSearchParams({search,sort:sort.key,direction:sort.direction,page,page_size:pageSize}), {signal})});
const customerFields = [{key:'number',label:'客戶編號',required:true,maxLength:40}, {key:'name',label:'客戶名稱',required:true,maxLength:120}, {key:'contact',label:'聯絡人',maxLength:120}, {key:'telephone',label:'電話',maxLength:40}];
const salesFields = [
  {key:'product_id',label:'產品',render:({record,setValue}) => {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = record?.product_name || '查詢產品';
    button.onclick = async () => {
      const selected = await lookup.open();
      if (selected) { button.value = selected.id; button.textContent = selected.name; setValue('unit',selected.unit); setValue('unit_price',selected.reference_price); }
    };
    return button;
  }},
  {key:'unit',label:'單位',required:true,maxLength:30},
  {key:'unit_price',label:'實際單價',type:'number',required:true,min:0,max:999999999,step:'.01'},
  {key:'quantity',label:'數量',type:'number',required:true,min:'.001',max:999999999,step:'.001',default:'1'},
  {key:'amount',label:'儲存後計算金額',readOnly:true}
];
const component = createMasterDetail({title:'客戶／銷售／備註', levels:[
  {name:'客戶',fields:customerFields,recordLabel:row=>`${row.number} ${row.name}`,...adapter('customers')},
  {name:'銷售記錄',fields:salesFields,recordLabel:row=>`#${row.id} ${row.product_name}`,...adapter('sales','customer_id')},
  {name:'銷售備註',fields:[{key:'note',label:'備註內容',required:true,maxLength:500}],recordLabel:row=>`#${row.id}`,...adapter('sales_notes','sale_id')}
]});
document.querySelector('#workspace').append(component);
