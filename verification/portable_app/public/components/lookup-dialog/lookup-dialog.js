// Self-contained ES module. Copy this entire directory into any HTTP-served app.
// The provider owns filtering/sorting/paging; this component never writes data.
export const zhTWLabels = Object.freeze({
  title: '選取記錄', help: '搜尋後使用 ↑／↓ 選取；Enter 確認，Escape 取消。',
  search: '搜尋', searchRecords: '搜尋記錄', records: '查詢結果', retry: '重試',
  previous: '上一頁', next: '下一頁', cancel: '取消', confirm: '確認選取',
  loading: '正在載入記錄…', page: '第 {page} 頁', pages: '第 {page}／{pages} 頁',
  count: '共 {total} 筆記錄・請選取一筆記錄。', empty: '查無符合的記錄。',
  loadError: '無法載入記錄：{error}', unknownError: '請確認連線與資料來源後重試。',
  invalidResult: '資料來源回傳的格式無效。', invalidIds: '記錄必須具有唯一且穩定的識別碼。'
});
export class LookupDialog extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: 'open'});
    this.shadowRoot.innerHTML = `<link rel="stylesheet" href="${new URL('./lookup-dialog.css', import.meta.url)}">
      <dialog aria-labelledby="title" aria-describedby="help"><div class="body">
      <h2 id="title"></h2><p id="help" class="hint">Search, then use ↑ / ↓ to select. Enter confirms; Escape cancels.</p>
      <form><label><span class="search-label"></span><input type="search" autocomplete="off"></label><button type="submit"></button></form>
      <div class="scroll"><table role="grid" tabindex="0" aria-label="Lookup records"><thead><tr></tr></thead><tbody></tbody></table></div>
      <div class="state" role="status" aria-live="polite"></div><button class="retry" hidden>Retry</button>
      <footer><div class="pager"><button class="previous" aria-label="Previous page">←</button><span class="page"></span><button class="next" aria-label="Next page">→</button></div>
      <div class="actions"><button class="cancel">Cancel</button><button class="confirm primary" disabled>Confirm selection</button></div></footer>
      </div></dialog>`;
    this.$ = selector => this.shadowRoot.querySelector(selector);
    this.sequence = 0;
    this.rows = [];
    this.activeIndex = -1;
    this.$('form').addEventListener('submit', event => { event.preventDefault(); this.search = this.$('input').value.trim(); this.page = 1; this.load(); });
    this.$('.cancel').onclick = () => this.finish(null);
    this.$('.confirm').onclick = () => this.confirm();
    this.$('.retry').onclick = () => this.load();
    this.$('.previous').onclick = () => { this.page--; this.load(); };
    this.$('.next').onclick = () => { this.page++; this.load(); };
    this.$('dialog').addEventListener('cancel', event => { event.preventDefault(); this.finish(null); });
    this.$('dialog').addEventListener('close', () => { if (this.resolve && !this.$('dialog').open) this.finish(null); });
    this.$('dialog').addEventListener('keydown', event => {
      // Search inputs may consume Escape to clear text before native dialog cancel.
      if (event.key === 'Escape') {
        event.preventDefault();
        this.finish(null);
      } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        if (this.rows.length && !this.loading) {
          const step = event.key === 'ArrowDown' ? 1 : -1;
          this.select(this.activeIndex < 0 ? (step > 0 ? 0 : this.rows.length - 1) : Math.max(0, Math.min(this.rows.length - 1, this.activeIndex + step)));
          this.$('table').focus();
        }
      } else if (event.target === this.$('table') && ['Home', 'End', 'Enter'].includes(event.key)) {
        event.preventDefault();
        if (event.key === 'Enter') this.confirm();
        else if (this.rows.length && !this.loading) this.select(event.key === 'Home' ? 0 : this.rows.length - 1);
      }
    });
  }

  configure(config) {
    if (this.resolve) throw new Error('Close the dialog before configuring it.');
    if (!config || typeof config.dataProvider !== 'function' || !config.columns?.length ||
        config.columns.some(c => !c.key || !c.label) || !config.searchFields?.length ||
        config.searchFields.some(key => typeof key !== 'string') ||
        (config.pageSize !== undefined && (!Number.isInteger(config.pageSize) || config.pageSize < 1 || config.pageSize > 100))) {
      throw new TypeError('Provide columns, searchFields, dataProvider and a pageSize between 1 and 100.');
    }
    this.config = {...config, idField: config.idField ?? 'id', pageSize: config.pageSize ?? 10,
      columns: config.columns.map(c => ({...c})), searchFields: [...config.searchFields]};
    this.labels = {...zhTWLabels, ...config.labels};
    this.$('#title').textContent = config.title || this.labels.title;
    this.$('#help').textContent = this.labels.help;
    this.$('.search-label').textContent = this.labels.search;
    this.$('form button').textContent = this.labels.search;
    this.$('input').setAttribute('aria-label', this.labels.searchRecords);
    this.$('table').setAttribute('aria-label', this.labels.records);
    for (const key of ['retry', 'previous', 'next', 'cancel', 'confirm']) {
      this.$('.' + key).textContent = this.labels[key];
      this.$('.' + key).setAttribute('aria-label', this.labels[key]);
    }
    this.$('thead tr').replaceChildren(...this.config.columns.map(column => {
      const th = document.createElement('th');
      th.scope = 'col';
      const button = document.createElement('button');
      button.textContent = column.label;
      button.disabled = column.sortable === false;
      button.onclick = () => {
        this.sort = {key: column.key, direction: this.sort.key === column.key && this.sort.direction === 'asc' ? 'desc' : 'asc'};
        this.page = 1;
        this.load();
      };
      th.append(button);
      return th;
    }));
    return this;
  }

  open() {
    if (!this.config) throw new Error('Configure the dialog before opening.');
    if (this.resolve) this.finish(null);
    if (!this.isConnected) document.body.append(this);
    this.returnFocus = document.activeElement;
    this.search = '';
    this.$('input').value = '';
    this.page = 1;
    this.sort = {key: this.config.columns.find(c => c.sortable !== false)?.key ?? this.config.idField, direction: 'asc'};
    const result = new Promise(resolve => { this.resolve = resolve; });
    this.$('dialog').showModal();
    this.$('input').focus();
    this.load();
    return result;
  }

  async load() {
    const request = ++this.sequence;
    this.abort?.abort();
    this.abort = new AbortController();
    this.loading = true;
    this.rows = [];
    this.select(-1);
    this.$('tbody').replaceChildren();
    this.$('.retry').hidden = true;
    this.$('.state').className = 'state';
    this.$('.state').textContent = this.labels.loading;
    this.$('table').setAttribute('aria-busy', 'true');
    this.$('.previous').disabled = this.$('.next').disabled = true;
    this.$('.page').textContent = this.text('page', {page: this.page});
    [...this.$('thead tr').children].forEach((th, i) => th.setAttribute('aria-sort', this.config.columns[i].key === this.sort.key ? (this.sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'));
    try {
      const result = await this.config.dataProvider({search: this.search, searchFields: [...this.config.searchFields], sort: {...this.sort}, page: this.page, pageSize: this.config.pageSize, signal: this.abort.signal});
      // Even providers that ignore AbortSignal cannot overwrite a newer request or a closed dialog.
      if (request !== this.sequence || !this.resolve) return;
      const ids = new Set();
      if (!Array.isArray(result?.rows) || !Number.isInteger(result.total) || result.total < 0 || result.rows.length > this.config.pageSize || result.total < result.rows.length) throw new Error(this.labels.invalidResult);
      for (const row of result.rows) {
        const id = row[this.config.idField];
        if (!['string', 'number'].includes(typeof id) || id === '' || (typeof id === 'number' && !Number.isFinite(id)) || ids.has(id)) throw new Error(this.labels.invalidIds);
        ids.add(id);
      }
      this.total = result.total;
      const pages = Math.max(1, Math.ceil(this.total / this.config.pageSize));
      if (this.page > pages) { this.page = pages; this.load(); return; }
      this.rows = result.rows;
      this.$('tbody').replaceChildren(...this.rows.map((row, index) => {
        const tr = document.createElement('tr');
        tr.dataset.index = index;
        tr.id = `record-${index}`;
        tr.setAttribute('aria-selected', 'false');
        for (const column of this.config.columns) {
          const td = document.createElement('td');
          td.textContent = column.format ? column.format(row[column.key], row) : (row[column.key] ?? '');
          tr.append(td);
        }
        tr.onclick = () => { this.select(index); this.$('table').focus(); };
        tr.ondblclick = () => { this.select(index); this.confirm(); };
        return tr;
      }));
      this.$('.state').textContent = this.total ? this.text('count', {total: this.total}) : this.labels.empty;
      this.$('.page').textContent = this.text('pages', {page: this.page, pages});
      this.$('.previous').disabled = this.page <= 1;
      this.$('.next').disabled = this.page >= pages;
    } catch (error) {
      if (request !== this.sequence || !this.resolve) return;
      this.rows = [];
      this.$('tbody').replaceChildren();
      this.$('.state').className = 'state error';
      this.$('.state').textContent = this.text('loadError', {error: /[\u3400-\u9fff]/.test(error.message || '') ? error.message : this.labels.unknownError});
      this.$('.retry').hidden = false;
    } finally {
      if (request === this.sequence) { this.loading = false; this.$('table').setAttribute('aria-busy', 'false'); }
    }
  }

  text(key, values) {
    return this.labels[key].replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
  }

  select(index) {
    this.activeIndex = index;
    this.selectedId = index < 0 ? null : this.rows[index][this.config.idField];
    [...this.$('tbody').children].forEach((tr, i) => tr.setAttribute('aria-selected', String(i === index)));
    this.$('.confirm').disabled = index < 0;
    if (index >= 0) {
      this.$('table').setAttribute('aria-activedescendant', `record-${index}`);
      this.$('tbody').children[index]?.scrollIntoView({block: 'nearest'});
    } else this.$('table').removeAttribute('aria-activedescendant');
  }

  confirm() {
    if (this.loading || this.activeIndex < 0) return;
    const record = this.rows.find(row => row[this.config.idField] === this.selectedId);
    if (record) this.finish(structuredClone(record));
  }

  finish(record) {
    ++this.sequence;
    this.abort?.abort();
    const resolve = this.resolve;
    this.resolve = null;
    this.$('dialog').close();
    resolve?.(record);
    this.returnFocus?.focus();
  }

  destroy() { this.finish(null); this.remove(); }
  disconnectedCallback() { if (this.resolve) this.finish(null); }
}

if (!customElements.get('erp-lookup-dialog')) customElements.define('erp-lookup-dialog', LookupDialog);
export function createLookupDialog(config) {
  return document.createElement('erp-lookup-dialog').configure(config);
}
