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

function scanFixture({records=[],save}={}){
 const vm=require('node:vm'),nodes=new Map(),saves=[];
 function make(tag=''){
  return {tag,value:'',textContent:'',hidden:false,disabled:false,open:false,children:[],handlers:{},classList:{toggle(){}},
   addEventListener(type,fn){this.handlers[type]=fn},replaceChildren(...children){this.children=children},append(...children){this.children.push(...children)},
   setAttribute(){},scrollIntoView(){},showModal(){this.open=true},close(){this.open=false;this.handlers.close?.()}};
 }
 const $=id=>{if(!nodes.has(id))nodes.set(id,make());return nodes.get(id)};
 const document={getElementById:$,createElement:make};
 const api=require('../js/restaurant-purchase-recognition.js');
 const ctx=vm.createContext({...api,document,Option:function(t,v){this.textContent=t;this.value=v},confirm:()=>{throw Error('브라우저 확인창을 사용하면 안 됩니다')}});
 const src=fs.readFileSync('js/restaurant-purchase-scan.js','utf8').replace(/^import .*;$/gm,'').replace('export function startPurchaseScan','function startPurchaseScan');
 vm.runInContext(src,ctx);
 ctx.options={...context(records),currentSupplier:'dream',save:async d=>{saves.push(d);if(save)await save(d);else buildPurchaseDocument(d,context(records))}};
 vm.runInContext('startPurchaseScan(options)',ctx);
 $('purchase-scan-text').value=statement;$('purchase-scan-parse').onclick();
 return {$,saves,ctx};
}
test('visible receipt Save button is the confirmation: no separate checkbox or native popup, one click commits and closes',async()=>{
 const h=scanFixture();
 assert.equal(h.$('purchase-scan-supplier').value,'coke');
 assert.match(h.$('purchase-scan-save-summary').textContent,/코카콜라음료 · 2개 품목 · 114,000원/);
 assert.equal(h.$('purchase-scan-save-summary').hidden,false);
 const pending=h.$('purchase-scan-save').onclick();
 await h.$('purchase-scan-save').onclick(); // repeated press while awaiting write
 await pending;
 assert.equal(h.saves.length,1);assert.equal(h.saves[0].confirmed,true);assert.equal(h.$('purchase-scan-dialog').open,false);
 const html=fs.readFileSync('restaurant-purchases.html','utf8');
 assert.doesNotMatch(html,/id="purchase-scan-confirm"/);
 assert.match(html,/<footer><div id="purchase-scan-save-summary"/);
});
test('one-click confirmation preserves amount mismatch and duplicate guards',async()=>{
 const h=scanFixture();
 h.$('purchase-scan-total').value='114001';h.$('purchase-scan-total').oninput();
 await h.$('purchase-scan-save').onclick();
 assert.equal(h.saves.length,0);assert.match(h.$('purchase-scan-status').textContent,/합계.*일치/);assert.equal(h.$('purchase-scan-dialog').open,true);
 const prior=buildPurchaseDocument(draft(),context());
 const duplicate=scanFixture({records:prior});await duplicate.$('purchase-scan-save').onclick();
 assert.equal(duplicate.saves.length,0);assert.match(duplicate.$('purchase-scan-status').textContent,/이미 등록/);
});
test('server save failure keeps the receipt review open, shows the error and lets the user retry',async()=>{
 let calls=0;const h=scanFixture({save:async()=>{if(++calls===1)throw Error('저장 연결 오류')}});
 await h.$('purchase-scan-save').onclick();
 assert.equal(h.$('purchase-scan-dialog').open,true);assert.equal(h.$('purchase-scan-save').disabled,false);assert.match(h.$('purchase-scan-status').textContent,/저장 연결 오류/);
 await h.$('purchase-scan-save').onclick();
 assert.equal(h.$('purchase-scan-dialog').open,false);assert.equal(calls,2);
});

