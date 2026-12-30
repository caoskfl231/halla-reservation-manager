import {renderLedgerCalendar,selectedLedgerDate} from './restaurant-calendar.js';
import {ledgerRange} from './restaurant-home-range.js?v=home-clean-01';
import {receiptPaymentLabels,receiptPaymentFields,paidUnlinked} from './restaurant-receipt-payment.js?v=1';
import {rpc} from './cloud-session.js?v=app-20261018-working-mobile-02';
import {business} from './business-context.js';
import {defaultExpenseGroups} from './bank-scan-categories.js?v=online-purchase-01';
const $=id=>document.getElementById(id),money=n=>Number(n||0).toLocaleString('ko-KR')+'원';
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
let db,records=[],editing=null,busy=false;
let expenseGroups=[],groupBusy=false,groupEditing=null,legacyGroups=[];
const main=document.querySelector('main');
const groupOf=r=>r.expenseGroup||'기타';
const archive=Symbol('archived');
let activeGroup=null;
const isArchived=name=>expenseGroups.some(g=>g.archived&&g.name===name);
const bucket=r=>isArchived(groupOf(r))?archive:groupOf(r);
function groupNames(){
 const hidden=new Set(expenseGroups.filter(r=>r.archived).map(r=>r.name));
 const names=[...defaultExpenseGroups,...expenseGroups.map(r=>r.name),...legacyGroups];
 return [...new Set([...names,...records.map(groupOf)].filter(n=>n&&!hidden.has(n)))].sort((a,b)=>a.localeCompare(b,'ko'));
}
function groupLabel(name){return expenseGroups.find(r=>r.name===name)?.displayName||name}
function fillGroups(select,value,first){
 select.replaceChildren(new Option(first,''));
 for(const name of groupNames())select.add(new Option(groupLabel(name),name));
 if(value&&isArchived(value))select.add(new Option(groupLabel(value)+' (삭제된 구분)',value));
 select.value=value||'';
}
async function loadGroups(){expenseGroups=(await db.getCashflowGroups()).filter(r=>r.source==='restaurant-expense-groups')}
$('group-add').onclick=()=>{groupEditing=null;$('group-form').querySelector('h2').textContent='구분 추가';$('group-form').reset();$('group-error').textContent='';$('group-dialog').showModal()};
$('group-cancel').onclick=()=>{if(!groupBusy)$('group-dialog').close()};
$('group-dialog').addEventListener('cancel',e=>{if(groupBusy)e.preventDefault()});
$('group-form').onsubmit=async e=>{e.preventDefault();if(groupBusy)return;const name=$('group-name').value.trim().normalize('NFC');if(!name){$('group-error').textContent='구분명을 입력해 주세요.';return}if(groupNames().some(n=>n!==groupEditing&&[n,groupLabel(n)].some(v=>v.normalize('NFC').toLowerCase()===name.toLowerCase()))){$('group-error').textContent='이미 등록된 구분입니다.';return}groupBusy=true;$('group-save').disabled=true;$('group-cancel').disabled=true;try{const key=groupEditing||name;const existing=expenseGroups.find(r=>r.name===key);await db.updateCashflowGroup({...existing,archived:false,code:existing?.code||'restaurant-expense-group-'+encodeURIComponent(key.toLowerCase()),name:key,displayName:name,source:'restaurant-expense-groups'});await loadGroups();$('items-error').textContent='';groupBusy=false;render();$('group-dialog').close();$('group-add').focus()}catch(error){$('group-error').textContent=error.message}finally{groupBusy=false;$('group-save').disabled=false;$('group-cancel').disabled=false}};
function drawGroups(rows){
 const totals=new Map();
 for(const row of rows)totals.set(bucket(row),(totals.get(bucket(row))||0)+Number(row.amount||0));
 const list=$('expense-groups');list.replaceChildren();
 for(const name of groupNames()){
  const row=element('div','','expense-category');
  row.append(element('span',groupLabel(name),'item-category-name'),element('strong',money(totals.get(name)),'item-category-total'));
  installCategorySwipe(row,name);list.append(row);
 }
 if(totals.has(archive)){
  const history=element('button','','archived-history');history.type='button';
  history.append(element('span','삭제한 구분의 내역'),element('strong',money(totals.get(archive))+' ›'));
  history.onclick=()=>viewGroup(archive);list.append(history);
 }
}
function viewGroup(name){
 activeGroup=name;
 const title=$('transaction-view')?.querySelector('h2');
 if(title)title.textContent=name===archive?'삭제한 구분의 내역':groupLabel(name);
 $('add').hidden=name===archive;
 render();
 main.dispatchEvent(new Event('expense-open'));
}
main.addEventListener('expense-close',()=>{activeGroup=null;$('add').hidden=false;render()});
async function deleteExpenseGroup(name){
 if(groupBusy)return;
 if(!confirm('「'+groupLabel(name)+'」 구분을 삭제할까요? 기존 지출과 결제 내역은 유지됩니다.'))return;
 groupBusy=true;
 try{
 const existing=expenseGroups.find(r=>r.name===name);
 await db.updateCashflowGroup({...existing,code:existing?.code||'restaurant-expense-group-'+encodeURIComponent(name.toLowerCase()),name,source:'restaurant-expense-groups',archived:true});
 await loadGroups();$('items-error').textContent='';
 }catch(e){$('items-error').textContent=e.message}
 finally{groupBusy=false;render()}
}
function installCategorySwipe(summary,name){
 summary.classList.add('category-swipe');
 const front=element('span','','category-front');while(summary.firstChild)front.append(summary.firstChild);
 const actions=element('span','','category-actions'),edit=element('button','수정'),remove=element('button','삭제','item-delete');
 for(const b of [edit,remove]){b.type='button';b.tabIndex=-1;b.disabled=groupBusy}
 actions.append(edit,remove);summary.append(actions,front);
 let origin=null,dragged=false;
 function reveal(on){summary.classList.toggle('revealed',on);actions.setAttribute('aria-hidden',String(!on));for(const b of [edit,remove])b.tabIndex=on?0:-1}
 reveal(false);front.style.touchAction='pan-y';
 summary.onpointerdown=e=>{if(e.target.closest('button')||groupBusy)return;origin={x:e.clientX,y:e.clientY};dragged=false};
 summary.onpointermove=e=>{if(!origin)return;const dx=e.clientX-origin.x,dy=e.clientY-origin.y;if(Math.abs(dx)>24&&Math.abs(dx)>Math.abs(dy)*1.3){dragged=true;reveal(dx<0)}};
 summary.onpointerup=()=>{origin=null};summary.onpointercancel=()=>{origin=null};
 summary.onclick=e=>{if(dragged){e.preventDefault();dragged=false}else if(summary.classList.contains('revealed')&&!e.target.closest('button')){e.preventDefault();reveal(false)}else if(!groupBusy&&!e.target.closest("button"))viewGroup(name)};
 summary.onkeydown=e=>{if(e.target===front&&['ArrowLeft','ArrowRight','Escape'].includes(e.key)){e.preventDefault();reveal(e.key==='ArrowLeft')}};
 front.tabIndex=0;front.setAttribute('role','button');
 front.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();front.click()}};
 front.setAttribute('aria-label',groupLabel(name)+' '+front.querySelector('strong').textContent+' · 왼쪽으로 밀거나 왼쪽 화살표 키로 수정·삭제');
 edit.onclick=e=>{e.preventDefault();e.stopPropagation();groupEditing=name;$('group-form').reset();$('group-form').querySelector('h2').textContent='지출 구분 수정';$('group-name').value=groupLabel(name);$('group-error').textContent='';reveal(false);$('group-dialog').showModal()};
 remove.onclick=e=>{e.preventDefault();e.stopPropagation();deleteExpenseGroup(name)};
}
[$('from').value,$('to').value]=ledgerRange(location.search,today);
function element(tag,text,cls){const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e}
async function reload(){records=(await db.getTransactions()).filter(r=>r.category==='expense');render()}
function render(){
 if(!$('filters').reportValidity()||$('from').value>$('to').value){$('status').textContent='조회 기간을 확인해 주세요.';return}
 const rows=records.filter(r=>r.date>=$('from').value&&r.date<=$('to').value&&(activeGroup===null||bucket(r)===activeGroup)).sort((a,b)=>b.date.localeCompare(a.date));
 if(activeGroup===null)drawGroups(rows);
 const opened=new Set([...$('rows').querySelectorAll('details[open]')].map(e=>e.dataset.date));$('rows').replaceChildren();
 const days=new Map();for(const r of rows){if(!days.has(r.date))days.set(r.date,[]);days.get(r.date).push(r)}
 for(const [date,list] of days){const d=element('details','','purchase-day');d.dataset.date=date;d.open=opened.has(date);const s=element('summary','');s.append(element('span',date,'day-date'),element('span',list.length+'건','day-count'),element('span',money(list.reduce((n,r)=>n+Number(r.amount),0)),'day-total'));d.append(s);
 for(const r of list){const row=element('div','','expense-row'),name=element('div',r.itemName||r.expenseItemName||r.memo||r.supplierName||groupLabel(groupOf(r)));name.append(element('small',groupLabel(r.expenseGroup||'기타')+' · ' +(r.paymentMethod||'기타')+(r.memo&&r.memo!==r.itemName?' · '+r.memo:'')));const edit=element('button','수정·결제');edit.type='button';edit.onclick=()=>open(r);row.append(element('div',groupLabel(r.expenseGroup||'기타'),'classification'),name,element('div',r.paymentMethod||'기타','payment'),amountCell(r),edit);d.append(row)}$('rows').append(d)}
 if(activeGroup!=null&&activeGroup!=='')renderLedgerCalendar(rows,activeGroup,'지출');
 renderPaymentSummary(rows);
 $('total').textContent=money(rows.reduce((n,r)=>n+Number(r.amount),0));$('count').textContent=rows.length+'건';$('empty').hidden=!!rows.length;$('status').textContent='날짜를 누르면 상세내역이 펼쳐집니다.';
}
let accounts = null;
const methods = {bank:'계좌이체', cash:'현금', card:'카드'};
function paidAmount(row) {
 return row.expensePayments.reduce((sum,p)=>sum+Number(p.amount),Number(row.priorPaid||0));
}
function paymentTotals(rows) {
 let paid=0, due=0, pending=0, outstanding=0;
 for (const row of rows) {
  if (!Array.isArray(row.expensePayments)) { pending++; continue; }
  const amount=paidAmount(row);
  paid+=amount;
  const remaining=Number(row.amount)-amount;
  due+=remaining;outstanding+=Math.max(0,remaining);
 }
 return {paid,due,pending,outstanding};
}
function renderPaymentSummary(rows){
 const totals=paymentTotals(rows);
 // Match the home dashboard: an unrelated overpayment must not hide a real unpaid amount.
 $('expense-due-row').hidden=!(totals.outstanding>0);
 $('due-total').textContent=money(-totals.outstanding);
 $('due-total').classList.toggle('negative',totals.outstanding>0);
 $('unconfirmed').hidden=!totals.pending;
 $('unconfirmed').textContent='결제 확인이 필요한 지출 '+totals.pending+'건은 미지급금에 포함되지 않았습니다.';
}
function amountCell(row) {
 const cell=element('div',money(row.amount),'amount');
 if (!Array.isArray(row.expensePayments)) {
  cell.append(element('small','결제 확인 필요'));
 } else {
  const paid=paidAmount(row);
  const due=Number(row.amount)-paid;
  cell.append(element('small','결제 '+money(paid)),element('small',(due<0?'초과 ':'미지급 ')+money(-due),due>0?'negative':''));
  if(paidUnlinked(row)>0)cell.append(element('small','자금 미연결 '+money(paidUnlinked(row))));
 }
 return cell;
}
function readPayments() {
 return [...$('payments').children].map(box=>({
  ...(editing?.expensePayments?.find(p=>p.id===box.dataset.id)||{}),id:box.dataset.id, date:box.querySelector('.pay-date').value,
  amount:Number(box.querySelector('.pay-amount').value),
  restaurantPayee:box.querySelector('.restaurant-payee').value,
  kind:box.querySelector('.pay-kind').value, account:box.querySelector('.pay-account').value
 }));
}
function receiptPriorPaid(payments){
 if($('receipt-settlement-label').hidden)return Number(editing?.priorPaid||0);
 return $('receipt-settlement').value==='unpaid'?0:Math.max(0,Number($('entry-amount').value)-payments.reduce((n,p)=>n+Number(p.amount),0));
}
function updateDue() {
 const payments=readPayments(),priorPaid=receiptPriorPaid(payments);
 const paid=paidAmount({expensePayments:payments,priorPaid});
 $('receipt-card-kind-label').hidden=$('receipt-settlement-label').hidden||$('receipt-settlement').value!=='card';
 $('receipt-paid-note').hidden=$('receipt-settlement-label').hidden||priorPaid<=0;
 $('receipt-paid-note').textContent='증빙 결제확인 '+money(priorPaid)+(editing?.receiptFundEntryId?' · 카드 승인내역 연결 완료':' · 자금관리 미연결 (잔액 중복 차감 방지)');
 const due=Number($('entry-amount').value)-paid;
 $('due-summary').replaceChildren(document.createTextNode('결제 '+money(paid)+' · '),element('span',(due<0?'초과 ':'미지급 잔액 ')+money(-due),due>0?'negative':''));
 $('add-pay').disabled=due<=0;
 $('full-pay').disabled=due<=0;
 return due;
}
function addPayment(payment={}) {
 const box=document.createElement('fieldset');
 box.dataset.id=payment.id||crypto.randomUUID();
 box.innerHTML=`<legend>결제</legend>
 <label>결제금액(원)<input class="pay-amount" type="number" min="1" step="1" inputmode="numeric" required></label>
 <label>결제일<input class="pay-date" type="date" required></label>
 <label>결제수단<select class="pay-kind"><option value="bank">계좌이체</option><option value="cash">현금</option><option value="card">카드</option></select></label>
 <label>출금계좌·카드<select class="pay-account" required></select></label>
 <label>지급처<select class="restaurant-payee"><option value="">선택 안 함</option><option value="butcher">할라축산</option><option value="other">다른 거래처</option></select></label>
 <p class="fund-note pay-history-note" hidden></p><button type="button">결제 삭제</button>`;
 box.querySelector('.restaurant-payee').value=payment.restaurantPayee||'';
 const kind=box.querySelector('.pay-kind'),account=box.querySelector('.pay-account');
 const date=box.querySelector('.pay-date');
 date.value=payment.date||(editing?today:$('entry-date').value);
 box.querySelector('.pay-amount').value=payment.amount||'';
 kind.value=payment.kind||'bank';
 function fillAccounts() {
  const choices=accounts.filter(a=>a.kind===kind.value&&(!a.archived||a.id===payment.account));
  account.replaceChildren(new Option(choices.length?'선택해 주세요':'자금관리에서 먼저 등록',''));
  for (const a of choices) account.add(new Option(a.name,a.id));
  if (choices.some(a=>a.id===payment.account)) account.value=payment.account;
  else if (choices.length===1) account.value=choices[0].id;
  syncDate();
 }
 function syncDate() {
  const opening=accounts.find(a=>a.id===account.value)?.opening_date;
  const note=box.querySelector('.pay-history-note');
  note.hidden=!(opening&&date.value&&date.value<opening);
  note.textContent=note.hidden?'':'시작일 이전 결제 · 비용 및 결제내역은 등록하고 계좌 잔액에서는 제외합니다.';
 }
 kind.onchange=fillAccounts;
 account.onchange=syncDate;date.addEventListener('input',syncDate);date.addEventListener('change',syncDate);
 fillAccounts();
 box.querySelector('button').onclick=()=>{box.remove();updateDue()};
 $('payments').append(box);
 updateDue();
}
$('entry').addEventListener('input',updateDue);$('receipt-settlement').onchange=updateDue;
$('full-pay').onclick=()=>{
 const due=updateDue();
 if (due>0) {
  const empty=[...$('payments').querySelectorAll('.pay-amount')].find(input=>!input.value);
  if (empty) { empty.value=due; updateDue(); }
  else addPayment({amount:due});
 }
 else $('entry-amount').focus();
};
$('add-pay').onclick=()=>{ if(updateDue()>0) addPayment(); };
function memoFor(r){
 if(!r)return '';
 const name=r.itemName||r.expenseItemName||'';
 if(r.memoEntry)return r.memo||'';
 return [name,r.memo!==name?r.memo:''].filter(Boolean).join(' · ');
}
function expenseFields(r,group,memo){
 if(r&&groupOf(r)===group&&memo===memoFor(r).trim())return {};
 const name=memo||groupLabel(group);
 return {memoEntry:true,expenseItemCode:'',expenseItemName:groupLabel(group),itemName:name,memo};
}
function open(r=null) {
 if(r?.receiptFundEntryId){alert('카드 승인내역과 연결된 지출입니다. 자금관리에서 연결을 취소한 뒤 수정해 주세요.');return}
 if(!accounts){$('status').textContent='계좌 정보를 확인한 뒤 다시 시도해 주세요.';return}
 editing=r;
 $('entry').reset();
 fillGroups($('entry-group'),r?groupOf(r):activeGroup===archive?'':activeGroup,'구분 선택');
 $('entry-date').value=r?.date||selectedLedgerDate()||today;

 $('entry-amount').value=r?.amount||'';
 $('entry-memo').value=memoFor(r);
 $('entry-memo').maxLength=Math.max(1000,$('entry-memo').value.length);
 $('remove').hidden=!r;
 $('entry-error').textContent='';
 $('editor-title').textContent=r?'지출 수정 · 결제':'지출 등록';
 $('payments').replaceChildren();
 const receipt=Boolean(r?.receiptDocumentKey&&r.source==='restaurant-expenses'&&Array.isArray(r.expensePayments)&&(!Number(r.priorPaid||0)||r.receiptPaidMethod));
 $('receipt-settlement-label').hidden=!receipt;$('receipt-settlement').disabled=!receipt;
 $('receipt-settlement').value=r?.receiptPaidMethod||'unpaid';
 $('receipt-card-kind').value=r?.receiptCardKind||'unknown';
 $('receipt-card-kind').disabled=!receipt;
 for(const p of r?.expensePayments||[]) addPayment(p);
 updateDue();
 $('editor').showModal();
}
async function mutate(fn){if(busy)return;busy=true;for(const b of $('entry').querySelectorAll('button'))b.disabled=true;try{await fn();$('editor').close();await reload()}catch(e){
 const message=e.message.replace(/^INVALID_(DUPLICATE_RECEIPT|RECEIPT_PAYEE) /,'');
 $('entry-error').textContent=message;
 $('status').textContent=message;
 $('entry-error').scrollIntoView({block:'nearest'});
}finally{busy=false;for(const b of $('entry').querySelectorAll('button'))b.disabled=false}}
$('entry').onsubmit=e=>{e.preventDefault();if(!$('entry').reportValidity())return;
 const amount=Number($('entry-amount').value),group=$('entry-group').value;
 if(!Number.isSafeInteger(amount)||amount<=0||!group)return;
 const memo=$('entry-memo').value.trim();
 const fields=expenseFields(editing,group,memo);
 const expensePayments=readPayments();
 if(updateDue()<0){$('entry-error').textContent='결제 합계가 지출금액을 초과합니다.';return}
 const priorPaid=receiptPriorPaid(expensePayments);
 const receiptFields=$('receipt-settlement-label').hidden?{}:receiptPaymentFields($('receipt-settlement').value,priorPaid,$('receipt-card-kind').value);
 const paymentMethod=receiptFields.receiptPaidMethod?receiptPaymentLabels[receiptFields.receiptPaidMethod]:[...new Set(expensePayments.map(p=>methods[p.kind]))].join(' · ')||
   (priorPaid>0?editing?.paymentMethod||'기존 결제':'미결제');
 const row={...editing,date:$('entry-date').value,type:'expense',category:'expense',expenseGroup:group,...fields,supplierName:editing?.supplierName||'',amount,...receiptFields,priorPaid,paymentMethod,expensePayments,source:'restaurant-expenses'};
 mutate(()=>editing?db.updateTransaction(row):db.addTransaction(row))};
