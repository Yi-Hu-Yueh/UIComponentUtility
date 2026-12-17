// Copy this directory into any app. Adapters own persistence, relationships and rules.
export class MasterDetail extends HTMLElement {
  constructor() {
    super();
    this.loads = new WeakMap();
    this.attachShadow({mode: 'open'});
    this.shadowRoot.innerHTML = `<link rel="stylesheet" href="${new URL('./master-detail.css', import.meta.url)}"><section><h2></h2><p class="help"></p><button class="refresh">重新載入</button><div class="root"></div></section>`;
  }

  configure({title = '主從資料維護', levels, labels = {}}) {
    if (!Array.isArray(levels) || !levels.length || levels.length > 3 || levels.some(level =>
      !level.name || !level.fields?.length || !['list', 'save', 'remove'].every(key => typeof level[key] === 'function'))) {
      throw new TypeError('請提供一至三層的欄位與 list、save、remove 介面。');
    }
    this.levels = levels;
    this.labels = {add: '新增', save: '儲存此筆', remove: '刪除此筆', cancel: '取消新增',
      loading: '正在載入…', empty: '尚無記錄。', saved: '此筆記錄已儲存。',
      confirm: '確定刪除此筆記錄？', retry: '重試', error: '操作失敗，請稍後重試。', ...labels};
    this.shadowRoot.querySelector('h2').textContent = title;
    this.shadowRoot.querySelector('.help').textContent = '展開記錄以維護下一層資料；每筆記錄各自儲存。';
    this.shadowRoot.querySelector('.refresh').onclick = () => this.refresh();
    return this;
  }

  connectedCallback() { if (this.levels) this.refresh(); }
  refresh() {
    if (!this.levels) return;
    const root = this.shadowRoot.querySelector('.root');
    root.replaceChildren();
    this.list(root, 0, null);
  }

  button(text, action) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = text;
    button.onclick = action;
    return button;
  }

  async list(container, depth, parent) {
    const request = {};
    this.loads.set(container, request);
    const level = this.levels[depth];
    const state = document.createElement('p'); state.setAttribute('role', 'status'); state.textContent = this.labels.loading;
    container.replaceChildren(state);
    try {
      const rows = await level.list({parent});
      if (!container.isConnected || this.loads.get(container) !== request) return;
      const ids = new Set();
      for (const row of rows) {
        const id = row[level.idField || 'id'];
        if (id === undefined || id === null || ids.has(id)) throw new Error('記錄識別碼必須存在且唯一。');
        ids.add(id);
      }
      const heading = document.createElement('h3'); heading.textContent = level.name;
      const records = document.createElement('div'); records.className = 'records';
      const empty = document.createElement('p'); empty.textContent = this.labels.empty; empty.hidden = rows.length > 0;
      records.append(empty);
      const add = this.button(`${this.labels.add}：${level.name}`, () => {
        empty.hidden = true;
        const draft = this.record(depth, parent, null, () => { empty.hidden = records.querySelectorAll(':scope > article').length > 0; });
        records.append(draft); draft.querySelector('input,select,textarea')?.focus();
      });
      container.replaceChildren(heading, add, records);
      for (const row of rows) records.append(this.record(depth, parent, row, () => { empty.hidden = records.querySelectorAll(':scope > article').length > 0; }));
    } catch (error) {
      if (!container.isConnected || this.loads.get(container) !== request) return;
      state.textContent = error.message || this.labels.error;
      container.append(this.button(this.labels.retry, () => this.list(container, depth, parent)));
    }
  }

  record(depth, parent, initial, onRemove) {
    const level = this.levels[depth], card = document.createElement('article');
    card.dataset.level = depth;
    let row = initial, childrenLoaded = false;
    const heading = document.createElement('h4');
    const updateHeading = () => { heading.textContent = row ? `${level.name} · ${level.recordLabel ? level.recordLabel(row) : row[level.idField || 'id']}` : `${this.labels.add}：${level.name}`; };
    updateHeading();
    const form = document.createElement('form');
    const controls = new Map();
    const context = {parent, getValue: key => controls.get(key)?.value,
      setValue: (key, value) => { const input = controls.get(key); if (input) input.value = value ?? ''; }};
    for (const field of level.fields) {
      const label = document.createElement('label'); label.textContent = field.label;
      let input;
      if (field.render) input = field.render({...context, record: row});
      else {
        input = document.createElement('input'); input.type = field.type || 'text';
        for (const key of ['required', 'readOnly', 'min', 'max', 'step', 'maxLength']) if (field[key] !== undefined) input[key] = field[key];
      }
      input.name = field.key; input.value = row?.[field.key] ?? field.default ?? '';
      input.addEventListener('invalid', () => input.setCustomValidity('請檢查此欄位的必填、格式及數值範圍。'));
      input.addEventListener('input', () => input.setCustomValidity(''));
      controls.set(field.key, input); label.append(input); form.append(label);
    }
    const actions = document.createElement('div'); actions.className = 'actions';
    const save = document.createElement('button'); save.type = 'submit'; save.textContent = this.labels.save;
    const status = document.createElement('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const remove = this.button(row ? this.labels.remove : this.labels.cancel, async () => {
      if (row && !confirm(this.labels.confirm)) return;
      save.disabled = remove.disabled = true;
      try {
        if (row) await level.remove({record: row, parent});
        card.remove(); onRemove();
      } catch (error) { status.textContent = error.message || this.labels.error; }
      finally { save.disabled = remove.disabled = false; }
    });
    actions.append(save, remove); form.append(actions, status); card.append(heading, form);
    let branch;
    const enableChildren = () => {
      if (branch || depth + 1 >= this.levels.length) return;
      branch = document.createElement('details');
      const summary = document.createElement('summary'); summary.textContent = this.levels[depth + 1].name;
      const children = document.createElement('div'); children.className = 'children';
      branch.append(summary, children); card.append(branch);
      branch.addEventListener('toggle', () => {
        if (branch.open && !childrenLoaded) { childrenLoaded = true; this.list(children, depth + 1, row); }
      });
    };
    if (row) enableChildren();
    form.onsubmit = async event => {
      event.preventDefault(); save.disabled = remove.disabled = true;
      try {
        const values = Object.fromEntries([...controls].map(([key, input]) => [key, input.value]));
        const saved = await level.save({values, record: row, parent});
        if (!saved || saved[level.idField || 'id'] == null) throw new Error('儲存結果缺少記錄識別碼。');
        // Keep the parent object reference stable for already-expanded descendants.
        row = row ? Object.assign(row, saved) : saved;
        for (const [key, input] of controls) input.value = row[key] ?? '';
        updateHeading(); remove.textContent = this.labels.remove; enableChildren(); status.textContent = this.labels.saved;
        this.dispatchEvent(new CustomEvent('record-saved', {detail: {depth, record: structuredClone(row)}, bubbles: true}));
      } catch (error) { status.textContent = error.message || this.labels.error; }
      finally { save.disabled = remove.disabled = false; }
    };
    return card;
  }
}
if (!customElements.get('erp-master-detail')) customElements.define('erp-master-detail', MasterDetail);
export function createMasterDetail(config) { return document.createElement('erp-master-detail').configure(config); }
