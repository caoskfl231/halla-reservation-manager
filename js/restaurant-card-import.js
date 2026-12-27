import {onlineShoppingItem} from './bank-scan-categories.js?v=online-purchase-01';
// Card statement and receipt linking share the approval identity; don't infer an
// underlying purchase from a payment processor or treat card repayment as spending.
export const merchantKey=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/㈜|\(주\)|주식회사/g,'').replace(/[^a-z0-9가-힣]/g,'');
const refKey=value=>String(value??'').trim().replace(/^0+(?=\d)/,'');
export function cardApprovalKey(row){
 if(!/^\d{4}$/.test(row.cardLast4||'')||!/^\d{4,20}$/.test(row.cardReference||'')||!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||!Number.isSafeInteger(row.amount)||row.amount<=0)return '';
 return [row.cardLast4,row.date,refKey(row.cardReference),row.amount].join(':');
}
export const cardMarker=key=>'[카드승인:'+key+']';
export function cardGroups(rows){
 const groups=new Map();
 for(const r of rows){const key=r.cardLast4||'';const g=groups.get(key)||{last4:key,count:0,amount:0};g.count++;if(r.kind==='out')g.amount+=r.amount;groups.set(key,g)}
 return [...groups.values()];
}
export function cardDuplicate(row,entries=[],records=[]){
 const key=cardApprovalKey(row);
 return !!key&&(entries.some(e=>!e.cancelled_at&&String(e.memo||'').includes(cardMarker(key)))||records.some(r=>r.cardApprovalKey===key&&r.receiptFundEntryId));
}
const total=rows=>rows.reduce((n,r)=>n+Number(r.amount||0),0);
const paymentSum=r=>(r.expensePayments||[]).reduce((n,p)=>n+Number(p.amount||0),0);
const allocationsFor=(id,allocations)=>allocations.filter(a=>String(a.purchase_id)===String(id)).reduce((n,a)=>n+Number(a.amount||0),0);
export function cardReceiptCandidates(row,records=[],allocations=[]){
 if(!cardApprovalKey(row))return [];
 const docs=new Map();
 for(const r of records){
  if(!['purchase','expense'].includes(r.category)||!r.id||r.date!==row.date||r.source==='butcher-sales')continue;
  const key=r.receiptDocumentKey?'doc:'+r.receiptDocumentKey:'row:'+r.id;
  if(!docs.has(key))docs.set(key,[]);docs.get(key).push(r);
 }
 const matches=[];
 for(const group of docs.values()){
  if(total(group)!==row.amount)continue;
  const exactRef=group.some(r=>r.receiptReference&&refKey(r.receiptReference)===refKey(row.cardReference));
  const sameMerchant=group.some(r=>merchantKey(r.supplierName)&&merchantKey(r.supplierName)===merchantKey(row.name));
  const conflict=group.some(r=>r.receiptReference&&refKey(r.receiptReference)!==refKey(row.cardReference));
  if(!exactRef&&(!sameMerchant||conflict))continue;
  const paid=group.map(r=>r.category==='purchase'?Number(r.payment||0):Number(r.priorPaid||0));
  const blocked=group.some((r,i)=>r.receiptFundEntryId||r.cardApprovalKey||paymentSum(r)>0||allocationsFor(r.id,allocations)>0||Number(r.paymentDiscount||0)>0||
     (paid[i]!==0&&(paid[i]!==Number(r.amount)||r.receiptPaidMethod!=='card'||r.receiptCardKind==='debit'))||
     (r.category==='expense'&&!Array.isArray(r.expensePayments)));
  matches.push({ids:group.map(r=>String(r.id)),merchant:group[0].supplierName||row.name,amount:row.amount, count:group.length,
   purchase:total(group.filter(r=>r.category==='purchase')),expense:total(group.filter(r=>r.category==='expense')),exactRef,blocked});
 }
 return matches.sort((a,b)=>Number(b.exactRef)-Number(a.exactRef));
}
export function cardCategory(row,parties=[],records=[]){
 const onlineItem=onlineShoppingItem(row);
 if(onlineItem)return {type:'expense',group:'인터넷구매',item:onlineItem,reason:'온라인 구매처로 지출 제안 · 식자재 등 실제 구매품목에 따라 매입으로 변경 가능'};
 const mk=merchantKey(row.name);
 const known=parties.filter(p=>merchantKey(p.name)===mk&&['expense','purchase'].includes(p.category));
 const history=records.filter(r=>merchantKey(r.supplierName)===mk&&['purchase','expense'].includes(r.category));
 const distinct=[...new Set([...known.map(p=>p.category),...history.map(r=>r.category)])];
 if(distinct.length===1){
  const type=distinct[0],groups=[...new Set(history.filter(r=>r.category===type).map(r=>type==='purchase'?r.itemGroup:r.expenseGroup).filter(Boolean))];
  return {type,group:groups.length===1?groups[0]:'',reason:'기존 거래처 분류 제안'};
 }
 if(distinct.length>1)return {type:'',group:'',reason:'매입·지출이 모두 있는 업체입니다. 구매 내용을 확인하세요.'};
 const source=String(row.sourceCategory||'');
 if(/주유소/.test(source))return {type:'expense',group:'차량유지비',item:'주유비',reason:'업종으로 제안'};
 if(/주방기구점|조명.*기구점/.test(source))return {type:'expense',group:'장비비',reason:'업종으로 제안'};
 if(/일반잡화판매점/.test(source))return {type:'expense',group:'소모품',reason:'업종으로 제안 · 품목 확인'};
 if(/과일|야채|채소/.test(String(row.name)))return {type:'purchase',group:'야채',reason:'거래처명으로 제안'};
 if(/농[.·수축]|수협|식자재/.test(source+' '+row.name))return {type:'purchase',group:'식자재',reason:'업종으로 제안 · 품목 확인'};
 if(/약국/.test(source))return {type:'',group:'',reason:'사업장 구급약품·직원복지 등 실제 사용 목적 확인'};
 if(/휴게음식점|일반음식점/.test(source))return {type:'',group:'',reason:'직원식대·업무상 식사 등 실제 사용 목적 확인'};
 if(/편의점|슈퍼마켓/.test(source))return {type:'',group:'',reason:'식자재·음료 등 매입인지 소모품·직원용 지출인지 확인'};
 if(/전자상거래|오픈마켓|PG/i.test(source))return {type:'',group:'',reason:'원본 업종은 결제 경로입니다. 실제 구매품목으로 매입·지출을 선택하세요.'};
 return {type:'',group:'',reason:'결제대행/혼합 업종은 실제 구매내용을 확인해 주세요.'};
}
// Mark only explicit card-bill withdrawals. A PG merchant is NOT a card repayment.
export function cardBillWithdrawal(row){
 if(row.kind!=='out')return false;
 const name=merchantKey(row.name),memo=merchantKey(row.memo);
 return /^(?:(?:kb)?국민|신한|삼성|현대|롯데|하나|비씨|bc|농협|nh|우리)카드(?:대금|결제|납부|자동이체)?\d*$/.test(name)||
 /카드대금(?:납부|결제|자동이체|출금)?|신용카드(?:대금|납부)/.test(memo);
}
export function isCardApprovalEntry(entry){return /\[카드승인:\d{4}:\d{4}-\d{2}-\d{2}:\d{1,20}:\d+\]/.test(String(entry?.memo||''))}

