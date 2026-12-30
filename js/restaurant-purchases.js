import {renderLedgerCalendar,selectedLedgerDate} from './restaurant-calendar.js';
import {purchaseHistory,purchaseMonthRange,shiftPurchaseMonth,purchasePeriodSuppliers,paymentSupplierId} from './restaurant-purchase-history.js?v=supplier-period-01';
import {ledgerRange} from './restaurant-home-range.js?v=home-clean-01';
import {purchaseGroupChoices,purchaseItemSuggestions} from './restaurant-bank-purchase.js?v=category-catalog-01';
import {enableAllDates} from './restaurant-all-dates.js';
import {business} from './business-context.js';
import {loadFunds,paidFor,el} from './restaurant-fund-api.js?v=bank-purchase-01';
const $=id=>document.getElementById(id),money=n=>Number(n||0).toLocaleString('ko-KR')+'원';
let records=[],items=new Map(),ready=false,funds=null,db,suppliers=[],editing=null,busy=false,activeSupplier=null;
const manual=r=>r.source==='restaurant-manual-purchase'&&Number(r.id)>0;
const paid=r=>(r.source==='butcher-sales'?0:Number(r.payment||0)+Number(r.paymentDiscount||0))+(funds?paidFor(funds,r.id):0);
const due=r=>Math.max(0,Number(r.amount||0)-paid(r));
const linkedPurchase=r=>Boolean(r&&funds&&paidFor(funds,r.id)>0);
const editableLinkedPurchase=r=>linkedPurchase(r)&&!r.receiptFundEntryId&&(funds.allocations||[]).filter(a=>String(a.purchase_id)===String(r.id)).every(a=>a.entry_id&&funds.entries.some(e=>e.id===a.entry_id&&!e.cancelled_at&&e.linked_source==='supplier-payment'));
const reserved=name=>/^할라(?:축산|정육점|정육식당|정육|주식회사)/.test(String(name||'').replace(/\s|\(주\)|㈜|주식회사/g,''));
const today=new Date(),date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(today);
[$('from').value,$('to').value]=ledgerRange(location.search,date);
const groupOf=r=>r.itemGroup||items.get(String(r.itemId))?.group||'미분류';
const keyOf=r=>r.source==='butcher-sales'?'halla-butcher':String(r.supplierId||'legacy:'+String(r.supplierName||'미등록'));
const sum=(rows,fn)=>rows.reduce((n,r)=>n+fn(r),0);
function supplierGroups(){
 const groups=new Map([['halla-butcher',{id:'halla-butcher',name:'할라축산',rows:[],linked:true}]]);
 for(const s of suppliers)groups.set(String(s.id),{id:String(s.id),name:s.name,rows:[],linked:false});
 for(const r of records){const id=keyOf(r);if(!groups.has(id))groups.set(id,{id,name:r.supplierName||'미등록 매입처',rows:[],linked:false});groups.get(id).rows.push(r)}
 for(const e of funds?.entries||[])if(!e.cancelled_at&&e.linked_source==='supplier-payment'){const id=paymentSupplierId(e);if(!groups.has(id))groups.set(id,{id,name:e.supplier_name||'매입처 확인 필요',rows:[],linked:false})}
 return [...groups.values()];
}
function balance(g){return !funds?null:g.linked?Number(funds.butcher_receivable||0):sum(g.rows,due)}
function renderPaymentOverview(){
 const from=$('from').value,to=$('to').value;
 const fmt=month=>month.slice(0,4)+'년 '+Number(month.slice(5,7))+'월';
 $('purchase-month-label').textContent=from&&to?(from.slice(0,7)===to.slice(0,7)?fmt(from.slice(0,7))+' · '+from.slice(5).replace('-','.')+'~'+to.slice(5).replace('-','.'):from.replaceAll('-','.')+' ~ '+to.replaceAll('-','.')):'—';
 $('purchase-next-month').disabled=!from||from.slice(0,7)>=date.slice(0,7);
 $('purchase-prev-month').disabled=!from;
 const history=purchaseHistory({records,funds,suppliers,from,to});
 $('period-payment-total').textContent=history.paid===null?'—':money(history.paid);
 const list=$('period-payment-list'),monthly=$('purchase-month-breakdown'),note=$('period-undated-note');
 list.replaceChildren();monthly.replaceChildren();monthly.hidden=history.months.length<2;
 note.hidden=!funds||!history.undatedTotal;
 note.textContent=note.hidden?'':'지불일 미확인·자금 미연결 '+money(history.undatedTotal)+' (지불 합계 제외 · 상세에서 확인)';
 if(!funds)list.append(el('p','지불내역을 불러오는 중이거나 조회에 실패했습니다.','payment-history-note'));
 else {
  if(!history.months.some(m=>m.payments.length||m.undated.length))list.append(el('p','조회 기간에 확인된 지불내역이 없습니다.','payment-history-note'));
  for(const m of history.months){
   if(!m.payments.length&&!m.undated.length)continue;
   const block=el('section','','payment-month-block');block.dataset.paymentMonth=m.month;
   block.append(el('h3',fmt(m.month)+' · 지불 '+money(m.paid)));
   for(const p of m.payments){
    const row=el('article','','payment-history-row'),label=el('div'),value=el('strong',money(p.amount));
    label.append(el('strong',p.supplier),el('small',p.date+' · '+p.method+' · '+p.account));
    if(p.discount)value.append(el('small','할인 '+money(p.discount)));
    row.append(label,value);block.append(row);
   }
   if(m.undated.length){
    block.append(el('h4','지불일 미확인·자금 미연결','undated-payment-title'),el('p','매입일 기준으로 표시되며 위 지불 합계에 포함하지 않습니다.','payment-history-note'));
    for(const p of m.undated){
     const row=el('article','','payment-history-row'),label=el('div');
     label.append(el('strong',p.supplier),el('small','매입일 '+p.date+' · '+p.method));row.append(label,el('strong',money(p.amount)));block.append(row);
    }
   }
   list.append(block);
  }
 }
 if(!monthly.hidden)for(const m of history.months){
  const row=el('article','','monthly-purchase-row'),purchase=el('span'),paidButton=el('button');paidButton.type='button';
  purchase.append(el('span','매입'),el('b',money(m.purchase)));
  paidButton.append(el('span','지불 ›'),el('b',m.paid===null?'—':money(m.paid)));
  paidButton.setAttribute('aria-label',fmt(m.month)+' 지불내역 보기');
  paidButton.onclick=()=>{ $('period-payment-history').open=true;const block=[...list.querySelectorAll('[data-payment-month]')].find(el=>el.dataset.paymentMonth===m.month);(block||$('period-payment-history')).scrollIntoView({block:'start',behavior:'smooth'}) };
  row.append(el('h3',fmt(m.month)),purchase,paidButton);monthly.append(row);
 }
 return history;
}
function selectPurchaseMonth(delta){
 const first=$('from').value||date,month=shiftPurchaseMonth(first,delta);
 if(month>date.slice(0,7))return;
 [$('from').value,$('to').value]=purchaseMonthRange(month,date);
 $('filters').requestSubmit();
}
$('purchase-prev-month').onclick=()=>selectPurchaseMonth(-1);
$('purchase-next-month').onclick=()=>selectPurchaseMonth(1);
function displayAmount(n){return n===null?'—':money(-n)}
function supplierRow(g,period){
 const b=el('button','','supplier-row');b.type='button';
 const i=el('span','','supplier-icon');i.setAttribute('aria-hidden','true');const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','24');svg.setAttribute('height','24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','M3 9l9-5 9 5v2H3z M5 11v9m14-9v9M9 11v9m6-9v9M3 20h18');svg.append(path);i.append(svg);
 const name=el('span',g.name,'supplier-name');if(g.linked)name.append(el('small','자동연동'));
 b.append(i,name);
 if(period){
  const amounts=el('span','','supplier-period-amounts');
  for(const [label,value,style] of [['매입',money(period.purchase),''],['지불',period.paid===null?'—':money(period.paid),''],['미지급',displayAmount(period.due),'supplier-period-due'+(period.due>0?' negative':'')]]){
   const cell=el('span');cell.append(el('small',label),el('strong',value,style));amounts.append(cell);
  }
  b.append(amounts);
 }else b.append(el('span','상세 ›','supplier-open-hint'));
 b.onclick=()=>openSupplier(g.id);return b;
}
function renderOverview(){
 const groups=supplierGroups(),from=$('from').value,to=$('to').value;
 const shown=records.filter(r=>r.date>=from&&r.date<=to);
 const total=sum(shown,r=>Number(r.amount||0));
 $('total').textContent=money(total);const history=renderPaymentOverview();
 const period=purchasePeriodSuppliers({records,funds,history,from,to});
 $('overview-status').textContent=funds?'':'매입 지불정보 확인 중 또는 조회 실패';
 const list=$('supplier-list'),inactive=$('inactive-supplier-list');list.replaceChildren();inactive.replaceChildren();
 let visible=0,other=0;
 for(const g of groups){
  const stats=period.get(g.id);
  if(stats){list.append(supplierRow(g,stats));visible++}
  else{inactive.append(supplierRow(g,null));other++}
 }
 if(!visible)list.append(el('p','조회기간에 매입 또는 지불 거래가 없습니다.','fund-note'));
 $('inactive-suppliers').hidden=!other;$('inactive-suppliers-label').textContent='조회기간 거래 없는 매입처 ('+other+')';
 return period;
}
function openSupplier(id){
 activeSupplier=String(id);$('purchase-overview').hidden=true;$('supplier-detail').hidden=false;
 $('group').value='';$('search').value='';
 render();globalThis.scrollTo?.(0,0);
}
function render(){
 if(!ready)return;const period=renderOverview();if(!activeSupplier)return;
 const selected=supplierGroups().find(g=>g.id===activeSupplier);if(!selected)return;
 $('supplier-title').textContent=selected.name;const title=$('supplier-view-title');if(title)title.textContent=selected.name;
 $('purchase-add').hidden=selected.linked||!suppliers.some(s=>String(s.id)===selected.id);$('purchase-scan').hidden=$('purchase-add').hidden;$('linked-note').hidden=!selected.linked;$('receipt-section').hidden=false;
 const owed=balance(selected);$('detail-balance').textContent=displayAmount(owed);$('detail-balance').classList.toggle('negative',owed>0);$('detail-balance-label').textContent=owed<0?'전체 거래기간 선납금 ':'전체 거래기간 미지급금 ';
 if(!$('from').value||!$('to').value||$('from').value>$('to').value){$('status').textContent='조회 기간을 확인해 주세요.';return}
 const query=$('search').value.trim().toLowerCase(),group=$('group').value;
 const shown=selected.rows.filter(r=>r.date>=$('from').value&&r.date<=$('to').value&&(!group||groupOf(r)===group)&&(!query||[r.supplierName,r.source==='butcher-sales'?'할라축산':'',r.itemName].join(' ').toLowerCase().includes(query))).sort((a,b)=>String(b.date).localeCompare(String(a.date))||Number(b.id)-Number(a.id));

 const selectedPeriod=period.get(selected.id);
 $('detail-total').textContent=money(sum(shown,r=>Number(r.amount||0)));$('detail-paid').textContent=!funds?'—':money(selectedPeriod?.paid||0);
 const periodDue=funds?sum(shown,due):null;
 $('detail-due').textContent=displayAmount(periodDue);$('detail-due').classList.toggle('negative',periodDue>0);
 const openDates=new Set([...$('rows').querySelectorAll('details[open]')].map(el=>el.dataset.date));
 $('rows').replaceChildren();let total=0;
 const days=new Map();
 for(const r of shown){if(!days.has(r.date))days.set(r.date,[]);days.get(r.date).push(r)}
 for(const [date,rows] of days){
  const dayTotal=rows.reduce((sum,r)=>sum+(Number(r.amount)||0),0);total+=dayTotal;
  const details=document.createElement('details');details.className='purchase-day';details.dataset.date=date;details.open=openDates.has(date);
  const summary=document.createElement('summary');
  for(const [text,cls] of [[date,'day-date'],[rows.length+'건','day-count'],[money(dayTotal),'day-total']]){
   const span=document.createElement('span');span.className=cls;span.textContent=text;summary.append(span);
  }
  const wrap=el('div','','supplier-day-details');details.append(summary);
  for(const r of rows){
   const row=el('article','','supplier-detail-row'),top=el('div','','line');
   top.append(el('strong',r.itemName||'—'),el('strong',money(r.amount)));row.append(top);
   row.append(el('small',groupOf(r)+' · '+Number(r.quantity||0).toLocaleString('ko-KR')+' '+(r.unit||'')+' × '+money(r.unitPrice)));
   const bottom=el('div','','line');bottom.append(el('small','지불 '+(funds?money(paid(r)):'—')),el('small','미지급 '+(funds?money(-due(r)):'—'),funds&&due(r)>0?'negative':''));row.append(bottom);
   if(r.receiptFundEntryId)row.append(el('small','카드 승인내역 연결 완료'));
   if(manual(r)){const linked=linkedPurchase(r),allowed=editableLinkedPurchase(r),blocked=Boolean(r.receiptFundEntryId||linked&&!allowed);const b=el('button',blocked?'연결된 결제에서 수정':linked?'매입 수정':'수정·지불','manual-edit');b.type='button';b.disabled=!funds||blocked;b.onclick=()=>openPurchase(r);row.append(b)}
   wrap.append(row);
  }
  details.append(wrap);$('rows').append(details);
 }

 if(activeSupplier!=null&&activeSupplier!=='')renderLedgerCalendar(shown,activeSupplier,'매입');
 const history=$('purchase-receipts');history.replaceChildren();
 if(funds){
  const receipts=selectedPeriod?.payments||[];
  const allocatedEntries=new Set((funds.allocations||[]).filter(a=>Number(a.amount)>0).map(a=>String(a.entry_id)));
  for(const p of receipts){
   const row=el('article','','fund-row');
   const name=el('div',p.account+' · '+p.method);
   const unallocated=p.linkedSource==='supplier-payment'&&!allocatedEntries.has(p.entryId);
   name.append(el('small',(unallocated?'실제 지불 · 매입 연결 확인 필요':selected.linked?'정육점 '+(p.butcherAccount||'수금'):'자금관리에서 연결한 매입처 지불')+(p.memo?' · '+p.memo:''),unallocated?'negative':''));
   const amount=el('strong',money(p.amount));if(p.discount)amount.append(el('small','할인 '+money(p.discount)));
   row.append(el('time',p.date),name,amount);history.append(row);
  }
  if(!receipts.length)history.append(el('p','조회 기간에 자금관리와 연결된 지불내역이 없습니다.','fund-note'));
  if(selectedPeriod?.undated.length){
   history.append(el('h3','지불일 미확인·자금 미연결','undated-payment-title'));
   for(const p of selectedPeriod.undated){const row=el('article','','payment-history-row'),label=el('div','매입일 '+p.date);label.append(el('small',p.method));row.append(label,el('strong',money(p.amount)));history.append(row)}
  }
 }else history.append(el('p','지불내역을 불러오는 중이거나 조회에 실패했습니다.','fund-note'));
 $('count').textContent=shown.length+'건';$('empty').hidden=shown.length>0;$('status').textContent='날짜별 매입내역입니다. 날짜를 누르면 상세가 펼쳐집니다.';
}

