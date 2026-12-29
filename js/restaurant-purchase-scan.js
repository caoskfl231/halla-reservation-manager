import {groups,won,parseReceipt,inferGroup,documentTypes,validatePurchaseDocument,canAddReceiptVat} from './restaurant-purchase-recognition.js?v=receipt-layout-recovery-02';
const $=id=>document.getElementById(id),node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
let busy=false,photo=null,url='',context=null,parsed=null,rows=[],saved=false;
const ids=['purchase-scan-file','purchase-scan-run','purchase-scan-parse','purchase-scan-close','purchase-scan-save','purchase-scan-fields'];
const dialog=()=>$('purchase-scan-dialog');
const status=message=>{$('purchase-scan-status').textContent=message};
function lock(value){busy=value;for(const id of ids)$(id).disabled=value;refresh();}
function release(){if(url)URL.revokeObjectURL(url);url='';photo=null;}
const num=id=>$(id).value===''?null:Number($(id).value);
const draft=(confirmed=false)=>({supplierId:$('purchase-scan-supplier').value,type:$('purchase-scan-type').value,date:$('purchase-scan-date').value,
 total:num('purchase-scan-total'),approval:$('purchase-scan-reference').value.trim(),memo:$('purchase-scan-memo').value.trim(),confirmed,rows:rows.map(r=>({...r}))});
