import {createAuditLogDrawer} from './components/audit-log-drawer/audit-log-drawer.js';
import {eventFields,changeFields,fields,provider} from './fixture.js';
const drawer=createAuditLogDrawer({title:'固定展示樣本異動歷史',labels:{count:'共 {total} 筆固定樣本異動紀錄。'},dataProvider:provider,eventFields,changeFields,fields,width:620,pageSize:3,entityLabels:{equipment:'設備樣本'}});
document.querySelector('#open-zero').onclick=()=>drawer.open({entity:'equipment',recordId:0,recordName:'固定樣本設備0'});
document.querySelector('#open-other').onclick=()=>drawer.open({entity:'equipment',recordId:'other',recordName:'固定樣本另一設備'});
function resources(){const resources=performance.getEntriesByType('resource').map(row=>row.name);document.querySelector('#audit').textContent=JSON.stringify({origin:location.origin,resources,foreignRequests:resources.filter(url=>new URL(url).origin!==location.origin)},null,2);}
drawer.addEventListener('history-loaded',resources);window.addEventListener('load',resources);