$('filters').onsubmit=e=>{e.preventDefault();render()};
$('group').onchange=render;$('search').oninput=render;
try{
 if(business!=='restaurant')throw Error('식당 사업장을 선택해 주세요.');
 db=await import('./db.js?v=app-20261018-working-mobile-02');
 const [transactions,masters]=await Promise.all([db.getTransactions(),db.getItems()]);
 records=transactions.filter(r=>r&&r.category==='purchase');
 items=new Map(masters.map(r=>[String(r.id),r]));
 for(const group of [...new Set(records.map(groupOf))].sort())$('group').add(new Option(group,group));
 await loadSuppliers();ready=true;render();
 try{funds=await loadFunds();render()}catch(error){$('status').textContent='지불정보를 불러오지 못했습니다. '+error.message};
 enableAllDates($('refresh'), $('from'), $('to'), () => records.filter(r=>!activeSupplier||keyOf(r)===activeSupplier).concat((funds?.entries.filter(e=>!e.cancelled_at&&(!activeSupplier?['butcher','butcher-payment','supplier-payment'].includes(e.linked_source)||records.some(r=>r.receiptFundEntryId&&String(r.receiptFundEntryId)===String(e.id)):activeSupplier==='halla-butcher'?['butcher','butcher-payment'].includes(e.linked_source):e.linked_source==='supplier-payment'&&paymentSupplierId(e)===activeSupplier||records.some(r=>keyOf(r)===activeSupplier&&r.receiptFundEntryId&&String(r.receiptFundEntryId)===String(e.id))))||[])), render, [$('group'), $('search')]);

}catch{$('overview-status').textContent='식당 매입내역을 불러오지 못했습니다. 새로고침 후 다시 확인해 주세요.'}

