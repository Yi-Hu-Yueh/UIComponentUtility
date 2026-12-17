export const eventFields={id:'logKey',entity:'tableKey',recordId:'rowKey',recordName:'caption',operation:'verb',timestamp:'at',actorId:'whoKey',actorName:'whoLabel',source:'from',changes:'delta',previousValues:'oldSnapshot',newValues:'newSnapshot'};
export const changeFields={field:'column',label:'title',type:'kind',before:'old',after:'next',beforeLabel:'oldCaption',afterLabel:'nextCaption'};
const present=value=>({present:true,value}),missing={present:false};
const change=(column,title,kind,old,next)=>({column,title,kind,old,next});
const base={tableKey:'equipment',rowKey:0,caption:'固定樣本設備0',whoKey:'fixture-actor',whoLabel:'固定樣本操作者',from:'獨立固定展示資料'};
export const fixture=[
 {...base,logKey:'fixture-1',verb:'CREATE',at:'2026-12-01T00:00:00Z',delta:[change('caption','名稱','text',missing,present('設備0'))]},
 {...base,logKey:'fixture-2',verb:'UPDATE',at:'2026-12-02T00:00:00Z',delta:[change('text','空字串與空值','text',present(null),present('')),change('zero','零值','number',missing,present(0)),change('enabled','布林值','boolean',present(true),present(false)),change('nullable','缺少與空值','text',missing,present(null)),change('total','精確金額','currency',present('10000000000000000.10'),present('10000000000000000.20'))]},
 {...base,logKey:'fixture-3',verb:'UPDATE',at:'2026-12-03T00:00:00Z',delta:[{...change('relation','關聯','relation',present(1),present(2)),oldCaption:'相同名稱',nextCaption:'相同名稱'},change('secret','敏感資訊','text',{present:true,value:'[已遮蔽]',redacted:true},{present:true,value:'[已遮蔽]',redacted:true})]},
 {...base,logKey:'fixture-4',verb:'UPDATE',at:'2026-12-04T00:00:00Z',delta:[change('date','日期','date',present('2026-12-03'),present('2026-12-04'))]},
 {...base,logKey:'fixture-5',verb:'UPDATE',at:'2026-12-05T00:00:00Z',delta:[change('caption','名稱','text',present('設備0'),present('更新設備0')),change('unchanged','未變欄位','text',present('相同'),present('相同'))]},
 {...base,logKey:'fixture-6',verb:'DELETE',at:'2026-12-06T00:00:00Z',delta:[change('caption','名稱','text',present('更新設備0'),missing)]},
 {...base,rowKey:'other',caption:'固定樣本另一設備',logKey:'fixture-other',verb:'CREATE',at:'2026-12-07T00:00:00Z',delta:[change('caption','名稱','text',missing,present('另一設備'))]}
];
export const fields={caption:{label:'設備名稱',type:'text'},text:{label:'空字串與空值',type:'text'},zero:{label:'零值',type:'number'},enabled:{label:'布林值',type:'boolean'},nullable:{label:'缺少與空值',type:'text'},total:{label:'精確金額',type:'currency',currency:'TWD'},relation:{label:'關聯',type:'relation'},secret:{label:'敏感資訊',type:'text'},date:{label:'日期',type:'date'}};
export async function provider({entity,recordId,filters,page,pageSize,signal}){
 await new Promise(resolve=>setTimeout(resolve,20));if(signal?.aborted)throw new DOMException('已中止','AbortError');
 const rows=fixture.filter(row=>row.tableKey===entity&&row.rowKey===recordId&&(!filters.operation||row.verb===filters.operation)&&(!filters.startDate||row.at.slice(0,10)>=filters.startDate)&&(!filters.endDate||row.at.slice(0,10)<=filters.endDate)&&(!filters.field||row.delta.some(change=>change.column===filters.field))&&(!filters.actor||row.whoKey===filters.actor)&&(!filters.search||JSON.stringify(row).includes(filters.search))).sort((a,b)=>b.at.localeCompare(a.at));
 return {rows:structuredClone(rows.slice((page-1)*pageSize,page*pageSize)),total:rows.length,actors:[{id:'fixture-actor',label:'固定樣本操作者'}]};
}
