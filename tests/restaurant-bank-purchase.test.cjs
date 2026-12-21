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
