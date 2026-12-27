const {test}=require('node:test'),assert=require('node:assert/strict');
const {cardApprovalKey,cardMarker,cardGroups,cardDuplicate,cardReceiptCandidates,cardCategory,cardBillWithdrawal,isCardApprovalEntry}=require('../js/restaurant-card-import.js');
const row={name:'테스트유통(주)',date:'2026-12-26',amount:20000,kind:'out',cardLast4:'0001',cardReference:'12345678',sourceCategory:'일반잡화판매점'};
const receipt={date:row.date,receiptDocumentKey:'document',receiptDocumentTotal:20000,receiptReference:'12345678',receiptPaidMethod:'card',receiptCardKind:'credit',supplierName:'테스트마트 지점'};
const expense={...receipt,id:1,category:'expense',source:'restaurant-expenses',amount:15000,priorPaid:15000,expensePayments:[]};
const purchase={...receipt,id:2,category:'purchase',source:'restaurant-manual-purchase',amount:5000,payment:5000,paymentDiscount:0};
test('one approval matches the whole mixed receipt by approval number even when merchant alias differs',()=>{
 const matches=cardReceiptCandidates(row,[expense,purchase]);
 assert.equal(matches.length,1);assert.deepEqual(matches[0].ids,['1','2']);
 assert.equal(matches[0].expense,15000);assert.equal(matches[0].purchase,5000);assert.equal(matches[0].blocked,false);
 assert.equal(cardReceiptCandidates(row,[expense]).length,0);
});
test('existing settlement, debit and allocations cannot be paid twice',()=>{
 for(const change of [{receiptFundEntryId:'id'},{receiptCardKind:'debit'},{expensePayments:[{amount:15000}]}])
  assert.equal(cardReceiptCandidates(row,[{...expense,...change},purchase])[0].blocked,true);
 assert.equal(cardReceiptCandidates(row,[expense,purchase],[{purchase_id:2,amount:1000}])[0].blocked,true);
});
test('unpaid matching document also can be linked, mismatched approval or date is not matched',()=>{
 assert.equal(cardReceiptCandidates(row,[{...expense,priorPaid:0},{...purchase,payment:0}])[0].blocked,false);
 assert.equal(cardReceiptCandidates({...row,date:'2026-12-25'},[expense,purchase]).length,0);
 assert.equal(cardReceiptCandidates({...row,cardReference:'87654321',name:expense.supplierName},[expense,purchase]).length,0);
});
test('one approval id duplicates across accounts; same date and amount with different card/reference does not',()=>{
 const key=cardApprovalKey(row),entry={memo:cardMarker(key),account_id:'other'};
 assert.equal(cardDuplicate(row,[entry]),true);assert.equal(isCardApprovalEntry(entry),true);
 assert.equal(cardDuplicate({...row,cardReference:'12345679'},[entry]),false);
 assert.equal(cardDuplicate({...row,cardLast4:'0002'},[entry]),false);
 assert.equal(cardDuplicate(row,[{...entry,cancelled_at:'now'}]),false);
 assert.equal(cardDuplicate(row,[],[{cardApprovalKey:key,receiptFundEntryId:'id'}]),true);
});
test('group by masked number and exclude unrecognized cancel from sum',()=>{
 assert.deepEqual(cardGroups([row,{...row,cardLast4:'0002',amount:90000},{...row,kind:''}]),[{last4:'0001',count:2,amount:20000},{last4:'0002',count:1,amount:90000}]);
});
test('merchant groups are suggestions, ambiguous payment processor stays unclassified',()=>{
 assert.equal(cardCategory({...row,sourceCategory:'주유소'}).group,'차량유지비');
 assert.equal(cardCategory({...row,name:'테스트PG',sourceCategory:'전자상거래PG'}).type,'');
 assert.equal(cardCategory({...row,name:'테스트야채',sourceCategory:'농산물점'}).type,'purchase');
 assert.equal(cardCategory(row,[],[{supplierName:row.name,category:'purchase',itemGroup:'식자재'},{supplierName:row.name,category:'expense',expenseGroup:'소모품'}]).type,'');
});
test('bank card bill is an outflow transfer only, not merchant spending or sales settlement',()=>{
 assert.equal(cardBillWithdrawal({kind:'out',name:'KB국민카드',memo:'자동이체'}),true);
 assert.equal(cardBillWithdrawal({kind:'out',name:'테스트',memo:'카드대금 납부'}),true);
 assert.equal(cardBillWithdrawal({kind:'in',name:'KB국민카드',memo:'가맹점 대금'}),false);
 assert.equal(cardBillWithdrawal({kind:'out',name:'이니시스',memo:'전자상거래PG'}),false);
});

test('online shopping approval still recognizes existing ingredient receipt before new spending',()=>{
 const online={...row,name:'네이버파이낸셜(주)',sourceCategory:'전자상거래오픈마켓'};
 assert.equal(cardCategory(online).group,'인터넷구매');
 const matches=cardReceiptCandidates(online,[expense,purchase]);
 assert.equal(matches.length,1);assert.equal(matches[0].exactRef,true);assert.equal(matches[0].blocked,false);
 assert.equal(cardDuplicate(online,[{memo:cardMarker(cardApprovalKey(online))}]),true);
});

test('late confirmed card receipt links a single existing pending approval only',()=>{
 const {pendingCardRows,pendingReceiptLink}=require('../js/restaurant-card-import.js');
 const approval={date:row.date,amount:row.amount,last4:row.cardLast4,reference:row.cardReference,name:row.name,industry:row.sourceCategory};
 const pending={id:'pending',account_id:'account',approval};
 const snapshot={pending_cards:[pending]};
 const parsed={date:row.date,total:row.amount,approval:row.cardReference,receiptSettlement:'card',receiptCardKind:'credit',documentKey:'document'};
 assert.equal(pendingCardRows(snapshot)[0].pendingEntryId,'pending');
 const link=pendingReceiptLink(parsed,snapshot,[expense,purchase]);assert.deepEqual(link.ids,['1','2']);assert.equal(link.id,'pending');assert.deepEqual(link.approval,approval);
 assert.equal(pendingReceiptLink({...parsed,receiptCardKind:'debit'},snapshot,[expense,purchase]),null);
 assert.equal(pendingReceiptLink({...parsed,documentKey:'other'},snapshot,[expense,purchase]),null);
 assert.equal(pendingReceiptLink(parsed,{pending_cards:[pending,{...pending,id:'other',approval:{...approval,last4:'0002'}}]},[expense,purchase]),null);
 assert.equal(pendingReceiptLink(parsed,snapshot,[expense,{...purchase,receiptFundEntryId:'already'}]),null);
});

test('older generic supplier receipt of the same date and total warns instead of proposing a second cost',()=>{
 const {cardPossibleGenericReceipt}=require('../js/restaurant-card-import.js');
 const source={...row,date:'2026-12-23',name:'수협유통',amount:10960};
 const legacy={id:9,date:source.date,category:'purchase',supplierName:'기타',amount:10960};
 assert.equal(cardPossibleGenericReceipt(source,[legacy]),true);
 assert.equal(cardPossibleGenericReceipt(source,[{...legacy,supplierName:'실제 다른 거래처'}]),false);
 assert.equal(cardPossibleGenericReceipt(source,[{...legacy,cardApprovalKey:'already'}]),false);
 assert.equal(cardPossibleGenericReceipt(source,[{...legacy,amount:10961}]),false);
});
