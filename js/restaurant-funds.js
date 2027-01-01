import {drawMonthGrid} from './restaurant-calendar.js';
import {fundAccountTotals,isPersonalFundAccount,fundAccountName,personalTransferLabel,personalTransferCounterpart} from './restaurant-capital-calc.js?v=capital-01-personal-01';
import {isContributionMemo,stripContributionMemo,contributionMemo,manualFundKind} from './bank-scan-categories.js?v=online-purchase-01-contribution-01';
import {isCardApprovalEntry} from './restaurant-card-import.js?v=pending-02';
import {enableAllDates} from './restaurant-all-dates.js';
import {business} from './business-context.js';
import {requireLedgerSession,sessionIdentity} from './cloud-session.js?v=app-20261018-working-mobile-02';
import {loadFunds,fundWrite,won,today,el,fillAccountSelect} from './restaurant-fund-api.js?v=card-mapping-01';
const $=id=>document.getElementById(id);let state,editing=null,accountId=null,entryId=null,busy=false;
const kinds={in:'입금',out:'출금·카드사용',transfer:'계좌이체·카드대금 납부',purchase:'매입대금 지불'};
$('fund-from').value=today().slice(0,7)+'-01';$('fund-to').value=today();
const accountIcons = {
 bank:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9L12 3L22 9Z M5 12V18 M10 12V18 M14 12V18 M19 12V18 M2 21H22"/></svg>',
 cash:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9L13 3L22 8L11 14Z M2 13L11 18L22 12 M2 17L11 22L22 16 M11 9H13"/></svg>',
 card:'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5H20Q22 5 22 7V17Q22 19 20 19H4Q2 19 2 17V7Q2 5 4 5Z M2 10H22 M6 15H10"/></svg>'
};
function draw(){
 drawDeposits();

 const {cash:available,cardDebt:debt}=fundAccountTotals(state.accounts);
 $('fund-available').textContent=won(available);$('fund-debt').textContent=won(-debt);$('fund-debt').classList.toggle('negative',debt>0);
 const pending=state.pending_cards||[];
 $('card-pending-open').hidden=!pending.length;
 $('card-pending-open').disabled=busy||!pending.length;
 $('card-pending-open').textContent='미분류 카드 '+pending.length+'건 · '+won(pending.reduce((n,p)=>n+Number(p.approval?.amount||0),0));

 $('fund-accounts').replaceChildren();

 const list=$('fund-accounts');
 const accountOrder=a=>a.kind==='card'?2:isPersonalFundAccount(a)?1:0;
 const ordered=[...state.accounts].sort((a,b)=>accountOrder(a)-accountOrder(b));
 for(const a of ordered){
  const icon=el('span','','account-icon');
  icon.innerHTML=accountIcons[a.kind]||accountIcons.bank;
  const row=el('article','','fund-account-row'),front=el('button','','fund-account-front');
  front.type='button';front.setAttribute('aria-haspopup','dialog');const name=el('span','','fund-account-name');name.append(el('b',a.name+(a.archived?' · 사용 중지':'')));
  const amount=el('span','','fund-account-amount');amount.append(el('strong',won(a.balance),(a.kind==='card'||isPersonalFundAccount(a))&&Number(a.balance)<0?'negative':''));
  if(a.kind==='card')amount.append(el('small',Number(a.balance)>0?'선납금':'미결제금'));
  if(isPersonalFundAccount(a))amount.append(el('small','보유자금 제외'));
  front.append(icon,name,amount);const edit=el('button','수정','fund-account-edit');edit.type='button';edit.inert=true;edit.onclick=()=>openAccount(a);
  const remove=el('button','삭제','fund-account-delete');remove.type='button';remove.inert=true;remove.onclick=()=>deleteAccount(a);
  row.append(edit,remove,front);list.append(row);
  let start=null,suppress=0;
  const reveal=value=>{for(const other of document.querySelectorAll('.fund-account-list .revealed')){other.classList.remove('revealed');for(const button of other.querySelectorAll('.fund-account-edit,.fund-account-delete'))button.inert=true;}row.classList.toggle('revealed',value);edit.inert=!value;remove.inert=!value;};
  front.setAttribute('aria-label',a.name+' '+amount.textContent+' · 클릭하면 내역 조회, 왼쪽으로 밀면 수정·삭제');
  front.onpointerdown=e=>{if(e.button===0)start={x:e.clientX,y:e.clientY};};
  front.onpointermove=e=>{if(!start)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;if(Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)){start=null;return}if(Math.abs(dx)>24&&Math.abs(dx)>Math.abs(dy)*1.3){reveal(dx<0);suppress=Date.now()+500;start=null;}};
  for(const event of ['pointerup','pointercancel','pointerleave'])front.addEventListener(event,()=>{start=null;});
  front.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();reveal(e.key==='ArrowLeft');}};
  front.onclick=()=>{if(Date.now()<suppress)return;if(row.classList.contains('revealed')){reveal(false);return}openCalendar(a.id);};
 }
 if(!$('fund-accounts').childElementCount) $('fund-accounts').append(el('p','＋ 등록을 눌러 통장, 현금 또는 카드를 추가하세요.','fund-account-empty'));

 drawHistory();
 if($('ledger-calendar').open)renderCalendar();
}
let historyRange=[$('fund-from').value,$('fund-to').value];
let historyMode=2; // 입금, 출금, 전체
function historyDirection(entry,account){
 return account?direction(entry,account):entry.to_account_id?0:entry.kind==='in'?1:-1;
}
function drawHistory(){
 const accounts=new Map(state.accounts.map(a=>[a.id,a]));
 const selected=$('fund-account-filter').value;$('fund-account-filter').replaceChildren(new Option('전체 장부',''));
 for(const a of state.accounts)$('fund-account-filter').add(new Option(a.name,a.id));$('fund-account-filter').value=selected;
 $('history-name').textContent=accounts.get($('fund-account-filter').value)?.name||'전체 장부';
 $('history-icon').innerHTML=accountIcons[accounts.get(selected)?.kind]||accountIcons.bank;
 $('fund-list').replaceChildren();
 const [from,to]=historyRange,account=$('fund-account-filter').value;
 const entries=state.entries.filter(e=>!e.cancelled_at&&e.date>=from&&e.date<=to&&(!account||e.account_id===account||e.to_account_id===account));
 const summary=$('history-summary');
 summary.replaceChildren();
 // Transfers between ledgers are neutral in the combined view.
 const flows=entries.filter(e=>historyDirection(e,account)!==0);
 const totals=summarize(flows,account);
 const digits=Math.max(9,...totals.slice(0,2).map(t=>won(t.amount).length));
 summary.style.setProperty('--digits',digits);
 totals.forEach(({amount,count,label,color},i)=>{
  const card=el('button','',color);
  card.type='button';
  card.setAttribute('aria-controls','fund-list');
  const title=el('span',label);
  title.append(el('small',i===2?'전체 '+entries.length+'건':count+'건'));
  card.append(title,el('strong',won(amount)));
  card.onclick=()=>{
   if(historyMode===i)return;
   historyMode=i;
   updateList();
  };
  summary.append(card);
 });
 function updateList(){
  closeSwipe?.();
  Array.from(summary.children).forEach((card,i)=>card.setAttribute('aria-pressed',String(i===historyMode)));
  const visible=historyMode===2?entries:flows.filter(e=>historyDirection(e,account)===(historyMode===0?1:-1));
  const note=historyMode===2&&entries.length!==flows.length?'장부 간 이체는 합계에서 제외됩니다.':'';
  $('fund-status').textContent=visible.length?note:'조회 기간에 '+['입금 ','출금 ',''][historyMode]+'내역이 없습니다.';
  renderHistoryDates(visible,accounts,account);
 }
 updateList();
}
function renderHistoryDates(entries,accounts,account){
 const list=$('fund-list');
 list.replaceChildren();
 const groups=new Map();
 for(const e of entries){
  if(!groups.has(e.date))groups.set(e.date,[]);
  groups.get(e.date).push(e);
 }
 for(const date of [...groups.keys()].sort().reverse()){
  const rows=groups.get(date);
  const net=rows.reduce((sum,e)=>sum+historyDirection(e,account)*Number(e.amount),0);
  const group=el('details','','history-day');
  const heading=el('summary','');
  const title=el('span',date.replaceAll('-','.')+' ('+weekdays[utcDate(date).getUTCDay()]+')');
  title.append(el('small',rows.length+'건'));
  heading.append(title,el('strong',won(net),net>0?'flow-in':net<0?'flow-out':'flow-net'));
  const body=el('div','');
  group.append(heading,body);
  group.ontoggle=()=>{
   if(group.open&&!body.childElementCount)renderRows(body,rows,accounts,account);
   if(!group.open)closeSwipe?.();
  };
  list.append(group);
 }
}
let closeSwipe=null;
function installRowActions(row,e){
 const wrap=el('div','','tx-swipe'),actions=el('div','','tx-actions');
 const edit=el('button','수정'),remove=el('button','삭제');
 edit.type=remove.type='button';
 edit.disabled=busy||(e.kind==='purchase'&&e.linked_source!=='supplier-payment');remove.disabled=busy;
 actions.append(edit,remove);
 row.tabIndex=0;row.setAttribute('role','button');
 row.setAttribute('aria-label',row.textContent+' · 거래 관리');
 wrap.append(actions,row);
 function reveal(on){
  if(on&&closeSwipe)closeSwipe();
  wrap.classList.toggle('tx-open',on);
  actions.inert=!on;
  row.setAttribute('aria-expanded',String(on));
  if(on)closeSwipe=close;
  else if(closeSwipe===close)closeSwipe=null;
 }
 function close(){reveal(false)}
 reveal(false);
 let start,ignoreUntil=0;
 row.onpointerdown=ev=>{
  if(ev.button!==0)return;
  start=[ev.clientX,ev.clientY];row.setPointerCapture?.(ev.pointerId);
 };
 row.onpointermove=ev=>{
  if(!start)return;
  const dx=ev.clientX-start[0],dy=ev.clientY-start[1];
  if(Math.abs(dy)>10&&Math.abs(dy)>=Math.abs(dx)){start=null;return}
  if(Math.abs(dx)>24&&Math.abs(dx)>1.3*Math.abs(dy)){
   reveal(dx<0);ignoreUntil=Date.now()+400;start=null;
  }
 };
 row.onpointerup=row.onpointercancel=()=>{start=null};
 row.onclick=()=>{if(Date.now()>=ignoreUntil)reveal(!wrap.classList.contains('tx-open'))};
 row.onkeydown=ev=>{
  if(['Enter',' ','ArrowLeft','ArrowRight','Escape'].includes(ev.key)){
   ev.preventDefault();
   const open=ev.key==='ArrowLeft'||(['Enter',' '].includes(ev.key)&&!wrap.classList.contains('tx-open'));
   reveal(open);if(open)(edit.disabled?remove:edit).focus();
  }
 };
 actions.onkeydown=ev=>{if(ev.key==='Escape'){ev.preventDefault();close();row.focus()}};
 function manage(deleting){
  if(busy)return;
  close();
  if(isCardApprovalEntry(e)&&!deleting){openCardCost(e);return;}
  if(e.linked_source==='supplier-payment'&&!deleting){openSupplierPayment(e);return;}
  if(e.linked_source==='expense'){
   location.href='restaurant-expenses.html?business=restaurant&v=historical-dates-01&payment='+encodeURIComponent(e.id)+(deleting?'&removePayment=1':'');
  }else if(deleting)cancelEntry(e);
  else openEntry(e);
 }
 edit.onclick=()=>manage(false);remove.onclick=()=>manage(true);
 return wrap;
}
const allocationPending=e=>e.linked_source==='supplier-payment'&&!(state.allocations||[]).some(a=>a.entry_id===e.id&&Number(a.amount)>0);
function renderRows(target,entries,accounts,ledger){
 target.replaceChildren();
 for(const e of entries){
  const row=el('article','','fund-row');
  const label=e.kind==='transfer'?(personalTransferLabel(accounts.get(e.account_id),accounts.get(e.to_account_id))||(accounts.get(e.to_account_id)?.kind==='card'?'카드대금 납부':'계좌이체')):
   e.kind==='out'?(accounts.get(e.account_id)?.kind==='card'?'카드사용':isContributionMemo(e.memo)?'공제·적립금':'출금'):kinds[e.kind];
  const name=el('div',ledger&&e.memo?e.memo:label);
  if(ledger){
   if(e.to_account_id)name.append(el('small',(personalTransferLabel(accounts.get(e.account_id),accounts.get(e.to_account_id))?label+' · ':'')+(accounts.get(e.account_id)?.name||'계좌')+' → '+(accounts.get(e.to_account_id)?.name||'계좌')));
   else if(e.memo&&label!==e.memo&&label!=='입금'&&label!=='출금')name.append(el('small',label));
  }else name.append(el('small',(accounts.get(e.account_id)?.name||'계좌')+(e.to_account_id?' → '+(accounts.get(e.to_account_id)?.name||'계좌'):'')+(e.memo?' · '+e.memo:'')));
  if(e.kind==='purchase')name.append(el('small',e.linked_source==='butcher'?'정육점 수금 자동 반영':e.linked_source==='butcher-payment'?'정육점 수금 연동':e.linked_source==='supplier-payment'?(allocationPending(e)?'실제 지불 · 매입 연결 확인 필요':'매입 미지급금 차감'):'이전 지불 기록'));
  if(isCardApprovalEntry(e))name.append(el('small',String(e.memo).startsWith('카드 미분류 · ')?(e.before_opening?'비용 분류 대기 · 과거 카드 사용내역':'비용 분류 대기 · 카드 사용액 반영 완료'):'승인내역 연동 · 매입·지출 중복 등록 방지'));
  const sourceBefore=e.before_opening===true,destBefore=e.to_before_opening===true;
  if(ledger?ledger===e.to_account_id?destBefore:sourceBefore:sourceBefore||destBefore){
   const partial=!ledger&&e.to_account_id&&sourceBefore!==destBefore;
   const excludedAccount=partial?accounts.get(sourceBefore?e.account_id:e.to_account_id)?.name:'';
   name.append(el('small',partial?'시작일 이전 내역 · '+(excludedAccount||'해당 장부')+' 잔액에서만 제외':'시작일 이전 내역 · 현재 잔액에서 제외'));
  }
  if(e.linked_source==='butcher'&&!e.account_id)name.append(el('small','결제수단 확인 필요 · 계좌 잔액에서 제외'));
  if(Number(e.discount_amount))name.append(el('small','할인 '+won(e.discount_amount)));
  const sign=historyDirection(e,ledger);
  if(!sign)row.classList.add('internal-move');
  if(sign>0)row.classList.add('incoming');
  row.append(el('time',e.date),name,el('strong',won(sign?sign*Number(e.amount):e.amount),sign>0?'flow-in':sign<0?'flow-out':''));
  if(e.linked_source==='restaurant-sale'){
   row.append(el('small','매출내역에서 수정·삭제'));
  }else if(e.linked_source==='butcher'){
   row.append(el('small','정육점에서 수정·취소'));
  }else{
   target.append(installRowActions(row,e));continue;
  }
  target.append(row);
 }
}
let deposit=null,depositRequest=null,editingDeposit=null,depositEditRequest=null;
const depositExpected=d=>({name:d.name,contract_date:d.contract_date,total:Number(d.total),paid:Number(d.paid)});
function drawDeposits(){
 let total=0, due=0;
 for(const d of state.deposits||[]){
  total+=Number(d.total);
  due+=Math.max(0,Number(d.total)-Number(d.paid??0));
 }
 $('deposit-contract-sum').textContent='총 '+won(total);
 $('deposit-due-sum').hidden=due===0;
 $('deposit-due-sum').textContent=due?'미지급 '+won(-due):'';$('deposit-due-sum').classList.toggle('negative',due>0);
 const list=$('deposits');
 list.replaceChildren();
 if(!state.deposits?.length)list.append(el('p','등록된 보증금이 없습니다.','fund-account-empty'));
 $('deposit-new').disabled=busy;
 for(const d of state.deposits||[]){
  const row=el('article','','fund-card');
  const remaining=Math.max(0,Number(d.total)-Number(d.paid));
  const settlement=el('p','지급액 '+won(d.paid)+' · 미지급금 ');settlement.append(el('span',won(-remaining),remaining>0?'negative':''));
  row.append(el('strong',d.name),el('p','계약일 '+d.contract_date),el('p','보증금 총액 '+won(d.total)),settlement);
  if(d.opening_paid)row.append(el('p','시작잔액 반영분 '+won(d.opening_paid)));
  const actions=el('div','','deposit-card-actions');
  if(Number(d.paid)<Number(d.total)){
   const button=el('button','추가 지급');
   button.type='button';button.disabled=busy;button.onclick=()=>openDeposit(d);actions.append(button);
  }
  const edit=el('button','수정'),remove=el('button','삭제','deposit-delete');
  edit.type=remove.type='button';edit.disabled=busy;remove.disabled=busy||Number(d.paid)!==0;
  edit.onclick=()=>openDepositEdit(d);remove.onclick=()=>deleteDeposit(d);
  actions.append(edit,remove);row.append(actions);
  if(Number(d.paid)!==0)row.append(el('small','지급액이 있는 보증금은 삭제할 수 없습니다.','deposit-delete-note'));
  list.append(row);
 }
}
function updateDepositEdit(){
 const remaining=Number($('deposit-edit-total').value)-Number(editingDeposit?.paid||0);
 $('deposit-edit-due').textContent=remaining<0?'지급액보다 적음':won(-remaining);
 $('deposit-edit-due').classList.toggle('negative',remaining!==0);
}
function openDepositEdit(d){
 if(busy)return;
 editingDeposit=d;depositEditRequest=crypto.randomUUID();
 $('deposit-edit-error').textContent='';
 $('deposit-edit-name').value=d.name;
 $('deposit-edit-date').value=d.contract_date;$('deposit-edit-date').max=today();
 $('deposit-edit-total').value=d.total;$('deposit-edit-total').min=Math.max(1,Number(d.paid));
 $('deposit-edit-paid').textContent=won(d.paid);
 updateDepositEdit();$('deposit-edit-editor').showModal();
}
$('deposit-edit-form').oninput=updateDepositEdit;
$('deposit-edit-close').onclick=()=>{if(!busy)$('deposit-edit-editor').close()};
$('deposit-edit-editor').addEventListener('cancel',e=>{if(busy)e.preventDefault()});
$('deposit-edit-form').onsubmit=e=>{
 e.preventDefault();if(!editingDeposit||busy)return;
 const name=$('deposit-edit-name').value.trim();
 if(!name){$('deposit-edit-error').textContent='보증금명을 입력해 주세요.';return}
 save($('deposit-edit-form'),'deposit-edit-error','deposit_edit',{
  id:depositEditRequest,deposit_id:editingDeposit.id,expected:depositExpected(editingDeposit),
  name,date:$('deposit-edit-date').value,total:Number($('deposit-edit-total').value)
 },$('deposit-edit-editor'));
};
async function deleteDeposit(d){
 if(busy||Number(d.paid)!==0)return;
 if(!confirm(d.name+' · '+won(d.total)+' 보증금을 삭제할까요? 지급액이 없는 계약만 삭제되며 통장·현금 잔액은 변경되지 않습니다.'))return;
 busy=true;$('deposit-list-status').textContent='삭제 중…';drawDeposits();
 try{
  state=await fundWrite('deposit_delete',{id:crypto.randomUUID(),deposit_id:d.id,expected:depositExpected(d)});
  $('deposit-list-status').textContent='보증금이 삭제되었습니다.';
 }catch(e){$('deposit-list-status').textContent=e.message+' 장부를 새로고침해 확인해 주세요.'}
 finally{busy=false;draw()}
}
function updateDeposit(){
 const amount=Number($('deposit-amount').value);
 const due=deposit?deposit.total-deposit.paid:Number($('deposit-total').value);
 $('deposit-amount').max=due;
 const remaining=due-amount;
 $('deposit-remaining').textContent=remaining<0?'초과 '+won(-remaining):won(-remaining);$('deposit-remaining').classList.toggle('negative',remaining>0);
 const withdraw=amount>0&&($('deposit-mode').value==='withdraw'||deposit!==null);
 $('deposit-account').closest('label').hidden=!withdraw;
 $('deposit-account').required=withdraw;
}
function openDeposit(d=null){
 if(busy)return;
 deposit=d;depositRequest=crypto.randomUUID();
 $('deposit-form').reset();$('deposit-error').textContent='';
 $('deposit-title').textContent=d?d.name+' · 추가 지급':'보증금 등록';
 for(const id of ['deposit-name','deposit-total','deposit-mode']){
  $(id).disabled=!!d;$(id).closest('label').hidden=!!d;
 }
 $('deposit-date').value=today();$('deposit-date').max=today();$('deposit-date').min=d?.contract_date||'';
 $('deposit-amount').min=d?1:0;
 fillAccountSelect($('deposit-account'),state.accounts.filter(a=>a.kind!=='card'));
 updateDeposit();$('deposit-editor').showModal();
}
$('deposit-new').onclick=()=>openDeposit();
$('deposit-form').oninput=updateDeposit;
$('deposit-close').onclick=()=>{if(!busy)$('deposit-editor').close()};
$('deposit-editor').addEventListener('cancel',e=>{if(busy)e.preventDefault()});
$('deposit-form').onsubmit=e=>{
 e.preventDefault();
 const data={id:depositRequest,date:$('deposit-date').value,amount:Number($('deposit-amount').value)};
 if(deposit)data.deposit_id=deposit.id;
 else Object.assign(data,{name:$('deposit-name').value.trim(),total:Number($('deposit-total').value),opening:$('deposit-mode').value==='opening'});
 if(data.amount&&!data.opening)data.account_id=$('deposit-account').value;
 save($('deposit-form'),'deposit-error',deposit?'deposit_pay':'deposit_create',data,$('deposit-editor'));
};
async function deleteAccount(a){
 if(busy)return;
 if(a.receipt_method){alert('정육점 수금과 연결된 계좌·카드는 삭제할 수 없습니다.');return;}
 if(state.entries.some(e=>e.account_id===a.id||e.to_account_id===a.id)){alert('거래내역이 있는 계좌·카드는 삭제할 수 없습니다. 수정에서 사용 중지해 주세요.');return;}
 if(!confirm(a.name+'을(를) 삭제할까요?'+(Number(a.opening_balance)?' 시작잔액 '+won(a.opening_balance)+'도 함께 제거됩니다.':'')))return;
 busy=true;
 try{state=await fundWrite('delete_account',{id:a.id,version:a.version});busy=false;draw();$('fund-status').textContent='삭제되었습니다.';}
 catch(error){$('fund-status').textContent=error.message;alert(error.message);}
 finally{busy=false;}
}
const kindSelect=$('account-kind');
const baseOptions=Array.from(kindSelect.options,option=>({name:option.text,value:option.value,base:option.dataset.base||option.value}));
const kindButton=el('button','+ 추가');
kindButton.type='button';
kindButton.setAttribute('aria-label','종류 추가');
const kindLabel=kindSelect.closest('label');
kindLabel.htmlFor=kindSelect.id;
const kindRow=el('div','');
kindRow.style.cssText='display:flex;align-items:center;gap:8px';
kindLabel.after(kindRow);
kindRow.append(kindLabel,kindButton);
kindLabel.style.flex='1';
function kindKey(){return 'halla.restaurant.fundKinds:'+sessionIdentity()}
function customKinds(){return JSON.parse(localStorage.getItem(kindKey())||'[]')}
function showKinds(){
 kindSelect.replaceChildren(...baseOptions.map(k=>{const option=new Option(k.name,k.value);option.dataset.base=k.base;return option}));
 for(const k of customKinds()){
  const option=new Option(k.name,'custom:'+k.id);
  option.dataset.base=k.base;
  kindSelect.add(option);
 }
}
function baseKind(){return kindSelect.selectedOptions[0].dataset.base||kindSelect.value}
kindButton.onclick=()=>{
 if(kindSelect.value==='personal'){alert('개인통장은 장부명을 바꾸어 구분할 수 있습니다.');return}
 const base=baseKind();
 const baseName=baseOptions.find(k=>k.base===base).name;
 const name=prompt(baseName+' 방식으로 관리할 새 종류 이름을 입력하세요.')?.trim();
 if(!name)return;
 if(name.length>60){alert('종류 이름은 60자까지 입력해 주세요.');return}
 try{
  showKinds();
  const existing=Array.from(kindSelect.options).find(o=>o.text===name);
  if(existing){kindSelect.value=existing.value;return}
  const id=crypto.randomUUID();
  localStorage.setItem(kindKey(),JSON.stringify([...customKinds(),{id,name,base}]));
  showKinds();kindSelect.value='custom:'+id;
 }catch{alert('종류를 저장할 수 없습니다. 브라우저 저장 공간을 확인해 주세요.')}
};
function showPersonalAccountHint(){
 $('account-personal-note').hidden=kindSelect.value!=='personal';
}
kindSelect.addEventListener('change',showPersonalAccountHint);
function openAccount(a=null){
 if(busy)return;editing=a;accountId=a?.id||crypto.randomUUID();$('account-form').reset();
 $('account-title').textContent=a?'장부 수정':'장부 등록';
 $('account-name').value=a?.name||'';$('account-kind').value=a?.kind||'bank';$('account-date').value=a?.opening_date||today();$('account-date').max=today();
 showKinds();
 kindSelect.value=isPersonalFundAccount(a)?'personal':a?.kind||'bank';
 const savedKind=a&&localStorage.getItem(kindKey()+':'+a.id);
 if(!isPersonalFundAccount(a)&&savedKind&&Array.from(kindSelect.options).some(o=>o.value===savedKind&&o.dataset.base===a.kind))kindSelect.value=savedKind;
 $('account-opening').value=a?.opening_balance||0;$('account-active').value=a?.archived?'archived':'active';
 $('account-active').disabled=!a;$('account-error').textContent='';showPersonalAccountHint();$('account-editor').showModal();
}
const weekdays='일월화수목금토';
let ledgerId,dayKey,detailMode='',monthRows=[];
const utcDate=key=>new Date(key+'T00:00:00Z');
const iso=d=>d.toISOString().slice(0,10);
function shift(key,n,month=false){
 const d=utcDate(key);
 if(month)d.setUTCMonth(d.getUTCMonth()+n,1);
 else d.setUTCDate(d.getUTCDate()+n);
 return iso(d);
}
function direction(e,id){
 if(e.to_account_id===id)return 1;
 return e.kind==='in'?1:-1;
}
function summarize(rows,id){
 const sums=[0,0],counts=[0,0];
 for(const e of rows){
  const i=direction(e,id)>0?0:1;
  sums[i]+=Number(e.amount);counts[i]++;
 }
 return [sums[0],-sums[1]||0,sums[0]-sums[1]].map((amount,i)=>({
  amount,count:i===2?rows.length:counts[i],label:['입금','출금','합계'][i],color:['flow-in','flow-out','flow-net'][i]
 }));
}
function monthEntries(entries,id,month){
 return entries.filter(e=>!e.cancelled_at&&e.date?.startsWith(month+'-')&&(e.account_id===id||e.to_account_id===id));
}
function renderSummary(container,entries,daily){
 container.replaceChildren();
 summarize(entries,ledgerId).forEach(({amount,count,label,color},i)=>{
  const row=el(daily?'button':'div','','flow-summary '+color);
  const name=el('span',label);
  if(daily||i<2)name.append(el('small',daily?count+'건':' ('+count+'건)'));
  row.append(el('i',daily?['↓','↑','='][i]:''),name,el('strong',won(amount)));
  if(daily){
   row.disabled=!count;
   row.append(el('b',count?'›':''));
   row.onclick=()=>{showDayView(label);$('day-back').focus({preventScroll:true})};
  }
  container.append(row);
 });
}
function showDayView(mode){
 detailMode=mode;
 $('day-error').textContent='';
 renderDay();
 $('ledger-day').querySelector('.view-content').scrollTop=0;
}
$('day-back').onclick=()=>{
 const index=['입금','출금','합계'].indexOf(detailMode);
 showDayView('');
 $('day-summary').children[index]?.focus({preventScroll:true});
};
function renderDay(){
 const d=utcDate(dayKey);
 $('day-title').textContent=dayKey.replaceAll('-','. ')+'('+weekdays[d.getUTCDay()]+')';
 const accounts=new Map(state.accounts.map(a=>[a.id,a]));
 const account=accounts.get(ledgerId);
 $('day-account').textContent=account.name;
 $('day-icon').innerHTML=accountIcons[account.kind]||accountIcons.bank;
 const entries=monthRows.filter(e=>e.date===dayKey);
 const filtered=entries.filter(e=>detailMode==='합계'||direction(e,ledgerId)===(detailMode==='입금'?1:-1));
 if(!filtered.length)detailMode='';
 $('day-back').hidden=!detailMode;
 $('day-kind').textContent=detailMode?(detailMode==='합계'?'전체':detailMode)+' 내역':'입출금 내역';
 $('day-summary').replaceChildren();
 if(!detailMode)renderSummary($('day-summary'),entries,true);
 renderRows($('day-details'),detailMode?filtered:[],accounts,ledgerId);
 if(!entries.length)$('day-details').textContent='이 날짜에 거래가 없습니다.';
}
function selectDay(key){
 dayKey=key;detailMode='';$('day-error').textContent='';
 renderCalendar();
 if(!$('ledger-day').open){renderDay();$('ledger-day').showModal()}
 $('ledger-day').querySelector('.view-content').scrollTop=0;
}
function renderCalendar(){
 const a=state.accounts.find(a=>a.id===ledgerId);
 if(!a)return;
 const month=dayKey.slice(0,7),first=month+'-01',now=today();
 $('cal-month').textContent=month.replace('-','. ');
 $('cal-label').textContent=a.kind==='card'?(a.balance>0?'카드 선납금':'카드 미결제금'):'현재 잔액';
 $('cal-balance').textContent=won(a.balance);$('cal-balance').classList.toggle('negative',a.kind==='card'&&Number(a.balance)<0);
 $('cal-new').hidden=!!a.archived;
 monthRows=monthEntries(state.entries,ledgerId,month);
 renderSummary($('cal-summary'),monthRows,false);
 drawMonthGrid($('cal-grid'),{month,selected:dayKey,now,
  values:key=>summarize(monthRows.filter(e=>e.date===key),ledgerId).slice(0,2),onDay:selectDay});
 if($('ledger-day').open)renderDay();
}
function openCalendar(id){
 ledgerId=id;dayKey=today();
 $('cal-account').replaceChildren(...state.accounts.map(a=>new Option(a.name,a.id)));
 $('cal-account').value=id;
 renderCalendar();$('ledger-calendar').showModal();
 $('ledger-calendar').querySelector('.view-content').scrollTop=0;
}
$('cal-account').onchange=()=>{ledgerId=$('cal-account').value;renderCalendar()};
for(const [suffix,delta] of [['prev',-1],['next',1]]){
 $('cal-'+suffix).onclick=()=>{dayKey=shift(dayKey,delta,true);renderCalendar()};
 $('day-'+suffix).onclick=()=>selectDay(shift(dayKey,delta));
}
function applyPeriod(from,to){
 historyRange=[from,to];
 drawHistory();
 $('history-panel').querySelector('.view-content').scrollTop=0;
}
$('cal-list').onclick=()=>{
 historyMode=2;
 const first=dayKey.slice(0,7)+'-01';
 historyRange=[first,shift(shift(first,1,true),-1)];
 [$('fund-from').value,$('fund-to').value]=historyRange;
 $('fund-filter').dispatchEvent(new Event('period-month'));
 openPanel('history-panel',ledgerId);
};
$('cal-new').onclick=()=>{
 if(busy)return;
 const card=state.accounts.find(a=>a.id===ledgerId).kind==='card';
 openEntry();
 $('fund-kind').value=card?'card':'in';updateKind();
 $('fund-source').value=ledgerId;updateDestination();
};
function openPanel(id,account=''){
 const panel=$(id);
 if(id==='history-panel'){
  $('fund-account-filter').value=account;
  drawHistory();
 }
 panel.showModal();
 panel.querySelector('.view-content').scrollTop=0;
}
for(const button of document.querySelectorAll('[data-close]')){
 button.onclick=()=>$(button.dataset.close).close();
}
const modes={
 in:['입금 계좌·현금 또는 환불 카드','운영자금 입금','입금받은 통장이나 현금을 선택하세요. 카드 환불은 해당 카드를 선택하세요.'],
 out:['출금 통장·현금','운영자금 인출','일반 출금은 자금 장부에만 반영됩니다. 식당 비용은 매입·지출 등록을 선택하세요.'],
 purchaseCost:['지급 장부','구입한 식자재 또는 업체','신규 매입과 지불을 함께 등록하거나 기존 미지급금을 지불합니다.'],
 expenseCost:['결제 장부','택배비, 소모품, 인건비','신규 지출과 결제를 함께 등록하거나 기존 지출 결제와 연결합니다.'],
 contribution:['출금 통장·현금','노란우산 공제부금','식당 자금에서 납입한 경우에만 기록하세요. 통장 잔액만 차감하고 식당 영업 지출에는 반영하지 않습니다.'],
 card:['사용한 카드','비품 구입','지출내역에서 카드로 결제한 건은 다시 등록하지 마세요.'],
 transfer:['보내는 통장·현금','매장현금을 통장에 입금','식당 통장·현금 사이에서 옮긴 금액을 기록합니다.'],
 payment:['출금 통장','이번 달 카드대금 납부','납부한 금액만큼 카드 미결제금이 줄어듭니다.']
};
function showDebt(){
 const card=state.accounts.find(a=>a.id===$('fund-destination').value);
 const box=$('card-balance');
 box.hidden=$('fund-kind').value!=='payment'||!card;
 box.textContent=box.hidden?'':'카드 미결제금 '+won(Math.min(0,Number(card.balance)));
 box.classList.toggle('negative',!box.hidden&&Number(card?.balance)<0);
 const source=state.accounts.find(a=>a.id===$('fund-source').value),date=$('fund-date').value;
 const destination=$('fund-destination-label').hidden?null:card;
 if($('fund-kind').value==='transfer'){
  const label=personalTransferLabel(source,destination);
  $('fund-entry-hint').textContent=label?label+' · 양쪽 장부에 이체 1건만 기록합니다. 매입·지출은 다시 등록하지 않습니다.':modes.transfer[2];
 }
 const before=[source,destination].filter(a=>a?.opening_date&&date&&date<a.opening_date);
 const note=$('fund-history-note');note.hidden=!before.length;
 note.textContent=before.length?'시작일 이전 거래 · '+before.map(a=>a.name).join(', ')+' 현재 잔액에서 제외됩니다. 거래내역은 등록됩니다.':'';
}
function updateDestination(){
 const kind=$('fund-kind').value,select=$('fund-destination'),previous=select.value;
 const targets=state.accounts.filter(a=>kind==='payment'?a.kind==='card':kind==='transfer'&&a.kind!=='card'&&a.id!==$('fund-source').value);
 fillAccountSelect(select,targets);
 if(previous&&targets.some(a=>a.id===previous&&!a.archived))select.value=previous;
 if(kind==='payment'){
  for(const option of select.options)if(option.value)option.textContent=targets.find(a=>a.id===option.value).name;
  if(select.options.length===2)select.selectedIndex=1;
 }
 if(select.required&&select.options.length===1)select.options[0].textContent=kind==='payment'?'장부목록에서 카드를 등록하세요':'받을 계좌를 추가하세요';
 showDebt();
}
$('fund-source').onchange=updateDestination;
$('fund-destination').onchange=showDebt;$('fund-date').oninput=$('fund-date').onchange=showDebt;
const isManualCost=mode=>mode==='purchaseCost'||mode==='expenseCost';
function updateKind(){
 const kind=$('fund-kind').value,move=kind==='transfer'||kind==='payment',cost=isManualCost(kind);
 const [source,example,hint]=modes[kind];
 $('fund-error').textContent='';
 $('fund-source-label').textContent=source;
 $('fund-entry-hint').textContent=hint;
 $('fund-entry-note').textContent=cost?'다음 화면에서 거래처·세부 구분을 확인한 후 저장하세요. 자금 장부와 매입·지출에 한 번만 반영합니다.':'저장하면 자금 장부에만 기록됩니다.';
 $('fund-submit').textContent=cost?'다음 · 분류 확인':'저장';
 $('fund-memo').placeholder='예: '+example;
 $('fund-memo').required=kind==='contribution';
 $('fund-memo').maxLength=cost?300:kind==='contribution'?990:1000;
 $('payee-label').hidden=kind!=='out'&&kind!=='card';
 $('fund-payee').value='';
 $('fund-destination-label').hidden=!move;
 $('destination-caption').textContent=kind==='payment'?'납부할 카드':'받는 통장·현금';
 $('fund-destination').required=move;
 $('fund-destination').value='';
 const sources=state.accounts.filter(a=>kind==='in'||(kind==='card'?a.kind==='card':kind==='payment'?a.kind==='bank':a.kind!=='card'));
 const select=$('fund-source'),previous=select.value;
 fillAccountSelect(select,sources);
 if(previous&&sources.some(a=>a.id===previous&&!a.archived))select.value=previous;
 if(select.options.length===1)select.options[0].textContent=kind==='card'?'장부목록에서 카드를 등록하세요':'계좌를 먼저 등록하세요';
 updateDestination();
}
let editingEntry=null;
function openEntry(e=null){
 if(busy)return;
 editingEntry=e;
 entryId=crypto.randomUUID();
 $('fund-form').reset();
 $('fund-date').value=today();$('fund-date').max=today();
 $('fund-title').textContent=e?'입출금 수정':'입출금 등록';
 $('fund-kind').disabled=!!e?.depositPayment;
 for(const option of $('fund-kind').options)if(isManualCost(option.value)){option.disabled=!!e;option.hidden=!!e;}
 if(e){
  const isCard=id=>state.accounts.some(a=>a.id===id&&a.kind==='card');
  $('fund-kind').value=e.kind==='transfer'&&isCard(e.to_account_id)?'payment':e.kind==='out'&&isCard(e.account_id)?'card':e.kind==='out'&&!e.depositPayment&&isContributionMemo(e.memo)?'contribution':e.kind;
 }
 updateKind();
 if(e){
  $('fund-date').value=e.date;
  $('fund-source').value=e.account_id;
  updateDestination();
  $('fund-destination').value=e.to_account_id||'';
  showDebt();
  $('fund-amount').value=e.amount;
  $('fund-memo').value=$('fund-kind').value==='contribution'?stripContributionMemo(e.memo):e.memo||'';
  $('fund-payee').value=$('fund-kind').value==='contribution'?'':e.restaurantPayee||'';
  if(e.depositPayment){
   $('payee-label').hidden=true;
   $('fund-entry-hint').textContent='보증금 지급액과 미지급금이 함께 변경됩니다.';
  }
 }
 $('fund-editor').showModal();
}
async function save(form,errorId,action,data,dialog){
 if(busy)return;busy=true;for(const x of form.querySelectorAll('button'))x.disabled=true;
 try{state=await fundWrite(action,data);if(action==='account'){
  
  const key=kindKey()+':'+data.id;
  try{if(kindSelect.value.startsWith('custom:'))localStorage.setItem(key,kindSelect.value);else localStorage.removeItem(key)}
  catch{alert('계좌는 저장됐지만 이 기기에 종류 이름을 저장할 수 없습니다.')}
 }dialog.close();busy=false;draw();}
 catch(e){
  $(errorId).textContent=e.message.replace(/^INVALID_(DUPLICATE_RECEIPT|RECEIPT_PAYEE) /,'');
  if(e.message.startsWith('INVALID_RECEIPT_PAYEE')) $('fund-payee').focus();
 }
 finally{busy=false;for(const x of form.querySelectorAll('button'))x.disabled=false}
}
async function cancelEntry(e){
 if(busy||!confirm(isCardApprovalEntry(e)?'카드 승인 연결을 취소할까요? 카드 잔액과 연결 전 매입·지출 결제 상태를 되돌립니다. 매입·지출 자체는 삭제하지 않습니다.':e.kind==='purchase'?(e.linked_source==='supplier-payment'?'이 지불을 삭제할까요? 출금과 매입 지불이 함께 취소됩니다.':'이 지불을 삭제할까요? 식당 출금과 정육점 수금도 함께 취소됩니다.'):e.date+' · '+won(e.amount)+' 거래를 삭제할까요? 잔액에 반영된 금액도 되돌립니다.'))return;
 busy=true;draw();try{state=await fundWrite('cancel',{id:e.id})}catch(error){busy=false;draw();$($('ledger-day').open?'day-error':'fund-status').textContent=error.message;return}busy=false;draw();
}
$('account-new').onclick=()=>openAccount();$('entry-new').onclick=async()=>{
 if(busy)return;
 try{
  const {startScan}=await import('./bank-scan.js?v=bank-time-duplicate-01-contribution-01-personal-02-manual-cost-01-compact-import-01');
  $('scan-result').hidden=true;
  await startScan(state,next=>{state=next;draw()},count=>{
   $('scan-result').textContent=count+'건 거래 저장 완료';$('scan-result').hidden=false;
  });
 }catch(e){alert('거래 인식 화면을 열 수 없습니다. '+e.message)}
};
async function openSupplierPayment(entry){
 if(busy)return;
 const dialog=$('supplier-payment-editor'),form=$('supplier-payment-form'),saveButton=$('supplier-payment-save'),error=$('supplier-payment-error'),fields=$('supplier-payment-fields');
 if(dialog.open)return;
 form.reset();form.onsubmit=e=>e.preventDefault();fields.hidden=true;saveButton.disabled=true;error.textContent='지불 내역 불러오는 중…';
 $('supplier-payment-info').textContent=entry.date+' · '+won(-Number(entry.amount));
 busy=true;dialog.showModal();
 try{
  const details=await fundWrite('supplier_payment_details',{id:entry.id});
  const requestId=crypto.randomUUID(),old=details.expected;
  $('supplier-payment-info').textContent=details.supplier_name+' · '+old.date+' · '+won(-Number(old.amount))+(old.allocations.length?'':' · 매입 연결 확인 필요');
  const date=$('supplier-payment-date'),account=$('supplier-payment-account'),amount=$('supplier-payment-amount'),memo=$('supplier-payment-memo');
  date.value=old.date;date.max=today();amount.value=old.amount;memo.value=old.memo;
  const accounts=state.accounts.filter(a=>a.kind==='bank'||a.kind==='cash');
  fillAccountSelect(account,accounts);
  if(![...account.options].some(o=>o.value===old.account_id)){
   const original=accounts.find(a=>a.id===old.account_id);if(original)account.add(new Option(original.name+' (기존 계좌)',original.id));
  }
  account.value=old.account_id;
  const rows=$('supplier-payment-allocations');rows.replaceChildren();
  if(!details.rows.length)rows.append(el('p','연결할 미지급 매입이 없습니다. 해당 거래명세를 매입장부에 등록한 뒤 다시 연결해 주세요.','fund-note'));
  const inputs=[];
  for(const item of details.rows){
   const row=el('label','','supplier-allocation-row'),label=el('span',item.item||'매입 품목');
   label.append(el('small',item.date+' · 매입 '+won(item.total)+' · 배분 가능 '+won(item.available)));
   const input=el('input');input.type='number';input.min='0';input.max=Number(item.available);input.step='1';input.inputMode='numeric';input.value=Number(item.allocated||0);input.required=true;input.setAttribute('aria-label',(item.item||'매입 품목')+' 지불액');
   inputs.push({item,input});row.append(label,input);rows.append(row);
  }
  const refresh=()=>{
   const sum=inputs.reduce((n,x)=>n+Number(x.input.value||0),0),remaining=Number(amount.value)-sum;
   $('supplier-payment-total').textContent='품목별 지불 합계 '+won(sum)+(remaining?' · 차이 '+won(remaining):' · 금액 일치');
   $('supplier-payment-total').classList.toggle('negative',remaining!==0);
   return remaining===0;
  };
  form.oninput=refresh;fields.hidden=false;error.textContent='';refresh();saveButton.disabled=false;
  form.onsubmit=async event=>{
   event.preventDefault();if(busy||!form.reportValidity())return;
   if(!refresh()){error.textContent='품목별 지불액 합계와 실제 출금액을 맞춰 주세요.';return;}
   const allocations=inputs.filter(x=>Number(x.input.value)>0).map(x=>({purchase_id:Number(x.item.id),amount:Number(x.input.value)}));
   if(inputs.some(x=>Number(x.input.value)>0&&x.item.date>date.value)){error.textContent='지불일 이후의 매입품목에는 지불액을 입력할 수 없습니다.';return;}
   const data={id:requestId,original:details.id,expected:old,date:date.value,account_id:account.value,amount:Number(amount.value),memo:memo.value,allocations};
   const moneyChanged=data.date!==old.date||data.account_id!==old.account_id||data.amount!==Number(old.amount);
   if(!confirm(moneyChanged?'출금 날짜·계좌 또는 금액이 변경됩니다. 실제 통장 내역과 일치하는지 확인하셨나요?':'기존 출금액을 유지하고 품목별 지불내역을 수정할까요?'))return;
   busy=true;saveButton.disabled=true;error.textContent='저장 중…';
   try{state=await fundWrite('supplier_payment_edit',data);dialog.close();busy=false;draw();$('scan-result').textContent='매입대금 지불 수정 완료';$('scan-result').hidden=false;}
   catch(e){error.textContent=e.message;}
   finally{busy=false;saveButton.disabled=false;}
  };
 }catch(e){error.textContent=e.message;}
 finally{busy=false;}
}
$('supplier-payment-close').onclick=()=>{if(!busy)$('supplier-payment-editor').close()};
$('supplier-payment-editor').addEventListener('cancel',e=>{if(busy)e.preventDefault()});
async function openCardCost(entry){
 if(busy)return;
 if((state.pending_cards||[]).some(p=>String(p.id)===String(entry.id))){
  $('card-pending-open').click();return;
 }
 const dialog=$('card-cost-editor'),form=$('card-cost-form'),saveButton=$('card-cost-save'),error=$('card-cost-error');
 const mode=$('card-cost-mode'),group=$('card-cost-group'),custom=$('card-cost-custom'),supplier=$('card-cost-supplier'),item=$('card-cost-item');
 if(dialog.open)return;
 busy=true;form.onsubmit=e=>e.preventDefault();error.textContent='거래 분류 불러오는 중…';saveButton.disabled=true;form.querySelector('.fund-fields').hidden=true;
 $('card-cost-info').textContent=entry.date+' · '+won(-Number(entry.amount));dialog.showModal();
 try{
  const details=await fundWrite('card_cost_details',{id:entry.id});
  const [db,expense,purchase]=await Promise.all([
   import('./db.js?v=app-20261018-working-mobile-02'),
   import('./bank-scan-categories.js?v=online-purchase-01'),
   import('./restaurant-bank-purchase.js?v=category-catalog-01')
  ]);
  const [records,customers,saved,groups]=await Promise.all([db.getTransactions(),db.getCustomers(),db.getCashflowItems(),db.getCashflowGroups()]);
  const items=new Map(expense.defaultExpenseItems.map(v=>[v.code,v]));
  for(const v of saved)if(v.source==='restaurant-expense-items')items.set(v.code,v);
  const itemList=[...items.values()].filter(v=>!v.archived);
  const expenseGroups=expense.expenseGroupChoices(groups,itemList,records);
  const purchaseGroups=purchase.purchaseGroupChoices(records,state.entries);
  const archivedGroups=new Set(groups.filter(g=>g.source==='restaurant-expense-groups'&&g.archived).map(g=>g.name));
  const parties=purchase.purchaseChoices(customers,records).filter(p=>!purchase.isHallaSupplier(p.name)&&p.id!==purchase.hallaSupplier);
  const direct='__direct_group__';
  $('card-cost-info').textContent=details.date+' · '+details.merchant+' · '+won(-Number(details.amount));
  supplier.replaceChildren(new Option('매입처 선택',''),...parties.map(p=>new Option(p.name,String(p.id))),new Option(details.merchant+' 신규 매입처 등록','new'));
  if(details.supplier_id&&parties.some(p=>String(p.id)===String(details.supplier_id)))supplier.value=String(details.supplier_id);
  else {
   const matched=parties.filter(p=>expense.normalizedParty(p.name)===expense.normalizedParty(details.merchant));
   supplier.value=matched.length===1?String(matched[0].id):matched.length===0?'new':'';
  }
  const currentGroup=()=>group.value===direct?custom.value.trim():group.value;
  function refresh(){
   const isPurchase=mode.value==='purchase';
   $('card-cost-custom-label').hidden=group.value!==direct;custom.required=group.value===direct;custom.disabled=group.value!==direct;
   $('card-cost-supplier-label').hidden=!isPurchase;supplier.required=isPurchase;supplier.disabled=!isPurchase;
   const names=isPurchase?purchase.purchaseItemSuggestions(currentGroup(),records,state.entries,supplier.value==='new'?'':supplier.value):expense.expenseItemSuggestions(currentGroup(),itemList,records);
   $('card-cost-suggestions').replaceChildren(...names.map(n=>new Option(n,n)));
  }
  function configure(initial=false){
   const choices=mode.value==='purchase'?purchaseGroups.map(g=>({name:g,label:g})):expenseGroups;
   group.replaceChildren(new Option('선택해 주세요',''),...choices.map(g=>new Option(g.label,g.name)),new Option('직접 입력·새 구분',direct));
   custom.value='';
   if(initial&&details.group){
    if(choices.some(g=>g.name===details.group))group.value=details.group;
    else{group.value=direct;custom.value=details.group;}
   }
   refresh();
  }
  mode.value=details.mode;item.value=details.item||'';configure(true);
  mode.onchange=()=>configure(false);group.onchange=custom.oninput=supplier.onchange=refresh;
  error.textContent='';form.querySelector('.fund-fields').hidden=false;saveButton.disabled=false;
  form.onsubmit=async event=>{
   event.preventDefault();if(busy||!form.reportValidity())return;
   if(!currentGroup()||(mode.value==='expense'&&archivedGroups.has(currentGroup()))){error.textContent='사용할 세부 구분을 선택해 주세요.';return;}
   if(!confirm('카드 승인금액은 그대로 두고 매입·지출 분류를 수정할까요?'))return;
   busy=true;saveButton.disabled=true;error.textContent='저장 중…';
   try{
    state=await fundWrite('edit_card_cost',{id:details.id,version:details.version,mode:mode.value,group:currentGroup(),item:item.value.trim(),supplier_id:mode.value==='purchase'?supplier.value:null});
    dialog.close();busy=false;draw();$('scan-result').textContent='카드 비용 수정 완료 · 카드 잔액 변동 없음';$('scan-result').hidden=false;
   }catch(e){error.textContent=e.message;}
   finally{busy=false;saveButton.disabled=false;}
  };
 }catch(e){error.textContent=e.message;}
 finally{busy=false;}
}
$('card-cost-close').onclick=()=>{if(!busy)$('card-cost-editor').close()};
$('card-cost-editor').addEventListener('cancel',event=>{if(busy)event.preventDefault()});
$('card-pending-open').onclick=async()=>{
 if(busy)return;
 try{
  const {startScan}=await import('./bank-scan.js?v=bank-time-duplicate-01-contribution-01-personal-02-manual-cost-01-compact-import-01');
  $('scan-result').hidden=true;
  await startScan(state,next=>{state=next;draw()},count=>{
   $('scan-result').textContent=count+'건 비용 분류 완료 · 카드 잔액 중복 반영 없음';$('scan-result').hidden=false;
  },true);
 }catch(e){alert('미분류 화면을 열 수 없습니다. '+e.message)}
};

