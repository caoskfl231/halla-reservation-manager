import {groups,won,inferGroup,parseReceipt,possibleMatches,validateDraft,registerDemo} from './restaurant-receipt-recognition.js';
const $=id=>document.getElementById(id);
const makeLedger=()=>({
 suppliers:[{id:'halla-butcher',name:'할라축산',aliases:['할라정육점']},{id:'dream',name:'드림(FRC)',aliases:['드림FRC','드림에프알씨']},{id:'drink',name:'대영주류'},{id:'etc',name:'기타'}],
 purchases:[
  {id:'example-halla',supplierId:'halla-butcher',date:'2026-12-20',amount:100000,paid:0,due:100000,rows:[{name:'예시 정육 매입'}]},
  {id:'example-dream',supplierId:'dream',date:'2026-12-20',amount:50000,paid:0,due:50000,rows:[{name:'예시 식자재 매입'}]},
  {id:'example-drink',supplierId:'drink',date:'2026-12-21',amount:38500,paid:0,due:38500,rows:[{name:'예시 주류 매입'}]}
 ],
 accounts:[{id:'bank-kb',name:'국민통장',kind:'bank',balance:1500000},{id:'cash',name:'매장현금',kind:'cash',balance:200000},{id:'card-kb',name:'국민카드',kind:'card',balance:0}],
 payments:[],documents:[],nextId:1
});
const examples={
 statement:'거래명세서\n공급자: 드림(FRC)\n거래일자: 2026-12-23\n\n품명   수량   단위   단가   금액\n감자전분   2   개   3,500   7,000\n상추   1   kg   9,000   9,000\n\n공급가액: 16,000\n부가세: 1,600\n합계금액: 17,600',
 card:'신용카드 매출전표\n가맹점명: 대영주류\n거래일시: 2026.12.23 10:40\n카드: 국민카드\n승인번호: 12345678\n승인금액: 38,500원'
};
let ledger=makeLedger(),photo=null,photoUrl='',rows=[],parsed=null,busy=false,recognitionToken=0;
const typeLabels={statement:'거래명세서',card:'카드영수증',cash:'현금영수증',unknown:'미확인'};
const modeLabels={purchase:'신규 매입', 'purchase-paid':'신규 매입·결제',payment:'기존 매입 지불'};
const num=id=>$(id).value.trim()===''?null:Number($(id).value);
const node=(tag,cls,txt)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(txt!==undefined)el.textContent=txt;return el};
function setStatus(msg,kind=''){$('ocr-status').textContent=msg;$('ocr-status').className='status'+(kind?' '+kind:'')}
function render(){
 const total=ledger.purchases.reduce((s,p)=>s+p.amount,0),paid=ledger.purchases.reduce((s,p)=>s+p.paid,0);
 $('sum-total').textContent=won(total);$('sum-paid').textContent=won(paid);$('sum-due').textContent=won(total-paid);
 $('suppliers').replaceChildren(...ledger.suppliers.map(s=>{
  const el=node('div','supplier'),icon=node('span','supplier-icon','▤'),name=node('div','name',s.name),total=node('strong','',won(ledger.purchases.filter(p=>p.supplierId===s.id).reduce((n,p)=>n+p.due,0)));if(s.id==='halla-butcher')name.append(node('small','','자동연동 전용'));
  total.append(node('small','','미지급금'));el.append(icon,name,total);return el;
 }));
 $('funds').replaceChildren(...ledger.accounts.map(a=>{const el=node('div','fund');el.append(node('span','small',a.name+(a.kind==='card'?' 미결제금':' 잔액')),node('strong','',won(a.balance)));return el}));
 $('count').textContent=ledger.documents.length+'건';
 $('history').replaceChildren(...(ledger.documents.length?ledger.documents.slice().reverse().map(d=>{
  const el=node('article','history-row'),l=node('div','',ledger.suppliers.find(s=>s.id===d.supplierId)?.name||'매입처'),r=node('strong','',won(d.total));
  l.append(node('small','',d.date+' · '+typeLabels[d.type]+' · '+modeLabels[d.mode]));el.append(l,r);return el;
 }):[node('p','small','등록된 테스트 문서가 없습니다.')]));
}
function fillSuppliers(id=''){
 $('supplier').replaceChildren(new Option('매입처 선택',''),...ledger.suppliers.map(s=>new Option(s.name+(s.id==='halla-butcher'?' (자동연동)':''),s.id)),new Option('＋ 신규 매입처 추가','__new__'));
 $('supplier').value=id;$('supplier-new').hidden=id!=='__new__';
}
function currentMode(){return document.querySelector('input[name="mode"]:checked').value}
function fillAccounts(prior=''){
 const method=$('payment-method').value,options=ledger.accounts.filter(a=>a.kind===method);
 $('payment-account').replaceChildren(new Option('실제 결제 장부 선택',''),...options.map(a=>new Option(a.name,a.id)));
 if(options.some(a=>a.id===prior))$('payment-account').value=prior;
}
function updateTargets(prior=''){
 const supplier=$('supplier').value,total=num('doc-total'),date=$('doc-date').value;
 const matches=possibleMatches(ledger.purchases,supplier,date,total);
 $('target').replaceChildren(new Option('기존 매입 선택',''),...matches.map(p=>new Option(p.date+' · '+(p.rows[0]?.name||'매입')+' · 미지급 '+won(p.due),p.id)));
 if(matches.some(p=>p.id===prior))$('target').value=prior;
 else{const exact=matches.filter(p=>p.due===total);if(exact.length===1)$('target').value=exact[0].id;}
 $('target-hint').textContent=matches.length?'미지급금을 넘는 지불은 등록할 수 없습니다.':'해당 매입처·거래일까지 미지급 매입이 없습니다.';
}
function updateMode(){
 const mode=currentMode();$('payment-fields').hidden=mode==='purchase';$('target-label').hidden=mode!=='payment';$('item-section').hidden=mode==='payment';
 if(mode!=='purchase'){const prior=$('payment-account').value;fillAccounts(prior);}
 if(mode==='payment')updateTargets($('target').value);
 updateReview();
}
function draft(){return {type:$('doc-type').value,date:$('doc-date').value,total:num('doc-total'),supply:num('doc-supply'),vat:num('doc-vat'),approval:$('doc-approval').value.trim(),supplierId:$('supplier').value,mode:currentMode(),targetId:$('target').value,paymentMethod:$('payment-method').value,accountId:$('payment-account').value,rows:rows.map(r=>({...r}))}}
function updateReview(){
 if(!parsed)return;const d=draft(),sum=d.rows.reduce((n,r)=>n+Number(r.amount||0),0),diff=Number(d.total||0)-sum;
 $('row-sum').textContent=won(sum);$('row-diff').textContent=(diff>0?'+':'')+won(diff);$('row-diff').className=diff===0?'good':'bad';
 $('add-vat').hidden=!(d.vat>0&&d.supply===sum&&d.total===sum+d.vat);
 const problems=validateDraft(d,ledger);$('review-status').className='status '+(problems.length?'warn':'');
 $('review-status').textContent=problems.length?problems.map(x=>'• '+x).join('\n'):'✓ 등록 조건 확인 완료 · 가상 장부에만 반영됩니다.';
 $('save').disabled=busy||problems.length>0;
}
function renderRows(){
 const list=$('rows');list.replaceChildren();
 if(!rows.length)list.append(node('p','small','상세 품목이 인식되지 않았습니다. 필요하면 품목을 직접 추가해 주세요.'));
 rows.forEach((r,i)=>{
  const box=node('div','data-row'+(r.review?' bad':'')),fields=[
   ['품명','name','text'],['구분','group','select'],['단위','unit','text'],['수량','quantity','number'],['단가','unitPrice','number'],['금액','amount','number']
  ];
  const inputs={};
  fields.forEach(([label,key,type])=>{
   const lab=node('label','',label);let input;
   if(type==='select'){input=document.createElement('select');input.append(...groups.map(v=>new Option(v,v)));}
   else{input=document.createElement('input');input.type=type;if(type==='number'){input.min='0';input.step=key==='quantity'?'any':'1';}else input.maxLength=100;}
   input.value=r[key]??'';inputs[key]=input;lab.append(input);box.append(lab);
   input.oninput=()=>{
    r[key]=type==='number'?(input.value===''?0:Number(input.value)):input.value;
    if(key==='name'){r.group=inferGroup(r.name);inputs.group.value=r.group;}
    if(key==='quantity'||key==='unitPrice'){r.amount=Math.round(r.quantity*r.unitPrice);inputs.amount.value=r.amount;}
    r.review=Math.round(r.quantity*r.unitPrice)!==r.amount;box.classList.toggle('bad',r.review);
    updateReview();
   };
  });
  const del=node('button','','×');del.type='button';del.setAttribute('aria-label','품목 삭제');del.onclick=()=>{rows.splice(i,1);renderRows();updateReview()};box.append(del);list.append(box);
 });
}
function parseText(origin='manual'){
 const raw=$('ocr-text').value.trim();if(!raw){setStatus('인식한 문자를 붙여넣거나 사진을 선택해 주세요.','warn');return}
 parsed=parseReceipt(raw,ledger.suppliers);rows=parsed.rows.map(x=>({...x}));
 $('doc-type').value=parsed.type;$('doc-date').value=parsed.date;$('doc-total').value=parsed.total??'';$('doc-supply').value=parsed.supply??'';$('doc-vat').value=parsed.vat??'';$('doc-approval').value=parsed.approval||'';
 fillSuppliers(parsed.supplierId);$('supplier-detected').textContent=parsed.supplierName?'인식한 이름: '+parsed.supplierName+(parsed.matched?' · 기존 매입처 일치':' · 직접 연결 필요'):'매입처명 확인 필요';
 $('warning-list').replaceChildren(...parsed.warnings.map(w=>node('li','',w)));$('warnings').hidden=!parsed.warnings.length;
 const options=possibleMatches(ledger.purchases,parsed.supplierId,parsed.date,parsed.total);
 let mode='purchase';
 if(parsed.paymentMethod==='card'||parsed.paymentMethod==='cash')mode=options.length&&!rows.length?'payment':options.some(p=>p.due===parsed.total)?'payment':'purchase-paid';
 document.querySelector('input[name="mode"][value="'+mode+'"]').checked=true;
 $('payment-method').value=parsed.paymentMethod==='unpaid'?'card':parsed.paymentMethod;fillAccounts('');
 // Choose a named card only if exact visible account name in the source text; still editable.
 const hit=ledger.accounts.filter(a=>a.kind===$('payment-method').value&&raw.replace(/\s/g,'').includes(a.name.replace(/\s/g,'')));
 if(hit.length===1)$('payment-account').value=hit[0].id;
 $('editor').hidden=false;renderRows();updateMode();
 setStatus(origin==='sample'?'예제 문자로 자동 구분했습니다. 예제 이미지는 확인용이며 실제 사진 OCR 테스트는 사진 인식하기를 이용해 주세요.':origin==='ocr'?'사진에서 글자를 인식했습니다. 문서 종류·금액·품목을 확인해 주세요.':'입력한 문자를 다시 구분했습니다.','');
 $('editor').scrollIntoView({block:'start',behavior:'smooth'});
}
function releasePhoto(){if(photoUrl){URL.revokeObjectURL(photoUrl);photoUrl='';}photo=null}
function setPhoto(file){
 releasePhoto();photo=file;photoUrl=URL.createObjectURL(file);
 const img=node('img');img.src=photoUrl;img.alt='선택한 영수증 또는 거래명세서';$('image-box').replaceChildren(img);$('recognize').disabled=false;
}
async function sample(which){
 if(busy)return;const content=examples[which],canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');canvas.width=1000;canvas.height=which==='statement'?700:520;
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.textBaseline='top';ctx.fillStyle='#25382d';ctx.font='22px sans-serif';ctx.fillText('가상 테스트 문서',56,25);
 const lines=content.split('\n');let y=75;
 lines.forEach((l,i)=>{ctx.font=i===0?'bold 36px "Malgun Gothic", sans-serif':'26px "Malgun Gothic", sans-serif';ctx.fillStyle='#1c2320';ctx.fillText(l,56,y);y+=i===0?64:43;});
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(blob)setPhoto(new File([blob],which+'-sample.png',{type:'image/png'}));$('ocr-text').value=content;parseText('sample');
}
async function prepareImage(file){
 const url=URL.createObjectURL(file),img=new Image();try{img.src=url;await img.decode();const scale=Math.min(3,2600/img.width,4000/img.height),c=document.createElement('canvas');c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);return await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('이미지 변환 실패')),'image/png'));}finally{URL.revokeObjectURL(url)}
}
// Use the same pinned browser-only OCR architecture as the existing bank image recognition.
// The sandboxed frame has no same-origin credentials or access to the parent page.
function runOCR(blob,progress){
 const frame=document.createElement('iframe');frame.hidden=true;frame.setAttribute('sandbox','allow-scripts');
 frame.srcdoc=`<!doctype html><meta charset="utf-8"><script src="https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"><\/script><script>
 onmessage=async e=>{if(e.source!==parent||e.data?.type!=='ocr')return;
 let worker;try{
  if(!globalThis.Tesseract)throw Error('OCR 모듈을 불러오지 못했습니다.');
  worker=await Tesseract.createWorker('kor+eng',1,{cacheMethod:'none',workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',logger:m=>parent.postMessage({type:'progress',status:m.status,progress:m.progress},'*')});
  await worker.setParameters({tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'});
  const result=await worker.recognize(e.data.blob);
  parent.postMessage({type:'result',text:result.data.text},'*');
 }catch(e){parent.postMessage({type:'error',message:String(e.message||e)},'*');}finally{if(worker)await worker.terminate();}
 };<\/script>`;
 return new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>done(Error('사진 인식 시간이 초과되었습니다. 인터넷 연결을 확인하거나 원본 문자를 붙여넣어 주세요.')),120000);
  const done=(error,value)=>{clearTimeout(timeout);window.removeEventListener('message',receive);frame.remove();if(error)reject(error);else resolve(value)};
  const receive=e=>{if(e.source!==frame.contentWindow)return;const d=e.data||{};if(d.type==='progress')progress(d.status,d.progress);else if(d.type==='result')done(null,d.text);else if(d.type==='error')done(Error('사진 인식 모듈 또는 언어 모델을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'));};
  window.addEventListener('message',receive);frame.onload=()=>frame.contentWindow.postMessage({type:'ocr',blob},'*');document.body.append(frame);
 });
}
function resetEditor(){
 releasePhoto();$('photo').value='';$('image-box').replaceChildren(node('span','small','선택한 사진의 미리보기'));$('ocr-text').value='';$('editor').hidden=true;$('recognize').disabled=true;$('save').disabled=true;parsed=null;rows=[];setStatus('사진을 선택하거나 예제 버튼을 눌러 주세요. 사진 인식은 브라우저에서 진행하며 최초 인식 시 인터넷이 필요합니다.');
}
function close(){if(busy)return;$('scan-dialog').close();resetEditor()}
$('launch').onclick=()=>{resetEditor();$('scan-dialog').showModal()};
$('close').onclick=$('cancel').onclick=close;$('scan-dialog').addEventListener('cancel',event=>{event.preventDefault();close()});
$('reset').onclick=()=>{if(confirm('가상 장부를 처음 상태로 되돌릴까요?')){ledger=makeLedger();render();}};
$('photo').onchange=()=>{const f=$('photo').files[0];if(!f)return;if(f.size>15*1024*1024||!f.type.startsWith('image/')){setStatus('JPG, PNG, WEBP 등 15MB 이하의 이미지 파일을 선택해 주세요.','warn');return;}setPhoto(f);$('ocr-text').value='';$('editor').hidden=true;parsed=null;rows=[];$('save').disabled=true;setStatus('사진을 선택했습니다. 사진 인식하기를 눌러 주세요.');};
$('recognize').onclick=async()=>{
 if(busy||!photo)return;busy=true;const token=++recognitionToken;
 for(const id of ['recognize','photo','sample-statement','sample-card','parse','close','cancel','save'])$(id).disabled=true;
 $('editor').hidden=true;parsed=null;setStatus('사진을 인식하는 중입니다. 최초 한글 언어 모델 로딩에 시간이 걸립니다…');
 try{const image=await prepareImage(photo),text=await runOCR(image,(status,p)=>{if(token===recognitionToken)setStatus('사진 인식 중… '+(Number.isFinite(p)?Math.round(p*100)+'%':''));});
  if(!text?.trim())throw Error('글자를 인식하지 못했습니다. 더 선명한 이미지로 다시 시도하거나 문자를 붙여넣어 주세요.');
  $('ocr-text').value=text;parseText('ocr');
 }catch(e){setStatus(e.message,'error');}
 finally{busy=false;for(const id of ['recognize','photo','sample-statement','sample-card','parse','close','cancel'])$(id).disabled=false;updateReview();}
};
$('sample-statement').onclick=()=>sample('statement');$('sample-card').onclick=()=>sample('card');$('parse').onclick=()=>parseText();
$('supplier').onchange=()=>{$('supplier-new').hidden=$('supplier').value!=='__new__';updateTargets();updateReview()};
$('supplier-add').onclick=()=>{const name=$('supplier-name').value.trim();if(!name||ledger.suppliers.some(s=>s.name.toLowerCase()===name.toLowerCase())||/^할라(?:축산|정육)/.test(name)){alert('외부 매입처명 또는 중복 여부를 확인해 주세요.');return;}const id='supplier-'+ledger.nextId++;ledger.suppliers.push({id,name});fillSuppliers(id);$('supplier-name').value='';render();updateMode()};
$('doc-total').oninput=()=>{updateTargets($('target').value);updateReview()};$('doc-date').onchange=()=>{updateTargets($('target').value);updateReview()};
for(const id of ['doc-type','doc-supply','doc-vat','doc-approval','target','payment-account'])$(id).oninput=updateReview;
document.querySelectorAll('input[name="mode"]').forEach(r=>r.onchange=updateMode);
$('payment-method').onchange=()=>{fillAccounts();updateReview()};
$('add-row').onclick=()=>{rows.push({name:'',group:'기타',unit:'개',quantity:1,unitPrice:0,amount:0});renderRows();updateReview()};
$('add-vat').onclick=()=>{const vat=num('doc-vat');if(vat>0){rows.push({name:'부가세',group:'부가세',unit:'식',quantity:1,unitPrice:vat,amount:vat});renderRows();updateReview()}};
$('save').onclick=()=>{if(busy)return;try{ledger=registerDemo(draft(),ledger);render();close();$('history').scrollIntoView({block:'nearest',behavior:'smooth'})}catch(e){$('review-status').textContent=e.message;$('review-status').className='status error'}};
render();
