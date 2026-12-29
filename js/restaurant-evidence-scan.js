import {purchaseItemSuggestions} from './restaurant-bank-purchase.js?v=category-catalog-01';
import {groups,won,documentTypes,canAddReceiptVat} from './restaurant-purchase-recognition.js?v=receipt-layout-recovery-02';
import {parseEvidence,evidenceTotals,planEvidenceSave,classifyEvidenceItem,supplierProposal,NEW_SUPPLIER} from './restaurant-evidence-recognition.js?v=receipt-layout-recovery-02';
import {expenseItemSuggestions} from './bank-scan-categories.js?v=online-purchase-01';
const $=id=>document.getElementById(id),el=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const dialog=$('purchase-scan-dialog'),review=$('purchase-scan-review');
let context=null,rows=[],parsed=null,photo=null,url='',busy=false,saved=false;
const status=s=>$('purchase-scan-status').textContent=s;
const number=id=>$(id).value===''?null:Number($(id).value);
const options=(select,items,placeholder)=>select.replaceChildren(new Option(placeholder,''),...items);
const draft=()=>({merchant:$('evidence-merchant').value.trim(),supplierId:$('purchase-scan-supplier').value,type:$('purchase-scan-type').value,date:$('purchase-scan-date').value,total:number('purchase-scan-total'),approval:$('purchase-scan-reference').value.trim(),memo:$('purchase-scan-memo').value.trim(),receiptSettlement:$('evidence-settlement').value,receiptCardKind:$('evidence-card-kind').value,text:parsed?.text||'',rows:rows.map(r=>({...r})),confirmed:true});
function syncSupplier(force=false){
 const select=$('purchase-scan-supplier'),previous=select.value,name=$('evidence-merchant').value.trim(),proposal=supplierProposal(name,context),hasPurchase=rows.some(r=>r.kind==='purchase'),canChoose=hasPurchase||$('purchase-scan-type').value==='statement';
 const choices=context.suppliers.map(s=>new Option(s.name,String(s.id)));
 if(proposal.id===NEW_SUPPLIER&&hasPurchase)choices.unshift(new Option('신규 매입처 등록: '+name,NEW_SUPPLIER));
 // A manually selected supplier may be maintained only while its name is unchanged.
 options(select,choices,'매입처 선택');
 const existing=context.suppliers.find(s=>String(s.id)===previous&&s.name===name);
 select.value=canChoose?(force?proposal.id:existing?previous:proposal.id===NEW_SUPPLIER&&!hasPurchase?'':proposal.id):'';
 $('evidence-supplier-note').textContent=proposal.note;
}
function refresh(){
 if(!context)return;
 syncSupplier();
 const d=draft(),t=evidenceTotals(rows);
 const n=kind=>rows.filter(r=>r.kind===kind&&r.group).length;
 const unknown=rows.length-n('purchase')-n('expense');
 $('evidence-count-summary').textContent='매입 '+n('purchase')+'품목 · 지출 '+n('expense')+'품목 · 확인 필요 '+unknown+'품목';
 $('evidence-card-kind-label').hidden=d.receiptSettlement!=='card';
 $('evidence-settlement-note').textContent=d.receiptSettlement==='unpaid'?'미지급금으로 등록됩니다.':d.receiptSettlement==='card'||d.receiptSettlement==='cash'||d.receiptSettlement==='bank'?'결제완료로 기록합니다. 카드·통장 잔액은 실제 거래를 연결할 때만 반영됩니다.':'실제 결제 여부를 확인해 주세요.';
 for(const [id,v] of [['evidence-purchase-sum',t.purchase],['evidence-expense-sum',t.expense],['evidence-unclassified-sum',t.unclassified],['purchase-scan-sum',t.total]])$(id).textContent=won(v);
 $('evidence-supplier-label').hidden=d.type!=='statement'&&!rows.some(r=>r.kind==='purchase');
 $('purchase-scan-mismatch').textContent=d.total!==null&&t.total!==d.total?'문서 합계와 품목 합계 차이 '+won(d.total-t.total):'';
 $('purchase-scan-aggregate').hidden=rows.length!==0||!(d.total>0);
 $('purchase-scan-vat').hidden=!canAddReceiptVat(rows,parsed,d.total);
 $('purchase-scan-save-summary').hidden=review.hidden;
 $('purchase-scan-save-summary').textContent='매입 '+won(t.purchase)+' · 지출 '+won(t.expense)+(t.unclassified?' · 미분류 '+won(t.unclassified):'')+(d.receiptSettlement&&d.receiptSettlement!=='unpaid'?' · 결제완료':' · 미결제')+(d.supplierId===NEW_SUPPLIER?' · 신규 매입처 '+d.merchant+' 등록':'');
 $('purchase-scan-save').disabled=busy||saved||review.hidden;
 $('purchase-scan-run').disabled=busy||!photo;
 const precise=$('purchase-scan-precise');if(precise){precise.hidden=!photo;precise.disabled=busy||!photo;}
 $('purchase-scan-parse').disabled=busy||!$('purchase-scan-text').value.trim();$('evidence-manual').disabled=busy;
 $('purchase-scan-add-row').disabled=busy||rows.length>=100;
}
function lock(v){busy=v;$('purchase-scan-fields').disabled=v;$('purchase-scan-close').disabled=v;refresh()}
function release(){if(url)URL.revokeObjectURL(url);url='';photo=null}
function changed(){status('');refresh()}
function renderRows(){
 const list=$('purchase-scan-items');list.replaceChildren();
 rows.forEach((r,i)=>{
  const box=el('article');box.className='purchase-scan-row';
  const heading=el('div','품목 '+(i+1));heading.className='evidence-row-label';
  const reason=el('small',[r.missingItemName?'품명 미인식 · 원본 확인':r.reason||'직접 입력',r.fuelDetail].filter(Boolean).join(' · '));heading.append(reason);box.append(heading);
  const kind=el('select'),kindLabel=el('label','등록 구분');
  options(kind,[new Option('매입','purchase'),new Option('지출','expense')],'확인 필요');kind.value=r.kind||'';kindLabel.append(kind);box.append(kindLabel);
  const group=el('select'),groupLabel=el('label','세부 구분');groupLabel.append(group);box.append(groupLabel);
  const updateGroups=()=>{
   const choices=r.kind==='purchase'?[...new Set([...groups,...context.purchaseGroups])].map(g=>new Option(g,g)):r.kind==='expense'?context.expenseGroups.map(g=>new Option(g.label,g.name)):[];
   options(group,choices,'선택해 주세요');group.value=r.group||'';if(!group.value)r.group='';
  };
  const inputs={};
  for(const [label,k,type,max] of [['품명','name','text',100],['단위','unit','text',20],['수량','quantity','number'],['단가(원)','unitPrice','number'],['금액(원)','amount','number']]){
   const l=el('label',label),input=el('input');input.type=type;input.value=r[k]??'';
   if(max)input.maxLength=max;
   if(type==='number'){input.min='0.001';input.step=k==='quantity'?'any':'1';input.inputMode=k==='quantity'?'decimal':'numeric'}
   l.append(input);box.append(l);inputs[k]=input;
   input.oninput=()=>{r[k]=type==='number'?Number(input.value):input.value;delete r.fuelDetail;if(k==='quantity'||k==='unitPrice'){r.amount=Math.round(r.quantity*r.unitPrice);inputs.amount.value=r.amount||''}check();changed()};
  }
  const suggestions=el('datalist');suggestions.id='evidence-items-'+i;box.append(suggestions);inputs.name.setAttribute('list',suggestions.id);
  const updateSuggestions=()=>suggestions.replaceChildren(...(r.kind==='expense'?expenseItemSuggestions(r.group,context.items,context.records):r.kind==='purchase'?purchaseItemSuggestions(r.group,context.records):[]).map(n=>new Option(n,n)));
  function check(){box.classList.toggle('mismatch',!r.kind||!r.group||Math.round(r.quantity*r.unitPrice)!==r.amount)}
  kind.onchange=()=>{r.kind=kind.value;r.group='';r.manualClassified=true;r.reason='직접 선택';reason.textContent=r.reason;updateGroups();updateSuggestions();check();changed()};
  group.onchange=()=>{r.group=group.value;r.manualClassified=true;r.reason='직접 선택';reason.textContent=r.reason;updateSuggestions();check();changed()};
  let lastName=r.name;
  inputs.name.onblur=()=>{if(lastName===r.name)return;lastName=r.name;delete r.missingItemName;if(r.manualClassified)return;const suggestion=classifyEvidenceItem(r.name,$('evidence-merchant').value,context.records,context.expenseGroups.map(g=>g.name));Object.assign(r,suggestion);kind.value=r.kind||'';reason.textContent=r.reason;updateGroups();updateSuggestions();check();changed()};
  updateGroups();updateSuggestions();check();
  const del=el('button','품목 삭제');del.type='button';del.className='purchase-scan-remove purchase-scan-wide';del.onclick=()=>{rows.splice(i,1);renderRows();changed()};box.append(del);list.append(box);
 });
}
function parse(){
 const text=$('purchase-scan-text').value.trim();if(!text)return;
 parsed=parseEvidence(text,context);rows=parsed.rows.slice(0,100);
 $('evidence-merchant').value=parsed.merchant||'';
 $('purchase-scan-supplier').value=parsed.supplierId;
 $('purchase-scan-type').value=parsed.type==='unknown'?'':parsed.type;
 $('evidence-settlement').value=parsed.type==='unknown'?'':parsed.receiptSettlement;$('evidence-card-kind').value=parsed.receiptCardKind||'unknown';
 $('purchase-scan-date').value=parsed.date;$('purchase-scan-total').value=parsed.total??'';
 $('purchase-scan-reference').value=parsed.approval||'';
 $('purchase-scan-detected').textContent=parsed.merchant?'인식한 업체: '+parsed.merchant:'업체명을 직접 입력해 주세요.';
 const warnings=parsed.warnings.filter(w=>!w.startsWith('등록된 매입처'));if(parsed.rows.length>100)warnings.push('품목 100개 초과: 문서를 나누어 등록하세요.');
 $('purchase-scan-warnings').replaceChildren(...warnings.map(w=>el('li',w)));$('purchase-scan-warnings').hidden=!warnings.length;
 review.hidden=false;renderRows();refresh();status(parsed.total===null?'문서 합계가 인식되지 않았습니다. 원본 전체 합계와 품목을 확인해 주세요.':!rows.length?'품목이 인식되지 않았습니다. 원본 문자에서 다시 구분하거나 품목을 직접 추가해 주세요.':rows.some(r=>!r.kind||!r.group)?'확인 필요 품목의 매입·지출 및 세부 구분을 선택해 주세요.':'원본과 분류·금액을 확인한 뒤 저장해 주세요.');review.scrollIntoView({block:'start'});
}
function reset(){
 release();parsed=null;rows=[];saved=false;
 $('purchase-scan-file').value='';$('purchase-scan-preview').replaceChildren();
 for(const id of ['purchase-scan-text','evidence-merchant','purchase-scan-supplier','purchase-scan-type','purchase-scan-date','purchase-scan-total','purchase-scan-reference','purchase-scan-memo','evidence-settlement'])$(id).value='';$('evidence-card-kind').value='unknown';
 review.hidden=true;$('purchase-scan-save-summary').hidden=true;renderRows();status('');
}
export function startEvidenceScan(optionsContext){
 if(busy||dialog.open)return;context=optionsContext;reset();
 options($('purchase-scan-supplier'),context.suppliers.map(s=>new Option(s.name,String(s.id))),'매입처 선택');
 options($('purchase-scan-type'),Object.entries(documentTypes).map(([id,name])=>new Option(name,id)),'문서 종류 선택');
 $('purchase-scan-date').max=context.today;
 dialog.showModal();$('purchase-scan-scroll').scrollTop=0;refresh();
}
$('purchase-scan-file').onchange=()=>{
 if(busy)return;const f=$('purchase-scan-file').files[0];if(!f)return;
 if(f.size>15*1024*1024||!(f.type.startsWith('image/')||/\.(jpe?g|png|webp|heic|heif|bmp|tiff?)$/i.test(f.name))){status('15MB 이하 사진을 선택해 주세요.');return}
 release();photo=f;url=URL.createObjectURL(f);
 const img=el('img');img.src=url;img.alt='선택한 증빙 사진';$('purchase-scan-preview').replaceChildren(img);
 parsed=null;rows=[];review.hidden=true;$('purchase-scan-text').value='';$('purchase-scan-memo').value='';renderRows();refresh();status('사진 인식하기를 눌러 주세요.');
};
async function scanPhoto(precise=false){
 if(busy||!photo)return;
 const original=$('purchase-scan-text').value;
 if(precise&&original&&!confirm('정밀 재인식은 현재 인식 결과를 다시 구분합니다. 수정한 품목은 다시 확인해 주세요. 계속할까요?'))return;
 lock(true);status(precise?'정밀 재인식 중…':'사진에서 한글과 숫자를 인식하고 있습니다…');
 try{const {recognizePurchasePhoto}=await import('./restaurant-purchase-ocr.js?v=receipt-layout-recovery-02');const text=await recognizePurchasePhoto(photo,context.parties,status,{precise,initialText:original});
  if(precise&&text===original){status('기존 인식 결과를 유지했습니다. 원본과 품목을 직접 확인해 주세요.');return;}
  $('purchase-scan-text').value=text;parse();
 }catch(e){status((e.message||'사진 인식 실패')+' · 원본 문자를 붙여넣거나 직접 입력할 수 있습니다.');}
 finally{lock(false)}
}
$('purchase-scan-run').onclick=()=>scanPhoto(false);
if($('purchase-scan-precise'))$('purchase-scan-precise').onclick=()=>scanPhoto(true);
$('purchase-scan-parse').onclick=()=>{if(!busy)parse()};
$('purchase-scan-text').oninput=refresh;
function refreshAutoClassifications(){
 const merchant=$('evidence-merchant').value;
 for(const r of rows)if(!r.manualClassified)Object.assign(r,classifyEvidenceItem(r.name,merchant,context.records,context.expenseGroups.map(g=>g.name)));
 renderRows();changed();
}
$('purchase-scan-supplier').onchange=()=>{const s=context.suppliers.find(s=>String(s.id)===$('purchase-scan-supplier').value);if(s)$('evidence-merchant').value=s.name;refreshAutoClassifications()};
$('evidence-merchant').onchange=refreshAutoClassifications;
$('purchase-scan-type').onchange=()=>{const t=$('purchase-scan-type').value;$('evidence-settlement').value=t==='card'?'card':t==='cash'?'cash':t?'unpaid':'';changed()};
 $('evidence-settlement').onchange=changed;$('evidence-card-kind').onchange=changed;
 for(const id of ['evidence-merchant','purchase-scan-date','purchase-scan-total','purchase-scan-reference','purchase-scan-memo'])$(id).oninput=changed;