test('two-column supplier table distinguishes the recipient and current total from previous arrears',()=>{
 const d=parseReceipt('거 래 명 세 표\n일자 2 0 2 6 년 1 2 월 0 5 일\n공급자   공급받는 자 (보관용)\n상 호  (주)가상유통  성명 가상대표  상호 할라 정육식당\n품 목 (규격) 단위 수량 단가 금액 세액\n01 냉면비빔장 통 1 14,000 14,000\n02 (가상)냉면육수 BOX 1 25,000 25,000\n03 냉면육수 BOX 1 14,500 14,500\n04 연길냉면 메밀 봉 2 4,400 8,800\n05 연길냉면 옥국시 봉 2 4,400 8,800\n공급가액 세액 합 계 ₩ 71,100 전미수 ₩ 10,000 미수금 ₩ 81,100', [{id:'recipient',name:'할라 정육식당'},{id:'vendor',name:'가상유통'}]);
 assert.equal(d.type,'statement');assert.equal(d.supplierId,'vendor');assert.equal(d.date,'2026-12-05');assert.equal(d.total,71100);
 assert.equal(d.rows.reduce((n,r)=>n+r.amount,0),71100);
 assert.deepEqual(d.rows.map(r=>r.unit),['통','박스','박스','봉','봉']);
});
test('unknown supplier is not replaced by the buyer; missing total is not inferred from arrears',()=>{
 const d=parseReceipt('거래명세표\n상호 (주)가상유통 성명 가상대표 상호 할라 정육식당\n할라 정육식당\n합계 전미수 10,000 미수금 81,100',[{id:'buyer',name:'할라 정육식당'}]);
 assert.equal(d.supplierName,'(주)가상유통');assert.equal(d.supplierId,'');assert.equal(d.total,null);
});
test('repeat account holder is an explicitly warned fallback, but not a single unrelated payee',()=>{
 const main='거래명세표\n일자 2026년 12월 05일\n합계 71,100';
 assert.equal(parseReceipt(main+'\n예금주: (주)가상유통').supplierName,'');
 const p=parseReceipt(main+'\n예금주: (주)가상유통\n예금주: (주)가상유통');
 assert.equal(p.supplierName,'(주)가상유통');assert.match(p.warnings.join(' '),/예금주/);
});

const gridText='거래명세표\n상 호 가상FRC 상호 할라정육식당\n거래일자-NO-일일순번 2026-12-26 - 0006 - 16\n순번 품 목 명 규 격 BOX EA 총수량 단가 금액 세액 비고\n1 겨자분(오뚜기) 300g*1 2 2 3,300 6,600\n2 3k큐원황설탕 3kg*8 1 1 6,000 6,000\n3 3k큐원백설탕 3kg*8 1 1 5,000 5,000\n4 옛날물엿-오뚜기 2.45k 1 1 7,200 7,200\n5\n30 [ 합 계 ] 4 건 5 5 24,800\n전 미 수 73,500 금 일 입 금\n금 일 합 계 24,800 총 미 수\n총 합 계 98,300 인 수 자';
test('BOX, EA and total quantity columns reconcile the current purchase excluding carried balance',()=>{
 const p=parseReceipt(gridText,[{id:'vendor',name:'가상(FRC)'}]);
 assert.equal(p.type,'statement');assert.equal(p.date,'2026-12-26');assert.equal(p.supplierId,'vendor');assert.equal(p.total,24800);
 assert.deepEqual(p.rows.map(r=>[r.name,r.group,r.quantity,r.unitPrice,r.amount]),[
 ['겨자분(오뚜기) (300g*1)','식자재',2,3300,6600],['3k큐원황설탕 (3kg*8)','식자재',1,6000,6000],['3k큐원백설탕 (3kg*8)','식자재',1,5000,5000],['옛날물엿-오뚜기 (2.45k)','식자재',1,7200,7200]]);
 const records=buildPurchaseDocument({...p,confirmed:true},{suppliers:[{id:'vendor',name:'가상(FRC)'}],records:[],today:'2026-12-26'});
 assert.equal(records.reduce((a,r)=>a+r.amount,0),24800);assert.ok(records.every(r=>r.payment===0));
});
test('unreadable daily subtotal never defaults to cumulative balance; item count fallback requires reconciliation',()=>{
 assert.equal(parseReceipt(gridText.replace('금 일 합 계 24,800','금 일 합 계')).total,null);
 assert.equal(parseReceipt(gridText.replace('금 일 합 계 24,800 총 미 수\n','')).total,24800);
 assert.equal(parseReceipt(gridText.replace('금 일 합 계 24,800 총 미 수\n','').replace('4 건 5 5 24,800','5 건 5 5 24,800')).total,null);
 assert.equal(parseReceipt(gridText.replace('금 일 합 계 24,800 총 미 수','금 일 합 계 24,800 총 미 수\n당일합계 20,000')).total,null);
 const p=parseReceipt(gridText.replace('상 호 가상FRC 상호 할라정육식당','가상FRC\n상호 할라정육식당'),[{id:'vendor',name:'가상(FRC)'}]);
 assert.equal(p.supplierId,'vendor');assert.equal(p.supplierSource,'supplier-cell');
});

