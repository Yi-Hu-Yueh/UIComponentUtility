import {createLookupDialog} from '/components/lookup-dialog/lookup-dialog.js';
const output = document.querySelector('#results');
const tick = () => new Promise(resolve => setTimeout(resolve, 25));
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const config = provider => ({title: 'Targeted check', columns: [{key: 'label', label: 'Label'}], searchFields: ['label'], dataProvider: provider});
const row = {id: 0, label: 'Stable zero identifier', detail: 'Multiple fields', numeric: '0.10'};
const success = async () => ({rows: [row], total: 1});
document.querySelector('#run').onclick = async () => {
  document.querySelector('#run').disabled = true;
  const results = [];
  const check = async (name, test) => {
    try { await test(); results.push({name, passed: true}); }
    catch (error) { results.push({name, passed: false, error: error.message}); }
    finally { document.querySelectorAll('erp-lookup-dialog').forEach(dialog => dialog.destroy()); }
    output.textContent = JSON.stringify(results, null, 2);
  };
  await check('Full record return, stable id=0, detached snapshot', async () => {
    const dialog = createLookupDialog(config(success));
    const selection = dialog.open(); await tick();
    dialog.shadowRoot.querySelector('tbody tr').click(); dialog.shadowRoot.querySelector('.confirm').click();
    const selected = await selection;
    assert(selected.id === 0 && selected.detail === row.detail && selected.numeric === '0.10', 'Missing returned fields');
    selected.label = 'Changed'; assert(row.label !== selected.label, 'Record was not cloned');
  });
  await check('Cancel and Escape return null; reopening is safe', async () => {
    const dialog = createLookupDialog(config(success));
    const first = dialog.open(); await tick(); dialog.shadowRoot.querySelector('.cancel').click();
    assert(await first === null, 'Cancel changed result');
    const second = dialog.open(); await tick();
    assert(dialog.shadowRoot.querySelector('dialog').open, 'Old close event dismissed a new dialog');
    dialog.shadowRoot.querySelector('input').value = 'Escape from a nonempty search';
    dialog.shadowRoot.querySelector('input').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
    assert(await second === null, 'Escape did not cancel');
  });
  await check('Keyboard navigation and double click selection', async () => {
    const dialog = createLookupDialog(config(success));
    const first = dialog.open(); await tick();
    dialog.shadowRoot.querySelector('input').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}));
    dialog.shadowRoot.querySelector('table').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
    assert((await first).id === 0, 'Keyboard selection failed');
    const second = dialog.open(); await tick();
    dialog.shadowRoot.querySelector('tbody tr').dispatchEvent(new MouseEvent('dblclick', {bubbles: true}));
    assert((await second).id === 0, 'Double click failed');
  });
  await check('Multiple instances retain independent configuration and data', async () => {
    const first = createLookupDialog(config(success));
    const second = createLookupDialog({...config(async () => ({rows: [{id: 9, label: 'Different'}], total: 1})), title: 'Second instance'});
    const a = first.open(); await tick(); first.finish(null); await a;
    const b = second.open(); await tick();
    assert(first.rows[0].id === 0 && second.rows[0].id === 9, 'Instance state leaked');
    assert(first.config.title === 'Targeted check' && second.config.title === 'Second instance', 'Configuration leaked');
    second.finish(null); await b;
  });
  await check('Ignored AbortSignal cannot publish stale or closed responses', async () => {
    const requests = [];
    const dialog = createLookupDialog(config(request => new Promise(resolve => requests.push({resolve, signal: request.signal}))));
    const selection = dialog.open();
    assert(dialog.shadowRoot.querySelector('.state').textContent.includes('載入'), 'No loading state');
    dialog.search = 'new'; dialog.load();
    assert(requests[0].signal.aborted, 'Earlier request was not aborted');
    requests[1].resolve({rows: [{id: 2, label: 'Newest'}], total: 1}); await tick();
    requests[0].resolve({rows: [{id: 1, label: 'Stale'}], total: 1}); await tick();
    assert(dialog.rows[0].id === 2, 'Stale response overwrote newest');
    dialog.load(); dialog.finish(null); await selection;
    requests[2].resolve({rows: [row], total: 1}); await tick();
    assert(!dialog.shadowRoot.querySelector('dialog').open && dialog.rows.length === 0, 'Closed response was applied');
  });
  await check('Empty, error, retry, and duplicate identifier validation', async () => {
    let mode = 'empty';
    const dialog = createLookupDialog(config(async () => {
      if (mode === 'error') throw new Error('預期的資料來源錯誤');
      if (mode === 'duplicate') return {rows: [row, {...row}], total: 2};
      return {rows: [], total: 0};
    }));
    const selection = dialog.open(); await tick();
    assert(dialog.shadowRoot.querySelector('.state').textContent === '查無符合的記錄。', 'No empty state');
    assert(dialog.shadowRoot.querySelector('.confirm').disabled, 'Empty confirmation enabled');
    mode = 'error'; await dialog.load();
    assert(!dialog.shadowRoot.querySelector('.retry').hidden && dialog.shadowRoot.querySelector('.state').textContent.includes('預期的'), 'No retryable error');
    mode = 'duplicate'; dialog.shadowRoot.querySelector('.retry').click(); await tick();
    assert(dialog.shadowRoot.querySelector('.state').textContent.includes('唯一且穩定'), 'Duplicate IDs were accepted');
    dialog.finish(null); await selection;
  });
  await check('Search, sort and pagination use provider contract', async () => {
    const requests = [];
    const dialog = createLookupDialog({...config(async request => { requests.push(request); return {rows: [row], total: 11}; }), pageSize: 10});
    const selection = dialog.open(); await tick();
    dialog.shadowRoot.querySelector('.next').click(); await tick();
    assert(requests.at(-1).page === 2 && requests.at(-1).pageSize === 10, 'Pagination contract incorrect');
    dialog.shadowRoot.querySelector('thead button').click(); await tick();
    assert(requests.at(-1).sort.direction === 'desc' && requests.at(-1).page === 1, 'Sort did not reset page');
    dialog.shadowRoot.querySelector('input').value = 'needle';
    dialog.shadowRoot.querySelector('form').dispatchEvent(new Event('submit', {cancelable: true})); await tick();
    assert(requests.at(-1).search === 'needle' && requests.at(-1).searchFields[0] === 'label', 'Search contract incorrect');
    dialog.finish(null); await selection;
  });
  await check('Configurable labels and Traditional Chinese defaults', async () => {
    const dialog = createLookupDialog({...config(success), labels: {confirm: '帶回資料', count: '找到 {total} 筆'}});
    const selection = dialog.open(); await tick();
    assert(dialog.shadowRoot.querySelector('.confirm').textContent === '帶回資料', 'Override failed');
    assert(dialog.shadowRoot.querySelector('.state').textContent === '找到 1 筆', 'Template failed');
    assert(dialog.shadowRoot.querySelector('.cancel').textContent === '取消', 'Default failed');
    dialog.finish(null); await selection;
  });
  const passed = results.filter(result => result.passed).length;
  output.textContent = `${passed}/${results.length} passed\n` + JSON.stringify(results, null, 2);
  output.dataset.passed = String(passed); output.dataset.total = String(results.length);
  document.querySelector('#run').disabled = false;
};