$('remove').onclick=()=>{if(editing&&confirm('지출을 삭제하고 연결한 결제도 취소할까요?'))mutate(()=>db.deleteTransaction(editing.id))};
$('cancel').onclick=()=>{if(!busy)$('editor').close()};$('editor').addEventListener('cancel',e=>{if(busy)e.preventDefault()});
$('add').onclick=()=>open();$('filters').onsubmit=e=>{e.preventDefault();render()};
const allDatesButton = $('refresh');
allDatesButton.textContent = '전체보기';
allDatesButton.title = '모든 날짜의 지출내역 보기';
allDatesButton.disabled = true;
allDatesButton.onclick = () => {
 const dates = records.map(row => row.date).filter(Boolean).sort();
 $('from').value = dates[0] || today;
 $('to').value = dates[dates.length - 1] || today;

 render();
};
for (const field of [$('from'), $('to')]) {
 field.addEventListener('change', () => {
  if (db && $('from').value && $('to').value) render();
 });
}
try{if(business!=='restaurant')throw Error('식당 사업장을 선택해 주세요.');db=await import('./db.js?v=app-20261018-working-mobile-02');await loadGroups();legacyGroups=(await db.getCashflowItems()).filter(r=>r.source==='restaurant-expense-items'&&!r.archived).map(r=>r.group);await reload();allDatesButton.disabled=false;
 accounts=(await rpc('halla_restaurant_funds')).accounts;
 $('add').disabled=false;$('group-add').disabled=false;
 const params=new URLSearchParams(location.search),paymentId=params.get('payment');
 if(paymentId){
  const record=records.find(r=>r.expensePayments?.some(p=>p.id===paymentId));
  if(record){
   open(record);
   $('remove').hidden=true;
   const box=[...$('payments').children].find(b=>b.dataset.id===paymentId);
   if(box){
    box.style.outline='2px solid #14633e';
    box.scrollIntoView({block:'center'});
    if(params.get('removePayment')==='1'&&confirm('선택한 결제만 삭제할까요? 지출은 남으며 저장을 눌러야 반영됩니다.'))box.querySelector('button').click();
   }
  }else $('status').textContent='연결된 결제 내역을 찾을 수 없습니다.';
  history.replaceState(null,'',location.pathname+'?business=restaurant&v=expense-group-01');
 }
}catch(e){$('items-error').textContent=$('status').textContent='지출내역을 불러오지 못했습니다. '+e.message}
