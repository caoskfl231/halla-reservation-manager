import {rpc} from './cloud-session.js?v=app-20261018-working-mobile-02';
import {business} from './business-context.js';
const $=id=>document.getElementById(id),money=n=>Number(n||0).toLocaleString('ko-KR')+'원';
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
let db,records=[],editing=null,busy=false;
const defaults=[['인건비','직원급여'],['인건비','일당'],['임대료','월세'],['임대료','관리비'],['공과금','전기요금'],['공과금','수도요금'],['공과금','가스요금'],['소모품','세제'],['소모품','휴지'],['소모품','청소용품']].map(([group,name],i)=>({code:'restaurant-expense-default-'+i,group,name,source:'restaurant-expense-items'}));
let expenseItems=[],masterEditing=null,masterBusy=false,expenseGroups=[],groupBusy=false,groupEditing=null;
const itemGroupOpen=new Map();
async function loadItems(){const saved=(await db.getCashflowItems()).filter(r=>r.source==='restaurant-expense-items');const map=new Map(defaults.map(r=>[r.code,r]));for(const r of saved)map.set(r.code,r);expenseItems=[...map.values()].filter(r=>!r.archived);fillItems();await loadGroups()}

function groupNames(){const hidden=new Set(expenseGroups.filter(r=>r.archived).map(r=>r.name));return [...new Set(['인건비','임대료','공과금','소모품','수수료','기타',...expenseGroups.filter(r=>!r.archived).map(r=>r.name),...expenseItems.map(r=>r.group),...records.map(r=>r.expenseGroup)].filter(name=>name&&!hidden.has(name)))].sort((a,b)=>a.localeCompare(b,'ko'))}
function groupLabel(name){return expenseGroups.find(r=>r.name===name)?.displayName||name}
function fillGroups(selected=$('item-group').value){$('item-group').replaceChildren(new Option('분류 선택',''));for(const name of groupNames())$('item-group').add(new Option(groupLabel(name),name));$('item-group').value=selected}
async function loadGroups(){expenseGroups=(await db.getCashflowGroups()).filter(r=>r.source==='restaurant-expense-groups');fillGroups()}
$('group-add').onclick=()=>{groupEditing=null;$('group-form').querySelector('h2').textContent='분류 추가';$('group-form').reset();$('group-error').textContent='';$('group-dialog').showModal()};
$('group-cancel').onclick=()=>{if(!groupBusy)$('group-dialog').close()};
$('group-dialog').addEventListener('cancel',e=>{if(groupBusy)e.preventDefault()});
$('group-form').onsubmit=async e=>{e.preventDefault();if(groupBusy)return;const name=$('group-name').value.trim().normalize('NFC');if(!name){$('group-error').textContent='분류명을 입력해 주세요.';return}if(groupNames().some(n=>n!==groupEditing&&groupLabel(n).normalize('NFC').toLowerCase()===name.toLowerCase())){$('group-error').textContent='이미 등록된 분류입니다.';return}groupBusy=true;$('group-save').disabled=true;$('group-cancel').disabled=true;try{const key=groupEditing||name;const existing=expenseGroups.find(r=>r.name===key);await db.updateCashflowGroup({...existing,archived:false,code:existing?.code||'restaurant-expense-group-'+encodeURIComponent(key.toLowerCase()),name:key,displayName:name,source:'restaurant-expense-groups'});await loadGroups();fillGroups(groupEditing||name);fillItems();render();$('group-dialog').close();drawItems();$('group-add').focus()}catch(error){$('group-error').textContent=error.message}finally{groupBusy=false;$('group-save').disabled=false;$('group-cancel').disabled=false}};

