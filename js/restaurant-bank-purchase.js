// Bank receipt classification and unpaid balance previews; server revalidates all writes.
export const hallaSupplier='halla-butcher';
export const isHallaSupplier=name=>/^(?:주식회사)?할라(?:축산(?:발산점)?|정육점(?:발산점)?|정육)$/.test(String(name||'').normalize('NFKC').replace(/\s|\(주\)|㈜/g,''));
export function purchaseChoices(customers,records){
 const map=new Map([[hallaSupplier,{id:hallaSupplier,name:'할라축산',category:'purchase'}]]);
 for(const c of customers){
  if(!c.id||!c.name||c.archived||c.status==='inactive'||isHallaSupplier(c.name)||String(c.id)===hallaSupplier)continue;
  if(c.source==='restaurant-purchase-supplier'||/매입/.test(c.type||''))map.set(String(c.id),{id:String(c.id),name:c.name,category:'purchase'});
 }
 for(const r of records){
  if(r.category!=='purchase'||r.source!=='restaurant-manual-purchase'||!r.supplierId||!r.supplierName||isHallaSupplier(r.supplierName)||String(r.supplierId)===hallaSupplier)continue;
  if(!map.has(String(r.supplierId)))map.set(String(r.supplierId),{id:String(r.supplierId),name:r.supplierName,category:'purchase'});
 }
 return [...map.values()];
}
export function purchaseDue(state,records,supplier,date){
 if(!state||!supplier||!date)return 0;
 if(supplier===hallaSupplier){
  const later=records.filter(r=>r.source==='butcher-sales'&&r.date>date).reduce((sum,r)=>sum+Number(r.amount||0),0);
  return Math.max(0,Number(state.butcher_receivable||0)-later);
 }
 const paid=new Map();
 for(const a of state.allocations||[])paid.set(String(a.purchase_id),(paid.get(String(a.purchase_id))||0)+Number(a.amount||0));
 return records.filter(r=>r.source==='restaurant-manual-purchase'&&r.category==='purchase'&&String(r.supplierId)===supplier&&r.date<=date&&Number(r.id)>0)
  .reduce((sum,r)=>sum+Math.max(0,Number(r.amount||0)-Number(r.payment||0)-Number(r.paymentDiscount||0)-(paid.get(String(r.id))||0)),0);
}
export function purchasePayload(row,base){
 if(!row.partyId)throw Error('매입처를 선택해 주세요.');
 const butcher=row.partyId===hallaSupplier;
 if(butcher&&!row.butcherAccount)throw Error('정육점 입금 장부를 선택해 주세요.');
 return {...base,kind:'purchase',purchaseMode:butcher?'butcher':'external',supplier_id:row.partyId,butcher_account:butcher?row.butcherAccount:null};
}
export function validatePurchaseBatch(rows,state,records){
 const spent=new Map();
 for(const r of rows.filter(r=>r.code==='purchase').sort((a,b)=>a.date.localeCompare(b.date))){
  const available=purchaseDue(state,records,r.partyId,r.date)-(spent.get(r.partyId)||0);
  if(!r.partyId||r.amount>available)throw Error(r.name+' · 선택된 지불 총액이 '+r.date+'까지의 미지급금을 초과합니다.');
  spent.set(r.partyId,(spent.get(r.partyId)||0)+r.amount);
 }
}