function refresh(){
 if(!context)return;
 const d=draft(),total=rows.reduce((n,r)=>n+Number(r.amount||0),0);
 $('purchase-scan-sum').textContent=won(total);
 $('purchase-scan-due').textContent=d.total>0?won(-d.total):'—';$('purchase-scan-due').classList.toggle('negative',d.total>0);
 $('purchase-scan-vat').hidden=!canAddReceiptVat(rows,parsed,d.total);
 $('purchase-scan-aggregate').hidden=rows.length>0||!d.total;
 $('purchase-scan-mismatch').textContent=d.total!==null&&total!==d.total?'문서 합계와 품목 합계 차이 '+won(d.total-total):'';
 const summary=$('purchase-scan-save-summary'),review=$('purchase-scan-review');
 summary.hidden=review.hidden;
 const supplier=context.suppliers.find(s=>String(s.id)===d.supplierId);
 summary.textContent=(supplier?.name||'매입처 선택 필요')+' · '+rows.length+'개 품목 · '+(d.total>0?won(d.total):'합계 확인 필요');
 $('purchase-scan-save').disabled=busy||saved||review.hidden;
 $('purchase-scan-run').disabled=busy||!photo;
 const precise=$('purchase-scan-precise');if(precise){precise.hidden=!photo;precise.disabled=busy||!photo;}
 $('purchase-scan-parse').disabled=busy||!$('purchase-scan-text').value.trim();
 $('purchase-scan-add-row').disabled=busy||rows.length>=100;
}
function changed(){status('');refresh();}
const fields=[['구분','group','text',60],['품명','name','text',100],['단위','unit','text',20],['수량','quantity','number'],['단가(원)','unitPrice','number'],['금액(원)','amount','number']];
function renderRows(){
 const list=$('purchase-scan-items');list.replaceChildren();
 rows.forEach((r,i)=>{
  const box=node('article');box.className='purchase-scan-row';const inputs={};
  for(const [label,key,type,max] of fields){
   const l=node('label',label),input=node('input');input.type=type;
   if(max)input.maxLength=max;
   if(key==='group')input.setAttribute('list','purchase-scan-groups');
   if(type==='number'){input.min='0.001';input.step=key==='quantity'?'any':'1';input.inputMode=key==='quantity'?'decimal':'numeric';}
   input.value=r[key]??'';inputs[key]=input;l.append(input);box.append(l);
   input.oninput=()=>{
    r[key]=type==='number'?(input.value===''?0:Number(input.value)):input.value;
    if(key==='name'&&(!r.group||r.group==='기타')){r.group=inferGroup(r.name);inputs.group.value=r.group;}
    if(key==='quantity'||key==='unitPrice'){r.amount=Math.round(r.quantity*r.unitPrice);inputs.amount.value=r.amount||'';}
    box.classList.toggle('mismatch',Math.round(r.quantity*r.unitPrice)!==r.amount);
    changed();
   };
  }
  box.classList.toggle('mismatch',Math.round(r.quantity*r.unitPrice)!==r.amount);
  if(r.inferredQuantity){const p=node('small','수량은 단가와 금액을 기준으로 계산한 값입니다. 원본과 확인하세요.');p.className='purchase-scan-wide';box.append(p);}
  const del=node('button','품목 삭제');del.type='button';del.className='purchase-scan-remove purchase-scan-wide';del.onclick=()=>{rows.splice(i,1);renderRows();changed()};box.append(del);list.append(box);
 });
}
function parse(){
 const text=$('purchase-scan-text').value.trim();if(!text){status('사진을 인식하거나 원본 문자를 붙여넣어 주세요.');return;}
 parsed=parseReceipt(text,context.suppliers);rows=parsed.rows.slice(0,100).map(r=>({...r}));
 $('purchase-scan-type').value=parsed.type==='unknown'?'':parsed.type;
 $('purchase-scan-date').value=parsed.date;
 $('purchase-scan-total').value=parsed.total??'';
 $('purchase-scan-reference').value=parsed.approval||'';
 // Once an unambiguous registered supplier is identified, it takes priority over the currently open supplier.
 const matched=context.suppliers.find(s=>String(s.id)===String(parsed.supplierId));
 $('purchase-scan-supplier').value=matched?String(matched.id):context.currentSupplier||'';
 $('purchase-scan-detected').textContent=parsed.supplierName?'인식한 매입처: '+parsed.supplierName+(matched?' · 자동 연결됨':' · 등록 매입처와 직접 대조해 주세요.'):'매입처명이 인식되지 않았습니다. 직접 선택해 주세요.';
 $('purchase-scan-warnings').replaceChildren(...parsed.warnings.map(w=>node('li',w)));
 if(parsed.rows.length>100)$('purchase-scan-warnings').append(node('li','최대 100개 품목까지 표시합니다. 문서를 나누어 인식해 주세요.'));
 $('purchase-scan-warnings').hidden=!$('purchase-scan-warnings').children.length;
 $('purchase-scan-review').hidden=false;
 renderRows();refresh();status(parsed.total===null?'문서 합계를 인식하지 못했습니다. 원본 전체 합계와 품목을 확인해 주세요.':'원본과 비교한 뒤 확인한 매입 저장을 누르세요.');
 $('purchase-scan-review').scrollIntoView({block:'start'});
}
function reset(){
 release();parsed=null;rows=[];saved=false;
 $('purchase-scan-file').value='';$('purchase-scan-preview').replaceChildren();$('purchase-scan-text').value='';
 $('purchase-scan-review').hidden=true;$('purchase-scan-save-summary').hidden=true;
 for(const id of ['purchase-scan-date','purchase-scan-total','purchase-scan-type','purchase-scan-reference','purchase-scan-memo'])$(id).value='';
 $('purchase-scan-warnings').replaceChildren();$('purchase-scan-detected').textContent='';
 renderRows();status('');
}
export function startPurchaseScan(options){
 if(busy||dialog().open)return;
 context={...options,suppliers:options.suppliers.map(s=>({...s,id:String(s.id)}))};
 reset();
 const supplier=$('purchase-scan-supplier');supplier.replaceChildren(new Option('매입처 선택',''),...context.suppliers.map(s=>new Option(s.name,s.id)));
 supplier.value=context.currentSupplier||'';
 $('purchase-scan-date').max=context.today;
 $('purchase-scan-groups').replaceChildren(...[...new Set([...groups,...(context.groups||[])])].filter(Boolean).map(g=>new Option(g,g)));
 dialog().showModal();$('purchase-scan-scroll').scrollTop=0;refresh();
}
$('purchase-scan-file').onchange=()=>{
 if(busy)return;const f=$('purchase-scan-file').files[0];if(!f)return;
 if(f.size>15*1024*1024||!(f.type.startsWith('image/')||/\.(jpe?g|png|webp|heic|heif|bmp|tiff?)$/i.test(f.name))){status('15MB 이하 영수증·거래명세서 사진을 선택해 주세요.');return;}
 release();photo=f;url=URL.createObjectURL(f);const img=node('img');img.src=url;img.alt='선택한 거래 증빙 사진';$('purchase-scan-preview').replaceChildren(img);
 parsed=null;rows=[];$('purchase-scan-review').hidden=true;$('purchase-scan-text').value='';renderRows();refresh();status('사진 인식하기를 눌러 주세요.');
};
async function scanPhoto(precise=false){
 if(busy||!photo)return;
 const original=$('purchase-scan-text').value;
 if(precise&&original&&!confirm('정밀 재인식은 현재 인식 결과를 다시 구분합니다. 수정한 품목은 다시 확인해 주세요. 계속할까요?'))return;
 lock(true);status(precise?'정밀 재인식 중…':'사진에서 한글과 숫자를 인식하고 있습니다…');
 try{const {recognizePurchasePhoto}=await import('./restaurant-purchase-ocr.js?v=receipt-layout-recovery-02');const text=await recognizePurchasePhoto(photo,context.suppliers,status,{precise,initialText:original});
  if(precise&&text===original){status('기존 인식 결과를 유지했습니다. 원본과 품목을 직접 확인해 주세요.');return;}
  $('purchase-scan-text').value=text;parse();
 }catch(e){status((e.message||'사진 인식 실패')+' · 원본 문자를 붙여넣거나 직접 입력할 수 있습니다.');}
 finally{lock(false)}
}
$('purchase-scan-run').onclick=()=>scanPhoto(false);
if($('purchase-scan-precise'))$('purchase-scan-precise').onclick=()=>scanPhoto(true);
$('purchase-scan-parse').onclick=()=>{if(!busy)parse()};
$('purchase-scan-text').oninput=refresh;
for(const id of ['purchase-scan-supplier','purchase-scan-type','purchase-scan-date','purchase-scan-total','purchase-scan-reference','purchase-scan-memo'])$(id).oninput=changed;
$('purchase-scan-add-row').onclick=()=>{if(rows.length>=100)return;rows.push({name:'',group:'기타',unit:'개',quantity:1,unitPrice:0,amount:0});renderRows();changed()};
$('purchase-scan-vat').onclick=()=>{if(!canAddReceiptVat(rows,parsed,num('purchase-scan-total')))return;rows.push({name:'부가세',group:'부가세',unit:'건',quantity:1,unitPrice:parsed.vat,amount:parsed.vat});renderRows();changed()};
$('purchase-scan-aggregate').onclick=()=>{const total=num('purchase-scan-total');if(!rows.length&&total>0){rows.push({name:'일괄 매입 (품목 미확인)',group:inferGroup(parsed?.supplierName||''),unit:'건',quantity:1,unitPrice:total,amount:total});renderRows();changed()}};
function close(){
 if(busy)return;
 if(!saved&&!$('purchase-scan-review').hidden&&!confirm('저장하지 않은 매입 인식 내역을 닫을까요?'))return;
 dialog().close();
}
$('purchase-scan-close').onclick=close;
dialog().addEventListener('cancel',e=>{e.preventDefault();close()});
dialog().addEventListener('close',()=>{reset();context=null;});
$('purchase-scan-save').onclick=async()=>{
 if(busy||saved||!context||$('purchase-scan-review').hidden)return;
 // The explicitly labelled Save button is the confirmation action; no hidden checkbox
 // or browser-native confirmation is required. All other validation remains mandatory.
 const d=draft(true),errors=validatePurchaseDocument(d,context);
 if(errors.length){status(errors.join(' · '));return;}
 lock(true);status('매입을 저장하고 있습니다…');
 try{await context.save(d);saved=true;dialog().close();}
 catch(e){status(e.message||'저장에 실패했습니다. 최신 장부를 확인해 주세요.');}
 finally{lock(false);}
};