function fillItems(selected=''){const select=$('entry-item');select.replaceChildren(new Option('항목 선택',''));for(const r of expenseItems)select.add(new Option(groupLabel(r.group)+' · '+r.name,r.code));if(selected&&!expenseItems.some(r=>r.code===selected)&&editing)select.add(new Option((editing.expenseGroup||'기타')+' · '+(editing.expenseItemName||editing.itemName)+' (기존 항목)',selected));select.value=selected}
function itemTotal(item){
 return records.reduce((sum,r)=>{
 if(r.date<$('from').value||r.date>$('to').value)return sum;
 const matches=r.expenseItemCode?r.expenseItemCode===item.code:
 (r.expenseGroup===item.group&&(r.expenseItemName||r.itemName)===item.name);
 return sum+(matches?(Number(r.amount)||0):0);
 },0);
}
function filteredExpenseItems(){const q=$('items-search').value.trim().toLocaleLowerCase('ko-KR');return expenseItems.filter(r=>!q||(groupLabel(r.group)+' '+r.name).toLocaleLowerCase('ko-KR').includes(q))}
function openItemEditor(item=null){
 masterEditing=item;$('item-form').reset();fillGroups(item?.group||'');
 $('item-name').value=item?.name||'';$('item-title').textContent=item?'항목 수정':'항목 추가';
 $('item-error').textContent='';$('item-editor').showModal();
}
$('item-new').onclick=()=>{if(!masterBusy)openItemEditor()};
$('items-search').oninput=drawItems;
$('item-close').onclick=()=>{if(!masterBusy)$('item-editor').close()};
$('item-editor').addEventListener('cancel',e=>{if(masterBusy)e.preventDefault()});
function drawItems(){
 const visible=filteredExpenseItems(),query=$('items-search').value.trim().toLocaleLowerCase('ko-KR');
 $('items-count').textContent=visible.length+'개 항목';
 $('items-total').textContent='합계 '+money(visible.reduce((sum,item)=>sum+itemTotal(item),0));
 $('items-list').replaceChildren();
 $('items-period').textContent=$('from').value+' ~ '+$('to').value+' · 지출 합계';
 const names=groupNames().filter(name=>!query||groupLabel(name).toLocaleLowerCase('ko-KR').includes(query)||visible.some(r=>r.group===name));
 for(const [index,name] of names.entries()){
  const members=visible.filter(r=>r.group===name);
  const details=element('details','','item-category'),summary=element('summary','');
  details.open=query?true:(itemGroupOpen.get(name)??(index<2));
  details.ontoggle=()=>{if(!query)itemGroupOpen.set(name,details.open)};
  summary.append(element('span',groupLabel(name),'item-category-name'),element('strong',money(members.reduce((sum,item)=>sum+itemTotal(item),0)),'item-category-total'));
  details.append(summary);
  installCategorySwipe(summary,name);
  for(const item of members)details.append(makeItemRow(item));
  if(!members.length)details.append(element('p','등록된 항목이 없습니다. 아래에서 항목을 추가하세요.','items-empty'));
  $('items-list').append(details);
 }
 if(!names.length)$('items-list').append(element('p','검색 결과가 없습니다.','items-empty'));
}
async function deleteExpenseGroup(name){
 if(groupBusy||masterBusy)return;
 if(expenseItems.some(r=>r.group===name)){$('items-error').textContent='이 분류에 지출항목이 있습니다. 항목을 다른 분류로 옮기거나 삭제한 뒤 분류를 삭제해 주세요.';return}
 if(!confirm('「'+name+'」 분류를 삭제할까요? 기존 지출내역은 유지됩니다.'))return;
 groupBusy=true;drawItems();
 try{
 await loadItems();
 if(expenseItems.some(r=>r.group===name))throw Error('이 분류에 지출항목이 있습니다. 먼저 항목을 옮기거나 삭제해 주세요.');
 const existing=expenseGroups.find(r=>r.name===name);
 await db.updateCashflowGroup({...existing,code:existing?.code||'restaurant-expense-group-'+encodeURIComponent(name.toLowerCase()),name,source:'restaurant-expense-groups',archived:true});
 await loadGroups();itemGroupOpen.delete(name);$('items-error').textContent='분류를 삭제했습니다. 기존 지출내역은 유지됩니다.';
 }catch(e){$('items-error').textContent=e.message}
 finally{groupBusy=false;drawItems()}
}
function installCategorySwipe(summary,name){
 summary.classList.add('category-swipe');
 const front=element('span','','category-front');while(summary.firstChild)front.append(summary.firstChild);
 const actions=element('span','','category-actions'),edit=element('button','수정'),remove=element('button','삭제','item-delete');
 for(const b of [edit,remove]){b.type='button';b.tabIndex=-1;b.disabled=groupBusy||masterBusy}
 actions.append(edit,remove);summary.append(actions,front);
 let origin=null,dragged=false;
 function reveal(on){summary.classList.toggle('revealed',on);actions.setAttribute('aria-hidden',String(!on));for(const b of [edit,remove])b.tabIndex=on?0:-1}
 reveal(false);front.style.touchAction='pan-y';
 summary.onpointerdown=e=>{if(e.target.closest('button')||groupBusy||masterBusy)return;origin={x:e.clientX,y:e.clientY};dragged=false};
 summary.onpointermove=e=>{if(!origin)return;const dx=e.clientX-origin.x,dy=e.clientY-origin.y;if(Math.abs(dx)>24&&Math.abs(dx)>Math.abs(dy)*1.3){dragged=true;reveal(dx<0)}};
 summary.onpointerup=()=>{origin=null};summary.onpointercancel=()=>{origin=null};
 summary.onclick=e=>{if(dragged){e.preventDefault();dragged=false}else if(summary.classList.contains('revealed')&&!e.target.closest('button')){e.preventDefault();reveal(false)}};
 summary.onkeydown=e=>{if(e.target===summary&&['ArrowLeft','ArrowRight','Escape'].includes(e.key)){e.preventDefault();reveal(e.key==='ArrowLeft')}};
 summary.setAttribute('aria-label',groupLabel(name)+' · 왼쪽으로 밀거나 왼쪽 화살표 키로 수정·삭제');
 edit.onclick=e=>{e.preventDefault();e.stopPropagation();groupEditing=name;$('group-form').reset();$('group-form').querySelector('h2').textContent='분류 수정';$('group-name').value=groupLabel(name);$('group-error').textContent='';reveal(false);$('group-dialog').showModal()};
 remove.onclick=e=>{e.preventDefault();e.stopPropagation();deleteExpenseGroup(name)};
}
function makeItemRow(r){
 const row=element('div','','item-swipe'),front=element('div','','item-front'),label=element('div','','item-label');
 label.append(element('strong',r.name));
 front.append(label,element('strong',money(itemTotal(r)),'item-amount'));
 front.tabIndex=0;front.setAttribute('role','button');front.setAttribute('aria-label',r.name+' 수정·삭제 버튼 보기');front.setAttribute('aria-expanded','false');
 const actions=element('div','','item-swipe-actions'),edit=element('button','수정'),remove=element('button','삭제');
 for(const b of [edit,remove]){b.type='button';b.disabled=masterBusy;b.tabIndex=-1}
 remove.className='item-delete';actions.setAttribute('aria-hidden','true');actions.append(edit,remove);
 function reveal(show){row.classList.toggle('revealed',show);front.setAttribute('aria-expanded',String(show));actions.setAttribute('aria-hidden',String(!show));for(const b of [edit,remove])b.tabIndex=show?0:-1}
 let origin=null,moved=false;
 front.style.touchAction='pan-y';
 front.onpointerdown=e=>{if(masterBusy||e.button!==0)return;origin={x:e.clientX,y:e.clientY};moved=false};
 front.onpointermove=e=>{if(!origin)return;const dx=e.clientX-origin.x,dy=e.clientY-origin.y;if(Math.abs(dx)>24&&Math.abs(dx)>Math.abs(dy)*1.3){moved=true;reveal(dx<0)}};
 front.onpointerup=()=>{origin=null};
 front.onpointercancel=()=>{origin=null};
 front.onclick=()=>{if(!masterBusy&&!moved)reveal(!row.classList.contains('revealed'));moved=false};
 front.onkeydown=e=>{if(['Enter',' ','ArrowLeft','ArrowRight','Escape'].includes(e.key)){e.preventDefault();reveal(e.key==='ArrowRight'||e.key==='Escape'?false:e.key==='ArrowLeft'?true:!row.classList.contains('revealed'))}};
 edit.onclick=()=>{reveal(false);openItemEditor(r)};
 remove.onclick=()=>{if(confirm('항목을 삭제할까요? 기존 지출내역은 유지됩니다.'))saveItem({...r,archived:true})};
 row.append(actions,front);return row;
}
async function saveItem(row){if(masterBusy)return;masterBusy=true;drawItems();for(const b of $('item-form').querySelectorAll('button'))b.disabled=true;try{await db.updateCashflowItem(row);await loadItems();masterEditing=null;$('item-form').reset();$('item-title').textContent='항목 추가';$('items-error').textContent='저장되었습니다.';if($('item-editor').open)$('item-editor').close()}catch(e){($('item-editor').open?$('item-error'):$('items-error')).textContent=e.message}finally{masterBusy=false;drawItems();for(const b of $('item-form').querySelectorAll('button'))b.disabled=false}}
$('manage-items').onclick=()=>{if(!$('filters').reportValidity()||$('from').value>$('to').value){$('status').textContent='조회 기간을 확인해 주세요.';return}fillGroups();drawItems();$('items-error').textContent='';$('items-dialog').showModal()};
$('items-close').onclick=()=>{if(!masterBusy)$('items-dialog').close()};
$('items-dialog').addEventListener('cancel',e=>{if(masterBusy)e.preventDefault()});
$('item-reset').onclick=()=>{masterEditing=null;$('item-form').reset();$('item-title').textContent='항목 추가'};
$('item-form').onsubmit=e=>{e.preventDefault();const group=$('item-group').value.trim(),name=$('item-name').value.trim();if(!group||!name)return;if(expenseItems.some(r=>r.code!==masterEditing?.code&&r.group===group&&r.name===name)){$('item-error').textContent='같은 항목이 이미 있습니다.';return}saveItem({...masterEditing,code:masterEditing?.code||'restaurant-expense-'+crypto.randomUUID(),group,name,source:'restaurant-expense-items',archived:false})};
function selectedExpenseGroup(){const code=$('entry-item').value;const item=expenseItems.find(r=>r.code===code);return item?.group||(editing&&code===(editing.expenseItemCode||'legacy-'+editing.id)?editing.expenseGroup:'')||''}
function showExpenseGroup(){$('entry-group-label').textContent=selectedExpenseGroup()}
$('entry-item').onchange=showExpenseGroup;