async function loadSuppliers(){
 suppliers=(await db.getCustomers()).filter(r=>r.status!=='inactive'&&r.archived!==true&&!reserved(r.name)&&r.id!=='halla-butcher'&&(r.source==='restaurant-purchase-supplier'||/매입/.test(r.type||'')));
}
function closeDialog(id){if(!busy)$(id).close()}
function setBusy(on){busy=on;for(const id of ['supplier-save','supplier-cancel','purchase-save','purchase-cancel'])$(id).disabled=on}
for(const id of ['supplier-dialog','purchase-dialog'])$(id).addEventListener('cancel',e=>{if(busy)e.preventDefault()});
$('supplier-add').onclick=()=>{$('supplier-form').reset();$('supplier-error').textContent='';$('supplier-dialog').showModal()};
$('supplier-cancel').onclick=()=>closeDialog('supplier-dialog');
$('supplier-form').onsubmit=async e=>{
 e.preventDefault();if(busy)return;
 const name=$('supplier-name').value.trim().normalize('NFC');
 if(!name||reserved(name)){$('supplier-error').textContent='할라축산은 자동연동 전용입니다. 외부 매입처명을 입력하세요.';return}
 setBusy(true);try{
 const all=await db.getCustomers();if(all.some(r=>String(r.name||'').trim().normalize('NFC').toLowerCase()===name.toLowerCase()))throw Error('이미 등록된 거래처입니다.');
 await db.addCustomer({id:'restaurant-supplier:'+encodeURIComponent(name.toLowerCase()),name,type:'매입처',group:'기타',status:'active',source:'restaurant-purchase-supplier',openingBalance:0});
 await loadSuppliers();$('supplier-dialog').close();render();
 }catch(error){$('supplier-error').textContent=error.message||'저장 실패'}finally{setBusy(false)}
};
function calculate(){
 const amount=Math.round(Number($('purchase-quantity').value)*Number($('purchase-price').value));
 $('purchase-amount').value=Number.isSafeInteger(amount)?amount:'';
 const owed=Math.max(0,amount-Number($('purchase-paid').value));
 $('purchase-due').value=owed?-owed:0;$('purchase-due').className=owed>0?'negative':'';
 return amount;
}
function openPurchase(r=null){
 if(busy)return;
 if(r&&(!funds||r.receiptFundEntryId||(linkedPurchase(r)&&!editableLinkedPurchase(r)))){alert('연결된 결제내역에서 수정해 주세요.');return}
 editing=r;$('purchase-form').reset();$('purchase-error').textContent='';
 if(!suppliers.length&&!r){$('supplier-add').click();return}
 const select=$('purchase-supplier');select.replaceChildren(new Option('선택',''));
 for(const supplier of suppliers)select.add(new Option(supplier.name,supplier.id));
 if(r&&!suppliers.some(s=>String(s.id)===String(r.supplierId)))select.add(new Option(r.supplierName,r.supplierId));
 const linked=editableLinkedPurchase(r);
 $('purchase-title').textContent=linked?'매입 수정':r?'거래 수정·지불':'거래등록';
 select.value=r?.supplierId||activeSupplier||'';select.disabled=Boolean(activeSupplier)||linked;$('purchase-date').value=r?.date||selectedLedgerDate()||date;$('purchase-date').max=date;
 for(const [id,value] of [['group',r?.itemGroup],['item',r?.itemName],['unit',r?.unit||'개'],['quantity',r?.quantity],['price',r?.unitPrice],['paid',r?.payment||0],['memo',r?.memo]])$('purchase-'+id).value=value??'';
 $('purchase-paid').readOnly=linked;
 if(linked)$('purchase-paid').value=paid(r);
 $('purchase-note').textContent=linked?'이미 연결된 지불액은 유지됩니다. 매입금액은 기존 지불액 이상으로 수정할 수 있습니다. 지불액·배분 변경은 자금관리에서 수정해 주세요.':'이미 지급하고 장부에 반영한 금액만 누적 지불액에 입력하세요. 통장 거래 인식으로 등록할 지불은 여기서 중복 입력하지 마세요.';
 $('manual-purchase-groups').replaceChildren(...purchaseGroupChoices(records,funds?.entries||[]).map(g=>new Option(g,g)));
 updateManualPurchaseItems();calculate();$('purchase-dialog').showModal();
}
function updateManualPurchaseItems(){$('manual-purchase-items').replaceChildren(...purchaseItemSuggestions($('purchase-group').value,records,funds?.entries||[],$('purchase-supplier').value).map(v=>new Option(v,v)))}
$('purchase-group').oninput=$('purchase-supplier').onchange=updateManualPurchaseItems;
$('purchase-add').onclick=()=>openPurchase();
$('supplier-back').onclick=()=>{activeSupplier=null;$('supplier-detail').hidden=true;$('purchase-overview').hidden=false;render();globalThis.scrollTo?.(0,0)};
$('purchase-cancel').onclick=()=>closeDialog('purchase-dialog');
for(const id of ['purchase-quantity','purchase-price','purchase-paid'])$(id).oninput=calculate;
$('purchase-form').onsubmit=async e=>{
 e.preventDefault();if(busy)return;
 const supplier=suppliers.find(s=>String(s.id)===$('purchase-supplier').value);
 const amount=calculate(),payment=Number($('purchase-paid').value),quantity=Number($('purchase-quantity').value),unitPrice=Number($('purchase-price').value);
 if(!supplier||(activeSupplier&&String(supplier.id)!==activeSupplier)||reserved(supplier.name)||!Number.isSafeInteger(amount)||amount<=0||!Number.isSafeInteger(payment)||payment<0||payment>amount||!Number.isFinite(quantity)||quantity<=0||!Number.isSafeInteger(unitPrice)||unitPrice<=0||!$('purchase-group').value.trim()||!$('purchase-item').value.trim()||!$('purchase-unit').value.trim()||(editing&&!manual(editing))){$('purchase-error').textContent='매입처, 품목, 수량, 금액 및 지불액을 확인하세요.';return}
 let row={...editing,date:$('purchase-date').value,category:'purchase',type:'expense',source:'restaurant-manual-purchase',supplierId:supplier.id,supplierName:supplier.name,itemGroup:$('purchase-group').value.trim(),itemName:$('purchase-item').value.trim(),unit:$('purchase-unit').value.trim(),quantity,unitPrice,amount,payment,memo:$('purchase-memo').value.trim()};
 if(editableLinkedPurchase(editing)){
  if(amount<paid(editing)){$('purchase-error').textContent='매입금액을 기존 지불액보다 적게 변경할 수 없습니다.';return}
  row={...editing,date:row.date,itemGroup:row.itemGroup,itemName:row.itemName,unit:row.unit,quantity:row.quantity,unitPrice:row.unitPrice,amount:row.amount,memo:row.memo};
 }
 setBusy(true);try{
 if(editing)await db.updateTransaction(row);else await db.addTransaction(row);
 records=(await db.getTransactions()).filter(r=>r&&r.category==='purchase');
 const group=$('group').value;$('group').replaceChildren(new Option('전체',''));for(const g of [...new Set(records.map(groupOf))].sort())$('group').add(new Option(g,g));$('group').value=group;
 $('purchase-dialog').close();render();
 }catch(error){$('purchase-error').textContent=error.message||'저장 실패'}finally{setBusy(false)}
};