$('fund-kind').onchange=updateKind;
$('account-close').onclick=()=>{if(!busy)$('account-editor').close()};$('fund-close').onclick=()=>{if(!busy)$('fund-editor').close()};
for(const id of ['account-editor','fund-editor'])$(id).addEventListener('cancel',e=>{if(busy)e.preventDefault()});
$('account-form').onsubmit=e=>{e.preventDefault();if(!$('account-form').reportValidity())return;const personal=kindSelect.value==='personal';const name=baseKind()==='bank'?fundAccountName($('account-name').value,personal):$('account-name').value.trim();if(!name||name.length>100){$('account-error').textContent='장부명을 100자 이내로 입력해 주세요.';return}if(personal&&editing?.receipt_method){$('account-error').textContent='정육점 수금에 연결된 장부는 개인통장으로 변경할 수 없습니다.';return}save($('account-form'),'account-error','account',{id:accountId,version:editing?.version,name,kind:baseKind(),opening_date:$('account-date').value,opening_balance:Number($('account-opening').value),archived:$('account-active').value==='archived'},$('account-editor'))};
async function openManualCostRegistration(mode){
 if(busy||editingEntry||!isManualCost(mode))return;
 const account=state.accounts.find(a=>a.id===$('fund-source').value&&!a.archived&&a.kind!=='card');
 if(!account){$('fund-error').textContent='매입·지출을 지급할 통장 또는 현금 장부를 선택해 주세요.';return}
 const draft={accountId:account.id,code:mode==='purchaseCost'?'purchase':'expense',date:$('fund-date').value,amount:Number($('fund-amount').value),memo:$('fund-memo').value.trim()};
 if(!draft.date||draft.date>today()||!Number.isSafeInteger(draft.amount)||draft.amount<=0||draft.amount>999999999999){$('fund-error').textContent='날짜와 금액을 확인해 주세요.';return}
 busy=true;$('fund-submit').disabled=true;const editor=$('fund-editor');
 try{
  const {startManualCostEntry}=await import('./bank-scan.js?v=bank-time-duplicate-01-contribution-01-personal-02-manual-cost-01-compact-import-01');
  editor.close();
  await startManualCostEntry(state,next=>{state=next;draw()},count=>{
   $('scan-result').textContent=count+'건 매입·지출과 지급 등록 완료';$('scan-result').hidden=false;
  },draft);
 }catch(error){if(!editor.open)editor.showModal();$('fund-error').textContent=error.message||'매입·지출 등록을 열 수 없습니다.'}
 finally{busy=false;$('fund-submit').disabled=false}
}
$('fund-form').onsubmit=e=>{e.preventDefault();if(!$('fund-form').reportValidity())return;const mode=$('fund-kind').value;if(isManualCost(mode)){void openManualCostRegistration(mode);return}const kind=manualFundKind(mode);if(kind==='transfer'){const move={kind,account_id:$('fund-source').value,to_account_id:$('fund-destination').value,date:$('fund-date').value,amount:Number($('fund-amount').value)};const sourceMatch=personalTransferCounterpart(state.entries,state.accounts,move,move.to_account_id,editingEntry?.id),destinationMatch=personalTransferCounterpart(state.entries,state.accounts,move,move.account_id,editingEntry?.id);if((sourceMatch.length||destinationMatch.length)&&!confirm('같은 날짜·금액이 다른 이체·입출금으로 이미 기록되어 있습니다. 동일 거래라면 중복 등록하지 마세요. 서로 다른 거래임을 확인하고 진행할까요?'))return;}save($('fund-form'),'fund-error',editingEntry?'edit_entry':'post',{id:entryId,...(editingEntry?{original:editingEntry.id}:{}),kind,...(kind==='out'&&mode!=='contribution'?{restaurantPayee:$('fund-payee').value}:{}),date:$('fund-date').value,account_id:$('fund-source').value,to_account_id:kind==='transfer'?$('fund-destination').value:null,amount:Number($('fund-amount').value),memo:mode==='contribution'?contributionMemo($('fund-memo').value):$('fund-memo').value.trim()},$('fund-editor'))};
$('fund-filter').onsubmit=e=>{
 e.preventDefault();
 const from=$('fund-from').value,to=$('fund-to').value;
 if(from>to){alert('종료일을 시작일 이후로 선택해 주세요.');return}
 applyPeriod(from,to);
};
$('fund-account-filter').onchange=()=>{
 if(state){drawHistory();$('history-panel').querySelector('.view-content').scrollTop=0}
};

try{if(business!=='restaurant')throw Error('식당 사업장을 선택해 주세요.');state=await requireLedgerSession(loadFunds);draw();
 enableAllDates($('fund-refresh'), $('fund-from'), $('fund-to'), () => state.entries, ()=>applyPeriod($('fund-from').value,$('fund-to').value));
for(const button of document.querySelectorAll('button.fund-panel')){
 button.disabled=false;
 button.onclick=()=>openPanel(button.getAttribute('aria-controls'));
}
for(const id of ['account-new','entry-new'])$(id).disabled=false}catch(e){$('fund-error-banner').hidden=false;$('fund-error-banner').textContent=e.message}
