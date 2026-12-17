import {createGantt,parseDay,taskGeometry,buildTimeline} from '/components/gantt/gantt.js';
const assert=(value,message)=>{if(!value)throw new Error(message);};
const rows=Array.from({length:36},(_,index)=>({key:index,title:`任務 ${index}`,from:'2026-12-31',to:index===0?'2026-12-31':'2027-01-03',percent:index%3*50,state:index%2?'active':'done',section:index%2?'B':'A'}));
const config={today:'2026-12-31',height:240,labelWidth:260,fields:{id:'key',name:'title',start:'from',end:'to',progress:'percent',status:'state',group:'section'},groups:[{id:'A',label:'第一組'},{id:'B',label:'第二組'}],statusColors:{active:{label:'進行中',color:'#2677bd'},done:{label:'完成',color:'#25836a'}}};
document.querySelector('#run').onclick=async()=>{
  const fixture=document.querySelector('#fixture'),results=[];document.querySelector('#run').disabled=true;
  const setup=async(overrides={})=>{const chart=createGantt({...config,...overrides});fixture.append(chart);const style=chart.shadowRoot.querySelector('link');if(!style.sheet)await new Promise((resolve,reject)=>{style.addEventListener('load',resolve,{once:true});style.addEventListener('error',reject,{once:true});});chart.setTasks(rows);return chart;};
  const check=async(name,test)=>{try{await test();results.push({name,passed:true});}catch(error){results.push({name,passed:false,error:error.message});}finally{fixture.replaceChildren();}};
  await check('包含結束日、單日及跨月跨年幾何',()=>{
    const origin=parseDay('2026-12-01');assert(taskGeometry(parseDay('2026-12-31'),parseDay('2026-12-31'),origin,36).width===36,'單日寬度錯誤');
    const cross=taskGeometry(parseDay('2026-12-31'),parseDay('2027-01-03'),origin,12);assert(cross.width===48&&cross.left===360,'跨年含尾日錯誤');
    assert(taskGeometry(parseDay('2024-02-28'),parseDay('2024-03-01'),parseDay('2024-02-01'),5).width===15,'閏年跨月錯誤');
    assert(parseDay('2025-02-29')===null&&parseDay('2026-02-30')===null,'無效日期被接受');
  });
  await check('日、週、月刻度與實際月份天數',async()=>{
    const chart=await setup();for(const scale of ['day','week','month']){chart.setScale(scale);const bar=chart.shadowRoot.querySelector('.bar');assert(parseFloat(bar.style.width)===chart.timeline.pixelsPerDay,'刻度單日寬度錯誤');assert(chart.shadowRoot.querySelectorAll('.time-header>span').length>0,'缺少表頭');}
    const month=buildTimeline(parseDay('2024-02-01'),parseDay('2024-03-31'),'month');assert(month.ticks[0].end-month.ticks[0].day===29&&month.ticks[1].end-month.ticks[1].day===31,'月份寬度不是實際天數');
    const week=buildTimeline(parseDay('2026-12-31'),parseDay('2027-01-03'),'week');assert(new Date(week.first*86400000).getUTCDay()===1,'週起點不是星期一');
  });
  await check('進度填色、圖例與穩定 ID 回呼',async()=>{
    let selected;
    const chart=await setup({onTaskClick:(id,{record})=>{selected={id,record};}}),root=chart.shadowRoot;
    const row=root.querySelector('[data-task-id="0"]');assert(row.querySelector('.progress').style.width==='0%','0% 進度錯誤');row.querySelector('.bar').click();assert(selected.id===0&&selected.record.key===0,'零識別碼回呼錯誤');
    root.querySelector('[data-task-id="2"] .task-name').click();assert(selected.id===2,'名稱回呼使用位置');assert(root.querySelector('[data-task-id="2"] .progress').style.width==='100%','100% 進度錯誤');assert(root.querySelector('.legend').textContent.includes('進行中'),'缺少圖例');
  });
  await check('群組獨立展開收合及資料刷新',async()=>{
    const chart=await setup(),root=chart.shadowRoot;root.querySelector('.group-toggle').click();assert(root.querySelectorAll('.task-row').length===18,'收合影響其他群組');
    chart.setTasks([...rows,{key:99,title:'新任務',from:'2027-01-02',to:'2027-01-03',percent:50,state:'active',section:'B'}]);assert(root.querySelectorAll('.task-row').length===19,'刷新未保留收合狀態');
    root.querySelector('.group-toggle').click();assert(root.querySelectorAll('.task-row').length===37,'未還原群組');
  });
  await check('今天標記及雙向捲動、名稱對齊與固定表頭',async()=>{
    const chart=await setup({scale:'day'}),root=chart.shadowRoot,viewport=root.querySelector('.viewport');
    assert(Math.abs(parseFloat(root.querySelector('.today-marker').style.left)-(260+(parseDay(config.today)-chart.timeline.first)*chart.timeline.pixelsPerDay))<.01,'今天位置錯誤');
    assert(viewport.scrollWidth>viewport.clientWidth&&viewport.scrollHeight>viewport.clientHeight,'未提供雙向捲動');viewport.scrollLeft=150;viewport.scrollTop=350;
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const header=root.querySelector('.header').getBoundingClientRect(),bounds=viewport.getBoundingClientRect(),row=root.querySelectorAll('.task-row')[8],name=row.querySelector('.name').getBoundingClientRect(),plot=row.querySelector('.plot').getBoundingClientRect();
    assert(Math.abs(header.top-bounds.top-1)<2,'表頭未固定');assert(Math.abs(name.left-bounds.left-1)<2,'名稱未固定');assert(Math.abs(name.top-plot.top)<1&&Math.abs(name.height-plot.height)<1,'名稱與時間列失去對齊');chart.scrollToToday();assert(viewport.scrollLeft>=0,'移至今天失敗');
  });
  await check('空資料及無效日期／識別碼／進度診斷',async()=>{
    const chart=await setup();chart.setTasks([]);assert(chart.shadowRoot.querySelector('.empty'),'空資料缺少提示');
    chart.setTasks([{...rows[0],from:'2027-01-10',to:'2027-01-01'},{...rows[1],from:'2025-02-29'},{...rows[2],percent:101},rows[3]]);
    assert(chart.shadowRoot.querySelectorAll('.task-row').length===1&&chart.errors.length===3,'無效資料影響有效記錄');
    chart.setTasks([rows[0],{...rows[0],title:'重複識別碼'}]);assert(chart.shadowRoot.querySelectorAll('.task-row').length===0,'重複 ID 仍可選取');
  });
  const output=document.querySelector('#result');output.textContent=`${results.filter(result=>result.passed).length}/${results.length} 通過\n`+JSON.stringify(results,null,2);output.dataset.done='true';document.querySelector('#run').disabled=false;
};