test('folded table: complementary physical-cell OCR recovers the registered supplier and all four reconciled items',()=>{
 const {combineStatementReads}=require('../js/restaurant-purchase-recognition.js');
 const parties=[{id:'vendor',name:'가상(FRC)'}],base='거래명세표\n거래일자 2026-12-26\n전 미 수 73,500\n금 일 합 계 24,800\n총 합 계 98,300';
 // The page OCR missed the row header and all items; the cell read only has the visible fields.
 const cells='상 호 가상FRC 상 호 할라정육식당\n1 겨자분(오뚜기) 300g*1 2 2 3,300 6,600\n2 3k큐원황설탕 3kg*8 1 1 6,000 6,000\n3 3k큐원백설탕 3kg*8 1 1 5,000 5,000\n4 옛날물엿-오뚜기 2.45k 1 1 7,200 7,200';
 const p=parseReceipt(combineStatementReads(base,cells,parties),parties);
 assert.equal(p.supplierId,'vendor');assert.equal(p.total,24800);assert.equal(p.rows.length,4);assert.deepEqual(p.rows.map(r=>r.amount),[6600,6000,5000,7200]);assert.ok(p.rows.every(r=>r.group==='식자재'));
 const missing=cells.replace('2 2 3,300 6,600','2 2 6,600').replace('1 1 6,000 6,000','1 1 6,000');
 const recovered=parseReceipt(combineStatementReads(base,missing,parties),parties);
 assert.equal(recovered.rows.length,4);assert.equal(recovered.rows[0].unitPrice,3300);assert.ok(recovered.warnings.some(w=>w.includes('금액 ÷ 수량')));
 const invalid=parseReceipt(combineStatementReads(base,cells.replace('7,200 7,200','7,400 7,400'),parties),parties);
 assert.equal(invalid.rows.length,0);assert.equal(invalid.total,24800);
 assert.equal(combineStatementReads(base,cells+'\n거래일자 2026-12-25',parties),base);
});
test('table geometry follows repeated horizontal ruling lines without inventing cells on blank photos',()=>{
 const {detectStatementRulings,statementRowBands,statementBandCells}=require('../js/restaurant-statement-grid.js');
 const w=384,h=520,data=new Uint8ClampedArray(w*h*4).fill(255);
 assert.equal(detectStatementRulings({width:w,height:h,data}),null);
 // Piecewise fold: identical incremental shifts across neighboring rows.
 for(let i=0;i<18;i++)for(let x=20;x<365;x++){const y=Math.round(80+i*18+Math.max(0,180-x)*.08);for(let d=0;d<2;d++){const k=((y+d)*w+x)*4;data[k]=data[k+1]=data[k+2]=25;}}
 const geo=detectStatementRulings({width:w,height:h,data});assert.ok(geo);assert.ok(geo.segments[0].rulings.length>=10);assert.ok(geo.segments[0].offsets[0]>geo.segments[0].offsets.at(-1));
 const bands=statementRowBands({width:w,height:h,data},geo);assert.ok(bands.length>=14);
 const bw=250,bh=30,band=new Uint8ClampedArray(bw*bh*4).fill(255);
 for(const [a,b] of [[10,25],[80,115],[185,225]])for(let x=a;x<b;x++)for(let y=8;y<24;y++){let k=(y*bw+x)*4;band[k]=band[k+1]=band[k+2]=20;}
 assert.equal(statementBandCells({width:bw,height:bh,data:band}).length,3);
});

