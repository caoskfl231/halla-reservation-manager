const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const load=()=>import('data:text/javascript;base64,'+Buffer.from(read('js/restaurant-purchase-history.js')).toString('base64'));
test('purchase month and real payment month are independent, including late payments and discounts',async()=>{
 const {purchaseHistory}=await load();
 const records=[{id:1,date:'2026-11-26',category:'purchase',supplierId:'dream',supplierName:'드림',amount:384300,payment:0},{id:2,date:'2026-12-28',category:'purchase',supplierId:'drink',supplierName:'대영주류',amount:299200,payment:0},{id:3,date:'2026-12-03',category:'purchase',supplierId:'dream',supplierName:'드림',amount:10000,payment:10000}];
 const funds={accounts:[{id:'a',kind:'bank',name:'국민통장'}],entries:[{id:'p',linked_source:'supplier-payment',supplier_id:'dream',account_id:'a',date:'2026-12-01',amount:384300,discount_amount:200},{id:'c',linked_source:'supplier-payment',supplier_id:'drink',account_id:'a',date:'2026-12-30',amount:299200},{id:'deleted',linked_source:'supplier-payment',supplier_id:'dream',date:'2026-12-30',amount:999999,cancelled_at:'2026-12-30'},{id:'unrelated',kind:'out',date:'2026-12-10',amount:50000}]};
 const x=purchaseHistory({records,funds,from:'2026-11-01',to:'2026-12-30'});
 assert.deepEqual(x.months.map(m=>[m.month,m.purchase,m.paid]),[['2026-12',309200,683500],['2026-11',384300,0]]);
 assert.equal(x.undatedTotal,10000);assert.equal(x.paid,683500);
 assert.equal(x.months[0].payments[1].discount,200);
 const nov=purchaseHistory({records,funds,from:'2026-11-01',to:'2026-11-30'});
 assert.equal(nov.total,384300);assert.equal(nov.paid,0);
 assert.equal(purchaseHistory({records,funds:null,from:'2026-12-01',to:'2026-12-30'}).paid,null);
});
test('linked card payments are counted once for purchase share, not expense share or cumulative payment, and are filtered by approval date',async()=>{
 const {purchaseHistory}=await load();
 const records=[{source:'restaurant-manual-purchase',date:'2026-11-30',supplierId:'1',supplierName:'가게',amount:3000,payment:3000,receiptFundEntryId:'card'},{source:'restaurant-manual-purchase',date:'2026-11-30',supplierId:'1',supplierName:'가게',amount:2000,payment:2000,receiptFundEntryId:'card'},{source:'restaurant-manual-purchase',date:'2026-12-01',supplierId:'2',supplierName:'다른 가게',amount:1000,payment:1000,receiptFundEntryId:'card'},{source:'restaurant-manual-purchase',date:'2026-12-01',supplierId:'2',supplierName:'다른 가게',amount:8000,payment:8000,receiptPaidMethod:'card'},{source:'butcher-sales',date:'2026-12-01',amount:10000,payment:10000}];
 const card={id:'card',date:'2026-12-02',amount:9000,account_id:'kb'};
 const funds={accounts:[{id:'kb',name:'국민카드',kind:'card'}],entries:[card,{...card},{id:'butcher',linked_source:'butcher-payment',date:'2026-12-03',amount:10000}]};
 const x=purchaseHistory({records,funds,from:'2026-11-01',to:'2026-12-30'});
 assert.equal(x.paid,16000);assert.equal(x.undatedTotal,8000);
 assert.equal(x.months[0].payments.filter(r=>r.method==='카드결제').reduce((n,r)=>n+r.amount,0),6000);
 assert.equal(x.months[1].paid,0);
});
test('month navigation clamps current month to today and earlier months to their last date',async()=>{
 const {purchaseMonthRange,shiftPurchaseMonth}=await load();
 assert.deepEqual(purchaseMonthRange('2026-12','2026-12-30'),['2026-12-01','2026-12-30']);
 assert.deepEqual(purchaseMonthRange('2024-02','2026-12-30'),['2024-02-01','2024-02-29']);
 assert.equal(shiftPurchaseMonth('2026-01-12',-1),'2025-12');
 const html=read('restaurant-purchases.html'),js=read('js/restaurant-purchases.js');
 assert.match(html,/id="period-payment-history"/);assert.match(html,/id="purchase-month-breakdown"/);assert.match(js,/purchaseHistory\(\{records,funds,suppliers,from,to\}\)/);assert.match(js,/purchaseMonthRange\(month,date\)/);
});
test('November and December show only suppliers with purchase or payment activity in each selected month',async()=>{
 const {purchaseHistory,purchasePeriodSuppliers}=await load();
 const records=[
  {id:1,date:'2026-11-26',source:'restaurant-manual-purchase',supplierId:'dream',supplierName:'드림',amount:384300,payment:0},
  {id:2,date:'2026-11-30',source:'butcher-sales',amount:940442,payment:0},
  {id:3,date:'2026-12-28',source:'restaurant-manual-purchase',supplierId:'drink',supplierName:'대영주류',amount:299200,payment:0},
  {id:4,date:'2026-12-01',source:'butcher-sales',amount:5051731,payment:0},
  {id:5,date:'2026-12-05',source:'restaurant-manual-purchase',supplierId:'gain',supplierName:'가인유통',amount:71100,payment:71100}
 ];
 const suppliers=[{id:'dream',name:'드림'},{id:'drink',name:'대영주류'},{id:'gain',name:'가인유통'},{id:'unused',name:'거래 없는 업체'}];
 const funds={entries:[{id:'nov',linked_source:'supplier-payment',supplier_id:'dream',date:'2026-12-01',amount:384300},{id:'dec',linked_source:'supplier-payment',supplier_id:'drink',date:'2026-12-30',amount:299200}],allocations:[{purchase_id:1,amount:384300,entry_id:'nov'},{purchase_id:3,amount:299200,entry_id:'dec'}]};
 const lookup=(from,to,f=funds)=>purchasePeriodSuppliers({records,funds:f,from,to,history:purchaseHistory({records,funds:f,suppliers,from,to})});
 const nov=lookup('2026-11-01','2026-11-30'),dec=lookup('2026-12-01','2026-12-30');
 assert.deepEqual([...nov.keys()],['dream','halla-butcher']);
 assert.deepEqual([...dec.keys()],['drink','halla-butcher','gain','dream']);
 assert.deepEqual([nov.get('halla-butcher').purchase,nov.get('halla-butcher').due],[940442,940442]);
 assert.deepEqual([dec.get('halla-butcher').purchase,dec.get('halla-butcher').due],[5051731,5051731]);
 assert.deepEqual([nov.get('dream').purchase,nov.get('dream').paid,nov.get('dream').due],[384300,0,0]);
 assert.deepEqual([dec.get('dream').purchase,dec.get('dream').paid,dec.get('dream').due],[0,384300,0]);
 assert.deepEqual([dec.get('gain').purchase,dec.get('gain').paid,dec.get('gain').due],[71100,0,0]);
 assert.equal(dec.has('unused'),false);assert.equal(nov.has('drink'),false);
 assert.equal(lookup('2026-12-01','2026-12-30',null).get('drink').due,null);
 const js=read('js/restaurant-purchases.js');
 assert.match(js,/if\(stats\)\{list.append\(supplierRow\(g,stats\)\)/);
 assert.match(js,/else\{inactive.append\(supplierRow\(g,null\)\)/);
 assert.match(js,/selectedPeriod\?\.paid/);
});
