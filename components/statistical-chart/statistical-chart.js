// Portable SVG renderer. Filtering, business calculations and aggregation belong to the caller.
const NS='http://www.w3.org/2000/svg';
const TYPES=['bar','horizontal','line','pie','doughnut','stacked'];
const PALETTE=['#2677bd','#d07524','#238575','#9b59a6','#c84959','#667731','#5364b1','#8b653f'];
const key=value=>`${typeof value}:${String(value)}`;
const colorFor=value=>{let hash=2166136261;for(const char of key(value))hash=Math.imul(hash^char.codePointAt(0),16777619);return PALETTE[(hash>>>0)%PALETTE.length];};
const validId=id=>['string','number'].includes(typeof id)&&id!==''&&(typeof id!=='number'||Number.isFinite(id));
const numeric=value=>typeof value==='number'?value:typeof value==='string'&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())?Number(value):NaN;
const svg=(tag,attributes={},text)=>{const node=document.createElementNS(NS,tag);for(const [name,value]of Object.entries(attributes))node.setAttribute(name,value);if(text!==undefined)node.textContent=text;return node;};
export function formatValue(value,{locale='zh-TW',precision=2,...options}={}){
  if(!Number.isInteger(precision)||precision<0||precision>20)throw new TypeError('小數精度必須為 0 至 20 的整數。');
  return new Intl.NumberFormat(locale,{minimumFractionDigits:precision,maximumFractionDigits:precision,...options}).format(value);
}
function arcPath(cx,cy,r,inner,start,end){
  const point=(radius,angle)=>[cx+radius*Math.cos(angle),cy+radius*Math.sin(angle)];
  const a=point(r,start),b=point(r,end),large=end-start>Math.PI?1:0;
  if(end-start>=Math.PI*2-1e-10){
    const outer=`M ${cx-r} ${cy} A ${r} ${r} 0 1 1 ${cx+r} ${cy} A ${r} ${r} 0 1 1 ${cx-r} ${cy} Z`;
    return inner?outer+` M ${cx-inner} ${cy} A ${inner} ${inner} 0 1 0 ${cx+inner} ${cy} A ${inner} ${inner} 0 1 0 ${cx-inner} ${cy} Z`:outer;
  }
  if(!inner)return `M ${cx} ${cy} L ${a} A ${r} ${r} 0 ${large} 1 ${b} Z`;
  const c=point(inner,end),d=point(inner,start);
  return `M ${a} A ${r} ${r} 0 ${large} 1 ${b} L ${c} A ${inner} ${inner} 0 ${large} 0 ${d} Z`;
}

