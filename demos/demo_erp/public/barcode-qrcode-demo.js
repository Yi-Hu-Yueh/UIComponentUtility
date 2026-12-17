import {createBarcodeQRCode} from '/components/barcode-qrcode/barcode-qrcode.js';
import {createLookupDialog,zhTWLabels} from '/components/lookup-dialog/lookup-dialog.js';
const $=selector=>document.querySelector(selector);let product=null,customer=null,sequence=0,channel,disposed=false;
function status(text,error=false){$('#message').textContent=text;$('#message').classList.toggle('error',error);}
async function api(url,signal){const response=await fetch(url,{signal});if(!response.ok)throw new Error('無法讀取資料，請重新選取或稍後重試。');return response.json();}
function lookup(entity,title,columns,searchFields){return createLookupDialog({labels:zhTWLabels,title,columns,searchFields,idField:'id',dataProvider:({search,sort,page,pageSize,signal})=>api('/api/'+entity+'?'+new URLSearchParams({search,search_fields:searchFields.join(','),sort:sort.key,direction:sort.direction,page,page_size:pageSize}),signal)});}
const productLookup=lookup('products','選取條碼商品',[{key:'number',label:'商品編號'},{key:'name',label:'商品名稱'},{key:'reference_price',label:'單價'}],['number','name']);
const customerLookup=lookup('customers','選取QR Code客戶',[{key:'number',label:'客戶編號'},{key:'name',label:'客戶名稱'},{key:'telephone',label:'電話'}],['number','name','telephone']);
const productCode=createBarcodeQRCode({title:'商品編號條碼',sourceLabel:'商品編號',format:'CODE128',editableSource:false});
const productQR=createBarcodeQRCode({title:'商品資訊QR Code',sourceLabel:'選定商品內容',format:'QR',editableSource:false,options:{quietZone:4}});
const customerQR=createBarcodeQRCode({title:'客戶資料QR Code',sourceLabel:'選定客戶欄位',format:'QR',editableSource:false,options:{quietZone:4}});
const formatTest=createBarcodeQRCode({title:'即時格式預覽',value:'0000123456',format:'CODE128'});
for(const [id,view]of [['#product-code',productCode],['#product-qr',productQR],['#customer-qr',customerQR],['#format-test',formatTest]])$(id).append(view);
function info(target,record,fields){target.replaceChildren();for(const [key,label]of fields){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=record?.[key]??'尚未選取';target.append(dt,dd);}}
function updateProductQR(){const field=$('#product-qr-source').value;$('.custom-label').hidden=field!=='custom';productQR.setSource({recordId:product?.id??null,sourceField:field==='custom'?'':field,value:field==='custom'?$('#product-custom').value:product?.[field]??''});}
function updateCustomerQR(){const field=$('#customer-qr-source').value;customerQR.setSource({recordId:customer?.id??null,sourceField:field,value:customer?.[field]??''});}
function updateProduct(record){product=record;info($('#product-info'),record,[['number','商品編號'],['name','商品名稱'],['unit','單位'],['reference_price','單價']]);productCode.setSource({recordId:record?.id??null,sourceField:'number',value:record?.number??''});updateProductQR();}
function updateCustomer(record){customer=record;info($('#customer-info'),record,[['number','客戶編號'],['name','客戶名稱'],['contact','聯絡人'],['telephone','電話']]);updateCustomerQR();}
$('#pick-product').onclick=async()=>{try{const record=await productLookup.open();if(record){sequence++;updateProduct(record);status('已選取實際商品；條碼僅衍生顯示，不寫入商品資料。');}}catch(error){status(error.message,true);}};
$('#pick-customer').onclick=async()=>{try{const record=await customerLookup.open();if(record){sequence++;updateCustomer(record);status('已選取實際客戶。');}}catch(error){status(error.message,true);}};
$('#product-qr-source').onchange=updateProductQR;$('#product-custom').oninput=updateProductQR;$('#customer-qr-source').onchange=updateCustomerQR;
const samples={CODE128:'0000123456',CODE39:'DEMO-001',EAN13:'5901234123457',EAN8:'96385074',UPCA:'036000291452',QR:'繁體中文🙂：測試用圖碼'};
$('#load-sample').onclick=()=>{const format=$('#sample').value;formatTest.setFormat(format);formatTest.setSource({recordId:null,sourceField:'',value:samples[format]});};
async function refresh(){const request=++sequence;try{const [p,c]=await Promise.all([product?api('/api/products/'+product.id):api('/api/products?page=1&page_size=1&sort=id').then(value=>value.rows[0]??null),customer?api('/api/customers/'+customer.id):api('/api/customers?page=1&page_size=1&sort=id').then(value=>value.rows[0]??null)]);if(disposed||request!==sequence)return;updateProduct(p);updateCustomer(c);status('已讀取實際商品與客戶；未修改任何來源記錄。');}catch(error){if(!disposed&&request===sequence)status(error.message,true);}}
$('#refresh-records').onclick=refresh;function connect(){if(typeof BroadcastChannel==='function'&&!channel){channel=new BroadcastChannel('demo-erp-records');channel.onmessage=event=>{if(['products','customers'].includes(event.data?.entity))refresh();};}}
connect();window.addEventListener('pageshow',()=>{disposed=false;connect();});window.addEventListener('pagehide',()=>{disposed=true;sequence++;channel?.close();channel=null;});await refresh();
