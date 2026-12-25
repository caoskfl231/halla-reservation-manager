import {receiptSettlement,receiptPaymentFields} from './restaurant-receipt-payment.js?v=1';
import {parseReceipt, inferGroup, documentTypes, purchaseDocumentKey} from './restaurant-purchase-recognition.js?v=2';
import {defaultExpenseGroups} from './bank-scan-categories.js?v=6';
const key=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/주식회사|㈜|\(주\)|[\s()·._-]/g,'');
const active=s=>s.status!=='inactive'&&!s.archived;
export const purchaseSuppliers=customers=>customers.filter(s=>active(s)&&String(s.id)!=='halla-butcher'&&!/^할라(?:축산|정육)/.test(key(s.name))&&(s.source==='restaurant-purchase-supplier'||/매입/.test(s.type||'')));
const expenseRules=[
 ['인건비',/직원급여|인건비|퇴직금|일당|4대보험/],['임대료',/임대료|월세|관리비/],
 ['공과금',/전기요금|전기료|수도요금|수도료|가스요금|가스비|도시가스/],['수수료',/수수료/],
 ['통신비',/인터넷요금|통신요금|통신비|전화요금/],['광고비',/광고비|전단지|광고료/],
 ['보험료',/보험료|화재보험|배상보험/],['수리비',/수리비|수리|수선/],
 ['장비비',/장비렌탈|포스기|테이블오더|냉장고|냉동고|주방기기/],
 ['세금',/원천세|지방세|재산세|납부세액/],['차량유지비',/주유비|휘발유|경유|디젤|가솔린|주차비|주차료/]
];
export function classifyEvidenceItem(name,merchant,records=[],expenseGroups=defaultExpenseGroups){
 const item=key(name),party=key(merchant);
 const history=records.filter(r=>party&&key(r.supplierName)===party&&key(r.itemName||r.expenseItemName)===item&&['purchase','expense'].includes(r.category))
 .map(r=>[r.category,r.category==='purchase'?r.itemGroup:r.expenseGroup]).filter(([c,g])=>g&&(c==='purchase'||expenseGroups.includes(g)));
 const known=[...new Set(history.map(x=>JSON.stringify(x)))];
 if(known.length===1){const [kind,group]=JSON.parse(known[0]);return {kind,group,reason:'기존 동일 업체·품목 분류'};}
 if(known.length>1)return {kind:'',group:'',reason:'기존 분류가 서로 다릅니다'};
 const expense=expenseRules.find(([,re])=>re.test(item))?.[0];
 const group=inferGroup(name);
 if(expense&&expenseGroups.includes(expense))return {kind:'expense',group:expense,reason:'운영비 품목'};
 if(group==='소모품'&&expenseGroups.includes(group))return {kind:'expense',group,reason:'운영 소모품'};
 if(['식자재','정육','야채','주류','음료'].includes(group))return {kind:'purchase',group,reason:'판매·조리용 매입품목'};
 return {kind:'',group:'',reason:'직접 분류 필요'};
}
export function parseEvidence(text,context){
 const parsed=parseReceipt(text,context.parties||context.suppliers);
 const merchant=parsed.supplierName;
 const supplier=context.suppliers.find(s=>String(s.id)===String(parsed.supplierId)||key(s.name)===key(merchant));
 const settlement=receiptSettlement(parsed);
 return {...parsed,receiptSettlement:settlement.method,receiptCardKind:settlement.cardKind,merchant,supplierId:supplier?String(supplier.id):'',rows:parsed.rows.map(r=>({...r,...classifyEvidenceItem(r.name,merchant,context.records,context.expenseGroups.map(g=>g.name))}))};
}
export function evidenceTotals(rows){return rows.reduce((a,r)=>{const n=Number(r.amount)||0;a.total+=n;if(r.kind==='purchase')a.purchase+=n;else if(r.kind==='expense')a.expense+=n;else a.unclassified+=n;return a;},{total:0,purchase:0,expense:0,unclassified:0});}
function merchantSupplier(d,context){return context.suppliers.find(s=>String(s.id)===String(d.supplierId)||(!d.supplierId&&key(s.name)===key(d.merchant)));}
export function evidenceKey(d,context){
 const s=merchantSupplier(d,context);
 return purchaseDocumentKey({...d,supplierId:s?String(s.id):'merchant:'+key(d.merchant)});
}
export function evidenceDuplicate(d,context){
 const s=merchantSupplier(d,context),p=key(s?.name||d.merchant),ref=key(d.approval),doc=evidenceKey(d,context);
 const same=context.records.filter(r=>['purchase','expense'].includes(r.category)&&r.date===d.date&&((s&&String(r.supplierId)===String(s.id))||key(r.supplierName)===p));
 if(same.some(r=>r.receiptDocumentKey===doc||(ref&&key(r.receiptReference)===ref)))return '동일 증빙이 이미 등록되어 있습니다.';
 if(context.records.some(r=>r.receiptDocumentKey===doc))return '동일 증빙이 이미 등록되어 있습니다.';
 if(same.some(r=>Number(r.receiptDocumentTotal)===d.total&&(!ref||!r.receiptReference)))return '같은 업체·날짜·합계의 증빙이 있습니다. 기존 내역을 확인하세요.';
 const legacy=same.filter(r=>!r.receiptDocumentKey);
 if(legacy.some(r=>Number(r.amount)===d.total))return '같은 업체·날짜·금액의 기존 거래가 있습니다. 기존 내역을 확인하세요.';
 const unused=[...legacy];
 if(d.rows.length&&d.rows.every(row=>{const i=unused.findIndex(r=>r.category===row.kind&&Number(r.amount)===row.amount&&key(r.itemName)===key(row.name));if(i<0)return false;unused.splice(i,1);return true;}))return '동일 품목·금액의 기존 거래가 있습니다.';
 return '';
}
export function buildEvidenceDocument(d,context){
 const errors=[],supplier=merchantSupplier(d,context),purchase=d.rows.filter(r=>r.kind==='purchase');
 const date=new Date(d.date+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==d.date||d.date>context.today)errors.push('거래일을 확인해 주세요.');
 if(!Object.hasOwn(documentTypes,d.type))errors.push('문서 종류를 선택해 주세요.');
 if(!String(d.merchant||'').trim()||d.merchant.length>100)errors.push('거래 업체명을 확인해 주세요.');
 if(!Number.isSafeInteger(d.total)||d.total<=0||d.total>999999999999)errors.push('문서 합계를 확인해 주세요.');
 if(!d.rows.length||d.rows.length>100)errors.push('1~100개 품목을 입력해 주세요.');
 const totals=evidenceTotals(d.rows),allowed=context.expenseGroups.map(g=>g.name);
 if(totals.total!==d.total)errors.push('문서 합계와 품목 합계가 일치해야 합니다.');
 for(const [i,r] of d.rows.entries()){
  if(!r.name?.trim()||r.name.length>100||!r.unit?.trim()||r.unit.length>20||!Number.isFinite(r.quantity)||r.quantity<=0||!Number.isSafeInteger(r.unitPrice)||r.unitPrice<=0||!Number.isSafeInteger(r.amount)||r.amount<=0||Math.round(r.quantity*r.unitPrice)!==r.amount||!['purchase','expense'].includes(r.kind)||!r.group?.trim()||r.group.length>60||(r.kind==='expense'&&!allowed.includes(r.group)))errors.push((i+1)+'번째 품목: 분류·품명·금액·수량·단가를 확인해 주세요.');
 }
 if(purchase.length&&(!supplier||String(supplier.id)!==String(d.supplierId)))errors.push('매입 품목은 등록된 매입처를 선택해 주세요.');
 if(purchase.length&&supplier&&key(d.merchant)!==key(supplier.name))errors.push('업체명과 선택한 매입처명이 일치하는지 확인해 주세요.');
 if(String(d.approval||'').length>40||String(d.memo||'').length>300)errors.push('문서번호 또는 메모가 너무 깁니다.');
 if(!d.confirmed)errors.push('원본과 분류·금액을 확인해 주세요.');
 if(errors.length)throw Error([...new Set(errors)].join('\n'));
 const duplicate=evidenceDuplicate(d,context);if(duplicate)throw Error(duplicate);
 const receiptDocumentKey=evidenceKey(d,context);
 const method=d.receiptSettlement??receiptSettlement(d).method;
 if(method!=='unpaid'&&/승인취소|매출취소|거래취소|취소전표|취소금액|환불금액/.test(String(d.text||'').replace(/\s+/g,'')))throw Error('취소·환불 증빙은 일반 결제로 등록하지 마세요.');
 const merchant=supplier?.name||d.merchant.trim();
 const memo=[documentTypes[d.type]+' 증빙 인식',String(d.memo||'').trim()].filter(Boolean).join(' · ').slice(0,300);
 return d.rows.map((r,i)=>{
  const common={date:d.date,type:'expense',supplierName:merchant,itemName:r.name.trim(),unit:r.unit.trim(),quantity:r.quantity,unitPrice:r.unitPrice,amount:r.amount,memo:[memo,r.fuelDetail].filter(Boolean).join(' · ').slice(0,300),receiptDocumentKey,receiptLine:i+1,receiptDocumentTotal:d.total,receiptDocumentType:d.type,receiptReference:String(d.approval||'').trim()};
  const settlement=receiptPaymentFields(method,r.amount,d.receiptCardKind);
  if(r.kind==='purchase')return {...common,category:'purchase',source:'restaurant-manual-purchase',supplierId:supplier.id,itemGroup:r.group.trim(),payment:settlement.priorPaid,paymentDiscount:0,paymentMethod:settlement.paymentMethod,receiptPaidMethod:settlement.receiptPaidMethod,receiptCardKind:settlement.receiptCardKind};
  const item=context.items?.find(v=>!v.archived&&v.group===r.group&&key(v.name)===key(r.name));
  return {...common,category:'expense',source:'restaurant-expenses',expenseGroup:r.group,expenseItemCode:item?.code||'',expenseItemName:r.name.trim(),...settlement,expensePayments:[]};
 });
}
