import {won,today,el,fillAccountSelect,loadFunds,fundWrite} from './restaurant-fund-api.js?v=receipt-sync-01';
const $=id=>document.getElementById(id);
const dialog=$('bank-scan'), list=$('scan-list'), status=$('scan-status');
let busy=false,db,parties=[],items=[],books=[],transactions=[];
const types={sales:'매출처 수금',purchase:'매입처 지불',expense:'지출처 · 지출 등록',transfer:'계좌이체·카드 납부',in:'기타 입금',out:'기타 출금'};
const numberOf=s=>/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s)?Number(s.replaceAll(',','')):NaN;
export function parseBank(text){
 let reverse=false;
 const result=[];
 for(const line of text.split(/\r?\n/)){
  const flat=line.replace(/\s/g,'');
  if(flat.includes('출금')&&flat.includes('입금')&&!/20\d\d[./-]/.test(flat)){
   reverse=flat.indexOf('입금')<flat.indexOf('출금');continue;
  }
  const m=line.trim().match(/^(20\d\d)\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{1,2})\s*(\d{1,2}\s*:\s*\d\d(?:\s*:\s*\d\d)?)?\s*(.*)$/);
  if(!m)continue;
  const date=[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-');
  const time=(m[4]||'').replace(/\s/g,'');
  const rest=m[5].replace(/(\d)\s*,\s*(?=\d)/g,'$1,').replace(/원(?=\s|$)/g,'').trim();
  const single=rest.match(/^(.*?)\s*(입금|출금)\s*([\d,]+)$/);
  if(single&&numberOf(single[3])>0){
   result.push({date,time,name:single[1],amount:numberOf(single[3]),kind:single[2]==='입금'?'in':'out'});continue;
  }
  const parts=rest.match(/^(.+?)\s+([\d,]+)\s+([\d,]+)$/);
  let kind='',amount='',name=rest;
  if(parts){
   name=parts[1].trim();
   const out=numberOf(parts[reverse?3:2]),inc=numberOf(parts[reverse?2:3]);
   if(out>0&&inc===0){kind='out';amount=out}
   if(inc>0&&out===0){kind='in';amount=inc}
  }
  result.push({date,time,name,kind,amount});
 }
 return result;
}
function runOCR(files){
 // Isolate the recognition library from the authenticated page and its storage.
 const frame=document.createElement('iframe');
 frame.hidden=true;frame.setAttribute('sandbox','allow-scripts');
 frame.srcdoc='<script src="https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"></script><script>onmessage=async e=>{if(e.source!==parent)return;try{const worker=await Tesseract.createWorker("kor+eng",1,{cacheMethod:"none",workerPath:"https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js"});await worker.setParameters({tessedit_pageseg_mode:"6",preserve_interword_spaces:"1"});let text="";for(const file of e.data){const result=await worker.recognize(file);text+=result.data.text+"\\n"}await worker.terminate();parent.postMessage({text},"*")}catch{parent.postMessage({error:true},"*")}}</script>';
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>finish(),150000);
  function finish(value){
   clearTimeout(timer);window.removeEventListener('message',receive);frame.remove();
   if(typeof value==='string'&&value.trim())resolve(value);
   else reject(Error('인식하지 못했습니다. 표의 글자를 복사해 붙여넣거나 직접 입력해 주세요.'));
  }
  function receive(event){if(event.source===frame.contentWindow)finish(event.data?.text)}
  window.addEventListener('message',receive);
  frame.onload=()=>frame.contentWindow.postMessage(files,'*');
  document.body.append(frame);
 });
}
async function enlarge(file){
 const image=new Image(),url=URL.createObjectURL(file);
 try{
  image.src=url;await image.decode();
  const c=document.createElement('canvas'),scale=Math.min(4,3000/image.width,4500/image.height);
  c.width=image.width*scale;c.height=image.height*scale;
  const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(image,0,0,c.width,c.height);
  return await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('사진을 줄여 주세요.'))));
 }finally{URL.revokeObjectURL(url)}
}
function lock(value){
 busy=value;$('scan-fields').disabled=value;$('scan-save').disabled=value;$('scan-close').disabled=value;
}
async function images(files){
 if(busy||!files.length)return;
 if(files.length>5){status.textContent='사진은 한 번에 5장까지 선택해 주세요.';return}
 lock(true);status.textContent='기기에서 거래를 읽고 있습니다. 처음에는 언어 파일을 내려받습니다.';
 try{
  const prepared=[];
  for(const file of files)prepared.push(await enlarge(file));
  const text=await runOCR(prepared);
  $('scan-text').value=text;
  addText();
 }catch(e){status.textContent=e.message}finally{lock(false);$('scan-files').value=''}
}
function addText(){
 const rows=parseBank($('scan-text').value);
 rows.forEach(addRow);
 status.textContent=rows.length?rows.length+'건 추가 · 원본과 날짜, 입출금 방향, 금액을 대조한 뒤 선택하세요.':'거래일시와 거래처, 출금액, 입금액 순으로 붙여넣거나 직접 추가하세요.';
}
function addRow(r){
 const row=el('article','','scan-row');
 row.innerHTML='<label class="scan-check"><input type="checkbox"> 등록 선택</label><button type="button">제외</button><label>거래일<input type="date" required></label><label>금액(원)<input type="number" inputmode="numeric" required min="1" max="999999999999"></label><label>입출금<select required><option value="">확인 필요</option><option value="in">입금</option><option value="out">출금</option></select></label><label>연결 구분<select required></select></label><label class="wide">거래처·보낸 분<input required maxlength="160"></label><label class="wide">등록된 거래처 선택<select></select></label><label class="wide">지출 항목 또는 기존 미결제 지출<select></select></label><label class="wide">상대 장부<select></select></label><label class="wide">메모<input maxlength="300"></label><small class="wide"></small>';
 const [check,date,amount,name,memo]=row.querySelectorAll('input');
 const [kind,type,party,item,other]=row.querySelectorAll('select');
 const note=row.querySelector('small');
 date.max=today();date.value=r.date;amount.value=r.amount;kind.value=r.kind;name.value=r.name;memo.value=r.time||'';
 row.querySelector('button').onclick=()=>row.remove();
 const id=crypto.randomUUID();
 function destinations(){
  fillAccountSelect(other,books.filter(a=>a.id!==$('scan-account').value&&(kind.value==='out'||a.kind!=='card')));
 }
 function refresh(){
  const code=type.value,move=code==='transfer';
  other.parentElement.hidden=!move;other.required=move;
  destinations();
  item.parentElement.hidden=code!=='expense';item.required=code==='expense';
  item.replaceChildren(new Option('선택해 주세요',''));
  if(code==='expense'){
   transactions.forEach((t,i)=>{
    if(t.category!=='expense'||!Array.isArray(t.expensePayments))return;
    const due=remaining(t);
    if(due>0)item.add(new Option('미결제 · '+t.date+' '+(t.supplierName||'')+' '+t.itemName+' '+won(due),'old:'+i));
   });
   items.forEach((v,i)=>item.add(new Option('신규 · '+v.group+' / '+v.name,'new:'+i)));
  }
  const show=['purchase','sales','expense'].includes(code);
  party.parentElement.hidden=!show;
  party.replaceChildren(new Option('직접 입력 또는 선택',''));
  if(show)parties.forEach((p,i)=>{if(!p.category||p.category===code)party.add(new Option(p.name+(p.group?' · '+p.group:''),String(i)))});
  if(show){
   const exact=parties.filter(p=>p.name.trim()===name.value.trim());
   if(exact.length===1)party.value=String(parties.indexOf(exact[0]));
  }
  note.textContent=code==='expense'?'선택한 지출에 결제와 출금을 함께 반영합니다.':show?'거래처와 입출금을 연결합니다. 매출·매입 원금은 그대로 유지됩니다.':'';
 }
 party.onchange=()=>{if(party.value!=='')name.value=parties[party.value].name};
 name.oninput=()=>party.value='';
 kind.onchange=()=>{
  type.replaceChildren(new Option('선택 필요',''));
  if(kind.value)for(const k of kind.value==='in'?['sales','transfer','in']:['purchase','expense','transfer','out'])type.add(new Option(types[k],k));
  refresh();
 };
 type.onchange=refresh;kind.onchange();
 row.refresh=destinations;
 row.read=()=>{
  if(!check.checked||check.disabled)return;
  for(const field of row.querySelectorAll('input,select'))if(!field.reportValidity())throw Error('선택한 거래의 입력값을 확인하세요.');
  const p=party.value!==''?parties[party.value]:null;
  if(!name.value.trim())throw Error('거래처를 확인하세요.');
  return {row,id,kind:kind.value,code:type.value,amount:Number(amount.value),date:date.value,name:name.value.trim(),partyId:p?.id||null,memo:memo.value.trim(),item:item.value,other:other.value};
 };
 row.done=()=>{check.checked=false;for(const field of row.querySelectorAll('input,select,button'))field.disabled=true;note.textContent='저장 완료';row.classList.add('saved')};
 list.append(row);
}
function remaining(t){return Number(t.amount)-Number(t.priorPaid||0)-t.expensePayments.reduce((sum,p)=>sum+Number(p.amount),0)}

