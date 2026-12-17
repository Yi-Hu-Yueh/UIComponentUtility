import {createBarcodeQRCode} from './components/barcode-qrcode/barcode-qrcode.js';
const record={assetKey:0,serial:'00000042',caption:'獨立設備：掃描器🙂',website:'https://example.test/equipment/00000042'};
const success=value=>{document.querySelector('#status').textContent=`${value.format} 已更新；來源 ID：${value.recordId}，欄位：${value.sourceField}`;audit();};
const linear=createBarcodeQRCode({title:'設備序號條碼',sourceLabel:'設備序號',format:'CODE128',onSuccess:success});
const qr=createBarcodeQRCode({title:'設備資訊QR Code',sourceLabel:'設備說明',format:'QR',options:{quietZone:4,errorCorrection:'H',qrSize:360},onSuccess:success});
document.querySelector('#linear').append(linear);document.querySelector('#qr').append(qr);
linear.setRecord(record,{idField:'assetKey',sourceField:'serial'});qr.setRecord(record,{idField:'assetKey',sourceField:'caption'});
function audit(){const resources=performance.getEntriesByType('resource').map(value=>value.name);document.querySelector('#audit').textContent=JSON.stringify({origin:location.origin,resources,foreignRequests:resources.filter(url=>new URL(url).origin!==location.origin),record},null,2);}
window.addEventListener('load',audit);
