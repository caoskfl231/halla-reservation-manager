// Merchant settlement is distinct from the movement of money in a fund account.
// A paid receipt has no merchant payable. Only a later explicit linkage creates a fund entry.
export const receiptPaymentLabels={unpaid:'미결제',card:'카드',cash:'현금',bank:'계좌이체'};
export function receiptSettlement(parsed){
 const text=String(parsed.text||'').replace(/\s+/g,'');
 const reversed=/승인취소|매출취소|거래취소|취소전표|취소금액|환불금액/.test(text);
 const method=reversed?'unpaid':parsed.type==='card'?'card':parsed.type==='cash'?'cash':'unpaid';
 const cardKind=parsed.type==='card'?(/체크카드|체크승인|국민체크|신한체크|직불카드|직불승인|체크\/|체크결제/.test(text)?'debit':/신용카드|신용승인|신용매출전표/.test(text)?'credit':'unknown'):'';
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