if(ready){$('supplier-add').disabled=false;$('purchase-add').disabled=false;$('purchase-scan').disabled=false;$('purchase-scan-all').disabled=false;}

async function openPurchaseRecognition(currentSupplier=''){
 if(busy||!ready||$('purchase-scan-dialog').open)return;
 if(!suppliers.length){$('supplier-add').click();return}
 if(currentSupplier&&!suppliers.some(s=>String(s.id)===String(currentSupplier)))return;
 try{
  const {startPurchaseScan}=await import('./restaurant-purchase-scan.js?v=receipt-layout-recovery-02');
  const {buildPurchaseDocument}=await import('./restaurant-purchase-recognition.js?v=receipt-layout-recovery-02');
  $('purchase-scan-result').hidden=true;$('purchase-scan-overview-result').hidden=true;
  startPurchaseScan({suppliers,records,currentSupplier:String(currentSupplier||''),groups:[...new Set([...purchaseGroupChoices(records,funds?.entries||[]),...records.map(groupOf)])],today:date,
    save:async draft=>{
     // Re-check the current local ledger snapshot before the existing atomic batch API.
     await loadSuppliers();
     const existing=(await db.getTransactions()).filter(r=>r&&r.category==='purchase');
     const additions=buildPurchaseDocument(draft,{suppliers,records:existing,today:date});
     await db.saveTransactionBatch({add:additions});
     // The batch has committed. Do not present a refresh failure as a failed write.
     let message=additions.length+'개 품목 · '+money(draft.total)+' 매입 등록 완료';
     try{
      records=(await db.getTransactions()).filter(r=>r&&r.category==='purchase');
      const group=$('group').value;$('group').replaceChildren(new Option('전체',''));for(const g of [...new Set(records.map(groupOf))].sort())$('group').add(new Option(g,g));$('group').value=group;
      if(draft.date<$('from').value)$('from').value=draft.date;if(draft.date>$('to').value)$('to').value=draft.date;
      openSupplier(draft.supplierId);
     }catch{message+=' · 최신 불러오기로 목록을 확인해 주세요.';}
     for(const id of ['purchase-scan-result','purchase-scan-overview-result']){$(id).textContent=message;$(id).hidden=false;}
    }
  });
 }catch(e){alert('매입 인식 화면을 열 수 없습니다. '+e.message);}
}
$('purchase-scan').onclick=()=>openPurchaseRecognition(activeSupplier);
$('purchase-scan-all').onclick=()=>openPurchaseRecognition();
