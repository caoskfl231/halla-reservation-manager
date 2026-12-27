// Merchant settlement is distinct from the movement of money in a fund account.
// A paid receipt has no merchant payable. Only a later explicit linkage creates a fund entry.
export const receiptPaymentLabels={unpaid:'미결제',card:'카드',cash:'현금',bank:'계좌이체'};
export function receiptSettlement(parsed){
 const lines=String(parsed.text||'').split(/\r?\n/);
 const pos=lines.findIndex(l=>/\[\s*POS\s+\d+\s*\]/i.test(l));
 const transaction=pos>=0?lines.slice(pos):lines;
 // Return-policy text before a POS transaction is not a payment record.
 const notPolicy=l=>!/(?:교환\s*\/\s*환불|교환\s*및\s*환불|카드\s*취소\s*시|환불.*(?:이내|가능|불가|소요)|취소.*(?:이내|소요))/.test(l);
 const filtered=transaction.filter(notPolicy);
 const text=filtered.join('\n').replace(/\s+/g,'');
 const reversed=/승인취소|매출취소|거래취소|취소전표|취소금액|환불금액/.test(lines.filter(notPolicy).join('').replace(/\s+/g,''));
 const method=reversed?'unpaid':parsed.type==='card'?'card':parsed.type==='cash'?'cash':'unpaid';
 const explicit=[...new Set(filtered.flatMap(l=>[...l.matchAll(/\(\s*(신용|체크|직불)\s*카드\s*\)/g)].map(m=>m[1]==='신용'?'credit':'debit')))];
 const cardKind=parsed.type==='card'?(explicit.length===1?explicit[0]:explicit.length>1?'unknown':/체크카드|체크승인|국민체크|신한체크|직불카드|직불승인|체크\/|체크결제/.test(text)?'debit':/신용카드|신용승인|신용매출전표/.test(text)?'credit':'unknown'):'';
 return {method,cardKind};
}
export function receiptPaymentFields(method,amount,cardKind=''){
 if(!Object.hasOwn(receiptPaymentLabels,method))throw Error('결제 상태를 선택해 주세요.');
 return {priorPaid:method==='unpaid'?0:amount,paymentMethod:receiptPaymentLabels[method],receiptPaidMethod:method==='unpaid'?'':method,receiptCardKind:method==='card'&&['debit','credit','unknown'].includes(cardKind)?cardKind:''};
}
export const paidUnlinked=r=>r?.receiptDocumentKey&&r.receiptPaidMethod?Math.max(0,Number(r.priorPaid||0)):0;
export function receiptLinkable(row,amount,date,accountKind){
 if(!row||row.category!=='expense'||!Array.isArray(row.expensePayments)||!row.receiptPaidMethod||!row.receiptDocumentKey||row.date!==date||Number(amount)!==paidUnlinked(row)||Number(amount)<=0)return false;
 if(row.receiptPaidMethod==='card')return accountKind==='card'||accountKind==='bank'&&row.receiptCardKind==='debit';
 return row.receiptPaidMethod===accountKind;
}
export function linkPaidReceipt(row,payment){
 if(!receiptLinkable(row,payment.amount,payment.date,payment.kind))throw Error('결제완료 증빙의 미연결 금액·거래일·결제수단을 확인해 주세요.');
 if(row.expensePayments.some(p=>p.id===payment.id))throw Error('이미 연결한 결제입니다.');
 return {...row,priorPaid:Number(row.priorPaid)-Number(payment.amount),expensePayments:[...row.expensePayments,{...payment,receiptLink:true}],paymentMethod:receiptPaymentLabels[row.receiptPaidMethod]};
}
