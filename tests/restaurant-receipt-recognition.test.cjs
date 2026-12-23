const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseReceipt,possibleMatches,validateDraft,registerDemo,inferGroup}=require('../js/restaurant-receipt-recognition.js');
const suppliers=[{id:'dream',name:'드림(FRC)',aliases:['드림FRC']},{id:'drink',name:'대영주류'}];
const ledger=()=>({suppliers,purchases:[{id:'old',supplierId:'drink',date:'2026-12-21',amount:38500,paid:0,due:38500,rows:[{name:'주류'}]}],accounts:[{id:'card',name:'국민카드',kind:'card',balance:0},{id:'bank',name:'국민통장',kind:'bank',balance:100000}],payments:[],documents:[],nextId:1});
const statement='거래명세서\n공급자: 드림(FRC)\n거래일자: 2026-12-23\n품명 수량 단위 단가 금액\n감자전분 2 개 3,500 7,000\n상추 1 kg 9,000 9,000\n공급가액: 16,000\n부가세: 1,600\n합계금액: 17,600';
const card='신용카드 매출전표\n가맹점명: 대영주류\n거래일시: 2026.12.23 10:40\n승인번호: 12345678\n승인금액: 38,500원';
test('statement extracts supplier, date, items, tax, total; guesses relevant categories',()=>{
 const r=parseReceipt(statement,suppliers);
 assert.equal(r.type,'statement');assert.equal(r.supplierId,'dream');assert.equal(r.date,'2026-12-23');
 assert.equal(r.supply,16000);assert.equal(r.vat,1600);assert.equal(r.total,17600);
 assert.deepEqual(r.rows.map(x=>[x.name,x.group,x.quantity,x.unit,x.unitPrice,x.amount]),[['감자전분','식자재',2,'개',3500,7000],['상추','야채',1,'kg',9000,9000]]);
 assert.ok(r.warnings.some(x=>x.includes('부가세')));assert.equal(inferGroup('참이슬'), '주류');
});
test('card receipt with no line items matches existing unpaid purchase, does not invent item rows',()=>{
 const r=parseReceipt(card,suppliers);assert.equal(r.type,'card');assert.equal(r.supplierId,'drink');assert.equal(r.total,38500);assert.equal(r.approval,'12345678');assert.equal(r.rows.length,0);
 assert.deepEqual(possibleMatches(ledger().purchases,r.supplierId,r.date,r.total).map(x=>x.id),['old']);
});
test('payment-only registration reduces payable, preserves purchase count and bank, increases card liability; duplicate blocked',()=>{
 const r=parseReceipt(card,suppliers);const d={...r,mode:'payment',targetId:'old',accountId:'card'};
 const initial=ledger(),next=registerDemo(d,initial);assert.equal(next.purchases.length,1);assert.equal(next.purchases[0].due,0);assert.equal(next.purchases[0].paid,38500);assert.equal(next.accounts[0].balance,38500);assert.equal(next.accounts[1].balance,100000);assert.equal(initial.purchases[0].due,38500);assert.throws(()=>registerDemo(d,next),/이미 테스트 등록/);
});
test('new statement requires item sum equal total; explicit VAT adjustment creates outstanding purchase, no card or bank effect',()=>{
 const r=parseReceipt(statement,suppliers);const d={...r,mode:'purchase',accountId:''};
 assert.ok(validateDraft(d,ledger()).some(x=>x.includes('일치')));
 d.rows.push({name:'부가세',group:'부가세',unit:'식',quantity:1,unitPrice:1600,amount:1600});
 const next=registerDemo(d,ledger());assert.equal(next.purchases.length,2);assert.equal(next.purchases[1].due,17600);assert.equal(next.accounts[0].balance,0);assert.equal(next.accounts[1].balance,100000);assert.throws(()=>registerDemo(d,next),/같은 날짜/);
});
test('avoid wrong supplier guess; receipt date invalid; card approval total takes precedence; parse unit/price order',()=>{
 let r=parseReceipt('신용카드 매출전표\n가맹점: 대영\n거래일: 2026.02.31\n부가세 2,000\n승인금액 22,000',suppliers);
 assert.equal(r.supplierId,'');assert.equal(r.date,'');assert.equal(r.total,22000);
 r=parseReceipt('거래명세서\n상호: 드림FRC\n거래일: 2026년 12월 23일\n상품명 단가 수량 금액\n소주 25,000 2 50,000\n합계 50,000',suppliers);
 assert.equal(r.supplierId,'dream');assert.equal(r.date,'2026-12-23');assert.equal(r.rows[0].amount,50000);assert.equal(r.rows[0].unitPrice,25000);assert.equal(r.rows[0].quantity,2);
});
test('purchase payment rejects overpayment and wrong payment account; reserved supplier not entered manually',()=>{
 const r=parseReceipt(card,suppliers);const d={...r,mode:'payment',targetId:'old',accountId:'bank',total:50000};const e=validateDraft(d,ledger());assert.ok(e.some(x=>x.includes('미지급금')));assert.ok(e.some(x=>x.includes('결제 장부')));
 const h={...r,mode:'purchase',supplierId:'halla-butcher',rows:[]};assert.ok(validateDraft(h,ledger()).some(x=>x.includes('자동연동')));
});
