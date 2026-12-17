// Enhances an existing form; never clears, disables, or rewrites its controls.
const operators = new Set(['eq','ne','gt','ge','lt','le','contains','in','between','is_null','is_not_null']);
const types = new Set(['text','number','boolean','date','dropdown','radio','multiple']);
const invalid = Symbol('invalid');
const empty = value => value == null || value === '' || (Array.isArray(value) && !value.length);
function scalar(value, type) {
  if (empty(value)) return null;
  if (type === 'number') {
    if (typeof value === 'boolean' || !['number','string'].includes(typeof value) || (typeof value === 'string' && !value.trim())) return invalid;
    const number=Number(value); return Number.isFinite(number) ? number : invalid;
  }
  if (type === 'boolean') {
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    return invalid;
  }
  if (type === 'date') {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return invalid;
    const time=Date.parse(value+'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value ? value : invalid;
  }
  return typeof value === 'string' ? value : invalid;
}
function normalize(value, field) {
  if (field.type === 'multiple') {
    if (!Array.isArray(value)) return empty(value) ? [] : invalid;
    const result=value.map(item=>scalar(item,field.valueType || 'text'));
    return result.includes(invalid) ? invalid : result;
  }
  return scalar(value, ['dropdown','radio'].includes(field.type) ? field.valueType || 'text' : field.type);
}
const equal = (a,b) => Array.isArray(a) && Array.isArray(b) ? new Set(a).size===new Set(b).size && a.every(item=>b.includes(item)) : a===b;

// between is inclusive; in on a multiple field means any intersection.
// Null means null/undefined/empty string/empty array, never zero or false.
export function compareValues(actual, op, expected, field={type:'text'}) {
  if (!operators.has(op)) throw new TypeError('不支援的比較運算子。');
  if (op==='is_null') return empty(actual);
  if (op==='is_not_null') return !empty(actual);
  const a=normalize(actual,field);
  const scalarField={type:field.type==='multiple' ? field.valueType || 'text' : ['dropdown','radio'].includes(field.type) ? field.valueType || 'text' : field.type};
  const b=op==='contains' && field.type==='multiple' ? normalize(expected,scalarField) :
    ['in','between'].includes(op) ? (Array.isArray(expected) ? expected.map(value=>normalize(value,scalarField)) : invalid) : normalize(expected,field);
  if (a===invalid || b===invalid || (Array.isArray(b)&&b.includes(invalid))) return false;
  if (op==='eq') return equal(a,b);
  if (op==='ne') return !equal(a,b);
  if (op==='contains') return a!==null && b!==null && (Array.isArray(a) ? a.includes(b) : typeof a==='string' && typeof b==='string' && a.includes(b));
  if (op==='in') return Array.isArray(a) ? a.some(value=>b.includes(value)) : b.includes(a);
  if (a===null || b===null) return false;
  if (op==='between') return a>=b[0] && a<=b[1];
  return {gt:()=>a>b,ge:()=>a>=b,lt:()=>a<b,le:()=>a<=b}[op]();
}
export function evaluateCondition(condition, values, fields) {
  if (condition.all) return condition.all.every(child=>evaluateCondition(child,values,fields));
  if (condition.any) return condition.any.some(child=>evaluateCondition(child,values,fields));
  return compareValues(values[condition.field],condition.op,condition.value,fields[condition.field]);
}
function validate(fields,rules) {
  const graph=new Map(Object.keys(fields).map(key=>[key,new Set()])), targets=new Set();
  const visit=(node,ancestors=new Set(),depth=0)=>{
    if (!node || typeof node!=='object' || Array.isArray(node) || ancestors.has(node) || depth>50) throw new TypeError('條件結構無效或包含循環。');
    const path=new Set(ancestors);path.add(node);
    if ('all' in node || 'any' in node) {
      const key='all' in node ? 'all' : 'any';
      if (Object.keys(node).length!==1 || !Array.isArray(node[key]) || !node[key].length) throw new TypeError('AND／OR 必須包含非空條件陣列。');
      return node[key].flatMap(child=>visit(child,path,depth+1));
    }
    if (Object.keys(node).some(key=>!['field','op','value'].includes(key)) || !Object.hasOwn(fields,node.field) || !operators.has(node.op)) throw new TypeError('條件欄位或運算子無效。');
    const field=fields[node.field], type=['dropdown','radio'].includes(field.type) ? field.valueType || 'text' : field.type;
    if (['gt','ge','lt','le','between'].includes(node.op) && !['number','date'].includes(type)) throw new TypeError('大小及區間比較僅支援數字或日期。');
    if (node.op==='contains' && field.type!=='multiple' && type!=='text') throw new TypeError('包含比較僅支援文字或多選欄位。');
    if (['is_null','is_not_null'].includes(node.op)) {
      if ('value' in node) throw new TypeError('空值比較不接受 value。');
    } else {
      if (!Object.hasOwn(node,'value')) throw new TypeError('比較條件缺少 value。');
      const scalarField={type:field.type==='multiple' ? field.valueType || 'text' : type};
      const isArray=['in','between'].includes(node.op);
      if (isArray && (!Array.isArray(node.value) || !node.value.length || (node.op==='between'&&node.value.length!==2))) throw new TypeError('集合或區間條件值無效。');
      const value=isArray ? node.value.map(v=>normalize(v,scalarField)) : normalize(node.value,node.op==='contains'&&field.type==='multiple'?scalarField:field);
      if (value===invalid || (Array.isArray(value)&&value.includes(invalid))) throw new TypeError('條件值不符合欄位型別。');
      if (node.op==='between' && (value.some(v=>v===null)||value[0]>value[1])) throw new TypeError('區間上下限無效。');
    }
    return [node.field];
  };
  if (!Array.isArray(rules)) throw new TypeError('rules 必須是陣列。');
  for(const rule of rules) {
    if(!rule || !Object.hasOwn(fields,rule.target) || !rule.when || targets.has(rule.target)) throw new TypeError('目標欄位不存在或重複設定。');
    targets.add(rule.target); for(const source of visit(rule.when)) graph.get(source).add(rule.target);
  }
  const active=new Set(),done=new Set();
  const walk=key=>{if(active.has(key))throw new TypeError('偵測到循環欄位相依。');if(done.has(key))return;active.add(key);for(const child of graph.get(key))walk(child);active.delete(key);done.add(key);};
  for(const key of graph.keys())walk(key);
}
const controlsOf = element => element instanceof Element ? [element] : Array.from(element || []);

export class ConditionalField {
  constructor({form,fields,rules,onChange}) {
    if (!(form instanceof HTMLFormElement) || !fields || !Object.keys(fields).length) throw new TypeError('請提供表單與欄位設定。');
    this.form=form;this.fields=Object.fromEntries(Object.entries(fields).map(([id,field])=>[id,{type:'text',...field}]));
    for(const [id,field] of Object.entries(this.fields)) {
      if ((field.getValue!==undefined && typeof field.getValue!=='function') || (onChange!==undefined && typeof onChange!=='function'))throw new TypeError('自訂讀值及變更通知必須是函式。');
      if(!types.has(field.type) || (field.valueType && !['text','number','boolean','date'].includes(field.valueType)))throw new TypeError('欄位型別無效。');
      field.controls=controlsOf(field.element || form.elements.namedItem(id));
      if((!field.controls.length && typeof field.getValue!=='function') || field.controls.some(control=>!form.contains(control)))throw new TypeError('找不到表單內的欄位控制項。');
    }
    validate(this.fields,rules);
    // Validate everything before changing the DOM or registering listeners.
    for(const rule of rules) if(!(this.fields[rule.target].container instanceof Element) || !form.contains(this.fields[rule.target].container))throw new TypeError('請提供表單內的目標欄位容器。');
    this.rules=structuredClone(rules);this.onChange=onChange;this.original=new Map();this.destroyed=false;
    for(const rule of rules) {
      const container=this.fields[rule.target].container;
      if(this.original.has(container))throw new TypeError('不同目標不可共用同一容器。');
      this.original.set(container,{hidden:container.hidden,marker:container.getAttribute('data-conditional-field-hidden')});
    }
    this.styles=document.createElement('link');this.styles.rel='stylesheet';this.styles.href=new URL('./conditional-field.css',import.meta.url);form.append(this.styles);
    this.handle=event=>{if(Object.values(this.fields).some(field=>field.controls.some(control=>control===event.target||control.contains(event.target))))this.evaluate();};
    // A user-triggered reset may run microtasks before the native default action.
    // Use the next task so both form.reset() and native reset buttons see reset values.
    this.resetHandle=()=>{clearTimeout(this.resetTimer);this.resetTimer=setTimeout(()=>{if(!this.destroyed)this.evaluate();},0);};
    form.addEventListener('input',this.handle);form.addEventListener('change',this.handle);form.addEventListener('reset',this.resetHandle);
    this.evaluate();
  }
  values() {
    return Object.fromEntries(Object.entries(this.fields).map(([id,field])=>{
      const controls=field.controls, control=controls[0];
      const value=field.getValue ? field.getValue() : field.type==='boolean' ? control.checked :
        field.type==='radio' ? controls.find(control=>control.checked)?.value ?? null :
        field.type==='multiple' ? (control instanceof HTMLSelectElement ? [...control.selectedOptions].map(option=>option.value) : controls.filter(control=>control.checked).map(control=>control.value)) : control.value;
      return [id,value];
    }));
  }
  evaluate() {
    if(this.destroyed)throw new Error('此條件控制器已移除。');
    const values=this.values(),visibility={};
    for(const rule of this.rules) {
      const show=evaluateCondition(rule.when,values,this.fields),container=this.fields[rule.target].container;
      container.hidden=!show;container.toggleAttribute('data-conditional-field-hidden',!show);visibility[rule.target]=show;
    }
    this.onChange?.({values,visibility});return visibility;
  }
  destroy() {
    clearTimeout(this.resetTimer);
    this.form.removeEventListener('input',this.handle);this.form.removeEventListener('change',this.handle);this.form.removeEventListener('reset',this.resetHandle);
    for(const [container,original] of this.original){container.hidden=original.hidden;if(original.marker===null)container.removeAttribute('data-conditional-field-hidden');else container.setAttribute('data-conditional-field-hidden',original.marker);}
    this.styles.remove();this.destroyed=true;
  }
}
export const createConditionalField=config=>new ConditionalField(config);