test('cropped statement without printed total keeps exact supplementary rows but never invents a total',()=>{
 const {combineStatementReads,preferReceiptRead,receiptReadComplete}=require('../js/restaurant-purchase-recognition.js');
 const parties=[{id:'vendor',name:'가상(FRC)'}];
 const cropped='거래명세표\n상호 가상FRC\n거래일자 2026-12-26\n품명 수량 단가 금액\n300g*1 2 2 3300 6600';
 const cells='1 겨자분 300g*1 2 2 3300 6600\n2 황설탕 3kg*8 1 1 6000 6000\n3 백설탕 3kg*8 1 1 5000 5000\n4 옛날물엿 2.45k 1 1 7200 7200';
 const partial=parseReceipt(cropped,parties);assert.equal(partial.total,null);assert.equal(partial.rows[0].name,'');assert.equal(partial.rows[0].amount,6600);assert.ok(partial.rows[0].missingItemName);
 const merged=combineStatementReads(cropped,cells,parties),p=parseReceipt(merged,parties);
 assert.equal(p.supplierId,'vendor');assert.equal(p.date,'2026-12-26');assert.equal(p.total,null);
 assert.deepEqual(p.rows.map(r=>r.amount),[6600,6000,5000,7200]);
 assert.equal(p.rows.length,4);assert.ok(p.rows.every(r=>r.group==='식자재'));
 assert.equal(receiptReadComplete(merged,parties),false);
 assert.ok(p.warnings.some(w=>w.includes('전체 합계를 확정하지 마세요')));
 assert.equal(preferReceiptRead(cropped,cells,parties),merged);
 assert.equal(combineStatementReads(cropped,cells.replace('3300 6600','6600'),parties),cropped);
 assert.equal(combineStatementReads(cropped,cells+'\n거래일자 2026-12-25',parties),cropped);
 const known=cropped+'\n금일합계 24800';
 const bad='거래명세표\n'+cells.replace('7200 7200','7400 7400');
 assert.equal(preferReceiptRead(known,bad,parties),known);
 assert.equal(receiptReadComplete(cropped+'\n금일합계 6600',parties),false);
});

