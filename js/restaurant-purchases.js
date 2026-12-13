import {enableAllDates} from './restaurant-all-dates.js';
import {business} from './business-context.js';
import {loadFunds,paidFor,el} from './restaurant-fund-api.js?v=receipt-sync-01';
const $=id=>document.getElementById(id),money=n=>Number(n||0).toLocaleString('ko-KR')+'원';
let records=[],items=new Map(),ready=false,funds=null,db,suppliers=[],editing=null,busy=false;
const manual=r=>r.source==='restaurant-manual-purchase'&&Number(r.id)>0;
const paid=r=>manual(r)?Number(r.payment||0):funds?paidFor(funds,r.id):0;
const due=r=>Math.max(0,Number(r.amount||0)-paid(r));
const reserved=name=>/^할라(?:축산|정육점|정육식당|정육|주식회사)/.test(String(name||'').replace(/\s|\(주\)|㈜|주식회사/g,''));
const today=new Date(),date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(today);
$('from').value=date.slice(0,7)+'-01';$('to').value=date;
const groupOf=r=>r.itemGroup||items.get(String(r.itemId))?.group||'미분류';
function render(){
 if(!ready)return;
 if(!$('from').value||!$('to').value||$('from').value>$('to').value){$('status').textContent='조회 기간을 확인해 주세요.';return}
 const query=$('search').value.trim().toLowerCase(),group=$('group').value;
 const shown=records.filter(r=>r.date>=$('from').value&&r.date<=$('to').value&&(!group||groupOf(r)===group)&&(!query||[r.supplierName,r.source==='butcher-sales'?'할라축산':'',r.itemName].join(' ').toLowerCase().includes(query))).sort((a,b)=>String(b.date).localeCompare(String(a.date))||Number(b.id)-Number(a.id));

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
  const wrap=document.createElement('div');wrap.className='table-wrap';
  const table=document.createElement('table'),head=document.createElement('thead'),headRow=document.createElement('tr'),body=document.createElement('tbody');
  for(const [i,label] of ['매입처','분류','품명','단위','수량','단가','매입금액','지불·할인금액','미지급금','관리'].entries()){const th=document.createElement('th');th.scope='col';th.textContent=label;if(i>=4)th.className='num';headRow.append(th)}
  head.append(headRow);table.append(head,body);
  for(const r of rows){
   const tr=document.createElement('tr');
   const values=[r.source==='butcher-sales'?'할라축산 (자동연동)':r.supplierName||'—',groupOf(r),r.itemName||'—',r.unit||'—',Number(r.quantity||0).toLocaleString('ko-KR'),money(r.unitPrice),money(r.amount),manual(r)||funds?money(paid(r)):'—',manual(r)||funds?money(due(r)):'—'];
   values.forEach((v,i)=>{const td=document.createElement('td');td.textContent=v;if(i>=4)td.className='num';tr.append(td)});
   const action=document.createElement('td');if(manual(r)){const b=el('button','수정·지불','manual-edit');b.type='button';b.onclick=()=>openPurchase(r);action.append(b)}else action.textContent=r.source==='butcher-sales'?'자동연동':'기존 기록';tr.append(action);body.append(tr);
  }
  wrap.append(table);details.append(summary);
  if(funds){
   const bar=document.createElement('div');bar.className='purchase-payment-bar';
   const info=document.createElement('span');info.textContent='지불 '+money(rows.reduce((s,r)=>s+paid(r),0))+' · 미지급 '+money(rows.reduce((s,r)=>s+due(r),0));
   bar.append(info);details.append(bar);
  }
  details.append(wrap);$('rows').append(details);
 }

 if(funds)$('purchase-payment-summary').textContent='조회 매입 '+money(total)+' · 지불·할인 '+money(shown.reduce((s,r)=>s+paid(r),0))+' · 미지급 '+money(shown.reduce((s,r)=>s+due(r),0))+' / 정육점 전체 미수금 '+money(funds.butcher_receivable)+(Number(funds.prepayment)>0?' · 선지불 '+money(funds.prepayment):'');

 const history=$('purchase-receipts');history.replaceChildren();
 if(funds){
 const accounts=new Map(funds.accounts.map(a=>[a.id,a]));
 const receipts=funds.entries.filter(e=>!e.cancelled_at&&e.linked_source==='butcher'&&e.date>=$('from').value&&e.date<=$('to').value);
 for(const e of receipts){
  const row=el('article','','fund-row');
  const account=accounts.get(e.account_id)?.name||'결제수단 확인 필요';
  const name=el('div',account+' · '+(e.payment_method==='card'?'카드결제':e.payment_method==='cash'?'현금지불':'통장지불'));
  name.append(el('small','정육점 '+(e.butcher_account||'수금')+(e.memo?' · '+e.memo:'')));
  const amount=el('strong',money(e.amount));
  if(Number(e.discount_amount))amount.append(el('small','할인 '+money(e.discount_amount)));
  row.append(el('time',e.date),name,amount);history.append(row);
 }
 if(!receipts.length)history.append(el('p','조회 기간에 정육점 수금으로 반영된 지불내역이 없습니다.','fund-note'));
 }
 $('count').textContent=shown.length+'건';$('total').textContent=money(total);$('empty').hidden=shown.length>0;$('status').textContent='날짜별 매입내역입니다. 날짜를 누르면 상세가 펼쳐집니다.';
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
 enableAllDates($('refresh'), $('from'), $('to'), () => records.concat(funds?.entries.filter(e => e.linked_source === 'butcher') || []), render, [$('group'), $('search')]);

}catch{$('status').textContent='식당 매입내역을 불러오지 못했습니다. 새로고침 후 다시 확인해 주세요.'}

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
 await loadSuppliers();$('supplier-dialog').close();
 }catch(error){$('supplier-error').textContent=error.message||'저장 실패'}finally{setBusy(false)}
};
function calculate(){
 const amount=Math.round(Number($('purchase-quantity').value)*Number($('purchase-price').value));
 $('purchase-amount').value=Number.isSafeInteger(amount)?amount:'';
 $('purchase-due').value=Math.max(0,amount-Number($('purchase-paid').value));
 return amount;
}
function openPurchase(r=null){
 if(busy)return;
 editing=r;$('purchase-form').reset();$('purchase-error').textContent='';
 if(!suppliers.length&&!r){$('supplier-add').click();return}
 const select=$('purchase-supplier');select.replaceChildren(new Option('선택',''));
 for(const supplier of suppliers)select.add(new Option(supplier.name,supplier.id));
 if(r&&!suppliers.some(s=>String(s.id)===String(r.supplierId)))select.add(new Option(r.supplierName,r.supplierId));
 $('purchase-title').textContent=r?'거래 수정·지불':'거래등록';
 select.value=r?.supplierId||'';$('purchase-date').value=r?.date||date;$('purchase-date').max=date;
 for(const [id,value] of [['group',r?.itemGroup],['item',r?.itemName],['unit',r?.unit||'개'],['quantity',r?.quantity],['price',r?.unitPrice],['paid',r?.payment||0],['memo',r?.memo]])$('purchase-'+id).value=value??'';
 calculate();$('purchase-dialog').showModal();
}
$('purchase-add').onclick=()=>openPurchase();
$('purchase-cancel').onclick=()=>closeDialog('purchase-dialog');
for(const id of ['purchase-quantity','purchase-price','purchase-paid'])$(id).oninput=calculate;
$('purchase-form').onsubmit=async e=>{
 e.preventDefault();if(busy)return;
 const supplier=suppliers.find(s=>String(s.id)===$('purchase-supplier').value);
 const amount=calculate(),payment=Number($('purchase-paid').value),quantity=Number($('purchase-quantity').value),unitPrice=Number($('purchase-price').value);
 if(!supplier||reserved(supplier.name)||!Number.isSafeInteger(amount)||amount<=0||!Number.isSafeInteger(payment)||payment<0||payment>amount||!Number.isFinite(quantity)||quantity<=0||!Number.isSafeInteger(unitPrice)||unitPrice<=0||!$('purchase-group').value.trim()||!$('purchase-item').value.trim()||!$('purchase-unit').value.trim()||(editing&&!manual(editing))){$('purchase-error').textContent='매입처, 품목, 수량, 금액 및 지불액을 확인하세요.';return}
 const row={...editing,date:$('purchase-date').value,category:'purchase',type:'expense',source:'restaurant-manual-purchase',supplierId:supplier.id,supplierName:supplier.name,itemGroup:$('purchase-group').value.trim(),itemName:$('purchase-item').value.trim(),unit:$('purchase-unit').value.trim(),quantity,unitPrice,amount,payment,memo:$('purchase-memo').value.trim()};
 setBusy(true);try{
 if(editing)await db.updateTransaction(row);else await db.addTransaction(row);
 records=(await db.getTransactions()).filter(r=>r&&r.category==='purchase');
 const group=$('group').value;$('group').replaceChildren(new Option('전체',''));for(const g of [...new Set(records.map(groupOf))].sort())$('group').add(new Option(g,g));$('group').value=group;
 $('purchase-dialog').close();render();
 }catch(error){$('purchase-error').textContent=error.message||'저장 실패'}finally{setBusy(false)}
};

if(ready){$('supplier-add').disabled=false;$('purchase-add').disabled=false;}
