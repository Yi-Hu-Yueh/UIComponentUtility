import os
import subprocess
from pathlib import Path

import pytest


@pytest.mark.parametrize('timezone', ['UTC', 'Asia/Taipei', 'America/Los_Angeles'])
def test_calendar_days_are_timezone_independent(timezone):
    source = (Path(__file__).resolve().parents[2] / 'components/calendar/calendar.js').as_uri()
    script = '''
globalThis.HTMLElement=class {};
globalThis.customElements={get:()=>true};
const {parseDay,formatDay,buildMonth}=await import(SOURCE);
const assert=(value,message)=>{if(!value)throw Error(message);};
for(const date of ['2024-02-29','2026-03-08','2026-11-01','2026-12-31','2027-01-01','0099-02-01'])assert(formatDay(parseDay(date))===date,'date shifted: '+date);
for(const date of ['2025-02-29','2026-02-30','2026-13-01','2026-1-01','2026-12-31T00:00:00Z',null])assert(parseDay(date)===null,'invalid date accepted');
assert(parseDay('2027-01-01')-parseDay('2026-12-31')===1,'year boundary');
assert(parseDay('2024-03-01')-parseDay('2024-02-28')===2,'leap year');
for(const month of ['2024-02','2026-12','2027-01','0001-01','9999-12'])for(const start of [0,1]){const cells=buildMonth(month,start);assert(cells.length===42,'grid length');assert(new Set(cells.map(cell=>cell.day)).size===42,'duplicate days');assert(cells.every((cell,index)=>index===0||cell.day-cells[index-1].day===1),'missing day');}
assert(buildMonth('2024-02').some(cell=>cell.date==='2024-02-29'&&cell.inMonth),'missing leap day');
console.log(JSON.stringify({timezone:process.env.TZ,passed:true}));
'''.replace('SOURCE', repr(source))
    result = subprocess.run(['node', '--input-type=module', '-e', script], env={**os.environ, 'TZ': timezone}, capture_output=True, text=True, timeout=15)
    assert result.returncode == 0, result.stderr
    assert '"passed":true' in result.stdout
