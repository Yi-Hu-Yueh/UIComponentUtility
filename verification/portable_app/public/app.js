// This import resolves exclusively within this independent application's public directory.
import {createLookupDialog, zhTWLabels} from './components/lookup-dialog/lookup-dialog.js';
const $ = selector => document.querySelector(selector);
const form = $('#equipment-form');
let recordId = null, locationId = null;
const field = key => form.elements.namedItem(key);
async function api(path, options = {}) {
  const response = await fetch(path, {...options, headers: {'Content-Type': 'application/json'}});
  if (!response.ok) {
    const body = await response.json();
    throw new Error(Array.isArray(body.detail) ? '資料驗證失敗，請檢查必填欄位、長度與格式。' : ({'Equipment not found':'找不到設備記錄。','Duplicate tag or unavailable location':'設備編號重複，或所選位置已不存在。','Invalid lookup fields':'查詢欄位設定無效。'}[body.detail] || '無法完成請求，請稍後重試。'));
  }
  return response.status === 204 ? null : response.json();
}
const lookup = createLookupDialog({labels: zhTWLabels, title: '選取設備位置', idField: 'id', pageSize: 5,
  columns: [{key: 'code', label: '空間編號'}, {key: 'label', label: '位置'}, {key: 'zone', label: '區域'}, {key: 'capacity', label: '容量'}],
  searchFields: ['code', 'label', 'zone'],
  dataProvider: ({search, searchFields, sort, page, pageSize, signal}) => api('/api/locations?' + new URLSearchParams({search, search_fields: searchFields.join(','), sort: sort.key, direction: sort.direction, page, page_size: pageSize}), {signal})
});
function message(text, error = false) { $('#message').textContent = error && !/[\u3400-\u9fff]/.test(text) ? '連線失敗，請確認服務狀態後重試。' : text; $('#message').classList.toggle('error', error); }
function clear() { form.reset(); recordId = locationId = null; $('#heading').textContent = '新增設備'; $('#delete').disabled = true; message(''); }
$('#lookup').onclick = async () => {
  const selected = await lookup.open();
  if (!selected) return;
  locationId = selected.id;
  field('location_label').value = selected.label;
  field('zone').value = selected.zone;
  field('capacity').value = selected.capacity;
};
async function load() {
  try {
    const rows = await api('/api/equipment');
    $('tbody').replaceChildren(...rows.map(row => {
      const tr = document.createElement('tr');
      for (const key of ['id', 'tag', 'label', 'location_label', 'zone', 'capacity']) {
        const td = document.createElement('td');
        if (key === 'id') {
          const button = document.createElement('button'); button.textContent = `編輯 ${row.id}`;
          button.onclick = async () => {
            try {
              const saved = await api(`/api/equipment/${row.id}`);
              recordId = saved.id; locationId = saved.location_id;
              for (const key of ['tag', 'label', 'location_label', 'zone', 'capacity']) field(key).value = saved[key];
              $('#heading').textContent = `編輯設備 #${recordId}`; $('#delete').disabled = false; message('已讀取儲存的設備資料。');
            } catch (error) { message(error.message, true); }
          };
          td.append(button);
        } else td.textContent = row[key];
        tr.append(td);
      }
      return tr;
    }));
    if (!rows.length) { const tr = document.createElement('tr'); const td = document.createElement('td'); td.colSpan = 6; td.textContent = '尚無已儲存設備。'; tr.append(td); $('tbody').append(tr); }
  } catch (error) { message(error.message, true); }
}
form.onsubmit = async event => {
  event.preventDefault();
  if (!locationId) { message('請先選取位置。', true); return; }
  const submit = event.submitter; submit.disabled = true;
  try {
    const saved = await api('/api/equipment' + (recordId ? '/' + recordId : ''), {method: recordId ? 'PUT' : 'POST', body: JSON.stringify({tag: field('tag').value, label: field('label').value, location_id: locationId})});
    recordId = saved.id; $('#heading').textContent = `編輯設備 #${recordId}`; $('#delete').disabled = false;
    message(`設備 #${recordId} 已儲存。`); await load();
  } catch (error) { message(error.message, true); }
  finally { submit.disabled = false; }
};
$('#new').onclick = clear;
$('#refresh').onclick = load;
$('#delete').onclick = async () => {
  if (!recordId || !confirm(`確定刪除設備 #${recordId}？`)) return;
  try { await api(`/api/equipment/${recordId}`, {method: 'DELETE'}); clear(); message('設備已刪除。'); await load(); }
  catch (error) { message(error.message, true); }
};
load();

// Localize native validation independently of the browser's installation language.
document.addEventListener('invalid', event => {
  const input = event.target;
  input.setCustomValidity(input.validity.valueMissing ? '請填寫此欄位。' :
    input.validity.rangeUnderflow || input.validity.rangeOverflow ? '請輸入允許範圍內的數值。' :
    input.validity.stepMismatch ? '請輸入符合小數位數限制的數值。' : '請檢查此欄位的格式及長度。');
}, true);
document.addEventListener('input', event => event.target.setCustomValidity?.(''));
