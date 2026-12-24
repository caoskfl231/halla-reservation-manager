const {test}=require('node:test');
const assert=require('node:assert/strict');
const {hallaSupplier,isHallaSupplier,purchaseChoices,purchaseDue,purchasePayload,validatePurchaseBatch}=require('../js/restaurant-bank-purchase.js');
const rows=[
 {id:1,date:'2026-12-01',source:'restaurant-manual-purchase',category:'purchase',supplierId:'veg',supplierName:'야채',amount:70000,payment:10000,paymentDiscount:5000},
 {id:2,date:'2026-12-05',source:'restaurant-manual-purchase',category:'purchase',supplierId:'veg',supplierName:'야채',amount:50000},
 {id:3,date:'2026-12-01',source:'restaurant-manual-purchase',category:'purchase',supplierId:'fish',supplierName:'수산',amount:200000},
 {id:-4,date:'2026-12-10',source:'butcher-sales',category:'purchase',amount:100000},
];
const state={allocations:[{purchase_id:1,amount:15000}],butcher_receivable:180000};
test('supplier selection is explicit, including Halla aliases; no arbitrary unlinked bank names',()=>{
 assert.deepEqual(purchaseChoices([],rows).map(p=>p.id),[hallaSupplier,'veg','fish']);
 assert.ok(isHallaSupplier('주식회사 할라축산'));
 assert.ok(isHallaSupplier('할라정육점'));
 assert.ok(!isHallaSupplier('다른 할라축산'));
 assert.throws(()=>purchasePayload({partyId:hallaSupplier},{}),/입금 장부/);
 assert.throws(()=>purchasePayload({},{}),/매입처/);
});
test('external balances respect dates, existing manual payments, discounts and bank allocations',()=>{
 assert.equal(purchaseDue(state,rows,'veg','2026-12-01'),40000);
 assert.equal(purchaseDue(state,rows,'veg','2026-12-05'),90000);
 assert.equal(purchaseDue(state,rows,'fish','2026-12-05'),200000);
 assert.equal(purchaseDue(state,rows,hallaSupplier,'2026-12-05'),80000);
 assert.equal(purchaseDue(state,rows,hallaSupplier,'2026-12-11'),180000);
});
test('batch validates cumulative supplier payments in date order, excludes ordinary outflow',()=>{
 const a={code:'purchase',partyId:'veg',date:'2026-12-01',amount:30000,name:'야채'};
 const b={...a,date:'2026-12-05',amount:60000};
 validatePurchaseBatch([b,a],state,rows);
 assert.throws(()=>validatePurchaseBatch([a,{...b,amount:60001}],state,rows),/미지급금/);
 validatePurchaseBatch([a,{...a,code:'out',amount:200000}],state,rows);
});
test('purchase payload routes external and Halla settlement through specific atomic action',()=>{
 const base={id:'entry',kind:'out',date:'2026-12-01',account_id:'bank',amount:10000};
 assert.deepEqual(purchasePayload({partyId:'veg'},base),{...base,kind:'purchase',purchaseMode:'external',supplier_id:'veg',butcher_account:null});
 assert.deepEqual(purchasePayload({partyId:hallaSupplier,butcherAccount:'receiving'},base),{...base,kind:'purchase',purchaseMode:'butcher',supplier_id:hallaSupplier,butcher_account:'receiving'});
});


test('purchase detail suggestions recognize explicit liquor or beverage and the original payee prefix, but not an invented product',()=>{
 const {purchaseScanMetadata,purchaseGroupChoices,purchaseItemSuggestions}=require('../js/restaurant-bank-purchase.js');
 assert.ok(purchaseGroupChoices().includes('음료'));
 assert.ok(purchaseItemSuggestions('주류').includes('맥주'));
 assert.deepEqual(purchaseScanMetadata({name:'테스트거래처',memo:'18:28:13 · 테스트거래처음료 · 스마트출금'}),{group:'음료',item:''});
 assert.deepEqual(purchaseScanMetadata({name:'테스트거래처',memo:'생수'}),{group:'음료',item:'생수'});
 assert.deepEqual(purchaseScanMetadata({name:'테스트거래처',memo:'스마트출금'}),{group:'',item:''});
 assert.deepEqual(purchaseScanMetadata({name:'테스트거래처',memo:'소주 · 생수'}),{group:'',item:''});
 assert.deepEqual(purchaseScanMetadata({name:'테스트거래처',sourceCategory:'주류비',sourceItem:'소주'}),{group:'주류',item:'소주'});
});

test('purchase classification uses registered supplier history and remembers manually named payment groups',()=>{
 const {purchaseScanMetadata,purchaseGroupChoices,purchaseItemSuggestions}=require('../js/restaurant-bank-purchase.js');
 const records=[{category:'purchase',supplierId:'a',itemGroup:'빵류',itemName:'식빵'},{category:'purchase',supplierId:'b',itemGroup:'빵류',itemName:'단팥빵'}];
 const entries=[{linked_source:'supplier-payment',supplier_id:'a',memo:'매입처 지불 · 매입 구분: 빵류 · 항목: 모닝빵 · 자동이체'}];
 assert.ok(purchaseGroupChoices(records,entries).includes('빵류'));
 assert.deepEqual(purchaseItemSuggestions('빵류',records,entries,'a'),['모닝빵','식빵']);
 assert.deepEqual(purchaseScanMetadata({name:'테스트 업체',memo:'스마트출금'},{supplier:{id:'a'},records,entries}),{group:'빵류',item:''});
 assert.deepEqual(purchaseScanMetadata({name:'테스트 업체',memo:'모닝빵'},{supplier:{id:'a'},records,entries}),{group:'빵류',item:'모닝빵'});
 assert.deepEqual(purchaseScanMetadata({name:'테스트 업체',memo:'단팥빵'},{supplier:{id:'a'},records,entries}),{group:'빵류',item:''});
});
