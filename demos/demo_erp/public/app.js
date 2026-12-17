import {createLookupDialog, zhTWLabels} from '/components/lookup-dialog/lookup-dialog.js';
import {createErpAuditDrawer} from './audit-client.js';
import {instant,localDateTime,fromLocal,zonedISO,overlaps} from '/components/resource-scheduler/time.js';

const $ = selector => document.querySelector(selector);
const definitions = {
  scheduler_schedules: {title:'資源排程維護（Asia/Taipei）',fields:[['resource_name','資源'],['task_name','關聯任務（選填）'],['title','排程名稱'],['starts_at','開始時間'],['ends_at','結束時間（不包含）'],['all_day','全天排程'],['status','狀態識別碼'],['color','自訂顏色（選填）']]},
  gantt_tasks: {title: '任務維護', fields: [['name','任務名稱'],['start_date','開始日期'],['end_date','結束日期'],['progress','進度百分比'],['status','狀態識別碼'],['group_key','群組識別碼']]},
  customers: {title: '客戶資料維護', fields: [['number', '客戶編號'], ['name', '客戶名稱'], ['contact', '聯絡人'], ['telephone', '電話']]},
  products: {title: '產品資料維護', fields: [['number', '產品編號'], ['name', '產品名稱'], ['unit', '單位'], ['reference_price', '參考單價']]},
  sales: {title: '銷售記錄維護', fields: [['sale_date','銷售日期'], ['customer_name', '客戶'], ['product_name', '產品'], ['unit', '單位'], ['unit_price', '實際單價'], ['quantity', '數量'], ['amount', '計算金額']]}
};
let entity = 'customers', recordId = null, page = 1, listSequence = 0;
let customerId = null, productId = null;
let resourceId=null,taskId=null,scheduleRevision=null;
let recordDisplayName = '', editSequence = 0;
const auditDrawer = createErpAuditDrawer();
function syncAudit(row) {
  recordDisplayName = entity === 'customers' ? `${row.number} · ${row.name}` : `銷售記錄 #${row.id}`;
  $('#audit-record').hidden = !['customers','sales'].includes(entity);
  $('#audit-record').disabled = recordId === null;
  if (!$('#audit-record').hidden && auditDrawer.isOpen) auditDrawer.open({entity,recordId,recordName:recordDisplayName});
}
const pageOptions = new URLSearchParams(location.search);
if (pageOptions.get('audit_demo') === '1') document.body.classList.add('audit-demo-maintenance');
const embeddedEditor = pageOptions.get('embedded') === '1' && ['scheduler_schedules','gantt_tasks','sales','products','customers'].includes(pageOptions.get('entity'));
if (embeddedEditor) document.body.classList.add('embedded-editor');
function notifyEditor() {
  if (embeddedEditor && window.parent !== window) window.parent.postMessage({type:'erp-record-changed',entity,id:recordId},location.origin);
  if (typeof BroadcastChannel === 'function') {
    const channel = new BroadcastChannel('demo-erp-records');
    channel.postMessage({type:'erp-record-changed',entity,id:recordId});channel.close();
  }
}

async function api(path, options = {}) {
  const response = await fetch(path, {...options, headers: {'Content-Type': 'application/json', ...options.headers}});
  if (!response.ok) {
    const body = await response.json();
    throw new Error(Array.isArray(body.detail) ? '資料驗證失敗，請檢查必填欄位、長度與數值格式。' : ({'Record not found':'找不到記錄。','Duplicate number or selected record no longer exists':'編號重複，或所選記錄已不存在。','This record is used by a sales record':'此資料已被銷售記錄使用，無法刪除。'}[body.detail] || (/[\u3400-\u9fff]/.test(body.detail??'')?body.detail:'無法完成請求，請稍後重試。')));
  }
  return response.status === 204 ? null : response.json();
}

function provider(resource) {
  return ({search, searchFields, sort, page, pageSize, signal}) => api(`/api/${resource}?` + new URLSearchParams({search, search_fields: searchFields.join(','), sort: sort.key, direction: sort.direction, page, page_size: pageSize}), {signal});
}
// Two independently configured instances of exactly the same component.
const customerLookup = createLookupDialog({labels: zhTWLabels, title: '選取客戶', columns: [{key: 'number', label: '客戶編號'}, {key: 'name', label: '客戶名稱'}, {key: 'contact', label: '聯絡人'}, {key: 'telephone', label: '電話'}], searchFields: ['number', 'name', 'contact', 'telephone'], dataProvider: provider('customers')});
const productLookup = createLookupDialog({labels: zhTWLabels, title: '選取產品', columns: [{key: 'number', label: '產品編號'}, {key: 'name', label: '產品名稱'}, {key: 'unit', label: '單位'}, {key: 'reference_price', label: '參考單價'}], searchFields: ['number', 'name', 'unit'], dataProvider: provider('products')});
const resourceLookup=createLookupDialog({labels:zhTWLabels,title:'選取資源',columns:[{key:'id',label:'資源編號'},{key:'name',label:'資源名稱'},{key:'category',label:'資源分類'}],searchFields:['name','category'],dataProvider:provider('scheduler_resources')});
const taskLookup=createLookupDialog({labels:zhTWLabels,title:'選取關聯任務',columns:[{key:'id',label:'任務編號'},{key:'name',label:'任務名稱'},{key:'start_date',label:'開始日期'}],searchFields:['name','status'],dataProvider:provider('gantt_tasks')});
function scheduleTypes(allDay){for(const key of ['starts_at','ends_at']){field(key).type=allDay?'date':'datetime-local';field(key).step=allDay?'1':'0.001';}}