$('evidence-manual').onclick=()=>{if(busy)return;if(review.hidden){review.hidden=false;parsed=null;rows=[blank()];$('evidence-settlement').value='';$('evidence-card-kind').value='unknown';$('purchase-scan-detected').textContent='사진을 보면서 정보를 직접 입력해 주세요.';$('purchase-scan-warnings').replaceChildren();$('purchase-scan-warnings').hidden=true;renderRows();refresh()}review.scrollIntoView({block:'start'})};
const blank=(name='',amount=0)=>({name,kind:'',group:'',unit:'건',quantity:1,unitPrice:amount,amount,reason:'직접 분류 필요'});
$('purchase-scan-add-row').onclick=()=>{if(rows.length<100){rows.push(blank());renderRows();changed()}};
$('purchase-scan-aggregate').onclick=()=>{const n=number('purchase-scan-total');if(!rows.length&&n>0){rows.push(blank('증빙 합계 (품목 미확인)',n));renderRows();changed()}};
$('purchase-scan-vat').onclick=()=>{if(!canAddReceiptVat(rows,parsed,number('purchase-scan-total'))||rows.length>=100)return;rows.push(blank('부가세',parsed.vat));renderRows();changed()};
function close(){if(busy)return;if(!saved&&!review.hidden&&!confirm('저장하지 않은 증빙을 닫을까요?'))return;dialog.close()}
$('purchase-scan-close').onclick=close;
dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
dialog.addEventListener('close',()=>{reset();context=null});
$('purchase-scan-save').onclick=async()=>{
 if(busy||saved||review.hidden||!context)return;
 const d=draft();try{planEvidenceSave(d,context)}catch(e){status(e.message);return}
 lock(true);status('매입·지출 장부에 저장하고 있습니다…');
 try{await context.save(d);saved=true;dialog.close()}
 catch(e){status(e.message||'저장에 실패했습니다. 기존 내역을 확인해 주세요.')}
 finally{lock(false)}
};