export class StatisticalChart extends HTMLElement{
  constructor(){
    super();this.attachShadow({mode:'open'});
    this.shadowRoot.innerHTML=`<link rel="stylesheet" href="${new URL('./statistical-chart.css',import.meta.url)}"><section><h2></h2><div class="toolbar"><label class="type-control"><span></span><select class="type"></select></label><label class="pie-control" hidden><span></span><select class="pie-series"></select></label></div><div class="legend" aria-label="資料數列"></div><p class="state" role="status" aria-live="polite"></p><div class="viewport" tabindex="0" role="region" aria-label="統計圖表，可捲動"></div><div class="category-legend"></div><div class="tooltip" role="tooltip" hidden></div></section>`;
    this.$=selector=>this.shadowRoot.querySelector(selector);this.data=[];this.hiddenSeries=new Set();this.destroyed=false;
    this.resizeObserver=new ResizeObserver(entries=>{const width=entries[0]?.contentRect.width;if(width&&width!==this.lastWidth){this.lastWidth=width;cancelAnimationFrame(this.frame);this.frame=requestAnimationFrame(()=>{if(!this.destroyed&&this.config)this.render();});}});
    this.$('.viewport').onscroll=()=>this.hideTooltip();
  }
  connectedCallback(){if(!this.destroyed)this.resizeObserver.observe(this.$('.viewport'));}
  disconnectedCallback(){this.resizeObserver.disconnect();cancelAnimationFrame(this.frame);this.hideTooltip();}
  ensure(){if(this.destroyed)throw new Error('此圖表已移除。');}
  configure(options){
    this.ensure();
    const config={type:'bar',title:'統計圖表',categoryIdField:options?.categoryField,numberFormat:{precision:2},axisLabels:{},legend:true,height:360,width:'100%',...options};
    if(!TYPES.includes(config.type)||typeof config.categoryField!=='string'||!config.categoryField||typeof config.categoryIdField!=='string'||!config.categoryIdField||!Array.isArray(config.series)||!config.series.length||!Number.isFinite(config.height)||config.height<180||(typeof config.width==='number'?!(config.width>0&&Number.isFinite(config.width)):typeof config.width!=='string'||!CSS.supports('width',config.width)))throw new TypeError('請檢查圖表類型、欄位映射、數列與尺寸設定。');
    const ids=new Set();config.series=config.series.map(series=>{
      const item={id:series.field,...series};if(!validId(item.id)||ids.has(item.id)||!item.field||typeof item.field!=='string'||typeof item.label!=='string'||!item.label)throw new TypeError('數列必須具有唯一識別碼、數值欄位與名稱。');ids.add(item.id);
      if(item.color&&!CSS.supports('color',item.color))throw new TypeError('數列色彩無效。');
      formatValue(0,{...config.numberFormat,...item.format});return item;
    });
    for(const color of Object.values(config.categoryColors||{}))if(!CSS.supports('color',color))throw new TypeError('分類色彩無效。');
    for(const callback of ['onElementClick','onHover','onError'])if(config[callback]!==undefined&&typeof config[callback]!=='function')throw new TypeError('事件回呼必須為函式。');
    formatValue(0,config.numberFormat);this.config=config;this.type=config.type;this.data=[];this.error=null;this.hiddenSeries.clear();this.activePie=config.series[0].id;
    this.labels={type:'圖表類型',bar:'直條圖',horizontal:'橫條圖',line:'折線圖',pie:'圓餅圖',doughnut:'甜甜圈圖',stacked:'堆疊直條圖',pieSeries:'圓餅數列',empty:'目前沒有資料。',invalid:'資料無效，請檢查分類識別碼及數值欄位。',hidden:'請至少顯示一個資料數列。',negative:'圓餅圖與甜甜圈圖只支援非負數值；請切換圖表類型。',zero:'沒有可繪製的正數值。',share:'占比',...config.labels};
    this.style.width=typeof config.width==='number'?`${config.width}px`:config.width;this.$('.viewport').style.height=`${config.height}px`;this.$('h2').textContent=config.title;
    this.$('.type-control span').textContent=this.labels.type;this.$('.type').setAttribute('aria-label',this.labels.type);this.$('.type').replaceChildren(...TYPES.map(type=>{const option=document.createElement('option');option.value=type;option.textContent=this.labels[type];return option;}));this.$('.type').value=this.type;this.$('.type').onchange=()=>this.setType(this.$('.type').value);
    this.$('.pie-control span').textContent=this.labels.pieSeries;this.$('.pie-series').setAttribute('aria-label',this.labels.pieSeries);this.$('.pie-series').onchange=()=>{this.activePie=this.visibleSeries()[Number(this.$('.pie-series').value)].id;this.render();};
    this.render();return this;
  }
  setData(records){
    this.ensure();if(!this.config)throw new Error('請先設定圖表。');this.error=null;
    try{
      if(!Array.isArray(records))throw new Error(this.labels.invalid);const ids=new Set();
      const data=records.map(record=>{
        const id=record?.[this.config.categoryIdField],label=record?.[this.config.categoryField];
        if(!validId(id)||ids.has(id)||!['string','number'].includes(typeof label))throw new Error(this.labels.invalid);ids.add(id);
        const values=new Map();for(const series of this.config.series){const raw=record[series.field],value=numeric(raw);if(!Number.isFinite(value))throw new Error(this.labels.invalid);values.set(series.id,{raw,value});}
        return {id,label:String(label),record:structuredClone(record),values};
      });this.data=data;
    }catch(error){this.data=[];this.error=this.labels.invalid;this.config.onError?.({message:this.error});}
    this.render();return !this.error;
  }
  setType(type){this.ensure();if(!TYPES.includes(type))throw new TypeError('不支援的圖表類型。');this.type=type;this.$('.type').value=type;this.render();}
  getType(){this.ensure();return this.type;}
  visibleSeries(){return this.config.series.filter(series=>!this.hiddenSeries.has(series.id));}
  toggleSeries(id){this.ensure();if(!this.config.series.some(series=>series.id===id))throw new TypeError('找不到資料數列。');if(this.hiddenSeries.has(id))this.hiddenSeries.delete(id);else this.hiddenSeries.add(id);this.render();}
  refresh(){this.ensure();this.render();}
  seriesColor(series){return series.color||colorFor(series.id);}
  categoryColor(row){return this.config.categoryColors?.[row.id]||colorFor(row.id);}
  formatted(row,series){return formatValue(row.values.get(series.id).raw,{...this.config.numberFormat,...series.format});}
  payload(row,series){const data=row.values.get(series.id);return {categoryId:row.id,category:row.label,seriesId:series.id,seriesLabel:series.label,value:data.value,rawValue:data.raw,formattedValue:this.formatted(row,series),recordIds:structuredClone(row.record[series.recordIdsField||this.config.recordIdsField]||[]),record:structuredClone(row.record)};}
  selectElement(row,series){this.hideTooltip();const payload=this.payload(row,series);this.config.onElementClick?.(payload);this.dispatchEvent(new CustomEvent('element-select',{detail:payload}));}
  hideTooltip(){const tooltip=this.$('.tooltip');if(tooltip)tooltip.hidden=true;}
  showTooltip(row,series,event,share){
    const tooltip=this.$('.tooltip'),payload=this.payload(row,series);tooltip.textContent=`${row.label}\n${series.label}：${payload.formattedValue}${share===undefined?'':`\n${this.labels.share}：${formatValue(share,{style:'percent',precision:2})}`}`;tooltip.hidden=false;
    const bounds=event.currentTarget.getBoundingClientRect(),x=event.clientX||bounds.left+bounds.width/2,y=event.clientY||bounds.top+bounds.height/2;
    tooltip.style.left=`${Math.max(8,Math.min(innerWidth-320,x+12))}px`;tooltip.style.top=`${Math.max(8,Math.min(innerHeight-tooltip.offsetHeight-8,y+12))}px`;
    this.config.onHover?.(payload);this.dispatchEvent(new CustomEvent('element-hover',{detail:payload}));
  }
  interactive(node,row,series,share){
    node.classList.add('mark');node.setAttribute('tabindex','0');node.setAttribute('role','button');node.setAttribute('aria-label',`${row.label}，${series.label}：${this.formatted(row,series)}`);node.dataset.categoryId=String(row.id);node.dataset.seriesId=String(series.id);node.dataset.value=String(row.values.get(series.id).raw);
    const click=()=>this.selectElement(row,series);
    node.addEventListener('click',click);node.addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)){event.preventDefault();click();}});
    node.addEventListener('mouseenter',event=>this.showTooltip(row,series,event,share));node.addEventListener('focus',event=>this.showTooltip(row,series,event,share));node.addEventListener('mouseleave',()=>this.hideTooltip());node.addEventListener('blur',()=>this.hideTooltip());
    const title=svg('title',{},node.getAttribute('aria-label'));node.append(title);return node;
  }
  state(message,kind='empty'){this.$('.state').textContent=message;this.$('.state').dataset.kind=kind;this.$('.viewport').replaceChildren();}
  render(){
    if(!this.config||this.destroyed)return;this.hideTooltip();const visible=this.visibleSeries(),pie=['pie','doughnut'].includes(this.type);this.$('.category-legend').replaceChildren();
    this.$('.legend').hidden=!this.config.legend;this.$('.legend').replaceChildren(...this.config.series.map(series=>{const button=document.createElement('button'),swatch=document.createElement('i');swatch.style.background=this.seriesColor(series);button.append(swatch,document.createTextNode(series.label));button.setAttribute('aria-pressed',String(!this.hiddenSeries.has(series.id)));button.onclick=()=>this.toggleSeries(series.id);return button;}));
    this.$('.pie-control').hidden=!pie||visible.length<2;this.$('.pie-series').replaceChildren(...visible.map((series,index)=>{const option=document.createElement('option');option.value=index;option.textContent=series.label;return option;}));
    if(!visible.some(series=>series.id===this.activePie))this.activePie=visible[0]?.id;this.$('.pie-series').value=visible.findIndex(series=>series.id===this.activePie);
    if(this.error){this.state(this.error,'invalid');return;}if(!this.data.length){this.state(this.labels.empty);return;}if(!visible.length){this.state(this.labels.hidden);return;}
    this.$('.state').textContent='';this.$('.state').dataset.kind='ready';
    try{if(pie)this.drawPie(visible.find(series=>series.id===this.activePie));else this.drawCartesian(visible);}catch{this.state(this.labels.invalid,'invalid');}
  }
  drawPie(series){
    const values=this.data.map(row=>row.values.get(series.id).value);if(values.some(value=>value<0)){this.state(this.labels.negative,'invalid');return;}
    const max=Math.max(...values),sum=max?values.reduce((total,value)=>total+value/max,0):0;if(!sum){this.state(this.labels.zero);return;}
    const width=Math.max(220,Math.min(this.$('.viewport').clientWidth||640,640)),height=this.config.height,cx=width/2,cy=height/2,r=Math.max(20,Math.min(width,height)/2-18),inner=this.type==='doughnut'?r*.58:0;
    const root=svg('svg',{width,height,viewBox:`0 0 ${width} ${height}`,role:'group','aria-label':this.config.title});let angle=-Math.PI/2;
    this.data.forEach((row,index)=>{const share=(values[index]/max)/sum,next=angle+share*Math.PI*2;if(share>0)root.append(this.interactive(svg('path',{d:arcPath(cx,cy,r,inner,angle,next),fill:this.categoryColor(row),'fill-rule':'evenodd',stroke:'white','stroke-width':1}),row,series,share));angle=next;
      if(this.config.legend){const item=document.createElement('button'),swatch=document.createElement('i');swatch.style.background=this.categoryColor(row);item.append(swatch,document.createTextNode(`${row.label}：${this.formatted(row,series)}`));item.title=row.label;item.onclick=()=>this.selectElement(row,series);item.onmouseenter=event=>this.showTooltip(row,series,event,share);item.onmouseleave=()=>this.hideTooltip();item.onfocus=event=>this.showTooltip(row,series,event,share);item.onblur=()=>this.hideTooltip();this.$('.category-legend').append(item);}
    });this.$('.viewport').replaceChildren(root);
  }
  drawCartesian(series){
    const horizontal=this.type==='horizontal',stacked=this.type==='stacked';let minimum=0,maximum=0;
    for(const row of this.data){if(stacked){let positive=0,negative=0;for(const item of series){const value=row.values.get(item.id).value;if(value>=0)positive+=value;else negative+=value;}minimum=Math.min(minimum,negative);maximum=Math.max(maximum,positive);}else for(const item of series){const value=row.values.get(item.id).value;minimum=Math.min(minimum,value);maximum=Math.max(maximum,value);}}
    if(!Number.isFinite(minimum)||!Number.isFinite(maximum))throw new Error();if(minimum===maximum){minimum=0;maximum=1;}
    const magnitude=Math.max(Math.abs(minimum),Math.abs(maximum)),lo=minimum/magnitude,hi=maximum/magnitude;
    const tickText=Array.from({length:6},(_,index)=>formatValue((lo+(hi-lo)*index/5)*magnitude,this.config.numberFormat));
    const left=horizontal?190:Math.min(260,Math.max(75,Math.max(...tickText.map(text=>text.length))*7+24)),right=26,top=24,bottom=horizontal?70:94;
    const slot=Math.max(100,series.length*24+20),width=Math.max(this.$('.viewport').clientWidth||640,horizontal?left+350:Math.min(10000000,this.data.length*slot+left+right));
    const rowHeight=Math.max(48,series.length*20+10),height=horizontal?Math.max(this.config.height,this.data.length*rowHeight+top+bottom):this.config.height;
    const plotWidth=width-left-right,plotHeight=height-top-bottom,project=value=>(value/magnitude-lo)/(hi-lo);
    const valuePosition=value=>horizontal?left+project(value)*plotWidth:top+(1-project(value))*plotHeight;
    const zero=valuePosition(0),root=svg('svg',{width,height,viewBox:`0 0 ${width} ${height}`,role:'group','aria-label':this.config.title});
    const tickCount=horizontal?Math.max(2,Math.min(5,Math.floor(plotWidth/(Math.max(...tickText.map(text=>text.length))*7+22)))):5;
    for(let index=0;index<=tickCount;index++){const value=(lo+(hi-lo)*index/tickCount)*magnitude,position=valuePosition(value);root.append(svg('line',horizontal?{x1:position,x2:position,y1:top,y2:height-bottom,class:'grid-line'}:{x1:left,x2:width-right,y1:position,y2:position,class:'grid-line'}));root.append(svg('text',horizontal?{x:position,y:height-bottom+20,'text-anchor':'middle',class:'tick'}:{x:left-10,y:position+4,'text-anchor':'end',class:'tick'},formatValue(value,this.config.numberFormat)));}
    root.append(svg('line',horizontal?{x1:zero,x2:zero,y1:top,y2:height-bottom,class:'zero-line'}:{x1:left,x2:width-right,y1:zero,y2:zero,class:'zero-line'}));
    const categoryStep=(horizontal?plotHeight:plotWidth)/this.data.length;
    const centers=this.data.map((row,index)=>horizontal?top+(index+.5)*categoryStep:left+(index+.5)*categoryStep);
    this.data.forEach((row,index)=>{const center=centers[index],text=svg('text',horizontal?{x:left-12,y:center+4,'text-anchor':'end',class:'category-label'}:{x:center,y:height-bottom+20,'text-anchor':'middle',class:'category-label'});const chars=Array.from(row.label);if(horizontal)text.textContent=chars.length>22?chars.slice(0,21).join('')+'…':row.label;else{const limit=14;for(let line=0;line<Math.min(2,Math.ceil(chars.length/limit));line++)text.append(svg('tspan',{x:center,dy:line?16:0},chars.slice(line*limit,(line+1)*limit).join('')+(line===1&&chars.length>limit*2?'…':'')));}text.append(svg('title',{},row.label));root.append(text);});
    if(this.type==='line')for(const item of series){const points=this.data.map((row,index)=>`${centers[index]},${valuePosition(row.values.get(item.id).value)}`).join(' ');root.append(svg('polyline',{points,fill:'none',stroke:this.seriesColor(item),'stroke-width':2.5}));for(let index=0;index<this.data.length;index++)root.append(this.interactive(svg('circle',{cx:centers[index],cy:valuePosition(this.data[index].values.get(item.id).value),r:5,fill:this.seriesColor(item),stroke:'white','stroke-width':1}),this.data[index],item));}
    else this.data.forEach((row,index)=>{let positive=0,negative=0;const band=categoryStep*.76,thickness=stacked?Math.min(64,band):Math.min(42,band/series.length);
      series.forEach((item,seriesIndex)=>{const value=row.values.get(item.id).value;let from=0,to=value;if(stacked){from=value>=0?positive:negative;to=from+value;if(value>=0)positive=to;else negative=to;}
        const a=valuePosition(from),b=valuePosition(to),center=centers[index],offset=stacked?-thickness/2:-series.length*thickness/2+seriesIndex*thickness;
        const attributes=horizontal?{x:Math.min(a,b),y:center+offset,width:Math.abs(b-a),height:thickness-2,fill:this.seriesColor(item)}:{x:center+offset,y:Math.min(a,b),width:thickness-2,height:Math.abs(b-a),fill:this.seriesColor(item)};
        const mark=value===0?svg('circle',{cx:horizontal?zero:center+offset+thickness/2,cy:horizontal?center+offset+thickness/2:zero,r:3,fill:this.seriesColor(item)}):svg('rect',attributes);root.append(this.interactive(mark,row,item));
      });
    });
    const labels=this.config.axisLabels;root.append(svg('text',{x:left+plotWidth/2,y:height-8,'text-anchor':'middle',class:'axis-title'},horizontal?labels.value||'':labels.category||''));root.append(svg('text',{transform:`translate(16 ${top+plotHeight/2}) rotate(-90)`,'text-anchor':'middle',class:'axis-title'},horizontal?labels.category||'':labels.value||''));this.$('.viewport').replaceChildren(root);
  }
  destroy(){if(this.destroyed)return;this.destroyed=true;this.resizeObserver.disconnect();cancelAnimationFrame(this.frame);this.hideTooltip();this.data=[];this.config=null;this.hiddenSeries.clear();this.shadowRoot.replaceChildren();this.remove();}
}
if(!customElements.get('erp-statistical-chart'))customElements.define('erp-statistical-chart',StatisticalChart);
export const createStatisticalChart=config=>document.createElement('erp-statistical-chart').configure(config);
