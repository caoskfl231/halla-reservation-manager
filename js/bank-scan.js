import {isPersonalFundAccount,personalFundingSuggestion,personalTransferLabel,personalTransferCounterpart} from './restaurant-capital-calc.js?v=capital-01-personal-01';
import {mappedAccount,routeCardRows} from './restaurant-card-mapping.js?v=1';
import {cardApprovalKey,cardGroups,cardDuplicate,cardReceiptCandidates,cardCategory,cardBillWithdrawal,pendingCardRows,merchantKey,cardPossibleGenericReceipt} from './restaurant-card-import.js?v=pending-02';
import {paidUnlinked,receiptLinkable,linkPaidReceipt} from './restaurant-receipt-payment.js?v=1';
import {won,today,el,fillAccountSelect,loadFunds,fundWrite} from './restaurant-fund-api.js?v=card-mapping-01';
import {bankScanTypes as types,bankScanCategories as categories,codesForKind,bankScanMetadata,bankScanDescription,normalizedParty,summarizeBankRows,bankScanItem,bankScanMemo,expenseGroupChoices,expenseItemSuggestions,newScannedExpense,defaultExpenseItems} from './bank-scan-categories.js?v=online-purchase-01-contribution-01';
import {hallaSupplier,isHallaSupplier,purchaseChoices,purchaseDue,purchasePayload,validatePurchaseBatch,purchaseGroupChoices,purchaseItemSuggestions,purchaseScanMetadata} from './restaurant-bank-purchase.js?v=category-catalog-01';
const $=id=>document.getElementById(id);
const dialog=$('bank-scan'), list=$('scan-list'), status=$('scan-status');
let busy=false,db,fundState,parties=[],items=[],books=[],transactions=[],expenseGroups=[],archivedExpenseGroups=new Set(),scanEntries=[],flowFilter='all';
let manualCostEntry=false;
export function historicalScanNote(date,source,destination){
 const before=a=>!!(date&&a?.opening_date&&date<a.opening_date);
 const earlier=[source,destination].filter(before);
 if(!earlier.length)return '';
 if(destination&&earlier.length===1)return '시작일 이전 거래 · '+earlier[0].name+' 잔액에서만 제외';
 return '시작일 이전 거래 · 등록 가능, 현재 잔액에서 제외';
}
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
let files=[],pasted='',urls=[],cardSheet=null,cardMapControls=[],cardSkipped=new Set(),cardReview=false,reviewNotice='',scanMethod='file';
const isSpreadsheet=file=>/\.(xlsx|xls|csv)$/i.test(file.name||'');
const isPicture=file=>file.type.startsWith('image/')||/\.(png|jpe?g|webp|bmp|gif|heic|heif|tiff?)$/i.test(file.name||'');
function readSpreadsheet(file){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./bank-spreadsheet-worker.js?v=bank-time-duplicate-01-paste-01',import.meta.url));
  const timer=setTimeout(()=>finish(null,'엑셀 인식 시간이 초과되었습니다. 파일을 나누어 다시 시도해 주세요.'),45000);
  function finish(result,error){
   clearTimeout(timer);worker.terminate();
   if(error)reject(Error(error));else resolve(result);
  }
  worker.onmessage=e=>finish(e.data.result,e.data.error);
  worker.onerror=()=>finish(null,'엑셀 인식 모듈을 열 수 없습니다. 새로고침 후 다시 시도해 주세요.');
  worker.postMessage(file);
 });
}
function lock(value){
 busy=value;
 for(const key of ['scan-fields','scan-save','scan-run','scan-close'])$(key).disabled=value;
 for(const key of ['scan-exclude-duplicates','scan-restore-duplicates'])$(key).disabled=value;
}
function stage(review){
 dialog.classList.toggle('scan-reviewing',review);
 $('scan-first').hidden=$('scan-run').hidden=review;
 $('scan-review').hidden=$('scan-save').hidden=!review;
 $('scan-title').textContent=review?(manualCostEntry?'매입·지출 등록':'거래 확인'):'거래 인식';
 $('scan-scroll').scrollTop=0;
 flowFilter='all';updateCount();
 status.textContent='';
}
const scanMethods={
 file:{label:'＋ 파일 선택',hint:'통장·카드 엑셀 또는 CSV 파일 1개',accept:'.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv'},
 photo:{label:'＋ 사진 선택',hint:'통장 거래내역 사진 최대 5장',accept:'image/*,.jpg,.jpeg,.png,.webp,.heic,.heif,.bmp,.gif,.tiff'},
 paste:{label:'',hint:'',accept:''}
};
function setScanMethod(method){
 if(!Object.hasOwn(scanMethods,method))return;
 scanMethod=method;$('scan-method').value=method;
 $('scan-upload').hidden=method==='paste';$('scan-paste-panel').hidden=method!=='paste';
 const input=$('scan-files');input.accept=scanMethods[method].accept;input.multiple=method==='photo';
 $('scan-file-label').textContent=scanMethods[method].label;$('scan-file-hint').textContent=scanMethods[method].hint;
}
// Without headers, only explicitly labelled amounts can be auto-classified.
function parsePastedLines(text){
 const rows=[];
 for(const line of text.split(/\r?\n/)){
  const [r]=parseBank(line);
  if(!r)continue;
  if(!/\s(?:입금|출금)\s+[\d,]+\s*(?:원)?\s*$/.test(line)){
   r.kind='';r.amount='';r.memo='원본 확인 필요: '+line.trim().slice(0,250);
  }
  rows.push(r);
  if(rows.length>1000)throw Error('한 번에 최대 1,000건을 인식할 수 있습니다. 거래내역을 나누어 붙여넣으세요.');
 }
 return rows;
}
function prepare(selected,text=''){
 if(busy||$('scan-first').hidden)return;
 urls.forEach(u=>URL.revokeObjectURL(u));urls=[];
 const preview=$('scan-preview');preview.replaceChildren();
 files=[];pasted='';cardSheet=null;cardMapControls=[];cardSkipped=new Set();cardReview=false;reviewNotice='';$('scan-card-mappings').hidden=true;$('scan-card-mappings').replaceChildren();$('scan-run').textContent='인식하기';status.textContent='';
 $('scan-paste-text').value=text;
 const sheets=selected.filter(isSpreadsheet);
 if(text)setScanMethod('paste');else if(selected.length)setScanMethod(sheets.length?'file':'photo');else setScanMethod(scanMethod);
 if(sheets.length&&(selected.length!==1)){status.textContent='엑셀은 한 번에 파일 1개만 선택하고 사진과 따로 인식해 주세요.';return}
 if(sheets.length&&sheets[0].size>15*1024*1024){status.textContent='엑셀 파일은 최대 15MB까지 선택할 수 있습니다.';return}
 if(!sheets.length&&selected.some(file=>!isPicture(file))){status.textContent='엑셀(.xlsx, .xls, .csv) 또는 사진 파일을 선택해 주세요.';return}
 if(selected.length>5){status.textContent='사진은 최대 5장까지 선택하세요.';return}
 files=selected;pasted=text;
 for(const file of files){
  if(isSpreadsheet(file)){
   const info=el('div','','scan-spreadsheet-file');
   info.append(el('b',file.name),el('small','엑셀 거래내역 · '+Math.max(1,Math.round(file.size/1024))+' KB'));
   preview.append(info);
  }else{
   const img=el('img','');img.alt='거래내역 미리보기';
   img.src=URL.createObjectURL(file);urls.push(img.src);preview.append(img);
  }
 }
 if(files.length)$('scan-file-label').textContent=sheets.length?'파일 1개 · 다시 선택':'사진 '+files.length+'장 · 다시 선택';
}
// Explicit first-time mapping; the database persists it for every device.
function showCardMappings(rows){
 const panel=$('scan-card-mappings');panel.hidden=false;panel.replaceChildren();
 panel.append(el('h3','카드 장부 연결'),el('small','처음 발견한 카드는 한 번만 연결하세요. 체크카드는 통장 출금으로 등록합니다. 같은 끝번호의 서로 다른 카드는 파일을 구분해 주세요.'));
 cardMapControls=[];
 for(const g of cardGroups(rows)){
  if(!/^\d{4}$/.test(g.last4))continue;
  const entry=(fundState.card_mappings||[]).find(m=>m.last4===g.last4);
  const mapped=mappedAccount(g.last4,fundState.card_mappings,books);
  const box=el('div','','scan-row'),title=el('strong','끝번호 '+g.last4+' · '+g.count+'건 · '+won(g.amount),'wide');
  const select=el('select'),field=el('label','','wide');field.append(document.createTextNode('연결 장부'),select);
  select.add(new Option('장부를 선택해 주세요',''));
  for(const a of books.filter(a=>['card','bank'].includes(a.kind)))select.add(new Option(a.name+(a.kind==='card'?' · 신용카드':' · 체크카드(통장)'),String(a.id)));
  select.add(new Option('새 신용카드 장부 만들기','new'));
  select.add(new Option('이번에는 제외','skip'));
  select.value=cardSkipped.has(g.last4)?'skip':mapped?String(mapped.id):'';
  const name=el('input');name.maxLength=100;name.placeholder='예: 국민카드 '+g.last4;
  const date=el('input');date.type='date';date.max=today();date.value=rows.filter(r=>r.cardLast4===g.last4&&r.date<=today()).map(r=>r.date).sort()[0]||today();
  const balance=el('input');balance.type='number';balance.min='0';balance.step='1';balance.placeholder='기존 카드 미결제금 (없으면 0)';
  const newFields=el('div','','wide');
  for(const [hint,control] of [['새 장부 이름',name],['장부 시작일',date],['시작 미결제금(원)',balance]]){const l=el('label','','wide');l.append(document.createTextNode(hint),control);newFields.append(l)}
  const refresh=()=>{newFields.hidden=select.value!=='new'};select.onchange=refresh;refresh();
  box.append(title,field,newFields);panel.append(box);
  if(mapped)box.append(el('small','등록된 연결 · '+mapped.name,'wide'));
  else if(entry)box.append(el('small','기존 장부가 사용 중지되었거나 종류가 바뀌었습니다. 연결을 확인해 주세요.','wide'));
  cardMapControls.push({g,entry,select,name,date,balance});
 }
 $('scan-run').textContent='연결 확인 · 거래 인식';
}
async function saveCardMappings(){
 const mappings=[],skipped=new Set();
 for(const c of cardMapControls){
  const {g,entry,select,name,date,balance}=c;
  if(!select.value){select.focus();throw Error('끝번호 '+g.last4+'의 장부를 선택하세요.')}
  if(select.value==='skip'){skipped.add(g.last4);continue}
  if(entry&&select.value===String(entry.account_id)&&mappedAccount(g.last4,[entry],books))continue;
  const m={last4:g.last4,expected_account:entry?.account_id||null};
  if(select.value==='new'){
   if(!name.value.trim()||!date.value||date.value>today()||balance.value===''||!Number.isSafeInteger(Number(balance.value))||Number(balance.value)<0)throw Error('끝번호 '+g.last4+' 새 장부의 이름·시작일·시작 미결제금을 확인하세요.');
   m.account_id=crypto.randomUUID();m.new_account={id:m.account_id,name:name.value.trim(),kind:'card',opening_date:date.value,opening_balance:-Number(balance.value)};
  }else m.account_id=select.value;
  mappings.push(m);
 }
 if(mappings.length){
  if(!confirm('카드 끝번호 '+mappings.length+'개의 장부 연결을 저장하시겠습니까? 카드 사용내역은 다음 화면에서 확인 후 저장됩니다.'))throw Error('카드 연결을 저장하지 않았습니다.');
  fundState=await fundWrite('card_map',{mappings});books=fundState.accounts.filter(a=>!a.archived);scanEntries=fundState.entries||[];scanCommit(fundState);
  mountScanAccounts(books);
 }
 cardSkipped=skipped;
}
let scanCommit=()=>{};
$('scan-run').onclick=async()=>{
 if(busy)return;
 const account=books.find(a=>a.id===$('scan-account').value);
 if(!files.length&&!pasted.trim()){status.textContent=!account?'통장·현금 거래는 장부를 선택하세요. 카드 승인내역은 파일을 선택하세요.':scanMethod==='paste'?'복사한 거래내역을 입력창에 붙여넣으세요.':scanMethod==='photo'?'사진을 선택해 주세요.':'엑셀 또는 CSV 파일을 선택해 주세요.';return}
 if(pasted.length>1000000){status.textContent='한 번에 최대 100만 글자를 붙여넣을 수 있습니다. 거래내역을 나누어 복사해 주세요.';return}
 lock(true);status.textContent='거래내역을 인식하고 있습니다…';
 try{
  let rows,sheetInfo;
  if(files.length===1&&isSpreadsheet(files[0])){
   sheetInfo=cardSheet||await readSpreadsheet(files[0]);rows=sheetInfo.rows;
   const cardFile=rows.some(r=>r.source==='cardApproval');
   if(cardFile){
    if(rows.some(r=>r.source!=='cardApproval'))throw Error('통장 내역과 카드 승인내역은 파일을 구분해 주세요.');
    const first=!cardSheet;cardSheet=sheetInfo;
    if(first){
     fundState=await loadFunds();scanCommit(fundState);books=fundState.accounts.filter(a=>!a.archived);scanEntries=fundState.entries||[];
     const routing=routeCardRows(rows,fundState.card_mappings,books);
     if(routing.unmapped.length){showCardMappings(rows);status.textContent='새 카드 끝번호를 장부에 한 번만 연결해 주세요.';return}
    }else if(!$('scan-card-mappings').hidden)await saveCardMappings();
    const routing=routeCardRows(rows,fundState.card_mappings,books,cardSkipped);
    if(routing.unmapped.length){showCardMappings(rows);throw Error('연결되지 않은 카드가 있습니다. 장부를 확인하세요.')}
    rows=routing.ready;cardReview=true;
    reviewNotice=[routing.debit.length?'체크카드 '+routing.debit.length+'건은 통장 거래로 등록':null,routing.invalid.length?'끝번호 불명확 '+routing.invalid.length+'건 제외':null,routing.excluded.length?'선택 제외 '+routing.excluded.length+'건':null].filter(Boolean).join(' · ');
    if(!rows.length){showCardMappings(cardSheet.rows);throw Error(reviewNotice||'등록할 신용카드 승인내역이 없습니다.')}
   }else{
    if(!account)throw Error('통장 거래를 가져올 장부를 선택하세요.');
    if(account.kind==='card')throw Error('통장 거래내역은 은행 또는 현금 장부에 입력해 주세요. 신용카드 장부에는 카드 승인내역 엑셀을 사용하세요.');
   }
  }else{
   if(!account)throw Error('거래를 가져올 장부를 선택하세요.');
   if(account.kind==='card')throw Error('신용카드 장부는 카드 승인내역 엑셀 파일을 선택해 주세요.');
   if(pasted){
    if(pasted.includes('\t')){sheetInfo=await readSpreadsheet({pastedText:pasted});rows=sheetInfo.rows;}
    else rows=parsePastedLines(pasted);
   }else{
    const prepared=[];
    for(const file of files)prepared.push(await enlarge(file));
    rows=parseBank(await runOCR(prepared));
   }
  }
  if(!rows.length)throw Error('거래를 찾지 못했습니다. 날짜와 입출금액이 보이는 사진이나 엑셀 파일을 선택하거나 표를 붙여넣으세요.');
  list.replaceChildren();
  const warning=await loadChoices();
  rows.forEach(addRow);
  $('scan-book').textContent=cardReview?'신용카드 자동 분류':account.name;
  $('scan-manual').hidden=cardReview;
  $('scan-card-info').hidden=!cardReview||!reviewNotice;$('scan-card-info').textContent=reviewNotice;
  stage(true);
  const notices=[rows.length+'건 인식 · 저장할 거래를 선택해 주세요.'];
  if(!cardReview&&isPersonalFundAccount(account))notices.push('개인 장부 · 식당 보유자금 제외 · 개인 거래는 선택하지 마세요.');
  if(cardReview){notices.push(new Set(rows.map(r=>r.cardLast4)).size+'개 카드 · 기존 증빙과 대조 후 선택 · 불명확한 거래는 미분류로 저장 가능');if(reviewNotice)notices.push(reviewNotice);}
  if(sheetInfo||pasted){
   const review=rows.filter(r=>!r.name||!r.kind||!r.amount||r.date>today()).length;
   if(review)notices.push(review+'건 정보 확인 필요');
   if(sheetInfo?.skipped)notices.push('날짜를 읽지 못한 '+sheetInfo.skipped+'행 제외');
   if(sheetInfo?.unrecognizedSheets)notices.push('거래 표로 인식하지 못한 시트 '+sheetInfo.unrecognizedSheets+'개 제외');
  }
  const initial=reviewRows();
  const duplicateCount=initial.filter(r=>r.duplicate).length;
  if(duplicateCount)notices.push('중복 의심 '+duplicateCount+'건은 선택 제외됨');
  if(warning)notices.push(warning);
  status.textContent=notices.join(' · ');
 }catch(e){status.textContent=e.message}finally{lock(false);updateCount()}
};
$('scan-back').onclick=()=>{if(canClose()){list.replaceChildren();stage(false);if(cardSheet)showCardMappings(cardSheet.rows)}};
// Bank exports can have genuine repeated equal-value transfers on the same
// date. Compare the original transaction clock when available; if either
// side lacks a clock or only has minute precision, retain the conservative
// duplicate warning for overlapping times. Card approval keys are unchanged.
function bankClock(value,minuteOnly=false){
 const m=String(value??'').trim().match(/^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
 if(!m)return '';
 const minute=m[1].padStart(2,'0')+':'+m[2];
 return minuteOnly||m[3]===undefined?minute:minute+':'+m[3];
}
function scanClock(r){return bankClock(r.time,r.timePrecision==='minute');}
function storedBankClock(e){
 const parts=String(e.memo||'').split(/\s+·\s+/).map(v=>v.trim());
 // New imports label the original clock explicitly, retaining native
 // precision even if editable descriptions are subsequently changed.
 const labelled=[...new Set(parts.filter(p=>p.startsWith('원본 거래시간: ')).map(p=>bankClock(p.slice('원본 거래시간: '.length))).filter(Boolean))];
 if(labelled.length)return labelled.length===1?labelled[0]:'';
 const direct=bankClock(e.bankParty?.transactionTime||e.request_data?.bankParty?.transactionTime);
 if(direct)return direct;
 // Legacy bank imports preserved the time as its own memo component.
 // Older spreadsheet imports padded minute-only times with :00, so an
 // unlabelled :00 must not be treated as proof of second-level precision.
 const legacy=[...new Set(parts.map(p=>bankClock(p,/\:00$/.test(p))).filter(Boolean))];
 return legacy.length===1?legacy[0]:'';
}
// When the personal funding withdrawal and an already posted restaurant
// deposit match the original payer, second-level clock, date and amount,
// propose the missing personal side only. Do not silently change the deposit.
const matchedFundingItem='운영자금 투입 (기존 식당 입금 확인)';
function exactPersonalFundingDeposit(entries,accounts,row,account){
 const source=accounts.find(a=>String(a.id)===String(account));
 if(!personalFundingSuggestion(source,row))return null;
 const raw=String(row.name||'').normalize('NFKC');
 const payer=normalizedParty(raw.includes('(')?raw.split('(')[0]:'');
 const clock=scanClock(row);
 if(!payer||!clock||clock.length!==8||!row.date||!(Number(row.amount)>0))return null;
 const byId=new Map(accounts.map(a=>[String(a.id),a]));
 const matches=entries.filter(e=>{
  const target=byId.get(String(e.account_id));
  if(!target||target.kind==='card'||isPersonalFundAccount(target)||e.cancelled_at||e.kind!=='in'||e.to_account_id||e.date!==row.date||Number(e.amount)!==Number(row.amount)||storedBankClock(e)!==clock)return false;
  const labels=[e.bankParty?.name,e.request_data?.bankParty?.name,...String(e.memo||'').split(/\s+·\s+/)].filter(Boolean);
  return labels.some(label=>normalizedParty(label)===payer);
 });
 return matches.length===1?matches[0]:null;
}
function overlappingBankClocks(a,b){
 if(!a||!b)return true;
 return a.length===5||b.length===5?a.slice(0,5)===b.slice(0,5):a===b;
}
function reviewRows(){
 const seen=new Map();
 return Array.from(list.children,row=>{
  const info=row.review();
  if(info.saved||info.excluded)return {row,...info};
  const key=info.cardApprovalKey||(info.date&&info.kind&&info.amount>0?JSON.stringify([info.date,info.kind,info.amount]):null);
  const clock=info.cardApprovalKey?'':scanClock(info);
  const prior=key?(seen.get(key)||[]):[];
  const fileDuplicate=prior.some(t=>overlappingBankClocks(t,clock));
  if(key&&!info.duplicate&&!fileDuplicate)seen.set(key,[...prior,clock]);
  const reason=info.duplicate?'existing':fileDuplicate?'file':'';
  row.setDuplicate(reason);
  return {row,...info,duplicate:!!reason,ready:info.ready&&!reason,selected:info.selected&&!reason};
 });
}
function matchesFilter(info){
 return !info.excluded&&(flowFilter==='all'||(flowFilter==='review'?!info.saved&&(!info.ready||info.confirmCategory):info.kind===flowFilter));
}
function updateCount(){
 const rows=reviewRows();
 const summary=summarizeBankRows(rows.filter(r=>!r.excluded));
 const duplicates=rows.filter(r=>r.duplicate&&!r.saved&&!r.excluded).length;
 const excluded=rows.filter(r=>r.excluded).length;
 $('scan-duplicate-actions').hidden=!duplicates&&!excluded;
 const exclude=$('scan-exclude-duplicates'),restore=$('scan-restore-duplicates');
 exclude.hidden=!duplicates;exclude.disabled=busy||!duplicates;
 exclude.textContent='중복 의심 '+duplicates+'건 제외';
 restore.hidden=!excluded;restore.disabled=busy||!excluded;
 restore.textContent='제외 '+excluded+'건 복원';
 $('scan-in-total').textContent=won(summary.inAmount);$('scan-out-total').textContent=won(summary.outAmount);
 const counts={all:summary.total,in:summary.in,out:summary.out,review:summary.review};
 for(const button of $('scan-filters').querySelectorAll('button')){
  button.querySelector('span').textContent=counts[button.dataset.flow];
  button.setAttribute('aria-pressed',String(button.dataset.flow===flowFilter));
 }
 for(const info of rows)info.row.hidden=!matchesFilter(info);
 const visible=rows.filter(matchesFilter);
 $('scan-empty').hidden=visible.length>0;
 const eligible=visible.filter(r=>r.ready&&!r.saved);
 const all=eligible.length>0&&eligible.every(r=>r.selected);
 $('scan-select-all').disabled=busy||!eligible.length;
 $('scan-select-all').textContent=all?'현재 목록 선택 해제':'현재 목록 선택';
 $('scan-selection').textContent=summary.selected+'건 선택'+(summary.selected?' · 전체 목록 기준':'');
 $('scan-save').textContent=manualCostEntry?'매입·지출 및 지급 저장':summary.selected?'선택한 '+summary.selected+'건 저장':'선택한 거래 저장';
}
$('scan-filters').onclick=e=>{
 const button=e.target.closest('button[data-flow]');
 if(busy||!button)return;
 flowFilter=button.dataset.flow;updateCount();
};
$('scan-select-all').onclick=()=>{
 if(busy)return;
 const eligible=reviewRows().filter(r=>matchesFilter(r)&&r.ready&&!r.saved);
 if(!eligible.length)return;
 const select=!eligible.every(r=>r.selected);
 eligible.forEach(r=>r.row.select(select));updateCount();
};
$('scan-exclude-duplicates').onclick=()=>{
 if(busy)return;
 const suspects=reviewRows().filter(r=>r.duplicate&&!r.excluded&&!r.saved);
 if(!suspects.length)return;
 if(!confirm('중복 의심 '+suspects.length+'건을 이번 인식 목록에서 제외할까요?\n같은 날짜·금액 거래가 실제로 여러 건일 수도 있습니다. 기존 장부 데이터는 삭제되지 않으며, 저장 전 제외 내역을 복원할 수 있습니다.'))return;
 suspects.forEach(r=>r.row.exclude(true));
 flowFilter='all';updateCount();
 status.textContent='중복 의심 '+suspects.length+'건 제외 완료 · 나머지 거래를 확인해 저장하세요.';
};
$('scan-restore-duplicates').onclick=()=>{
 if(busy)return;
 const excluded=reviewRows().filter(r=>r.excluded);
 excluded.forEach(r=>r.row.exclude(false));
 flowFilter='all';updateCount();
 status.textContent=excluded.length+'건 복원 · 중복 의심 거래는 선택 해제 상태입니다.';
};
function addRow(r){
 if(r.source==='cardApproval')return addCardRow(r);
 const row=el('article','','scan-row');
 row.innerHTML=`<label class="scan-check wide"><input type="checkbox" aria-label="거래 선택"><span><b></b><time></time></span><strong></strong></label>
 <label class="scan-category">구분<select required></select></label>
 <label class="scan-party"><span>거래처</span><select></select></label>
 <label class="wide scan-expense-name" hidden>지출처명<input class="scan-expense-name-input" type="text" maxlength="160" placeholder="예: 보험사, 거래처명" disabled></label>
 <label class="wide scan-entry-item" hidden>항목<input class="scan-entry-item-input" type="text" maxlength="120" placeholder="예: 인건비, 식자재비, 수리비" disabled></label>
 <label class="wide scan-purchase-registration" hidden>매입 등록 방식<select class="scan-purchase-registration-select" disabled><option value="existing">기존 매입 미지급금 지불</option><option value="new">신규 매입·지불 동시 등록</option></select></label>
 <label class="wide scan-purchase-group" hidden>매입 구분<select class="scan-purchase-group-select" disabled></select></label>
 <label class="wide scan-purchase-group-custom" hidden>매입 구분 직접 입력<input class="scan-purchase-group-input" type="text" maxlength="60" placeholder="예: 식재료" disabled></label>
 <label class="wide scan-purchase-item" hidden>세부 항목<input class="scan-purchase-item-input" type="text" maxlength="120" placeholder="예: 소주, 생수, 양파" disabled><datalist class="scan-purchase-item-suggestions"></datalist></label>
 <label class="wide scan-expense-mode" hidden>지출 등록 방식<select class="scan-expense-mode-select" disabled><option value="new">신규 지출 등록</option><option value="old">기존 미결제 지불</option><option value="receipt">결제완료 증빙 연결</option></select></label>
 <label class="wide scan-expense-group" hidden>지출 구분<select class="scan-expense-group-select" disabled></select></label>
 <label class="wide scan-expense-group-custom" hidden>지출 구분 직접 입력<input class="scan-expense-group-input" type="text" maxlength="50" placeholder="예: 보험료, 광고비" disabled></label>
 <label class="wide scan-expense-item" hidden>세부 항목<input class="scan-expense-item-input" type="text" maxlength="120" placeholder="예: 12월 화재보험료" disabled><datalist class="scan-expense-item-suggestions"></datalist></label>
 <label class="wide scan-expense-existing" hidden>기존 지출 선택<select class="scan-expense-existing-select" disabled></select></label>
 <div class="wide scan-purchase-balance" hidden aria-live="polite"></div>
 <label class="wide scan-butcher-account" hidden>정육점 실제 입금 장부<select disabled></select></label>
 <label class="wide scan-detail" hidden>거래명세 (자동 입력 · 수정 가능)<textarea class="scan-detail-input" maxlength="300" rows="2" placeholder="은행에서 인식한 거래명과 적요를 확인하세요" disabled></textarea></label>
 <small class="scan-category-hint" aria-live="polite"></small>
 <label class="wide scan-other-account" hidden>상대 장부<select disabled></select></label>
 <details class="wide"><summary>거래 정보 수정</summary><div class="scan-edit">
 <label>거래일<input type="date" required></label><label>금액(원)<input type="number" inputmode="numeric" required min="1" max="999999999999"></label>
 <label>입출금<select required><option value="">확인 필요</option><option value="in">입금</option><option value="out">출금</option></select></label>
 <label class="scan-name-edit">거래처명<input required maxlength="160"></label><label class="wide">원본 거래 메모<input maxlength="300"></label></div></details><small class="wide"></small>`;
 const [check,date,amount,name,memo]=row.querySelectorAll('.scan-check input,.scan-edit input');
 const type=row.querySelector('.scan-category select'),party=row.querySelector('.scan-party select'),kind=row.querySelector('.scan-edit select');
 const expenseName=row.querySelector('.scan-expense-name-input'),entryItem=row.querySelector('.scan-entry-item-input');
 const purchaseRegistration=row.querySelector('.scan-purchase-registration-select');
 const purchaseGroup=row.querySelector('.scan-purchase-group-select'),customPurchaseGroup=row.querySelector('.scan-purchase-group-input'),purchaseItem=row.querySelector('.scan-purchase-item-input');
 const purchaseSuggestions=row.querySelector('.scan-purchase-item-suggestions');
 const expenseMode=row.querySelector('.scan-expense-mode-select'),expenseGroup=row.querySelector('.scan-expense-group-select');
 const customGroup=row.querySelector('.scan-expense-group-input'),expenseItem=row.querySelector('.scan-expense-item-input');
 const item=row.querySelector('.scan-expense-existing-select'),detailMemo=row.querySelector('.scan-detail-input');
 const other=row.querySelector('.scan-other-account select');
 const details=row.querySelector('details');
 const purchaseBalance=row.querySelector('.scan-purchase-balance'),butcherAccount=row.querySelector('.scan-butcher-account select');
 const hint=row.querySelector('.scan-category-hint'),note=row.querySelector('small.wide');
 date.max=today();date.value=r.date;amount.value=r.amount;kind.value=r.kind;name.value=r.name;memo.value=[r.time,r.memo].filter(Boolean).join(' · ').slice(0,300);
 const manualCost=r.manualCost==='purchase'||r.manualCost==='expense';
 if(manualCost){kind.disabled=true;check.checked=true;purchaseRegistration.value='new';}
 const id=crypto.randomUUID();
 const suggestions=row.querySelector('.scan-expense-item-suggestions');
 suggestions.id='scan-items-'+id;expenseItem.setAttribute('list',suggestions.id);
 expenseGroup.replaceChildren(new Option('구분을 선택해 주세요',''));
 for(const group of expenseGroups)expenseGroup.add(new Option(group.label,group.name));
 const directGroup='__direct_group__';
 expenseGroup.add(new Option('직접 입력',directGroup));
 purchaseGroup.replaceChildren(new Option('선택 (선택사항)',''));
 for(const group of purchaseGroupChoices(transactions,scanEntries))purchaseGroup.add(new Option(group,group));
 purchaseGroup.add(new Option('직접 입력',directGroup));
 purchaseSuggestions.id='scan-purchase-items-'+id;purchaseItem.setAttribute('list',purchaseSuggestions.id);
 let purchaseGroupEdited=false,purchaseItemEdited=false;
 let confirmCategory=false,suggestion='',alreadySaved=false,descriptionEdited=false,excluded=false;
 function syncDescription(){
  if(!descriptionEdited)detailMemo.value=bankScanDescription({name:original,memo:memo.value});
 }
 function caption(){
  row.querySelector('b').textContent=name.value||'거래처 확인';
  row.querySelector('time').textContent=[date.value.replaceAll('-','.'),r.time].filter(Boolean).join(' ');
  const value=row.querySelector('strong');
  value.className=kind.value==='in'?'flow-in':'flow-out';
  value.textContent=(kind.value==='in'?'입금 ':kind.value==='out'?'출금 ':'')+(amount.value?won(amount.value):'금액 확인');
 }
 function mark(){confirmCategory=false;check.checked=manualCost||row.review().ready;updateCount();status.textContent=''}
 check.onchange=()=>{updateCount();status.textContent=''};
 date.oninput=amount.oninput=()=>{if(manualCost)check.checked=true;caption();updateCount()};
 memo.oninput=()=>{syncDescription();refreshPurchaseFields(true);updateCount()};
 entryItem.onchange=()=>{updateCount();status.textContent=''};
 detailMemo.oninput=()=>{descriptionEdited=true;updateCount();status.textContent=''};
 function destinations(){
  fillAccountSelect(other,books.filter(a=>a.id!==$('scan-account').value&&(kind.value==='out'||a.kind!=='card')));
 }
 function setField(field,visible,required=false){
  field.parentElement.hidden=!visible;field.disabled=!visible;field.required=visible&&required;
 }
 function chosenGroup(){
  if(expenseGroup.value!==directGroup)return expenseGroup.value.trim();
  const input=customGroup.value.trim();
  return expenseGroups.find(g=>[g.name,g.label].some(v=>normalizedParty(v)===normalizedParty(input)))?.name||input;
 }
 function refreshExpense(){
  const active=type.value==='expense',isNew=active&&expenseMode.value==='new';
  const group=chosenGroup();
  setField(expenseName,active,true);
  setField(expenseMode,active,true);
  setField(expenseGroup,isNew,true);
  setField(customGroup,isNew&&expenseGroup.value===directGroup,true);
  setField(expenseItem,isNew);
  setField(item,active&&!isNew,true);
  const archived=isNew&&expenseGroup.value===directGroup&&[...archivedExpenseGroups].some(g=>normalizedParty(g)===normalizedParty(group));
  customGroup.setCustomValidity(archived?'삭제된 지출 구분입니다. 다른 구분을 선택해 주세요.':isNew&&expenseGroup.value===directGroup&&!group?'구분명을 입력해 주세요.':'');
  suggestions.replaceChildren(...expenseItemSuggestions(group,items,transactions).map(v=>new Option(v,v)));
  if(active&&!isNew){
   const previous=item.value;
   const receiptMode=expenseMode.value==='receipt';
   const accountKind=books.find(a=>a.id===$('scan-account').value)?.kind;
   item.replaceChildren(new Option(receiptMode?'결제완료 증빙을 선택해 주세요':'미결제 지출을 선택해 주세요',''));
   transactions.forEach((t,i)=>{
    if(t.category!=='expense'||!Array.isArray(t.expensePayments))return;
    const due=remaining(t);
    if(receiptMode){
     if(receiptLinkable(t,Number(amount.value),date.value,accountKind))item.add(new Option(t.date+' · '+(t.expenseGroup||'기타')+' · '+(t.supplierName||'')+' '+(t.itemName||t.expenseItemName||'')+' · 결제완료 '+won(paidUnlinked(t)),'old:'+i));
    }else if(due>0)item.add(new Option(t.date+' · '+(t.expenseGroup||'기타')+' · '+(t.supplierName||'')+' '+(t.itemName||t.expenseItemName||'')+' · 미지급 '+won(-due),'old:'+i));
   });
   if([...item.options].some(o=>o.value===previous))item.value=previous;
  }
 }
 function chosenPurchaseGroup(){
  return purchaseGroup.value===directGroup?customPurchaseGroup.value.trim():purchaseGroup.value.trim();
 }
 function refreshPurchaseFields(autofill=false){
  const active=type.value==='purchase';
  const receiving=parties[party.value]?.id===hallaSupplier;
  if(receiving)purchaseRegistration.value='existing';
  setField(purchaseRegistration,active&&!receiving);
  setField(purchaseGroup,active,purchaseRegistration.value==='new');
  setField(purchaseItem,active);
  if(active&&autofill){
   const proposed=purchaseScanMetadata({...r,name:original,memo:memo.value},
     {supplier:parties[party.value],records:transactions,entries:scanEntries});
   if(!purchaseGroupEdited)purchaseGroup.value=proposed.group||'';
   if(!purchaseItemEdited)purchaseItem.value=(!proposed.group||!chosenPurchaseGroup()||proposed.group===chosenPurchaseGroup())?proposed.item:'';
  }
  setField(customPurchaseGroup,active&&purchaseGroup.value===directGroup,true);
  if(active)purchaseSuggestions.replaceChildren(...purchaseItemSuggestions(chosenPurchaseGroup(),transactions,scanEntries,parties[party.value]?.id).map(v=>new Option(v,v)));
 }
 purchaseRegistration.onchange=()=>{refreshPurchaseFields();refreshPurchase();mark()};
 purchaseGroup.onchange=()=>{purchaseGroupEdited=true;refreshPurchaseFields(true);mark()};
 customPurchaseGroup.oninput=()=>{refreshPurchaseFields();updateCount()};
 customPurchaseGroup.onchange=()=>mark();
 purchaseItem.oninput=()=>{purchaseItemEdited=true;updateCount()};
 purchaseItem.onchange=()=>mark();
 function refreshPurchase(){
  const active=type.value==='purchase',p=parties[party.value],sid=active?String(p?.id||''):'';
  const receiving=active&&sid===hallaSupplier;
  purchaseBalance.hidden=!active;
  setField(butcherAccount,receiving,true);
  if(receiving){
   const prior=butcherAccount.value;
   const method=books.find(a=>a.id===$('scan-account').value)?.kind;
   butcherAccount.replaceChildren(new Option('실제 입금 장부를 선택해 주세요',''));
   for(const a of (fundState?.butcher_accounts||[]).filter(a=>a.kind===method))butcherAccount.add(new Option(a.name,a.code));
   if([...butcherAccount.options].some(o=>o.value===prior))butcherAccount.value=prior;
  }
  if(active){
   const isNew=!receiving&&purchaseRegistration.value==='new';
   const due=purchaseDue(fundState,transactions,sid,date.value);
   const left=due-Number(amount.value||0);
   purchaseBalance.textContent=!sid?'등록된 매입처를 선택해 주세요.':isNew?'신규 매입 '+won(amount.value)+' · 지불 '+won(amount.value)+' · 신규 매입 미지급금 0원. 기존 미지급금은 변경하지 않습니다.':left<0&&!receiving?'기존 미지급금 '+won(-due)+' · 실제 신규 매입이라면 신규 매입·지불 동시 등록을 선택해 주세요.':'미지급금 '+won(-due)+' · 지불 후 '+won(-Math.max(0,left))+' (오래된 매입부터 차감)';
   amount.setCustomValidity(sid&&!isNew&&left<0?'지불액이 미지급금을 초과합니다. 신규 매입이면 매입 등록 방식을 변경해 주세요.':'');
   party.setCustomValidity(!sid?'등록된 매입처를 선택해 주세요.':'');
  }else{amount.setCustomValidity('');party.setCustomValidity('')}
 }
 function refresh(){
  const code=type.value,move=code==='transfer';
  setField(entryItem,!!code&&code!=='expense'&&code!=='purchase');
  setField(detailMemo,!!code);
  setField(other,move,true);
  destinations();
  name.parentElement.hidden=code==='expense';name.required=code!=='expense';
  expenseName.value=name.value;
  refreshExpense();
  const show=!!categories[code];
  setField(party,show,show);
  party.parentElement.querySelector('span').textContent=show?categories[code]+' 선택':'거래처';
  party.replaceChildren(new Option('항목 선택',''));
  if(show){
   const matches=[];
   parties.forEach((p,i)=>{
    if(p.category!==code)return;
    party.add(new Option(p.name+(p.group?' · '+p.group:''),String(i)));
    if(normalizedParty(p.name)===normalizedParty(name.value)||(code==='purchase'&&p.id===hallaSupplier&&isHallaSupplier(name.value)))matches.push(i);
   });
   if(code!=='purchase')party.add(new Option('인식한 이름 / 직접 입력','manual'));
   if(matches.length===1)party.value=String(matches[0]);
   else if(code!=='purchase'&&name.value.trim())party.value='manual';
  }
  refreshPurchaseFields(true);refreshPurchase();
 }
 party.onchange=()=>{
  if(parties[party.value])name.value=parties[party.value].name;
  else name.value=original;
  expenseName.value=name.value;caption();refreshPurchaseFields(true);refreshPurchase();mark();
 };
 let original=name.value;
 name.oninput=()=>{original=name.value;syncDescription();refreshPurchaseFields(true);expenseName.value=name.value;if(categories[type.value]&&type.value!=='purchase')party.value=name.value.trim()?'manual':'';caption();updateCount()};
 expenseName.oninput=()=>{name.value=expenseName.value;original=name.value;syncDescription();party.value=name.value.trim()?'manual':'';caption();};
 expenseName.onchange=()=>{if(manualCost)mark();else{updateCount();status.textContent=''}};
 expenseMode.onchange=()=>{refreshExpense();mark()};
 date.addEventListener('change',refreshExpense);amount.addEventListener('change',refreshExpense);
 expenseGroup.onchange=()=>{expenseItem.value=r.sourceItem||'';refreshExpense();mark()};
 customGroup.oninput=()=>refreshExpense();
 customGroup.onchange=()=>mark();
 expenseItem.onchange=()=>mark();
 function chooseKind(){
  const proposed=bankScanMetadata({...r,kind:kind.value,name:original,memo:memo.value},
   {parties,groups:expenseGroups,items,records:transactions,entries:scanEntries});
  type.replaceChildren(new Option('구분 선택',''));
  for(const k of (manualCost?['purchase','expense']:codesForKind(kind.value))){
   const opt=new Option(types[k],k);opt.disabled=(k==='expense'||k==='purchase')&&!db;type.add(opt);
  }
  const bill=!manualCost&&cardBillWithdrawal({...r,kind:kind.value,name:original,memo:memo.value});
  const fundingRow={...r,kind:kind.value,name:original,date:date.value,amount:Number(amount.value)};
  const funding=!manualCost&&personalFundingSuggestion(books.find(a=>a.id===$('scan-account').value),fundingRow);
  const matchedFunding=funding?exactPersonalFundingDeposit(scanEntries,fundState?.accounts||books,fundingRow,$('scan-account').value):null;
  const code=manualCost?r.manualCost:matchedFunding?'out':bill||funding?'transfer':['expense','purchase'].includes(proposed.code)&&!db?'out':proposed.code;
  type.value=code;
  suggestion=manualCost?'직접 등록 · 신규 매입·지출 또는 기존 결제 연결을 확인해 주세요.':matchedFunding?'이미 등록된 식당 입금과 일치 · 개인 장부 출금만 등록합니다. 식당 잔액은 변하지 않습니다.':bill?'카드대금 납부 제안 · 비용을 다시 등록하지 않습니다.':funding?'개인자금 투입 제안 · 실제 입금 장부와 기존 입금 여부를 확인하세요.':proposed.reason;
  confirmCategory=!!code&&(funding||['in','out'].includes(code));
  name.value=original;refresh();caption();
  if(bill){
   fillAccountSelect(other,books.filter(a=>a.kind==='card'));
   if(other.options.length===2)other.selectedIndex=1;
   // Even a single card account must be confirmed by the user.
   confirmCategory=true;
  }
  if(funding&&!matchedFunding)fillAccountSelect(other,books.filter(a=>a.kind!=='card'&&!isPersonalFundAccount(a)&&a.id!==$('scan-account').value));
  if(code==='expense'){
   if(proposed.expenseGroup&&[...expenseGroup.options].some(o=>o.value===proposed.expenseGroup))expenseGroup.value=proposed.expenseGroup;
   expenseItem.value=proposed.expenseItem||'';refreshExpense();
  }else if(matchedFunding)entryItem.value=matchedFundingItem;
  else if(code!=='purchase'&&proposed.detailItem&&!entryItem.value)entryItem.value=proposed.detailItem;
  syncDescription();
  hint.textContent=suggestion+(r.sourceCategory?' · 원본 분류: '+r.sourceCategory:'');
 }
 kind.onchange=()=>{chooseKind();check.checked=false;updateCount()};
 type.onchange=()=>{
  if(type.value!=='out'&&entryItem.value===matchedFundingItem)entryItem.value='';
  name.value=original;refresh();caption();
  if(type.value==='transfer'&&cardBillWithdrawal({...r,kind:kind.value,name:original,memo:memo.value}))fillAccountSelect(other,books.filter(a=>a.kind==='card'));
  if(type.value==='expense'&&!expenseItem.value)expenseItem.value=r.sourceItem||'';
  if(type.value!=='expense'&&type.value!=='purchase'&&!entryItem.value)entryItem.value=r.sourceItem||'';
  hint.textContent='직접 선택한 거래 구분'+(r.sourceCategory?' · 원본 분류: '+r.sourceCategory:'');mark();
 };
 other.onchange=item.onchange=butcherAccount.onchange=mark;
 chooseKind();
 details.open=!kind.value||!amount.value||!date.value||!date.checkValidity()||!name.value;
 row.review=()=>{
  const info={date:date.value,kind:kind.value,amount:Number(amount.value),name:name.value.trim(),time:r.time,timePrecision:r.timePrecision,
   selected:check.checked,saved:alreadySaved,excluded,confirmCategory};
  if(alreadySaved||excluded)return {...info,ready:false,duplicate:false};
  refreshPurchase();
  if(type.value==='purchase'&&parties[party.value]?.id===hallaSupplier)info.name='할라축산';
  const same=!!(info.date&&info.kind&&info.amount&&duplicate(scanEntries,info,$('scan-account').value));
  const valid=!!type.value&&!!info.name&&Array.from(row.querySelectorAll('input,select,textarea')).every(field=>field.disabled||field.validity.valid);
  return {...info,ready:valid&&!same,duplicate:same};
 };
 row.setDuplicate=reason=>{
  row.dataset.duplicate=String(!!reason);
  check.disabled=!!reason||alreadySaved||excluded;
  if(reason)check.checked=false;
  const selected=books.find(a=>a.id===$('scan-account').value),opposite=type.value==='transfer'?books.find(a=>a.id===other.value):null;
  const purpose=kind.value==='in'?personalTransferLabel(opposite,selected):personalTransferLabel(selected,opposite);
  note.textContent=reason==='existing'?'중복 의심 · 날짜·금액과 거래시간이 같거나 거래시간을 확인할 수 없습니다.':reason==='file'?'중복 의심 · 같은 파일의 날짜·금액과 거래시간이 같거나 거래시간을 확인할 수 없습니다.':[historicalScanNote(date.value,selected,opposite),purpose?purpose+' · 이체는 양쪽에 한 번만 등록':'' ].filter(Boolean).join(' · ');
 };
 row.select=value=>{if(!check.disabled)check.checked=value;};
 row.exclude=value=>{excluded=value;check.checked=false;check.disabled=value;row.classList.toggle('excluded',value);};
 row.read=()=>{
  if(!check.checked||check.disabled||excluded)return;
  if(row.review().duplicate){flowFilter='all';updateCount();row.scrollIntoView({block:'center'});throw Error('중복 의심 거래를 비교하고 선택을 해제해 주세요.');}
  for(const field of row.querySelectorAll('input,select,textarea'))if(!field.checkValidity()){
   flowFilter='all';updateCount();row.scrollIntoView({block:'center'});
   if(details.contains(field))details.open=true;
   field.reportValidity();throw Error('선택한 거래의 입력값을 확인하세요.');
  }
  const p=parties[party.value];
  if(cardBillWithdrawal({...r,kind:kind.value,name:original,memo:memo.value})&&type.value!=='transfer'&&!confirm('카드대금으로 보이는 거래입니다. 실제 카드대금 납부가 아닌 별도 비용인지 확인해 주세요.'))throw Error('카드대금 납부는 계좌이체·카드 납부로 등록하세요.');
  const recordedItem=bankScanItem({code:type.value,detailItem:type.value==='purchase'?purchaseItem.value:entryItem.value});
  const isExpense=type.value==='expense';
  const newExpense=isExpense&&expenseMode.value==='new';
  if(!name.value.trim()){if(isExpense)expenseName.focus();else{details.open=true;name.focus()}throw Error('거래처를 확인하세요.')}
  if(type.value==='purchase'){
   if(!p?.id)throw Error('매입처를 선택해 주세요.');
   if(purchaseRegistration.value==='new'){
    if(p.id===hallaSupplier||!chosenPurchaseGroup())throw Error('신규 매입처 및 매입 구분을 확인해 주세요.');
   }else if(Number(amount.value)>purchaseDue(fundState,transactions,String(p.id),date.value))throw Error('기존 매입 미지급금을 확인하거나 신규 매입·지불 동시 등록을 선택해 주세요.');
  }
  const oldExpense=isExpense&&!newExpense?transactions[Number(item.value.split(':')[1])]:null;
  return {row,id,kind:kind.value,code:type.value,amount:Number(amount.value),date:date.value,time:r.time,timePrecision:r.timePrecision,name:name.value.trim(),partyId:p?.id||null,butcherAccount:butcherAccount.value,memo:memo.value.trim(),item:isExpense&&expenseMode.value!=='new'?item.value:'',detailItem:recordedItem,purchaseGroup:type.value==='purchase'?chosenPurchaseGroup():'',purchaseRegistration:type.value==='purchase'?purchaseRegistration.value:'',detailMemo:detailMemo.value.trim(),expenseMode:isExpense?expenseMode.value:'',expenseGroup:newExpense?chosenGroup():oldExpense?.expenseGroup||'',expenseItem:newExpense?expenseItem.value.trim():oldExpense?.itemName||oldExpense?.expenseItemName||'',sourceCategory:r.sourceCategory||'',other:other.value,confirmCategory};
 };
 row.done=()=>{alreadySaved=true;check.checked=false;for(const field of row.querySelectorAll('input,select,textarea,button'))field.disabled=true;note.textContent='저장 완료';row.classList.add('saved');updateCount()};
 list.append(row);
}
function addCardRow(r){
 const row=el('article','','scan-row');
 const account=books.find(a=>String(a.id)===r.cardAccountId);
 const key=cardApprovalKey(r);
 const label=el('label','','scan-check wide'),check=el('input');check.type='checkbox';check.setAttribute('aria-label','카드 거래 선택');
 const title=el('span','');title.append(el('b',r.name),el('time',[r.date,r.time,'카드 끝번호 '+r.cardLast4,account?.name].filter(Boolean).join(' · ')));
 label.append(check,title,el('strong','카드사용 '+won(r.amount),'flow-out'));row.append(label);
 const note=el('small','','wide');row.append(note);
 let saved=false,excluded=false,manual=false;
 const isPending=!!r.pendingEntryId,allowPending=!isPending&&Array.isArray(fundState?.pending_cards);
 const candidates=cardReceiptCandidates(r,transactions,fundState?.allocations||[]);
 const proposal=cardCategory(r,parties,transactions);
 const possibleGeneric=!candidates.length&&cardPossibleGenericReceipt(r,transactions);
 const field=(labelText,element)=>{const wrap=el('label','','wide');wrap.append(document.createTextNode(labelText),element);row.append(wrap);return wrap};
 const mode=el('select'),modeLabel=field('등록 방식',mode);
 mode.add(new Option('등록 방식을 선택해 주세요',''));
 candidates.forEach((c,i)=>{const o=new Option(c.merchant+' · '+c.count+'품목 · 매입 '+won(c.purchase)+' / 지출 '+won(c.expense)+(c.blocked?' · 연결 상태 확인 필요':c.exactRef?' · 승인번호 일치':' · 업체·일자·금액 일치'),'link:'+i);o.disabled=c.blocked;mode.add(o)});
 if(!candidates.length){mode.add(new Option('신규 매입·카드결제','purchase'));mode.add(new Option('신규 지출·카드결제','expense'));}
 if(allowPending&&!candidates.some(c=>c.blocked))mode.add(new Option('카드 사용만 등록 · 미분류','pending'));
 const group=el('select'),groupLabel=field('세부 구분',group);
 const directGroup='__direct_group__',customGroup=el('input');customGroup.maxLength=60;customGroup.placeholder='새 세부 구분명';
 const customGroupLabel=field('세부 구분 직접 입력',customGroup);
 const supplier=el('select'),supplierLabel=field('매입처',supplier);
 supplier.add(new Option('등록된 매입처 선택',''));
 for(const p of parties.filter(p=>p.category==='purchase'&&p.id!==hallaSupplier))supplier.add(new Option(p.name,String(p.id)));
 supplier.add(new Option('인식한 업체명으로 새 매입처 등록','new'));
 const itemChoice=el('select'),itemChoiceLabel=field('세부 항목 선택 (선택사항)',itemChoice);
 const item=el('input');item.maxLength=120;item.placeholder='실제 품목 또는 거래명세 입력';const itemLabel=field('거래명세 / 세부 항목 직접 수정',item);
 const suggestions=el('datalist');suggestions.id='card-items-'+crypto.randomUUID();item.setAttribute('list',suggestions.id);row.append(suggestions);
 const hint=el('small','','wide');row.append(hint);
 function show(wrapper,control,visible){wrapper.hidden=!visible;control.disabled=!visible;}
 function chosenGroup(){
  const raw=(group.value===directGroup?customGroup.value:group.value).trim();
  if(mode.value==='expense')return expenseGroups.find(g=>[g.name,g.label].some(v=>normalizedParty(v)===normalizedParty(raw)))?.name||raw;
  return purchaseGroupChoices(transactions,scanEntries).find(g=>normalizedParty(g)===normalizedParty(raw))||raw;
 }
 function groupIsValid(){
  const value=chosenGroup();
  return !!value&&value.length<=60&&!(mode.value==='expense'&&[...archivedExpenseGroups].some(g=>normalizedParty(g)===normalizedParty(value)));
 }
 function refreshItems(){
  const type=mode.value,isNew=type==='purchase'||type==='expense';
  show(customGroupLabel,customGroup,isNew&&group.value===directGroup);
  const names=type==='purchase'?purchaseItemSuggestions(chosenGroup(),transactions,scanEntries,supplier.value==='new'?'':supplier.value):type==='expense'?expenseItemSuggestions(chosenGroup(),items,transactions):[];
  suggestions.replaceChildren(...names.map(v=>new Option(v,v)));
  itemChoice.replaceChildren(new Option('세부 항목 선택 또는 직접 입력',''),...names.map(v=>new Option(v,v)));
  itemChoice.value=names.includes(item.value)?item.value:'';show(itemChoiceLabel,itemChoice,isNew&&names.length>0);
 }
 let configuredType='';
 function configure(){
  const type=mode.value,isNew=type==='purchase'||type==='expense',changedType=configuredType!==type;
  groupLabel.firstChild.textContent=type==='purchase'?'매입 세부 구분':type==='expense'?'지출 세부 구분':'세부 구분';
  show(groupLabel,group,isNew);show(supplierLabel,supplier,type==='purchase');show(itemLabel,item,isNew);
  if(isNew){
   const old=changedType?'':group.value;
   if(changedType){customGroup.value='';item.value='';}
   group.replaceChildren(new Option('구분을 선택해 주세요',''));
   for(const g of type==='purchase'?purchaseGroupChoices(transactions,scanEntries).map(g=>({name:g,label:g})):expenseGroups)group.add(new Option(g.label,g.name));
   group.add(new Option('직접 입력·새 구분',directGroup));
   if(old&&[...group.options].some(o=>o.value===old))group.value=old;
   else if(type===proposal.type&&proposal.group&&[...group.options].some(o=>o.value===proposal.group))group.value=proposal.group;
   if(type==='purchase'&&!supplier.value){const matched=parties.filter(p=>p.category==='purchase'&&merchantKey(p.name)===merchantKey(r.name)&&p.id!==hallaSupplier);if(matched.length===1)supplier.value=String(matched[0].id);else if(!matched.length&&r.name&&!/^할라(?:정육|축산)/.test(merchantKey(r.name)))supplier.value='new';}
   if(type===proposal.type&&!item.value)item.value=proposal.item||'';
  }
  configuredType=type;refreshItems();
  hint.textContent=possibleGeneric?'같은 날짜·금액의 기타 업체 증빙이 있습니다. 중복 방지를 위해 원본 업체명을 확인한 다음 연결하세요.':type==='pending'?(historicalScanNote(r.date,account)||'카드 사용액에만 반영합니다.')+' 매입·지출은 나중에 분류하세요.':candidates.length?'기존 내역을 연결하며 비용을 다시 등록하지 않습니다.':proposal.reason;
 }
 const exact=candidates.filter(c=>c.exactRef&&!c.blocked);
 if(candidates.length===1&&!candidates[0].blocked)mode.value='link:0';
 else if(exact.length===1)mode.value='link:'+candidates.indexOf(exact[0]);
 else if(!candidates.length&&!possibleGeneric&&proposal.type)mode.value=proposal.type;
 else if(allowPending&&!candidates.some(c=>c.blocked))mode.value='pending';
 configure();
 if(allowPending&&((mode.value==='purchase'&&(!groupIsValid()||!supplier.value))||(mode.value==='expense'&&!groupIsValid()))){mode.value='pending';configure();}
 function duplicateNow(){
  if(isPending&&!pendingCardRows(fundState).some(p=>p.pendingEntryId===r.pendingEntryId&&cardApprovalKey(p)===key))return true;
  if(cardDuplicate(r,scanEntries.filter(e=>!isPending||String(e.id)!==r.pendingEntryId),transactions))return true;
  // Older fund entries without an approval number are not safe to import again.
  return scanEntries.some(e=>!e.cancelled_at&&e.account_id===account?.id&&e.date===r.date&&e.kind!=='in'&&Number(e.amount)===r.amount&&!String(e.memo||'').includes('[카드승인:'));
 }
 function ready(){
  return !!(db&&account?.kind==='card'&&key&&r.kind==='out'&&r.date<=today()&&mode.value&&!mode.selectedOptions[0]?.disabled&&
   (mode.value.startsWith('link:')||mode.value==='pending'&&allowPending||groupIsValid()&&(mode.value!=='purchase'||supplier.value)));
 }
 row.review=()=>({date:r.date,kind:r.kind,amount:r.amount,name:r.name,cardApprovalKey:key,selected:check.checked,saved,excluded,confirmCategory:!manual,
  ready:!saved&&!excluded&&ready()&&!duplicateNow(),duplicate:!saved&&!excluded&&duplicateNow()});
 row.setDuplicate=reason=>{row.dataset.duplicate=String(!!reason);check.disabled=!!reason||saved||excluded||!ready();if(check.disabled)check.checked=false;
  note.textContent=saved?'저장 완료':reason?'중복 의심 · 기존 카드 사용내역과 비교해 주세요.':r.kind!=='out'||!key?'취소·해외·할부 또는 승인 정보 불명확 · 자동 저장 제외':candidates.some(c=>c.blocked)&&!ready()?'기존 거래에 결제내역이 있어 중복 방지를 위해 저장할 수 없습니다.':historicalScanNote(r.date,account)|| (isPending?'이미 카드 사용액에 반영됨 · 비용 분류만 저장':mode.value==='pending'?'미분류 · 카드 사용액에만 반영':r.sourceCategory||'');};
 row.select=value=>{if(!check.disabled&&ready())check.checked=value};
 row.exclude=value=>{excluded=value;check.checked=false;row.classList.toggle('excluded',value)};
 row.read=()=>{
  if(!check.checked||!row.review().ready)return;
  const matched=mode.value.startsWith('link:')?candidates[Number(mode.value.slice(5))]:null;
  return {row,id:r.pendingEntryId||crypto.randomUUID(),pendingEntryId:r.pendingEntryId||'',date:r.date,kind:'out',amount:r.amount,name:r.name,code:'cardApproval',accountId:r.cardAccountId,
   approval:r.pendingApproval||{last4:r.cardLast4,reference:r.cardReference,date:r.date,amount:r.amount,name:r.name,industry:r.sourceCategory||'',time:r.time||''},
   possibleGeneric:possibleGeneric&&['purchase','expense'].includes(mode.value),mode:matched?'link':mode.value,ids:matched?.ids||[],group:matched?'':chosenGroup(),item:item.value.trim(),supplierId:supplier.value,confirmCategory:!manual,cardApprovalKey:key};
 };
 row.done=()=>{saved=true;check.checked=false;for(const control of row.querySelectorAll('input,select,button'))control.disabled=true;note.textContent='저장 완료';row.classList.add('saved');updateCount()};
 const changed=()=>{manual=true;configure();updateCount();status.textContent=''};
 mode.onchange=changed;
 group.onchange=()=>{manual=true;item.value='';refreshItems();updateCount();status.textContent=''};
 customGroup.oninput=supplier.onchange=()=>{manual=true;refreshItems();updateCount();status.textContent=''};
 itemChoice.onchange=()=>{manual=true;if(itemChoice.value)item.value=itemChoice.value;updateCount();status.textContent=''};
 item.onchange=()=>{manual=true;itemChoice.value=[...itemChoice.options].some(o=>o.value===item.value)?item.value:'';updateCount();status.textContent=''};
 check.onchange=()=>{manual=true;updateCount();status.textContent=''};
 list.append(row);
}
function remaining(t){return Number(t.amount)-Number(t.priorPaid||0)-t.expensePayments.reduce((sum,p)=>sum+Number(p.amount),0)}

function payload(r,account){
 const move=r.code==='transfer',reverse=move&&r.kind==='in';
 return {id:r.id,kind:move?'transfer':r.kind,account_id:reverse?r.other:account,to_account_id:move?(reverse?account:r.other):null,
 date:r.date,amount:r.amount,restaurantPayee:isHallaSupplier(r.name)||r.partyId===hallaSupplier?'butcher':'',
 memo:bankMemoWithClock(r),
 bankParty:{category:r.code,id:r.partyId,name:r.name,...(scanClock(r)?{transactionTime:scanClock(r)}:{}),...(bankScanItem(r)||r.expenseItem?{item:bankScanItem(r)||r.expenseItem}:{}),...(r.expenseGroup?{expenseGroup:r.expenseGroup}:{}),...(r.code==='purchase'&&r.purchaseGroup?{purchaseGroup:r.purchaseGroup}:{}),...(r.detailMemo?{detailMemo:r.detailMemo}:{}),...(r.sourceCategory?{sourceCategory:r.sourceCategory}:{})}};
}
function bankMemoWithClock(r){
 const base=bankScanMemo(r),clock=scanClock(r);
 if(!clock)return base;
 const raw=bankClock(r.time),label='원본 거래시간: '+clock;
 const parts=base.split(/\s+·\s+/).filter(p=>!p.startsWith('원본 거래시간: ')&&bankClock(p)!==raw);
 const detail=parts.join(' · ').slice(0,1000-label.length-3);
 return [detail,label].filter(Boolean).join(' · ');
}
function duplicate(entries,r,account){
 const clock=scanClock(r);
 return entries.some(e=>{
  if(e.cancelled_at||e.date!==r.date||Number(e.amount)!==r.amount)return false;
  const sameAccount=(e.account_id===account&&(e.kind==='in'?'in':'out')===r.kind)||(e.to_account_id===account&&r.kind==='in');
  if(sameAccount)return overlappingBankClocks(clock,storedBankClock(e));
  // Retain the established cross-ledger warning for Halla meat payments
  // when the matching record is not on the selected bank account.
  return ['butcher','butcher-payment'].includes(e.linked_source)&&r.kind==='out'&&(isHallaSupplier(r.name)||r.partyId===hallaSupplier);
 });
}
async function expense(r,a,data){
 const index=r.item.split(':')[1];
 const pay={id:r.id,amount:r.amount,date:r.date,account:a.id,kind:a.kind,restaurantPayee:data.restaurantPayee,bankParty:data.bankParty,memo:data.memo};
 if(r.expenseMode==='receipt'){
  const selected=transactions[index];
  if(!selected)throw Error('연결할 결제완료 증빙을 다시 선택해 주세요.');
  const fresh=(await db.getTransactions()).find(t=>String(t.id)===String(selected.id));
  if(!receiptLinkable(fresh,r.amount,r.date,a.kind))throw Error('증빙의 결제수단·금액 또는 자금 연결 상태가 변경됐습니다.');
  if(!confirm('이미 결제완료한 '+(fresh.supplierName||fresh.itemName)+' 증빙에 실제 자금 거래만 연결할까요? 지출을 다시 등록하지 않습니다.'))throw Error('증빙 연결을 취소했습니다.');
  const updated=linkPaidReceipt(fresh,pay);
  await db.updateTransaction(updated);transactions[index]=updated;
 }else if(r.expenseMode==='old'){
  const t=transactions[index];
  if(!t||t.category!=='expense'||!Array.isArray(t.expensePayments))throw Error('연결할 미결제 지출을 다시 선택해 주세요.');
  if(r.amount>remaining(t))throw Error('기존 지출의 미결제액을 초과합니다.');
  if(t.supplierName&&t.supplierName!==r.name&&!confirm(t.supplierName+'의 지출에 '+r.name+' 거래를 연결할까요?'))throw Error('연결할 지출을 확인하세요.');
  const updated={...t,supplierName:t.supplierName||r.name,expensePayments:[...t.expensePayments,pay],memo:[t.memo,data.memo].filter(Boolean).join(' · ')};
  updated.paymentMethod=[...new Set(updated.expensePayments.map(p=>({bank:'계좌이체',cash:'현금',card:'카드'})[p.kind]))].join(' · ');
  await db.updateTransaction(updated);transactions[index]=updated;
 }else{
  const current=await db.getTransactions();
  if(current.some(t=>t.supplierName&&normalizedParty(t.supplierName)===normalizedParty(r.name)&&receiptLinkable(t,r.amount,r.date,a.kind)))throw Error('같은 업체·금액의 결제완료 증빙이 있습니다. 결제완료 증빙 연결을 선택해 주세요.');
  await db.addTransaction(newScannedExpense(r,a,pay,expenseGroups,items));
 }
 return loadFunds();
}
function partyChoices(customers,records){
 const choices=[],seen=new Set();
 for(const c of customers){
  if(!c.name||c.archived)continue;
  const category=Object.keys(categories).find(k=>categories[k]===c.type||k===c.type);
  if(!category||category==='purchase')continue;
  choices.push({name:c.name,id:c.id,group:c.group,category});
  seen.add(category+':'+c.name);
 }
 for(const t of records){
  if(t.category==='purchase'||!Object.hasOwn(categories,t.category)||!t.supplierName||seen.has(t.category+':'+t.supplierName))continue;
  choices.push({name:t.supplierName,id:t.supplierId,category:t.category});
  seen.add(t.category+':'+t.supplierName);
 }
 choices.push(...purchaseChoices(customers,records));
 return choices.sort((a,b)=>a.name.localeCompare(b.name,'ko'));
}
async function loadChoices(){
 try{
  db=await import('./db.js?v=app-20261018-working-mobile-02');
  const [records,customers,saved,groups]=await Promise.all([db.getTransactions(),db.getCustomers().catch(()=>[]),db.getCashflowItems(),db.getCashflowGroups()]);
  transactions=records;
  const map=new Map(defaultExpenseItems.map(v=>[v.code,v]));
  for(const v of saved)if(v.source==='restaurant-expense-items')map.set(v.code,v);
  items=[...map.values()].filter(v=>!v.archived);
  expenseGroups=expenseGroupChoices(groups,items,records);
  archivedExpenseGroups=new Set(groups.filter(g=>g.source==='restaurant-expense-groups'&&g.archived).map(g=>g.name));
  parties=partyChoices(customers,records);
  return '';
 }catch{
  db=null;items=[];transactions=[];parties=[];expenseGroups=[];archivedExpenseGroups=new Set();
  return '거래처를 불러오지 못했습니다. 지출 등록은 다시 시도해 주세요.';
 }
}
// A native select popup can fail to open inside some embedded browsers.
 // Use ordinary, visible buttons and keep the selected ledger as a single value.
function mountScanAccounts(accounts){
 const choices=$('scan-account-choices'),selected=$('scan-account');
 const buttons=[];
 selected.value='';
 choices.replaceChildren();
 for(const a of accounts.filter(a=>!a.archived)){
  const button=el('button',a.name+(a.kind==='card'?' · 카드':isPersonalFundAccount(a)?' · 보유자금 제외':''));
  button.type='button';
  button.setAttribute('aria-pressed','false');
  button.onclick=()=>{
   if(busy)return;
   selected.value=String(a.id);
   for(const candidate of buttons)candidate.setAttribute('aria-pressed',String(candidate===button));
   status.textContent=isPersonalFundAccount(a)?'개인 장부 · 식당 보유자금 제외. 식당과 주고받은 금액은 계좌이체, 개인 결제한 식당 비용은 매입·지출로 분류하세요.':'';
  };
  buttons.push(button);choices.append(button);
 }
 if(!buttons.length)choices.append(el('p','등록된 자금 장부가 없습니다.'));
}
export async function startManualCostEntry(snapshot,commit,complete=()=>{},draft){
 const account=snapshot.accounts.find(a=>String(a.id)===String(draft?.accountId)&&!a.archived&&['bank','cash'].includes(a.kind));
 if(!account||!['purchase','expense'].includes(draft?.code)||!draft.date||draft.date>today()||!Number.isSafeInteger(draft.amount)||draft.amount<=0||draft.amount>999999999999)throw Error('매입·지출 장부, 날짜, 금액을 확인해 주세요.');
 if(dialog.open||busy)throw Error('열려 있는 거래 등록 화면을 먼저 닫아 주세요.');
 return startScan(snapshot,commit,complete,false,draft);
}
export async function startScan(snapshot,commit,complete=()=>{},pendingOnly=false,manualDraft=null){
 if(dialog.open||busy)return;
 manualCostEntry=!!manualDraft;
 fundState=snapshot;scanCommit=commit;
 books=snapshot.accounts.filter(a=>!a.archived);
 scanEntries=snapshot.entries||[];
 mountScanAccounts(books);
 lock(false);list.replaceChildren();stage(false);setScanMethod('file');prepare([]);$('scan-back').hidden=!!pendingOnly||manualCostEntry;$('scan-filters').hidden=manualCostEntry;$('scan-select-all').hidden=manualCostEntry;$('scan-manual').hidden=manualCostEntry;dialog.showModal();
 $('scan-save').onclick=async()=>{
  if(busy)return;
  let done=0,success=false;
  try{
   const account=$('scan-account').value,a=books.find(v=>v.id===account);
   const reviews=reviewRows();
   const rows=reviews.filter(r=>r.selected&&!r.saved&&!r.excluded).map(r=>r.row.read()).filter(Boolean);
   if(!rows.length)throw Error('등록할 거래에 체크하세요.');
   lock(true);status.textContent='중복 확인 중…';
   let current=await loadFunds();fundState=current;commit(current);
   scanEntries=current.entries||[];updateCount();
   const seen=[...(current.entries||[])];
   if(rows.some(r=>r.code==='cardApproval')){
    if(rows.some(r=>r.code!=='cardApproval'||String(mappedAccount(r.approval.last4,current.card_mappings,current.accounts)?.id)!==r.accountId))throw Error('카드 장부 연결이 변경되었습니다. 다시 인식해 주세요.');
    const fresh=await db.getTransactions();
    for(const r of rows){
     const entry=r.pendingEntryId;
     if(entry&&!pendingCardRows(current).some(p=>p.pendingEntryId===entry&&cardApprovalKey(p)===r.cardApprovalKey))throw Error('다른 기기에서 미분류 거래가 변경되었습니다. 다시 열어 주세요.');
     if(cardDuplicate({...r.approval,cardLast4:r.approval.last4,cardReference:r.approval.reference},seen.filter(e=>!entry||String(e.id)!==entry),fresh))throw Error('이미 등록된 카드 승인내역입니다. 다시 인식해 주세요.');
    }
    const totals=[...new Set(rows.map(r=>r.accountId))].map(id=>current.accounts.find(a=>String(a.id)===id)?.name+' '+won(rows.filter(r=>r.accountId===id).reduce((n,r)=>n+r.amount,0))).join(' / ');
    if(rows.some(r=>r.possibleGeneric)&&!confirm('같은 날짜·금액의 기존 기타 업체 증빙과 중복될 수 있습니다. 신규 매입·지출로 등록할 거래인지 반드시 확인해 주세요. 계속 저장할까요?')){status.textContent='기존 증빙을 확인해 주세요.';return}
    if(!confirm(totals+' · 카드 승인 '+rows.length+'건 '+won(rows.reduce((n,r)=>n+r.amount,0))+'\n기존 증빙은 연결하고 신규 거래만 매입·지출로 기록합니다.\n미분류 거래는 카드 사용액에만 반영하고, 기존 미분류 분류 시 잔액은 다시 차감하지 않습니다.\n확인한 거래를 저장하시겠습니까?')){status.textContent='저장하지 않았습니다.';return}
    for(const r of rows){
     current=await fundWrite('card_approval_mapped',{id:r.id,account_id:r.accountId,approval:r.approval,mode:r.mode,ids:r.ids,group:r.group,item:r.item,supplier_id:r.supplierId});
     fundState=current;scanEntries=current.entries||[];r.row.done();done++;commit(current);
    }
    success=true;return;
   }
   if(!a)throw Error('거래를 가져올 장부를 선택하세요.');
   for(const r of rows){
    if(duplicate(seen,r,account)){
     flowFilter='all';updateCount();
     r.row.querySelector('small.wide').textContent='중복 의심 · 기존 거래와 비교해 주세요.';
     r.row.scrollIntoView({block:'center'});
     throw Error(r.date+' '+r.name+' '+won(r.amount)+' · 새로 발견된 중복 의심 거래입니다. 하단의 중복 제외 버튼으로 제외한 후 다시 저장하세요.');
    }
    const existingFunding=exactPersonalFundingDeposit(current.entries||[],current.accounts,r,account);
    if(r.code==='transfer'&&existingFunding){
     throw Error(r.date+' '+won(r.amount)+' · 동일한 식당 입금이 이미 등록되어 있습니다. 계좌이체 대신 기타 출금으로 변경하고 개인 장부에만 등록해 주세요.');
    }
    if(r.code==='out'&&r.detailItem===matchedFundingItem&&!existingFunding){
     throw Error(r.date+' '+won(r.amount)+' · 기존 식당 입금 일치 여부가 변경됐습니다. 다시 인식하거나 항목과 거래 정보를 확인해 주세요.');
    }
    seen.push(payload(r,account));
   }
   const possibleCounterparts=rows.filter(r=>r.code==='transfer'&&personalTransferCounterpart(current.entries||[],current.accounts,payload(r,account),account).length);
   if(possibleCounterparts.length&&!confirm('개인자금 이체 '+possibleCounterparts.length+'건의 반대쪽 장부에 같은 날짜·금액이 있습니다. 이미 등록된 동일 거래라면 저장하지 말고 기존 입출금을 확인하세요. 서로 다른 거래임을 확인하고 진행할까요?')){status.textContent='개인자금 이체 중복 확인 필요 · 기존 장부를 확인해 주세요.';return}
   validatePurchaseBatch(rows,current,transactions);
   const sum=kind=>won(rows.filter(r=>r.kind===kind).reduce((n,r)=>n+r.amount,0));
   const unknown=rows.filter(r=>r.confirmCategory).length;
   const newPurchases=rows.filter(r=>r.code==='purchase'&&r.purchaseRegistration==='new');
   const personalHistorical=isPersonalFundAccount(a)?rows.filter(r=>a.opening_date&&r.date<a.opening_date).length:0;
   const message=a.name+' · '+rows.length+'건\n입금 '+sum('in')+' / 출금 '+sum('out')+
    (personalHistorical?'\n개인 장부 시작일 이전 '+personalHistorical+'건은 현재 개인 잔액에 반영되지 않습니다. 잔액 반영을 원하면 취소하고 시작일을 먼저 수정해 주세요.':'')+
    (unknown?'\n용도를 확인하지 않은 기타 입출금 '+unknown+'건은 자금 장부에만 반영됩니다.':'')+
    (rows.some(r=>r.code==='purchase'&&r.purchaseRegistration!=='new')?'\n기존 매입처 지불은 미지급금에서 차감됩니다. 할라축산은 정육점 수금도 등록됩니다.':'')+
    (newPurchases.length?'\n신규 매입 '+newPurchases.length+'건 '+won(newPurchases.reduce((sum,r)=>sum+r.amount,0))+'을 실제 매입과 지불로 동시에 등록합니다. 기존 매입내역과 중복되지 않는지 확인하세요.':'')+
    (reviews.some(r=>!r.saved&&!r.selected)?'\n선택하지 않거나 제외한 거래는 저장하지 않습니다.':'')+
    '\n선택한 거래를 장부에 저장하고 창을 닫을까요?';
   if(!confirm(message)){status.textContent='저장하지 않았습니다.';return}
   for(const r of [...rows].sort((a,b)=>a.date.localeCompare(b.date))){
    const data=payload(r,account);
    current=r.code==='expense'?await expense(r,a,data):r.code==='purchase'?await fundWrite('bank_purchase',purchasePayload(r,data)):await fundWrite('post',data);
    fundState=current;scanEntries=current.entries||[];r.row.done();done++;commit(current);
   }
   success=true;
  }catch(e){status.textContent=(done?done+'건 저장 후 중단 · ':'')+e.message}
  finally{
   lock(false);updateCount();
   // Only close after every selected write succeeds; a partial failure keeps the remaining rows.
   if(success){dialog.close();complete(done);}
  }
 };
 if(manualDraft){
  lock(true);status.textContent='매입처·지출 구분 불러오는 중…';
  try{
   const warning=await loadChoices();
   if(!db)throw Error(warning||'매입·지출 자료를 불러오지 못했습니다.');
   $('scan-account').value=String(manualDraft.accountId);
   const account=books.find(a=>String(a.id)===String(manualDraft.accountId));
   addRow({date:manualDraft.date,amount:manualDraft.amount,kind:'out',name:'',memo:String(manualDraft.memo||'').slice(0,300),manualCost:manualDraft.code});
   $('scan-book').textContent=account.name;$('scan-card-info').hidden=true;
   stage(true);status.textContent='거래처와 세부 구분을 확인해 저장하세요. 매입·지출과 자금 장부를 함께 반영합니다.';
  }catch(error){dialog.close();throw error}
  finally{lock(false);updateCount()}
 }else if(pendingOnly){
  lock(true);status.textContent='저장된 미분류 카드 거래를 불러오는 중…';
  try{
   fundState=await loadFunds();commit(fundState);books=fundState.accounts.filter(a=>!a.archived);scanEntries=fundState.entries||[];
   const warning=await loadChoices();cardReview=true;
   const rows=pendingCardRows(fundState);rows.forEach(addCardRow);
   $('scan-book').textContent='미분류 카드 거래';$('scan-manual').hidden=true;$('scan-card-info').hidden=false;
   $('scan-card-info').textContent='카드 사용액은 이미 반영되어 있습니다. 기존 증빙 연결 또는 매입·지출 분류만 저장하세요.';
   stage(true);status.textContent=warning||rows.length+'건 · 확인한 분류만 저장해 주세요.';
  }catch(e){status.textContent=e.message}finally{lock(false);updateCount()}
 }
}
$('scan-method').onchange=e=>{
 const mode=e.target.value;
 if(busy||mode===scanMethod){e.target.value=scanMethod;return}
 if((files.length||pasted.trim())&&!confirm('인식 방식을 바꾸면 현재 입력한 자료를 지웁니다. 변경할까요?')){e.target.value=scanMethod;return}
 setScanMethod(mode);prepare([]);
 if(mode==='paste')$('scan-paste-text').focus();
};
$('scan-paste-text').oninput=e=>{if(!busy&&scanMethod==='paste'){pasted=e.target.value;status.textContent=''}};
$('scan-files').onchange=e=>{if(e.target.files.length)prepare([...e.target.files]);e.target.value=''};
dialog.addEventListener('paste',e=>{
 if(busy||$('scan-first').hidden||e.target===$('scan-paste-text'))return;
 const pictures=[...e.clipboardData.files].filter(f=>f.type.startsWith('image/'));
 const text=e.clipboardData.getData('text/plain');
 if(pictures.length||text){e.preventDefault();prepare(pictures,pictures.length?'':text);if(text&&!pictures.length)$('scan-paste-text').focus()}
});
$('scan-manual').onclick=()=>{
 if(books.find(a=>a.id===$('scan-account').value)?.kind==='card'){status.textContent='카드 승인내역은 원본 엑셀의 승인번호 기준으로 등록합니다.';return}
 flowFilter='all';addRow({date:today(),amount:'',kind:'',name:''});
 updateCount();list.lastElementChild.scrollIntoView({block:'nearest'});
};
function canClose(){
 return !busy&&(!list.querySelector('.scan-row:not(.saved):not(.excluded)')||confirm('저장하지 않은 인식 내역을 닫을까요?'));
}
dialog.addEventListener('cancel',e=>{if(!canClose())e.preventDefault()});
$('scan-close').onclick=()=>{if(canClose())dialog.close()};
dialog.onclose=()=>{manualCostEntry=false;list.replaceChildren();scanEntries=[];stage(false);setScanMethod('file');prepare([]);$('scan-save').onclick=null;$('scan-filters').hidden=false;$('scan-select-all').hidden=false;$('scan-manual').hidden=false};
