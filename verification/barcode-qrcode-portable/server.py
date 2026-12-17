"""Standalone static demo. Optional local decoder endpoints are test-only."""
import base64
import json
import re
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT=Path(__file__).resolve().parent
PUBLIC=ROOT/'public'
OUTPUT=ROOT/'evidence'
LOCK=threading.Lock()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(PUBLIC),**kwargs)

    def respond(self,data,status=200):
        body=json.dumps(data,ensure_ascii=False).encode('utf-8')
        self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)

    def do_GET(self):
        if self.path=='/test-results':
            file=OUTPUT/'decoding-results.json'
            self.respond(json.loads(file.read_text(encoding='utf-8')) if file.exists() else {'cases':[]})
        else:
            super().do_GET()

    def do_POST(self):
        if self.path not in ['/verify','/browser-results']:
            self.respond({'error':'找不到端點。'},404);return
        origin=self.headers.get('Origin')
        if origin and urlparse(origin).netloc!=self.headers.get('Host'):
            self.respond({'error':'來源不符。'},403);return
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=8000000:raise ValueError('資料大小無效。')
            value=json.loads(self.rfile.read(size))
            OUTPUT.mkdir(exist_ok=True)
            if self.path=='/browser-results':
                with LOCK:(OUTPUT/'browser-results.json').write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8')
                self.respond({'saved':True});return
            case=value['case'];kind=value['kind'];format=value['format']
            if not isinstance(case,str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,80}',case) or kind not in ['preview','png','svg']:raise ValueError('案例名稱無效。')
            from decoder import decode,FORMATS
            if format not in FORMATS or not isinstance(value['expected'],str):raise ValueError('案例格式無效。')
            png=base64.b64decode(value['pngBase64'],validate=True)
            result={'case':case,'kind':kind,'requestedFormat':format,'original':value['original'],**decode(png,format,value['expected'])}
            if value.get('ecLevel') is not None:
                result['requestedErrorCorrection']=value['ecLevel']
                if result['errorCorrection']!=value['ecLevel']:result['result']='FAIL'
            filename=case+'-'+kind
            with LOCK:
                (OUTPUT/(filename+'.png')).write_bytes(png)
                if kind=='svg':(OUTPUT/(filename+'.svg')).write_text(value['svg'],encoding='utf-8')
                file=OUTPUT/'decoding-results.json'
                current=json.loads(file.read_text(encoding='utf-8')) if file.exists() else {'cases':[]}
                current['cases']=[row for row in current['cases'] if (row['case'],row['kind'])!=(case,kind)]+[result]
                current.update(decoder='ZXing-C++',decoderVersion='3.2.2',passed=sum(row['result']=='PASS' for row in current['cases']),failed=sum(row['result']!='PASS' for row in current['cases']))
                file.write_text(json.dumps(current,ensure_ascii=False,indent=2),encoding='utf-8')
            self.respond(result)
        except Exception as error:
            self.respond({'error':str(error)},422)


if __name__=='__main__':
    ThreadingHTTPServer(('127.0.0.1',8032),Handler).serve_forever()
