const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {parseReceipt,buildPurchaseDocument,validatePurchaseDocument,purchaseDuplicate,canAddReceiptVat}=require('../js/restaurant-purchase-recognition.js');
const suppliers=[{id:'coke',name:'코카콜라음료'},{id:'dream',name:'드림(FRC)'},{id:'mart',name:'수협바다마트 강서점'},{id:'halla-butcher',name:'할라축산'},{id:'inactive',name:'삭제상점',status:'inactive'}];
const context=(records=[])=>({suppliers,records,today:'2026-12-25'});
const statement='거래명세서\n공급자: 코카콜라음료(주)\n거래일자: 2026-12-23\n품명 수량 단위 단가 금액\n콜라 2 박스 30,000 60,000\n사이다 2 박스 27,000 54,000\n합계금액 114,000';
const draft=(text=statement)=>{const r=parseReceipt(text,suppliers);return {...r,confirmed:true,memo:''}};
test('statement auto matches registered supplier including legal suffix and classifies every line',()=>{
 const d=draft();assert.equal(d.supplierId,'coke');assert.equal(d.type,'statement');assert.equal(d.date,'2026-12-23');assert.equal(d.total,114000);
 const rows=buildPurchaseDocument(d,context());
 assert.deepEqual(rows.map(r=>[r.supplierId,r.itemName,r.itemGroup,r.amount,r.payment]),[['coke','콜라','음료',60000,0],['coke','사이다','음료',54000,0]]);
 assert.equal(rows[0].receiptDocumentKey,rows[1].receiptDocumentKey);assert.deepEqual(rows.map(r=>r.receiptLine),[1,2]);
 assert.ok(rows.every(r=>r.source==='restaurant-manual-purchase'&&r.category==='purchase'));
});
test('recognizes retail receipt, date, merged numeric OCR, VAT-inclusive amount without double tax',()=>{
 const d=draft('수협바다마트 강서점\n[등록]2026-12-23 POS:0004-00049\n상품명 단가 수량 금액\n01 부산어묵골드사각1kg\n8800000000000 5,480 10, 960\n과세합계 9,964\n부가세 996\n합계 10,960\n신용카드 10,960\n결제총액 10,960\n승인번호: 00001234');
 assert.equal(d.supplierId,'mart');assert.equal(d.type,'card');assert.equal(d.total,10960);assert.equal(d.rows[0].quantity,2);
 assert.equal(canAddReceiptVat(d.rows,d,d.total),false);
 const result=buildPurchaseDocument(d,context());assert.equal(result[0].payment,0);assert.equal(result[0].amount,10960);
});
test('missing items allow explicit aggregate only, never inferred purchase items or paid status',()=>{
 const d=draft('신용카드 매출전표\n가맹점명: 코카콜라음료\n거래일시: 2026.12.23 10:40\n승인금액 114,000');
 assert.equal(d.rows.length,0);assert.throws(()=>buildPurchaseDocument(d,context()),/품목/);
 d.rows=[{name:'일괄 매입 (품목 미확인)',group:'음료',quantity:1,unit:'건',unitPrice:114000,amount:114000}];
 assert.equal(buildPurchaseDocument(d,context())[0].payment,0);
});
test('VAT is explicitly added only when the parsed supply and tax reconcile to the document total',()=>{
 const d=draft('거래명세서\n공급자: 드림(FRC)\n거래일자: 2026-12-23\n품명 수량 단위 단가 금액\n상추 1 kg 9,000 9,000\n공급가액 9,000\n부가세 900\n합계금액 9,900');
 assert.equal(canAddReceiptVat(d.rows,d,d.total),true);assert.throws(()=>buildPurchaseDocument(d,context()),/일치/);
 d.rows.push({name:'부가세',group:'부가세',quantity:1,unit:'건',unitPrice:900,amount:900});assert.equal(canAddReceiptVat(d.rows,d,d.total),false);
 assert.equal(buildPurchaseDocument(d,context()).reduce((s,r)=>s+r.amount,0),9900);
});
test('ambiguous/missing suppliers require manual selection; Halla and inactive suppliers never accept manual receipt import',()=>{
 const unknown=draft(statement.replace('코카콜라음료(주)','미등록 거래처'));
 assert.equal(unknown.supplierId,'');assert.ok(validatePurchaseDocument(unknown,context()).some(e=>e.includes('매입처')));
 for(const id of ['halla-butcher','inactive'])assert.throws(()=>buildPurchaseDocument({...draft(),supplierId:id},context()),/매입처/);
 assert.throws(()=>buildPurchaseDocument({...draft(),confirmed:false},context()),/원본/);
 assert.throws(()=>buildPurchaseDocument({...draft(),date:'2026-12-26'},context()),/매입일/);
});
test('repeated receipt, an existing bank-import aggregate, or matching previously entered items are blocked',()=>{
 const d=draft(),rows=buildPurchaseDocument(d,context());
 assert.throws(()=>buildPurchaseDocument(d,context(rows)),/이미 등록/);
 const aggregate={supplierId:'coke',category:'purchase',date:d.date,amount:d.total,bankImportId:'fake'};
 assert.match(purchaseDuplicate(d,[aggregate]),/기존 매입/);
 const legacy=rows.map(({receiptDocumentKey,receiptDocumentTotal,receiptReference,...r})=>r);
 assert.match(purchaseDuplicate(d,legacy),/동일 품목/);
 // Other suppliers' documents are independent.
 assert.equal(purchaseDuplicate(d,rows.map(r=>({...r,supplierId:'dream'}))),'');
});
test('both overview and fixed supplier footer open OCR, using a single atomic purchase-only batch',()=>{
 const html=fs.readFileSync('restaurant-purchases.html','utf8'),scan=fs.readFileSync('js/restaurant-purchase-scan.js','utf8'),page=fs.readFileSync('js/restaurant-purchases.js','utf8'),shared=fs.readFileSync('js/restaurant-ledger-ui.js','utf8');
 assert.match(html,/id="purchase-scan-all"/);assert.match(shared,/footer:\[\$\('purchase-scan'\),add\]/);
 assert.match(scan,/matched\?String\(matched.id\):context.currentSupplier/);
 assert.match(page,/await db.saveTransactionBatch\(\{add:additions\}\)/);assert.match(page,/openSupplier\(draft.supplierId\)/);
 assert.match(scan,/await context.save\(d\);saved=true;dialog\(\).close\(\)/);
 assert.match(html,/카드·현금 영수증도 매입만 등록/);
 const index=fs.readFileSync('docs/restaurant-purchase-receipt-duplicate-index.sql','utf8');assert.match(index,/create unique index[\s\S]*receiptDocumentKey[\s\S]*receiptLine/);
});