$('from').value=today.slice(0,7)+'-01';$('to').value=today;
function element(tag,text,cls){const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e}
async function reload(){records=(await db.getTransactions()).filter(r=>r.category==='expense');const selected=$('group').value;$('group').replaceChildren(new Option('전체',''));for(const g of [...new Set(records.map(r=>r.expenseGroup||'기타'))].sort())$('group').add(new Option(groupLabel(g),g));$('group').value=selected;render()}
function render(){
 if(!$('filters').reportValidity()||$('from').value>$('to').value){$('status').textContent='조회 기간을 확인해 주세요.';return}
 const q=$('search').value.trim().toLowerCase(),g=$('group').value;
 const rows=records.filter(r=>r.date>=$('from').value&&r.date<=$('to').value&&(!g||(r.expenseGroup||'기타')===g)&&(!q||[r.supplierName,r.itemName,r.expenseItemName,r.memo].join(' ').toLowerCase().includes(q))).sort((a,b)=>b.date.localeCompare(a.date));
 const opened=new Set([...$('rows').querySelectorAll('details[open]')].map(e=>e.dataset.date));$('rows').replaceChildren();
 const days=new Map();for(const r of rows){if(!days.has(r.date))days.set(r.date,[]);days.get(r.date).push(r)}
 for(const [date,list] of days){const d=element('details','','purchase-day');d.dataset.date=date;d.open=opened.has(date);const s=element('summary','');s.append(element('span',date,'day-date'),element('span',list.length+'건','day-count'),element('span',money(list.reduce((n,r)=>n+Number(r.amount),0)),'day-total'));d.append(s);
 for(const r of list){const row=element('div','','expense-row'),name=element('div',r.itemName||r.supplierName||'—');name.append(element('small',groupLabel(r.expenseGroup||'기타')+' · '+(r.expenseItemName||'')+' · '+(r.paymentMethod||'기타')+(r.memo?' · '+r.memo:'')));const edit=element('button','수정·결제');edit.type='button';edit.onclick=()=>open(r);row.append(element('div',groupLabel(r.expenseGroup||'기타'),'classification'),name,element('div',r.paymentMethod||'기타','payment'),amountCell(r),edit);d.append(row)}$('rows').append(d)}
 const totals=paymentTotals(rows);
 $('paid-total').textContent=money(totals.paid);
 $('due-total').textContent=money(totals.due);
 $('unconfirmed').hidden=!totals.pending;
 $('unconfirmed').textContent='기존 지출 '+totals.pending+'건은 결제 확인 후 총결제와 미지급 잔액에 포함됩니다.';
 $('total').textContent=money(rows.reduce((n,r)=>n+Number(r.amount),0));$('count').textContent=rows.length+'건';$('empty').hidden=!!rows.length;$('status').textContent='날짜를 누르면 상세내역이 펼쳐집니다.';
}
let accounts = null;
const methods = {bank:'계좌이체', cash:'현금', card:'카드'};
function paidAmount(row) {
 return row.expensePayments.reduce((sum,p)=>sum+Number(p.amount),Number(row.priorPaid||0));
}
function paymentTotals(rows) {
 let paid=0, due=0, pending=0;
 for (const row of rows) {
  if (!Array.isArray(row.expensePayments)) { pending++; continue; }
  const amount=paidAmount(row);
  paid+=amount;
  due+=Number(row.amount)-amount;
 }
 return {paid,due,pending};
}
function amountCell(row) {
 const cell=element('div',money(row.amount),'amount');
 if (!Array.isArray(row.expensePayments)) {
  cell.append(element('small','결제 확인 필요'));
 } else {
  const paid=paidAmount(row);
  cell.append(element('small','결제 '+money(paid)),element('small','잔액 '+money(row.amount-paid)));
 }
 return cell;
}
function readPayments() {
 return [...$('payments').children].map(box=>({
  id:box.dataset.id, date:box.querySelector('.pay-date').value,
  amount:Number(box.querySelector('.pay-amount').value),
  restaurantPayee:box.querySelector('.restaurant-payee').value,
  kind:box.querySelector('.pay-kind').value, account:box.querySelector('.pay-account').value
 }));
}
function updateDue() {
 const paid=paidAmount({expensePayments:readPayments(),priorPaid:editing?.priorPaid});
 const due=Number($('entry-amount').value)-paid;
 $('due-summary').textContent=
  '결제 '+money(paid)+' · '+(due<0?'초과 '+money(-due):'미지급 잔액 '+money(due));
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
 <button type="button">결제 삭제</button>`;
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
  date.min=accounts.find(a=>a.id===account.value)?.opening_date||'';
 }
 kind.onchange=fillAccounts;
 account.onchange=syncDate;
 fillAccounts();
 box.querySelector('button').onclick=()=>{box.remove();updateDue()};
 $('payments').append(box);
 updateDue();
}
$('entry').addEventListener('input',updateDue);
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
function open(r=null) {
 if(!accounts){$('status').textContent='계좌 정보를 확인한 뒤 다시 시도해 주세요.';return}
 editing=r;
 $('entry').reset();
 fillItems(r?.expenseItemCode||(r?'legacy-'+r.id:''));
 $('entry-date').value=r?.date||today;
 showExpenseGroup();
 $('entry-amount').value=r?.amount||'';
 $('entry-memo').value=r?.memo||'';
 $('remove').hidden=!r;
 $('entry-error').textContent='';
 $('editor-title').textContent=r?'지출 수정 · 결제':'지출 등록';
 $('payments').replaceChildren();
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
$('entry').onsubmit=e=>{e.preventDefault();if(!$('entry').reportValidity())return;const amount=Number($('entry-amount').value),group=selectedExpenseGroup().trim();const item=expenseItems.find(r=>r.code===$('entry-item').value);if(!Number.isSafeInteger(amount)||amount<=0||!group||(!item&&!editing))return;
 const expensePayments=readPayments();
 if(updateDue()<0){$('entry-error').textContent='결제 합계가 지출금액을 초과합니다.';return}
 const paymentMethod=[...new Set(expensePayments.map(p=>methods[p.kind]))].join(' · ')||
   (Number(editing?.priorPaid)>0?editing?.paymentMethod||'기존 결제':'미결제');
 const row={...editing,date:$('entry-date').value,type:'expense',category:'expense',expenseGroup:group,expenseItemCode:item?.code||editing?.expenseItemCode,expenseItemName:item?.name||editing?.expenseItemName||editing?.itemName,itemName:item?.name||editing?.itemName||editing?.expenseItemName,supplierName:editing?.supplierName||'',amount,paymentMethod,expensePayments,memo:$('entry-memo').value.trim(),source:'restaurant-expenses'};
 mutate(()=>editing?db.updateTransaction(row):db.addTransaction(row))};
$('remove').onclick=()=>{if(editing&&confirm('지출을 삭제하고 연결한 결제도 취소할까요?'))mutate(()=>db.deleteTransaction(editing.id))};
$('cancel').onclick=()=>{if(!busy)$('editor').close()};$('editor').addEventListener('cancel',e=>{if(busy)e.preventDefault()});
$('add').onclick=()=>open();$('filters').onsubmit=e=>{e.preventDefault();render()};$('search').oninput=()=>{if(db)render()};$('group').onchange=()=>{if(db)render()};
const allDatesButton = $('refresh');
allDatesButton.textContent = '전체보기';
allDatesButton.title = '모든 날짜의 지출내역 보기';
allDatesButton.disabled = true;
allDatesButton.onclick = () => {
 const dates = records.map(row => row.date).filter(Boolean).sort();
 $('from').value = dates[0] || today;
 $('to').value = dates[dates.length - 1] || today;
 $('group').value = '';
 $('search').value = '';
 render();
};
for (const field of [$('from'), $('to')]) {
 field.addEventListener('change', () => {
  if (db && $('from').value && $('to').value) render();
 });
}
try{if(business!=='restaurant')throw Error('식당 사업장을 선택해 주세요.');db=await import('./db.js?v=app-20261018-working-mobile-02');await loadItems();await reload();allDatesButton.disabled=false;
 accounts=(await rpc('halla_restaurant_funds')).accounts;
 $('add').disabled=false;$('manage-items').disabled=false;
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
  history.replaceState(null,'',location.pathname+'?business=restaurant&v=fund-swipe-01');
 }
}catch(e){$('status').textContent='지출내역을 불러오지 못했습니다. '+e.message}