// Reproduces the interleaved OCR column layout, with fictional supplier/contact details.
const fragmentedStatementText=`CERTIFIE
ALLTA
0
dts
거래명세표
사업자번호
123-45-67890  1층  주  소
사업자번호  서울특별시 가상구 가상대로1길 10.  호  할라정육식당
주  소  상
상  가상FRC  성  명
010-0000-0000  담  당  자
자  성  명  가상대표  세  액  비  고
2026-12-26 - 0006 - 16  단  가  액
거래일자-NO-일일순번  BoX  EA총수량  6,600
목  명  규격  2  3,300  8
순번  품  2  6,000
300g*1  1  6,000
1  겨자분(오뚜기)  1  5,000
3k큐원황설탕  3kg*8  1  5,000
2  1  7,200
세  33k큐원백설탕  3kg*8  7,200
1
1
동  4옛날물엿-오뚜기  2.45k
상  5
주  6
7
전로  8
수  9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29  24,800
5  5
30[합계]  4건
73,500  금  일 입  금
전  미1  수  총  미  수
금일합계  24,800
인  수  자  (인)
계  98,300`;
test('interleaved statement columns recover the four products only with printed count, quantity and current total',()=>{
 const {receiptReadComplete,combineStatementReads}=require('../js/restaurant-purchase-recognition.js');
 const parties=[{id:'vendor',name:'가상(FRC)'}];
 const p=parseReceipt(fragmentedStatementText,parties);
 assert.equal(p.supplierId,'vendor');assert.equal(p.date,'2026-12-26');assert.equal(p.total,24800);
 assert.deepEqual(p.rows.map(r=>[r.name,r.quantity,r.unitPrice,r.amount,r.group]),[
 ['겨자분(오뚜기) (300g*1)',2,3300,6600,'식자재'],
 ['3k큐원황설탕 (3kg*8)',1,6000,6000,'식자재'],
 ['3k큐원백설탕 (3kg*8)',1,5000,5000,'식자재'],
 ['옛날물엿-오뚜기 (2.45k)',1,7200,7200,'식자재']
 ]);
 assert.ok(p.rows.every(r=>r.fragmentedRecovery));assert.ok(p.warnings.some(w=>w.includes('줄 순서가 섞여')));
 assert.equal(receiptReadComplete(fragmentedStatementText,parties),true);
 for(const damaged of [
  fragmentedStatementText.replace('금일합계  24,800','금일합계'),
  fragmentedStatementText.replace('금일합계  24,800','금일합계  98,300'),
  fragmentedStatementText.replace('30[합계]  4건','30[합계]  5건'),
  fragmentedStatementText.replace('5  5\n30[합계]','6  5\n30[합계]'),
  fragmentedStatementText.replace('3,300  8','3,100  8'),
  fragmentedStatementText.replace('3k큐원황설탕  3kg*8','3kg*8'),
  fragmentedStatementText.replace('BoX  EA총수량','BoX  EA'),
 ]){assert.ok(!parseReceipt(damaged,parties).rows.some(r=>r.fragmentedRecovery));}
 const base='거래명세표\n상호 가상FRC\n거래일자 2026-12-26\n금일합계 24800';
 const merged=parseReceipt(combineStatementReads(base,fragmentedStatementText,parties),parties);
 assert.deepEqual(merged.rows.map(r=>r.amount),[6600,6000,5000,7200]);
 assert.ok(merged.warnings.some(w=>w.includes('줄 순서가 섞여')));
});

