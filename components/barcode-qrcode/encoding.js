import bwip from './vendor/bwip-js.mjs';
export const FORMATS=Object.freeze(['CODE128','CODE39','EAN13','EAN8','UPCA','QR']);
export const FORMAT_NAMES=Object.freeze({CODE128:'CODE 128',CODE39:'CODE 39',EAN13:'EAN-13',EAN8:'EAN-8',UPCA:'UPC-A',QR:'QR Code'});
export const DEFAULT_OPTIONS=Object.freeze({width:0,height:100,barWidth:3,foreground:'#000000',background:'#ffffff',quietZone:12,showText:true,textSize:16,qrSize:320,errorCorrection:'M',calculateCheckDigit:true});
const fail=message=>{throw new TypeError(message);};
const hex=value=>typeof value==='string'&&/^#[\da-f]{6}$/i.test(value);
const integer=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
const xml=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]));
function luminance(color){const channels=[1,3,5].map(offset=>parseInt(color.slice(offset,offset+2),16)/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;}
export function checkDigit(value){if(typeof value!=='string'||!/^\d+$/.test(value))fail('計算檢查碼的內容必須是數字字串。');let sum=0;for(let index=value.length-1,weight=3;index>=0;index--,weight=4-weight)sum+=Number(value[index])*weight;return String((10-sum%10)%10);}
export function normalizeOptions(options={},format='CODE128'){
  if(!options||typeof options!=='object'||Array.isArray(options))fail('尺寸與顏色設定格式無效。');
  if(Object.keys(options).some(key=>!Object.hasOwn(DEFAULT_OPTIONS,key)))fail('含有不支援的繪圖設定。');const value={...DEFAULT_OPTIONS,...options};
  if(!FORMATS.includes(format))fail('不支援此條碼格式。');
  if(!integer(value.width,0,4096)||!integer(value.height,40,1000)||!integer(value.barWidth,2,12)||!integer(value.quietZone,format==='QR'?4:11,100)||!integer(value.textSize,10,48)||!integer(value.qrSize,120,2048)||!['L','M','Q','H'].includes(value.errorCorrection)||typeof value.showText!=='boolean'||typeof value.calculateCheckDigit!=='boolean')fail(`尺寸設定無效：線寬須為2–12整數像素；${format==='QR'?'QR Code靜區至少4模組':'一維條碼靜區至少11模組'}，高度至少40像素。`);
  if(!hex(value.foreground)||!hex(value.background))fail('顏色必須是六位十六進位色碼。');
  const foreground=luminance(value.foreground),background=luminance(value.background);
  if(background<.5||foreground>=background||(background+.05)/(foreground+.05)<7)fail('請使用淺色背景與深色前景，明暗對比至少7：1。');
  if(format!=='QR'&&value.height<value.barWidth*10)fail('條碼高度過低，請增加高度或減小線寬。');return value;
}
export function validateSource(value,format='CODE128',options={}){
  try{
    const settings=normalizeOptions(options,format);
    if(value===null||value===undefined||value==='')return {valid:false,empty:true,error:'尚無來源值，請選取資料或輸入內容。'};
    if(typeof value!=='string')fail('來源值請以字串傳入，以保留前導零。');
    let encodedValue=value,calculated=false;
    if(format==='CODE128'&&!/^[\x20-\x7e]+$/.test(value))fail('CODE 128僅接受可列印的ASCII字元；繁體中文請使用QR Code。');
    if(format==='CODE39'&&!/^[0-9A-Z .$/+%\-]+$/.test(value))fail('CODE 39僅接受大寫英文字母、數字、空格及 - . $ / + %；不可含星號。');
    const length={EAN13:13,EAN8:8,UPCA:12}[format];
    if(length){if(!/^\d+$/.test(value))fail(`${FORMAT_NAMES[format]}僅接受0–9數字。`);if(value.length===length-1&&settings.calculateCheckDigit){encodedValue=value+checkDigit(value);calculated=true;}else if(value.length!==length)fail(`${FORMAT_NAMES[format]}需${length}位數；啟用計算檢查碼時可輸入${length-1}位。`);if(checkDigit(encodedValue.slice(0,-1))!==encodedValue.slice(-1))fail(`${FORMAT_NAMES[format]}檢查碼錯誤，請確認原始值。`);}
    if(format==='QR'&&typeof value.isWellFormed==='function'&&!value.isWellFormed())fail('QR Code內容含有無效Unicode字元。');
    return {valid:true,empty:false,sourceValue:value,encodedValue,checkDigitCalculated:calculated,options:settings};
  }catch(error){return {valid:false,empty:false,error:error.message};}
}
export function buildCode(value,format='CODE128',options={}){
  const valid=validateSource(value,format,options);if(!valid.valid)fail(valid.error);const settings=valid.options;
  let raw;try{
    // ECI26 explicitly identifies UTF-8. Escape every payload byte, including literal carets.
    const text=format==='QR'?'^ECI000026'+Array.from(new TextEncoder().encode(valid.encodedValue),byte=>byte===94?'^^':'^'+String(byte).padStart(3,'0')).join(''):valid.encodedValue;
    raw=bwip.raw({bcid:{CODE128:'code128',CODE39:'code39',EAN13:'ean13',EAN8:'ean8',UPCA:'upca',QR:'qrcode'}[format],text,parse:format==='QR',parsefnc:format==='QR',eclevel:settings.errorCorrection,fixedeclevel:true})[0];
  }catch{fail('內容超出此格式的編碼容量，請縮短內容或調整錯誤修正等級。');}
  let width,height,path='',moduleSize,moduleCount,padding;
  if(format==='QR'){
    moduleCount=raw.pixx;moduleSize=Math.floor(settings.qrSize/(moduleCount+2*settings.quietZone));if(moduleSize<3)fail('QR Code尺寸太小，每個模組至少需3像素；請增加圖片尺寸。');
    width=height=settings.qrSize;padding=Math.floor((width-moduleCount*moduleSize)/2);
    for(let y=0;y<raw.pixy;y++)for(let x=0;x<raw.pixx;x++)if(raw.pixs[y*raw.pixx+x])path+=`M${padding+x*moduleSize} ${padding+y*moduleSize}h${moduleSize}v${moduleSize}h-${moduleSize}z`;
  }else{
    moduleSize=settings.barWidth;moduleCount=raw.sbs.reduce((sum,value)=>sum+value,0);const minimum=(moduleCount+2*settings.quietZone)*moduleSize;
    width=settings.width||minimum;if(width<minimum)fail(`圖片寬度不足，依目前線寬與靜區至少需${minimum}像素；可設0自動計算。`);
    height=settings.height+2*settings.quietZone*moduleSize+(settings.showText?settings.textSize+10:0);padding=Math.floor((width-moduleCount*moduleSize)/2);
    let x=padding;for(let index=0;index<raw.sbs.length;index++){const bar=raw.sbs[index]*moduleSize;if(index%2===0)path+=`M${x} ${settings.quietZone*moduleSize}h${bar}v${settings.height}h-${bar}z`;x+=bar;}
    if(settings.showText&&valid.encodedValue.length*settings.textSize*.7>width-10)fail('文字尺寸過大，請減小文字或增加圖片寬度。');
  }
  if(width>4096||height>4096||width*height>8000000)fail('產生圖片過大，請縮短內容或減小尺寸。');
  const text=format!=='QR'&&settings.showText?`<text x="${width/2}" y="${settings.quietZone*moduleSize+settings.height+settings.textSize+5}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${settings.textSize}" fill="${settings.foreground}">${xml(valid.encodedValue)}</text>`:'';
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img"><title>${xml(FORMAT_NAMES[format]+': '+valid.encodedValue)}</title><rect width="${width}" height="${height}" fill="${settings.background}"/><path d="${path}" fill="${settings.foreground}" shape-rendering="crispEdges"/>${text}</svg>`;
  return {...valid,format,width,height,moduleSize,moduleCount,padding,svg};
}