function message(text, error = false) { $('#message').textContent = error && !/[\u3400-\u9fff]/.test(text) ? '連線失敗，請確認服務狀態後重試。' : text; $('#message').classList.toggle('error', error); }
function field(key) { return $('#maintenance').elements.namedItem(key); }
function clearForm({keepAudit=false}={}) {
  editSequence++;
  if (!keepAudit) auditDrawer.close();
  recordDisplayName = '';
  $('#audit-record').hidden = !['customers','sales'].includes(entity);
  $('#audit-record').disabled = true;
  recordId = customerId = productId = null;
  resourceId=taskId=scheduleRevision=null;
  $('#maintenance').reset();
  if(entity==='scheduler_schedules'){
    scheduleTypes(false);field('status').value='planned';
    if(embeddedEditor){
      const resource=Number(pageOptions.get('initial_resource'));
      if(Number.isSafeInteger(resource)&&resource>0){resourceId=resource;const seq=editSequence;api(`/api/scheduler_resources/${resource}`).then(row=>{if(seq===editSequence&&entity==='scheduler_schedules')field('resource_name').value=row.name;}).catch(error=>message(error.message,true));}
      for(const key of ['starts_at','ends_at']){const value=pageOptions.get(key==='starts_at'?'initial_start':'initial_end');if(value)try{field(key).value=localDateTime(instant(value,false,'Asia/Taipei'),'Asia/Taipei');}catch{message('傳入的排程時間無效。',true);}}
    }
  }
  if (entity === 'sales') { field('quantity').value = '1'; field('amount').value = '0.00'; const now=new Date();field('sale_date').value=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`; }
  if (entity === 'gantt_tasks') field('progress').value = '0';
  if (embeddedEditor && entity === 'gantt_tasks' && /^\d{4}-\d{2}-\d{2}$/.test(pageOptions.get('initial_date') || '')) {
    const date = pageOptions.get('initial_date');
    field('start_date').value = field('end_date').value = date;
  }
  if (embeddedEditor && entity === 'gantt_tasks' && ['status','group_key'].includes(pageOptions.get('initial_field'))) {
    field(pageOptions.get('initial_field')).value = pageOptions.get('initial_value') || '';
  }
  $('#record-badge').textContent = '新增記錄'; $('#delete').disabled = true; message('');
}

function renderForm() {
  $('#form-title').textContent = definitions[entity].title;
  $('#fields').replaceChildren(...definitions[entity].fields.map(([key, label]) => {
    const container = document.createElement('div');
    const caption = document.createElement('label'); caption.textContent = label;
    const input = document.createElement('input'); input.name = key; input.id = key; input.autocomplete = 'off';
    input.required = !['contact', 'telephone'].includes(key);
    if(entity==='scheduler_schedules'){
      if(['resource_name','task_name'].includes(key))input.readOnly=true;
      if(['task_name','color','all_day','status'].includes(key))input.required=false;
      if(['starts_at','ends_at'].includes(key)){input.type='datetime-local';input.step='0.001';}
      if(key==='all_day'){input.type='checkbox';input.onchange=()=>{const old=[field('starts_at').value,field('ends_at').value];scheduleTypes(input.checked);['starts_at','ends_at'].forEach((name,index)=>field(name).value=input.checked?old[index].slice(0,10):old[index]+'T00:00');};}
    }
    if (key === 'sale_date') { input.type = 'date'; input.required = false; }
    if (entity === 'gantt_tasks') {
      if (['start_date','end_date'].includes(key)) input.type = 'date';
      if (key === 'progress') { input.type = 'number'; input.min = '0'; input.max = '100'; input.step = 'any'; }
      if (['status','group_key'].includes(key)) input.required = false;
    }
    if (['reference_price', 'unit_price', 'quantity'].includes(key)) {
      input.type = 'number'; input.min = key === 'quantity' ? '.001' : '0'; input.max = '999999999'; input.step = key === 'quantity' ? '.001' : '.01';
      input.addEventListener('input', calculate);
    }
    if (entity === 'sales' && ['customer_name', 'product_name', 'amount'].includes(key)) input.readOnly = true;
    caption.append(input); container.append(caption);
    if(entity==='scheduler_schedules'&&['resource_name','task_name'].includes(key)){
      container.className='lookup-field';const button=document.createElement('button');button.type='button';button.textContent=key==='resource_name'?'查詢資源':'查詢任務';
      button.onclick=async()=>{const selected=await(key==='resource_name'?resourceLookup:taskLookup).open();if(!selected)return;if(key==='resource_name')resourceId=selected.id;else taskId=selected.id;field(key).value=selected.name;};container.append(button);
      if(key==='task_name'){const clear=document.createElement('button');clear.type='button';clear.textContent='清除關聯';clear.onclick=()=>{taskId=null;field(key).value='';};container.append(clear);}
    }
    if (entity === 'sales' && ['customer_name', 'product_name'].includes(key)) {
      container.className = 'lookup-field';
      const button = document.createElement('button'); button.type = 'button'; button.textContent = key === 'customer_name' ? '查詢客戶' : '查詢產品';
      button.onclick = async () => {
        const selected = await (key === 'customer_name' ? customerLookup : productLookup).open();
        if (!selected) return; // Cancel never changes any existing form value.
        if (key === 'customer_name') { customerId = selected.id; field('customer_name').value = selected.name; }
        else { productId = selected.id; field('product_name').value = selected.name; field('unit').value = selected.unit; field('unit_price').value = selected.reference_price; calculate(); }
      };
      container.append(button);
    }
    return container;
  }));
  clearForm();
}

// Integer-scaled arithmetic gives the same ROUND_HALF_UP result as Python Decimal.
// No binary floating point is used for the amount preview.
function scaled(value, places) {
  if (!/^\d+(\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > places) return null;
  return BigInt(whole) * 10n ** BigInt(places) + BigInt(fraction.padEnd(places, '0'));
}
function calculate() {
  if (entity !== 'sales') return;
  const price = scaled(field('unit_price').value, 2), quantity = scaled(field('quantity').value, 3);
  if (price === null || quantity === null) { field('amount').value = ''; return; }
  const cents = (price * quantity + 500n) / 1000n;
  field('amount').value = `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
}

async function loadList() {
  const sequence = ++listSequence, currentEntity = entity;
  try {
    const result = await api(`/api/${entity}?` + new URLSearchParams({search: $('#record-search').value, page, page_size: 10, sort: 'id', direction: 'desc'}));
    if (sequence !== listSequence) return;
    const pages = Math.max(1, Math.ceil(result.total / 10));
    if (page > pages) { page = pages; return loadList(); }
    const columns = [['id', '記錄編號'], ...definitions[entity].fields];
    const heading = document.createElement('tr');
    for (const [, label] of columns) { const th = document.createElement('th'); th.textContent = label; heading.append(th); }
    $('#list-search').nextElementSibling.querySelector('thead').replaceChildren(heading);
    $('tbody').replaceChildren(...result.rows.map(row => {
      const tr = document.createElement('tr'); tr.setAttribute('aria-selected', String(row.id === recordId));
      for (const [key] of columns) {
        const td = document.createElement('td');
        if (key === 'id') {
          const button = document.createElement('button'); button.textContent = `編輯 ${row.id}`;
          button.onclick = event => { event.stopPropagation(); edit(row.id, currentEntity); }; td.append(button);
        } else td.textContent = row[key];
        tr.append(td);
      }
      tr.onclick = () => edit(row.id, currentEntity);
      return tr;
    }));
    if (!result.rows.length) { const tr = document.createElement('tr'); const td = document.createElement('td'); td.colSpan = columns.length; td.textContent = '尚無已儲存記錄。'; tr.append(td); $('tbody').append(tr); }
    $('#page').textContent = `第 ${page}／${pages} 頁・共 ${result.total} 筆`;
    $('#previous').disabled = page <= 1; $('#next').disabled = page >= pages;
  } catch (error) { if (sequence === listSequence) message(error.message, true); }
}
async function edit(id, selectedEntity) {
  const request = ++editSequence;
  try {
    const row = await api(`/api/${selectedEntity}/${id}`);
    if (entity !== selectedEntity || request !== editSequence) return;
    recordId = row.id; customerId = row.customer_id; productId = row.product_id;
    if(entity==='scheduler_schedules'){resourceId=row.resource_id;taskId=row.task_id;scheduleRevision=row.revision;scheduleTypes(Boolean(row.all_day));}
    for (const [key] of definitions[entity].fields){if(entity==='scheduler_schedules'&&key==='all_day')field(key).checked=Boolean(row.all_day);else field(key).value=entity==='scheduler_schedules'&&['starts_at','ends_at'].includes(key)&&!row.all_day?localDateTime(instant(row[key],false,'Asia/Taipei'),'Asia/Taipei'):row[key]??'';}
    $('#record-badge').textContent = `編輯記錄 #${recordId}`; $('#delete').disabled = false;
    syncAudit(row);
    message(`已讀取記錄 #${recordId}。`); loadList();
  } catch (error) { message(error.message, true); }
}

$('#maintenance').onsubmit = async event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.target));
  if(entity==='scheduler_schedules'){
    if(!resourceId){message('請先選取資源。',true);return;}
    values.resource_id=resourceId;values.task_id=taskId;values.revision=scheduleRevision;values.all_day=field('all_day').checked;
    values.conflict_policy=pageOptions.get('conflict_mode')==='validate'?'reject':'allow';
    delete values.resource_name;delete values.task_name;
    try{if(!values.all_day)for(const key of ['starts_at','ends_at'])values[key]=zonedISO(fromLocal(values[key],'Asia/Taipei'),'Asia/Taipei');}catch(error){message(error.message,true);return;}
  }
  if (entity === 'sales') {
    values.sale_date = values.sale_date || null;
    if (!customerId || !productId) { message('請先選取客戶與產品。', true); return; }
    delete values.customer_name; delete values.product_name; delete values.amount;
    values.customer_id = customerId; values.product_id = productId;
  }
  const submit = event.submitter; submit.disabled = true;
  try {
    if(entity==='scheduler_schedules'&&pageOptions.get('conflict_mode')==='warn'){
      const data=await api('/api/scheduler/data'),candidate={start:instant(values.starts_at,values.all_day,'Asia/Taipei'),end:instant(values.ends_at,values.all_day,'Asia/Taipei')};
      if(data.schedules.some(row=>row.id!==recordId&&row.resource_id===resourceId&&overlaps(candidate,{start:instant(row.starts_at,Boolean(row.all_day),'Asia/Taipei'),end:instant(row.ends_at,Boolean(row.all_day),'Asia/Taipei')}))&&!confirm('此排程與同一資源的其他排程重疊，仍要儲存嗎？')){message('已取消儲存，資料未變更。');return;}
    }
    const row = await api(`/api/${entity}${recordId ? '/' + recordId : ''}`, {method: recordId ? 'PUT' : 'POST', body: JSON.stringify(values)});
    recordId = row.id; $('#record-badge').textContent = `編輯記錄 #${row.id}`; $('#delete').disabled = false;
    if(entity==='scheduler_schedules')scheduleRevision=row.revision;
    if (entity === 'sales') field('amount').value = row.amount;
    syncAudit(row);
    message(`記錄 #${row.id} 已儲存。`); page = 1; await loadList();
    notifyEditor();
  } catch (error) { message(error.message, true); }
  finally { submit.disabled = false; }
};
$('#delete').onclick = async () => {
  if (!recordId || !confirm(`刪除記錄 #${recordId}?`)) return;
  try { await api(`/api/${entity}/${recordId}`, {method: 'DELETE'}); notifyEditor(); clearForm({keepAudit:true}); if (auditDrawer.isOpen) auditDrawer.refresh({resetPage:true}); message('記錄已刪除。'); await loadList(); }
  catch (error) { message(error.message, true); }
};
$('#new').onclick = clearForm;
$('#audit-record').onclick = () => auditDrawer.open({entity,recordId,recordName:recordDisplayName});
$('#refresh').onclick = loadList;
$('#list-search').onsubmit = event => { event.preventDefault(); page = 1; loadList(); };
$('#previous').onclick = () => { page--; loadList(); };
$('#next').onclick = () => { page++; loadList(); };
for (const button of document.querySelectorAll('nav button')) button.onclick = () => {
  entity = button.dataset.entity; page = 1; $('#record-search').value = '';
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b === button ? 'page' : 'false'));
  renderForm(); loadList();
};
const initialEntity = Object.hasOwn(definitions,pageOptions.get('entity')) ? pageOptions.get('entity') : 'customers';
document.querySelector(`nav button[data-entity="${initialEntity}"]`).click();
const requestedId = Number(pageOptions.get('record_id'));
if (Number.isSafeInteger(requestedId) && requestedId > 0) edit(requestedId,initialEntity);

// Localize native validation independently of the browser's installation language.
document.addEventListener('invalid', event => {
  const input = event.target;
  input.setCustomValidity(input.validity.valueMissing ? '請填寫此欄位。' :
    input.validity.rangeUnderflow || input.validity.rangeOverflow ? '請輸入允許範圍內的數值。' :
    input.validity.stepMismatch ? '請輸入符合小數位數限制的數值。' : '請檢查此欄位的格式及長度。');
}, true);
document.addEventListener('input', event => event.target.setCustomValidity?.(''));