// OCR text layout reproduced using fictional supplier/account/contact details.
const compactTableText=`담당자: SAMPLE 은행 000-000000-00000(주)가상유통,은행 000-000000-00-000 주(가상유동)  (1/1)
부가세 포함  (공급받는자보관용)
TEL: 000-000-0000 FAX: 000-000-0000
거래명 세표  인수자
일자  2026년 12월 26일 토 0155-03
000-00-00000
흙  000-00-0000
기
공  가상대표
상호  (주)가상유통  SAMPLE NAME  TEST  상호  할라 정육식당
서울 가상구 가상로 000,2층00호
경기도 가상시 가상로000,1층(가상  U  주소
주소  p00-0000-0000
자  업태숙박 및음식점업  한식 일반 음식점업
업태  도·소매  식자재·식육판매
단위  수  량  단 가  금  액  세  액
품 목 (규격)
25,000  25,000
1
01  (혜혜)냉면육수*310m|*30봉  44,000  44,000
02  연길냉면*메밀(10인분)*2K*10봉  12,000
1  12,000
03  음료*빙홍차(와하하)*490m|*15  13,000
1  13,000
04 즈란()*1K*10(신농부)-C①  60,000
50  1,200
05진뤄왕*소시지*95g*50  14,000  14,000
06촬료*차이나푸드*매운맛*900g*4봉-B⑥
====이하여백
***단가 고지없이 변동 될수 있습니다.***
W168,000  전미수  W0  미수금  W168,000
은행 000-000000-00000 예금주:(주)가상유통
은행 000-000000-00-000 예금주:(추)가상유통`;
test('compact statement with shifted numeric cells and a missing total label reconstructs all six rows',()=>{
 const {receiptReadComplete}=require('../js/restaurant-purchase-recognition.js');const parties=[{id:'vendor',name:'(주)가상유통'}];
 const r=parseReceipt(compactTableText,parties);
 assert.equal(r.supplierId,'vendor');assert.equal(r.date,'2026-12-26');assert.equal(r.total,168000);
 assert.deepEqual(r.rows.map(x=>[x.quantity,x.unitPrice,x.amount,x.group]),[[1,25000,25000,'식자재'],[1,44000,44000,'식자재'],[1,12000,12000,'음료'],[1,13000,13000,'식자재'],[50,1200,60000,'식자재'],[1,14000,14000,'식자재']]);
 assert.ok(r.rows.every(x=>x.fragmentedRecovery&&x.unitUnrecognized));assert.ok(r.warnings.some(w=>w.includes('원본 단위')));
 assert.equal(receiptReadComplete(compactTableText,parties),true);
 for(const damaged of [
  compactTableText.replace('W168,000  전미수  W0  미수금  W168,000','전미수  W0  미수금  W168,000'),
  compactTableText.replace('W168,000  전미수  W0  미수금  W168,000','W168,000  전미수  W30,000  미수금  W168,000'),
  compactTableText.replace('W168,000  전미수  W0  미수금  W168,000','W167,000  전미수  W0  미수금  W167,000'),
  compactTableText.replace('50  1,200','5  1,200'),
  compactTableText.replace('05진뤄왕','07진뤄왕'),
  compactTableText.replace('====이하여백',''),
 ])assert.ok(!parseReceipt(damaged,parties).rows.some(x=>x.fragmentedRecovery));
 const withPrior=compactTableText.replace('W168,000  전미수  W0  미수금  W168,000','W168,000  전미수  W20,000  미수금  W188,000');
 assert.equal(parseReceipt(withPrior,parties).total,168000);
});
test('quick recognition stops after complete results, incomplete statements retry, precise retry preserves text',async()=>{
 const {runReceiptOCRPasses}=require('../js/restaurant-purchase-ocr.js');
 const parties=[{id:'vendor',name:'(주)가상유통'}];let calls=[],clock=0;
 const primary=async ms=>{calls.push(['primary',ms]);return compactTableText};
 const alternate=async ms=>{calls.push(['alternate',ms]);return ''};
 const extra=async ms=>{calls.push(['extra',ms]);return ''};
 assert.equal(await runReceiptOCRPasses({suppliers:parties,primary,alternate,extra,now:()=>clock}),compactTableText);
 assert.deepEqual(calls,[['primary',38000]]);
 calls=[];const partial='거래명세표\n상호 (주)가상유통\n거래일자 2026-12-26\n금일합계 168000';
 assert.equal(await runReceiptOCRPasses({suppliers:parties,primary:async()=>partial,alternate,extra,now:()=>clock}),partial);assert.deepEqual(calls,[['alternate',60000]]);
 calls=[];const failed=async ms=>{calls.push(['primary',ms]);clock+=ms;throw Error('timeout')};
 const result=await runReceiptOCRPasses({suppliers:parties,primary:failed,alternate:async ms=>{calls.push(['alternate',ms]);return compactTableText},extra,now:()=>clock});
 assert.equal(result,compactTableText);assert.deepEqual(calls,[['primary',38000],['alternate',22000]]);
 calls=[];clock=0;
 assert.equal(await runReceiptOCRPasses({suppliers:parties,precise:true,initialText:partial,primary,alternate,extra,now:()=>clock}),partial);
 assert.deepEqual(calls,[['alternate',40000],['extra',90000]]);
});