// An already posted pending approval retains its original fund entry id/payload.
export function pendingCardRows(snapshot){
 return (snapshot?.pending_cards||[]).flatMap(p=>{
  const ap=p.approval||{},row={source:'cardApproval',pendingEntryId:String(p.id),pendingApproval:ap,cardAccountId:String(p.account_id),name:ap.name,date:ap.date,time:ap.time||'',amount:Number(ap.amount),kind:'out',cardLast4:ap.last4,cardReference:ap.reference,sourceCategory:ap.industry||''};
  return p.id&&p.account_id&&cardApprovalKey(row)?[row]:[];
 });
}
// Link only a unique exact approval/date/total after user verifies the photo.
export function pendingReceiptLink(doc,snapshot,records){
 if(doc.receiptSettlement!=='card'||doc.receiptCardKind==='debit'||!/^\d{4,20}$/.test(String(doc.approval||'').trim()))return null;
 const rows=pendingCardRows(snapshot).filter(r=>r.date===doc.date&&r.amount===doc.total&&refKey(r.cardReference)===refKey(doc.approval));
 if(rows.length!==1)return null;
 const row=rows[0],matches=cardReceiptCandidates(row,records,snapshot.allocations||[]).filter(c=>c.exactRef);
 if(matches.length!==1||matches[0].blocked)return null;
 const ids=matches[0].ids;
 if(!doc.documentKey||!ids.every(id=>records.some(r=>String(r.id)===id&&r.receiptDocumentKey===doc.documentKey)))return null;
 return {id:row.pendingEntryId,account_id:row.cardAccountId,approval:row.pendingApproval,mode:'link',ids,group:'',item:'',supplier_id:''};
}

// Older manually entered receipts may have been stored under the generic
// supplier '기타' rather than the merchant on the approval slip. Never
// auto-create a second purchase for this ambiguous same-day/amount match.
export function cardPossibleGenericReceipt(row,records=[]){
 if(!cardApprovalKey(row))return false;
 const groups=new Map();
 for(const r of records){
  if(!['purchase','expense'].includes(r.category)||r.date!==row.date||r.source==='butcher-sales'||r.cardApprovalKey||r.receiptFundEntryId)continue;
  if(!['','기타','미분류','미확인'].includes(merchantKey(r.supplierName)))continue;
  const k=r.receiptDocumentKey||'row:'+String(r.id);groups.set(k,(groups.get(k)||0)+Number(r.amount||0));
 }
 return [...groups.values()].some(n=>n===row.amount);
}
