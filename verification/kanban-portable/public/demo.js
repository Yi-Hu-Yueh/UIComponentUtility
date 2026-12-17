import {createKanban} from './components/kanban/kanban.js';
const storageKey='independent-kanban-records-v1',initial=[{uid:'sample-a',caption:'獨立資料甲',lane:'L',details:'原 ERP 停止時仍可操作',owner:'林',rank:'高'},{uid:'sample-b',caption:'獨立資料乙',lane:'R',details:'不同來源的自有資料',owner:'陳',rank:'中'}];
let records=JSON.parse(localStorage.getItem(storageKey)||'null')||initial;
const message=document.querySelector('#result');
const board=createKanban({fields:{id:'uid',title:'caption',column:'lane',description:'details',assignee:'owner',priority:'rank'},columns:[{id:'left',value:'L',label:'準備中',color:'#718096'},{id:'right',value:'R',label:'執行中',color:'#2677bd'}],onMove:async({id,field,to})=>{await new Promise(resolve=>setTimeout(resolve,120));const index=records.findIndex(record=>record.uid===id);const saved={...records[index],[field]:to};const next=records.map((record,i)=>i===index?saved:record);localStorage.setItem(storageKey,JSON.stringify(next));records=next;message.textContent=`已獨立儲存 ${id}。`;return saved;},onSelect:id=>{message.textContent=`選取的穩定識別碼：${id}`;}});
document.querySelector('#board').append(board);board.setRecords(records);