// POS layout with fictional merchant/contact/loyalty/card identifiers.
const headerlessPosText=`2
3
3-0417
가
24
27
"국민가게,가상생활"
(주)가상생활_가상역점  매장:서울특별시 가상구 가상대로 280(가상동)
대:가상대표000-00-00000
본사:서울가상구가상로000
소비자중심경영(CCM) _인증기업
IS0 9001품질경영시스템인증기업
교환/환불 14일(01월09일)이내,
HIY  (전자)영수층,  결제카드지참후구입매장에서 가능
포장/가격택 훼손시 교환/환불불가
체크카드취소시 최대7일소요
[POS 0000000]  2026.12.26 10:38:15
--
쓴부탄가스 4개입  5,000  3  15,000
[1000001]
폭발방지부탄가스 4개입  5,000  1  5,000
[1000002]
관세합계  18, 180
부"가세  1,820
2922  판매 '합계  20,000  -8698
Y  카드/간편결제  20,000  H0
KB국민카드(신용카드)  000000*******  n)
승인번호 00000001(0)  승인금액20,000  8
가상생활멤버십  0000000000
적  립  대상결제금액:20,000
적립포인트:20  가용포인트:341  9980
2026.12.26 10:39:00오*경
0  상품 및 기타 문의: 0000-0000
멤버십 및가상생활관련 문의 :0000-0000
0000000000000000`;
test('headerless POS receipt reads price-first SKU rows and reconciles sale, card approval and VAT',()=>{
 const {receiptReadComplete}=require('../js/restaurant-purchase-recognition.js');
 const parties=[{id:'store',name:'(주)가상생활 가상역점'}],r=parseReceipt(headerlessPosText,parties);
 assert.equal(r.supplierId,'store');assert.equal(r.supplierName,'(주)가상생활 가상역점');assert.equal(r.type,'card');assert.equal(r.date,'2026-12-26');
 assert.equal(r.total,20000);assert.equal(r.supply,18180);assert.equal(r.vat,1820);assert.equal(r.approval,'00000001');
 assert.deepEqual(r.rows.map(x=>[x.unit,x.quantity,x.unitPrice,x.amount,x.group]),[['팩',3,5000,15000,'소모품'],['팩',1,5000,5000,'소모품']]);
 assert.equal(receiptReadComplete(headerlessPosText,parties),true);
 assert.equal(parseReceipt(headerlessPosText.replace("승인금액20,000  8","승인금액19,000  8"),parties).total,null);
 assert.equal(parseReceipt(headerlessPosText.replace("15,000\n[1000001]","14,000\n[1000001]"),parties).rows.length,0);
 assert.equal(parseReceipt(headerlessPosText.replace("[1000002]",""),parties).rows.length,0);
 assert.equal(parseReceipt(headerlessPosText.replace("2922  판매 '합계  20,000  -8698","").replace("Y  카드/간편결제  20,000  H0",""),parties).total,20000);
});

const separatedFooterTable=`거래명세표 부가세 포함
일자 2026년 12월 05일 토 0304-02
상호 (주)가상유통 SAMPLE 상호 성
급 할라 정육식당 가상대표
품 목 (규격) 단위 수 량 단 가 금 액
세 액
01다데기*고향*냉면비빙장*2K*6통 통
02 (혜혜)냉면육수*310m|*30봉 14,000 14,000 L
BOX 25,000 25,000
03 냉면육수*오장동*330m|*30봉
04 연길냉면*메밀(10인분)*2K*10봉 ] 14,500 14,500
05 연길냉면*옥국시(10인분)*2K*10봉 4,400 8,800
이하여백 4,400 8,800
**단가 고지없이 변동 될수 있습니다.***
가
W 71,100 전미수 미수금
은행 000-000000-00000 예금주:(주)가상유통 W0 W 71,100
은행 000-000000-00-000 예금주:(주)가상유통`;
test('split footer, missing quantity column and final amount on blank-row marker reconcile without vendor rules',()=>{
 const parties=[{id:'vendor',name:'(주)가상유통'}];
 const d=parseReceipt(separatedFooterTable,parties);
 assert.equal(d.supplierId,'vendor');assert.equal(d.date,'2026-12-05');assert.equal(d.total,71100);
 assert.deepEqual(d.rows.map(x=>[x.quantity,x.unitPrice,x.amount,x.group]),[[1,14000,14000,'식자재'],[1,25000,25000,'식자재'],[1,14500,14500,'식자재'],[2,4400,8800,'식자재'],[2,4400,8800,'식자재']]);
 assert.deepEqual(d.rows.map(x=>x.name),['다데기*고향*냉면비빙장*2K*6통','(혜혜)냉면육수*310ml*30봉','냉면육수*오장동*330ml*30봉','연길냉면*메밀(10인분)*2K*10봉','연길냉면*옥국시(10인분)*2K*10봉']);
 assert.ok(d.rows.every(x=>x.fragmentedRecovery&&x.inferredQuantity));
 assert.ok(d.rows.slice(1).every(x=>x.unitUnrecognized));
 assert.ok(d.warnings.some(x=>x.includes('수량이 흐릿한')));
 assert.equal(require('../js/restaurant-purchase-recognition.js').receiptReadComplete(separatedFooterTable,parties),true);
 const other=separatedFooterTable.replaceAll('가상유통','새로운식품').replace('W0 W 71,100','W 30,000 W 101,100');
 const o=parseReceipt(other,[]);assert.equal(o.supplierName,'(주)새로운식품');assert.equal(o.total,71100);assert.equal(o.rows.length,5);
});
test('split-footer recovery refuses missing rows, conflicting debt balances, incorrect prices, or contradictory OCR quantities',()=>{
 for(const bad of [
  separatedFooterTable.replace('W0 W 71,100','W 30,000 W 71,100'),
  separatedFooterTable.replace('W 71,100 전미수 미수금','전미수 미수금'),
  separatedFooterTable.replace('이하여백 4,400 8,800','이하여백 4,400 9,000'),
  separatedFooterTable.replace('03 냉면육수*오장동*330m|*30봉\n',''),
  separatedFooterTable.replace('05 연길냉면','07 연길냉면'),
  separatedFooterTable.replace('4,400 8,800\n이하여백','3 4,400 8,800\n이하여백'),
  separatedFooterTable.replace('이하여백','공지사항'),
 ])assert.ok(!parseReceipt(bad,[]).rows.some(r=>r.fragmentedRecovery));
});