function payload(r,account){
 const move=r.code==='transfer',reverse=move&&r.kind==='in';
 return {id:r.id,kind:move?'transfer':r.kind,account_id:reverse?r.other:account,to_account_id:move?(reverse?account:r.other):null,
 date:r.date,amount:r.amount,restaurantPayee:/할라축산/.test(r.name.replace(/\s/g,''))?'butcher':'',
 memo:[types[r.code],r.name,r.memo].filter(Boolean).join(' · '),
 bankParty:{category:r.code,id:r.partyId,name:r.name}};
}
function duplicate(entries,r,account){
 return entries.some(e=>!e.cancelled_at&&e.date===r.date&&Number(e.amount)===r.amount&&(
  (e.account_id===account&&(e.kind==='in'?'in':'out')===r.kind)||
  (e.to_account_id===account&&r.kind==='in')||
  (e.linked_source==='butcher'&&r.kind==='out'&&/할라축산/.test(r.name.replace(/\s/g,'')))));
}
async function expense(r,a,data){
 const [mode,index]=r.item.split(':');
 const pay={id:r.id,amount:r.amount,date:r.date,account:a.id,kind:a.kind,restaurantPayee:data.restaurantPayee,bankParty:data.bankParty};
 if(mode==='old'){
  const t=transactions[index];
  if(r.amount>remaining(t))throw Error('기존 지출의 미결제액을 초과합니다.');
  if(t.supplierName&&t.supplierName!==r.name&&!confirm(t.supplierName+'의 지출에 '+r.name+' 거래를 연결할까요?'))throw Error('연결할 지출을 확인하세요.');
  const updated={...t,supplierName:t.supplierName||r.name,expensePayments:[...t.expensePayments,pay],memo:[t.memo,r.name,r.memo].filter(Boolean).join(' · ')};
  updated.paymentMethod=[...new Set(updated.expensePayments.map(p=>({bank:'계좌이체',cash:'현금',card:'카드'})[p.kind]))].join(' · ');
  await db.updateTransaction(updated);transactions[index]=updated;
 }else{
  const v=items[index];
  await db.addTransaction({date:r.date,type:'expense',category:'expense',expenseGroup:v.group,expenseItemCode:v.code,expenseItemName:v.name,itemName:v.name,supplierName:r.name,amount:r.amount,paymentMethod:a.kind==='cash'?'현금':'계좌이체',expensePayments:[pay],memo:[r.name,r.memo].filter(Boolean).join(' · '),source:'restaurant-expenses'});
 }
 return loadFunds();
}
export async function startScan(snapshot,commit){
 if(dialog.open||busy)return;
 books=snapshot.accounts.filter(a=>!a.archived);
 fillAccountSelect($('scan-account'),books.filter(a=>a.kind!=='card'));
 list.replaceChildren();$('scan-text').value='';status.textContent='거래처를 불러오는 중입니다.';
 dialog.showModal();lock(true);
 try{
  db=await import('./db.js?v=app-20261018-working-mobile-02');
  const [records,customers,saved]=await Promise.all([db.getTransactions(),db.getCustomers().catch(()=>[]),db.getCashflowItems()]);
  transactions=records;
  const map=new Map(defaults.map(v=>[v.code,v]));
  for(const v of saved)if(v.source==='restaurant-expense-items')map.set(v.code,v);
  items=[...map.values()].filter(v=>!v.archived);
  parties=customers.filter(c=>c.name&&!c.archived).map(c=>({name:c.name,id:c.id,group:c.group}));
  const names=new Set(parties.map(p=>p.name));
  for(const t of records)if(t.supplierName&&!names.has(t.supplierName)){
   parties.push({name:t.supplierName,id:t.supplierId});names.add(t.supplierName);
  }
  status.textContent='';
 }catch(e){db=null;items=[];transactions=[];parties=[];status.textContent='거래처 목록을 불러오지 못했습니다. 직접 입력할 수 있습니다. '+e.message}
 finally{lock(false)}
 $('scan-save').onclick=async()=>{
  if(busy)return;
  let done=0;
  try{
   const account=$('scan-account').value,a=books.find(v=>v.id===account);
   if(!a)throw Error('거래를 가져올 통장을 선택하세요.');
   const rows=Array.from(list.children,row=>row.read()).filter(Boolean);
   if(!rows.length)throw Error('등록할 거래에 체크하세요.');
   lock(true);status.textContent='중복 확인 중…';
   let current=await loadFunds();commit(current);
   const seen=[...current.entries];
   for(const r of rows){
    if(duplicate(seen,r,account)){
     r.row.querySelector('small').textContent='중복 의심 · 기존 거래와 비교해 주세요.';
     r.row.scrollIntoView({block:'center'});
     throw Error(r.date+' '+r.name+' '+won(r.amount)+' · 같은 날짜와 금액의 거래가 있습니다. 중복 여부를 확인하고 선택을 해제하세요.');
    }
    seen.push(payload(r,account));
   }
   const sum=kind=>won(rows.filter(r=>r.kind===kind).reduce((n,r)=>n+r.amount,0));
   if(!confirm(a.name+' · '+rows.length+'건\n입금 '+sum('in')+' / 출금 '+sum('out')+'\n확인한 거래를 장부에 저장할까요?')){status.textContent='저장하지 않았습니다.';return}
   for(const r of rows){
    const data=payload(r,account);
    current=r.code==='expense'?await expense(r,a,data):await fundWrite('post',data);
    r.row.done();done++;commit(current);
   }
   status.textContent=done+'건 저장 완료';
  }catch(e){status.textContent=(done?done+'건 저장 후 중단 · ':'')+e.message}
  finally{lock(false)}
 };
}
$('scan-files').onchange=e=>images([...e.target.files]);
dialog.addEventListener('paste',e=>{
 const files=[...e.clipboardData.files].filter(f=>f.type.startsWith('image/'));
 if(files.length){e.preventDefault();images(files)}
});
$('scan-account').onchange=()=>{for(const row of list.children)if(!row.classList.contains('saved'))row.refresh()};
$('scan-parse').onclick=addText;
$('scan-manual').onclick=()=>addRow({date:today(),amount:'',kind:'',name:''});
function canClose(){
 return !busy&&(!list.querySelector('.scan-row:not(.saved)')||confirm('저장하지 않은 인식 내역을 닫을까요?'));
}
dialog.addEventListener('cancel',e=>{if(!canClose())e.preventDefault()});
$('scan-close').onclick=()=>{if(canClose())dialog.close()};
dialog.onclose=()=>{list.replaceChildren();$('scan-text').value='';$('scan-files').value='';$('scan-save').onclick=null};
const defaults=[['인건비','직원급여'],['인건비','일당'],['임대료','월세'],['임대료','관리비'],['공과금','전기요금'],['공과금','수도요금'],['공과금','가스요금'],['소모품','세제'],['소모품','휴지'],['소모품','청소용품']].map(([group,name],i)=>({code:'restaurant-expense-default-'+i,group,name,source:'restaurant-expense-items'}));
