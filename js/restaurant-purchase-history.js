// Read-only monthly purchase/payment view. Payments are dated by the actual
// linked fund entry, not by the date of the invoice to which they were allocated.
const asMoney=v=>Number.isFinite(Number(v))?Math.max(0,Number(v)):0;
export const supplierKey=r=>r.source==='butcher-sales'?'halla-butcher':String(r.supplierId||'legacy:'+String(r.supplierName||'미등록'));
export const paymentSupplierId=e=>String(e.supplier_id||'unidentified-payment');
const inRange=(d,from,to)=>typeof d==='string'&&d>=from&&d<=to;
const dateLabel=d=>String(d||'').slice(0,10);
const nextMonth=month=>{const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);return d.toISOString().slice(0,7)};
export function purchaseMonthRange(month,today){
 const first=month+'-01',next=nextMonth(month);
 const end=new Date(next+'-01T00:00:00Z');end.setUTCDate(0);
 const last=end.toISOString().slice(0,10);
 return [first,month===today.slice(0,7)?today:last];
}
export function shiftPurchaseMonth(day,delta){
 const d=new Date(day.slice(0,7)+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+delta);return d.toISOString().slice(0,7);
}
export function purchaseHistory({records=[],funds=null,suppliers=[],from,to}){
 if(!from||!to||from>to)return {months:[],total:0,paid:null,undated:[],undatedTotal:0};
 const names=new Map([['halla-butcher','할라축산'],...suppliers.map(s=>[String(s.id),s.name])]);
 for(const r of records)if(!names.has(supplierKey(r)))names.set(supplierKey(r),r.supplierName||'미등록 매입처');
 const accounts=new Map((funds?.accounts||[]).map(a=>[String(a.id),a]));
 const cardParts=new Map();
 for(const r of records){
  if(r.source==='butcher-sales'||!r.receiptFundEntryId||!asMoney(r.payment))continue;
  const id=String(r.receiptFundEntryId),key=supplierKey(r);
  if(!cardParts.has(id))cardParts.set(id,new Map());
  const parts=cardParts.get(id);parts.set(key,(parts.get(key)||0)+asMoney(r.payment));
 }
 const payments=[],recorded=new Set(),seen=new Set();
 for(const e of funds?.entries||[]){
  if(e.cancelled_at||!e.id||seen.has(String(e.id)))continue;
  seen.add(String(e.id));
  const id=String(e.id),account=accounts.get(String(e.account_id)),method=e.payment_method||account?.kind;
  const receiptParts=cardParts.get(id);
  let parts=[];
  if(['butcher','butcher-payment'].includes(e.linked_source))parts=[['halla-butcher',asMoney(e.amount)]];
  else if(e.linked_source==='supplier-payment')parts=[[paymentSupplierId(e),asMoney(e.amount)]];
  else if(receiptParts)parts=[...receiptParts.entries()];
  else continue;
  if(receiptParts)recorded.add(id);
  for(const [supplierId,amount] of parts){
   const discount=receiptParts&&!['butcher','butcher-payment','supplier-payment'].includes(e.linked_source)?0:asMoney(e.discount_amount);
   if(!inRange(e.date,from,to)||(!amount&&!discount))continue;
   payments.push({id:id+':'+supplierId,entryId:id,supplierId,date:dateLabel(e.date),supplier:names.get(supplierId)||e.supplier_name||'매입처 확인 필요',account:account?.name||'자금장부 미연결',method:receiptParts||method==='card'?'카드결제':method==='cash'?'현금지불':method==='bank'?'통장지불':'결제수단 확인 필요',amount,discount,memo:e.memo||'',linkedSource:e.linked_source,butcherAccount:e.butcher_account||''});
  }
 }
 // Cumulative manual paid amounts and non-linked receipt payments do not have
 // a verified payment date. List by invoice date, but never pretend they're
 // cash outflows in that period, or double count linked card evidence.
 const undated=records.filter(r=>r.source!=='butcher-sales'&&asMoney(r.payment)>0&&inRange(r.date,from,to)&&(!r.receiptFundEntryId||!recorded.has(String(r.receiptFundEntryId))))
  .map(r=>({date:dateLabel(r.date),supplierId:supplierKey(r),supplier:names.get(supplierKey(r))||'미등록 매입처',amount:asMoney(r.payment),method:r.receiptFundEntryId?'연결 확인 필요':r.receiptPaidMethod?'증빙 결제 · 자금 미연결':'누적 지불 입력 · 지불일 미확인'}));
 const months=new Map();
 function monthOf(date){
  const key=date.slice(0,7);
  if(!months.has(key))months.set(key,{month:key,purchase:0,paid:funds?0:null,payments:[],undated:[]});
  return months.get(key);
 }
 // Include the selected month when empty; for wider ranges include months
 // with purchases/payments, rather than creating years of blank rows.
 if(from.slice(0,7)===to.slice(0,7))monthOf(from);
 for(const r of records)if(inRange(r.date,from,to))monthOf(r.date).purchase+=asMoney(r.amount);
 for(const p of payments){const m=monthOf(p.date);m.paid+=p.amount;m.payments.push(p)}
 for(const p of undated)monthOf(p.date).undated.push(p);
 const ordered=[...months.values()].sort((a,b)=>b.month.localeCompare(a.month));
 for(const m of ordered){m.payments.sort((a,b)=>b.date.localeCompare(a.date));m.undated.sort((a,b)=>b.date.localeCompare(a.date))}
 return {months:ordered,total:ordered.reduce((n,m)=>n+m.purchase,0),paid:funds?payments.reduce((n,p)=>n+p.amount,0):null,undated,undatedTotal:undated.reduce((n,p)=>n+p.amount,0)};
}

// Per-supplier values for the selected interval. The date-specific payment
// total is independent of the currently remaining balance on those invoices.
export function purchasePeriodSuppliers({records=[],funds=null,history,from,to}){
 const result=new Map(),allocated=new Map();
 for(const a of funds?.allocations||[])allocated.set(String(a.purchase_id),(allocated.get(String(a.purchase_id))||0)+asMoney(a.amount));
 function get(id,name){
  if(!result.has(id))result.set(id,{id,name,purchase:0,paid:funds?0:null,due:funds?0:null,payments:[],undated:[]});
  return result.get(id);
 }
 for(const r of records){
  if(!inRange(r.date,from,to))continue;
  const id=supplierKey(r),g=get(id,r.source==='butcher-sales'?'할라축산':r.supplierName||'미등록 매입처');
  g.purchase+=asMoney(r.amount);
  if(funds){
   const direct=r.source==='butcher-sales'?0:asMoney(r.payment)+asMoney(r.paymentDiscount);
   g.due+=Math.max(0,asMoney(r.amount)-direct-(allocated.get(String(r.id))||0));
  }
 }
 for(const m of history?.months||[]){
  for(const p of m.payments){
   const g=get(p.supplierId,p.supplier);g.paid+=p.amount;g.payments.push(p);
  }
  for(const p of m.undated)get(p.supplierId,p.supplier).undated.push(p);
 }
 return result;
}