test('a separate OCR pass can supply a complete compact table when only the first pass read the total',()=>{
 const {preferReceiptRead,receiptReadComplete}=require('../js/restaurant-purchase-recognition.js');
 const head='거래명세서\n상호 (주)가상유통\n거래일자 2026-12-05\n금일합계 71,100';
 const cropped='품 목'+separatedFooterTable.split('품 목')[1].split('**단가')[0];
 const parties=[{id:'vendor',name:'(주)가상유통'}];
 const t=preferReceiptRead(head,cropped,parties),d=parseReceipt(t,parties);
 assert.equal(d.total,71100);assert.equal(d.rows.length,5);assert.ok(receiptReadComplete(t,parties));
 assert.ok(d.warnings.some(x=>x.includes('수량이 흐릿한')));
 assert.ok(!receiptReadComplete(preferReceiptRead(head.replace('71,100','71,200'),cropped,parties),parties));
});
test('generic retail totals and OCR currency prefixes work without a registered merchant or POS-specific template',()=>{
 const t='상호: 새로운상점\n거래일시 2026-12-05\n품명 수량 단가 금액\n냉면 2 5,000 10,000\n판매 합계 W10,000';
 const d=parseReceipt(t,[]);assert.equal(d.total,10000);assert.equal(d.rows.length,1);assert.equal(d.supplierName,'새로운상점');
 assert.equal(parseReceipt(t.replace('판매 합계 W10,000','실결제금액\n￦10,000')).total,10000);
});

test('incomplete tables automatically try physical-column OCR within the original deadline and retain good results',async()=>{
 const {runReceiptOCRPasses}=require('../js/restaurant-purchase-ocr.js');
 const parties=[{id:'vendor',name:'(주)가상유통'}];
 const partial='거래명세표\n상호 (주)가상유통\n거래일자 2026-12-05\n품목 단위 수량 단가 금액\n금일합계 71100';
 let clock=0,calls=[];
 const primary=async ms=>{clock+=10000;calls.push('primary');return partial};
 const alternate=async ms=>{clock+=20000;calls.push('alternate');return ''};
 const extra=async ms=>{calls.push('extra');assert.ok(ms<=25000);return separatedFooterTable};
 const result=await runReceiptOCRPasses({suppliers:parties,primary,alternate,extra,now:()=>clock});
 assert.equal(parseReceipt(result,parties).rows.length,5);assert.deepEqual(calls,['primary','alternate','extra']);
 clock=0;calls=[];
 const slow=async ms=>{clock+=ms;calls.push('alternate');return ''};
 assert.equal(await runReceiptOCRPasses({suppliers:parties,primary,alternate:slow,extra,now:()=>clock}),partial);
 assert.deepEqual(calls,['primary','alternate']);
});
