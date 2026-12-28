const {test}=require('node:test'),assert=require('node:assert/strict');
const {parseReceipt}=require('../js/restaurant-purchase-recognition.js');
const {parseEvidence,evidenceTotals,planEvidenceSave}=require('../js/restaurant-evidence-recognition.js');
const {defaultExpenseGroups}=require('../js/bank-scan-categories.js');
const context={suppliers:[{id:'supplier',name:'가상(FRC)'}],parties:[{id:'supplier',name:'가상(FRC)'}],records:[],items:[],expenseGroups:defaultExpenseGroups.map(name=>({name,label:name})),today:'2026-12-27'};
const check=(d,merchant,total,type='card')=>{assert.equal(d.merchant,merchant);assert.equal(d.total,total);assert.equal(d.type,type);assert.equal(d.date,'2026-12-12')};
test('numbered FRC statement recognizes registered vendor and current-day total, never previous balance',()=>{
 const t='거래명세표\n상 호 가상FRC 상 호 할라정육식당\n거래일자-NO-일일순번 2026-12-12 - 0004 - 32\n순번 품목명 규격 BOX EA 총수량 단가 금액\n1 까나리액젓 3k*6 1 1 12,000 12,000\n2 국간장 1.8L*8 1 1 8,000 8,000\n30 [합계] 2건 2 2 20,000\n전 미 수 60,000\n금 일 합 계 20,000\n총 합 계 80,000';
 const d=parseEvidence(t,context);check(d,'가상(FRC)',20000,'statement');assert.equal(d.supplierId,'supplier');assert.deepEqual(evidenceTotals(d.rows),{purchase:20000,expense:0,unclassified:0,total:20000});
});
test('fuel card slip using approval No, price X volume, and rounded total',()=>{
 const t='가상Self 주유소\n[등록]2026년 12월 12일 09:27\n국민(신용구매전표)\n승인No : 12345678 승인단가 : 2,000\n승인금액 : 64,000\n상품명(주유기) 단가 수량 금액\n경유(03) 2,000 X 32.000 64,000\n신용카드 64,000\n과세금액 58,182 부가세액 5,818';
 const d=parseEvidence(t,context);check(d,'가상Self 주유소',64000);assert.equal(d.approval,'12345678');assert.equal(d.rows[0].group,'차량유지비');assert.equal(d.rows[0].amount,64000);assert.equal(d.receiptSettlement,'card');
});
test('pharmacy terminal slip uses merchant, spaced approval, dot-separated amounts, and review-only total',()=>{
 const t='팜페이\n가상약국 / 가상대표\n000-00-00000\n[신용구매]\n2026/12/12 11:12:47\n일반의약품 : 9.091원\n부 가 세 : 909원\n합 계 : 10.000원\n승인 번호 : 1234 5678\n전표 번호 : 7777';
 const d=parseEvidence(t,context);check(d,'가상약국',10000);assert.equal(d.approval,'12345678');assert.equal(d.rows[0].name,'일반의약품 (세부 품목 미확인)');assert.equal(d.rows[0].kind,'');assert.throws(()=>planEvidenceSave({...d,confirmed:true},context),/분류/);
});
test('generic named terminal slip reads actual paid total rather than supply value, leaves unknown purpose for review',()=>{
 const t='상호: 가상장비 디앤와이 대표자: 가상대표\nKB국민카드 매출표\n거래일시: 26/12/12 11:26:07\n승인번호: 12345678\n거래금액 100,000원\n부가세 10,000원\n총 합 계 110,000원';
 const d=parseEvidence(t,context);check(d,'가상장비 디앤와이',110000);assert.equal(d.rows[0].amount,110000);assert.equal(d.rows[0].kind,'');assert.equal(d.receiptSettlement,'card');
});
test('unlabelled merchant on IC terminal slip uses immediate header and registration evidence',()=>{
 const t='Smartro\nKB국민카드신용매출전표 (IC 신용)\n가상구이집\n가상대표 000-00-00000\n서울 가상구 1층\n거래일시 26/12/12 14:28:04\n승인번호 12345678\n부가세물품가액 50,000원\n부가가치세 5,000원\n합계금액 55,000원';
 const d=parseEvidence(t,context);check(d,'가상구이집',55000);assert.equal(d.rows[0].kind,'');
 assert.equal(parseReceipt(t.replace('000-00-00000','가맹점번호'),[]).supplierName,'');
});
test('long liquor statement uses current net sales instead of gross including returned bottles or cumulative receivable',()=>{
 const t='주류판매계산서\n공급자: (주)가상주류\n매출 일자: 2026-12-12\n공급받는자 할라정육식당\n용기보증금 11,500원\n공병보증금 14,200원\n매출 총계 : 227,700원\n[입금증]\n전일 채권 : 82,700원\n매출 총계 : 227,700원\n용공회수액 : 9,600원\n판매 합계 : 218,100원\n금일 외상 : 218,100원\n채권 잔액 : 300,800원';
 const d=parseEvidence(t,context);check(d,'(주)가상주류',218100,'statement');assert.equal(d.receiptSettlement,'unpaid');assert.equal(d.rows.length,1);assert.equal(d.rows[0].kind,'purchase');assert.equal(d.rows[0].group,'주류');assert.equal(d.rows[0].amount,218100);assert.ok(d.warnings.some(s=>s.includes('보증금')));
 assert.equal(parseReceipt(t.replace('판매 합계 : 218,100','판매 합계 : 218,200')).total,null);
});
test('convenience-store quantity and amount-only row reconciles count and total; waste bags are supplies',()=>{
 const t='CU 가상점\n사업자등록번호:0000000000\n2026-12-12(토) POS-01\n---\n*종량)일반75L(신) 10 20,000\n---\n총 구 매 액 10 20,000\n면세물품가액 20,000\n결 제 금 액 20,000\n신용카드 20,000\n할부개월 00 승인번호: 12345678\n결제금액: 20,000';
 const d=parseEvidence(t,context);check(d,'CU 가상점',20000);assert.equal(d.approval,'12345678');assert.equal(d.rows[0].quantity,10);assert.equal(d.rows[0].amount,20000);assert.equal(d.rows[0].unitPrice,2000);assert.equal(d.rows[0].group,'소모품');
 assert.equal(parseReceipt(t.replace('총 구 매 액 10','총 구 매 액 11')).rows.length,0);
});
test('retailer SKU rows classify commonplace operating supplies without prior history',()=>{
 const t='(주)가상생활_가상역점\n매장: 가상 주소\n[POS 0000000] 2026.12.12 10:31:12\n딱풀(35g/3개입) 3,000 1 3,000\n[1000001]\n다시백(중-42매) 2,000 2 4,000\n[1000002]\n국물팩(18*28 cm) 1,000 3 3,000\n[1000003]\n실리콘주걱 2,000 4 8,000\n[1000004]\n과세 합계 16,364\n부가세 1,636\n판매 합계 18,000\n카드/간편결제 18,000\n신용카드\n승인번호 12345678(0) 승인금액 18,000';
 const d=parseEvidence(t,context);check(d,'(주)가상생활 가상역점',18000);assert.equal(d.rows.length,4);assert.equal(evidenceTotals(d.rows).expense,18000);
});
test('multiple approval numbers or terminal serial alone cannot be matched as a card approval',()=>{
 const p='상호: 가상업체\n신용매출전표\n거래일시 26/12/12\n총 합계 11000\n전표번호 87654321\n';
 assert.equal(parseReceipt(p).approval,'');
 assert.equal(parseReceipt(p+'승인번호 12345678\n승인번호 23456789').approval,'');
});
test('single parsed row without essential fields triggers a bounded alternate pass; complete terminal slip does not',async()=>{
 const {runReceiptOCRPasses}=require('../js/restaurant-purchase-ocr.js');
 const weak='거래명세서\n상품명 수량 단가 금액\n간장 개 1 12000 12000';
 const good='거래명세서\n상호 가상FRC\n거래일자 2026-12-12\n상품명 단위 수량 단가 금액\n간장 개 1 12000 12000\n금일합계 12000';
 let count=0;
 const result=await runReceiptOCRPasses({suppliers:context.suppliers,primary:async()=>weak,alternate:async()=>{count++;return good},now:()=>0});
 assert.equal(count,1);assert.equal(parseReceipt(result,context.suppliers).total,12000);
 const slip='상호: 가상상점\nKB국민카드 매출표\n거래일시 26/12/12\n승인번호 12345678\n합계금액 12000';
 count=0;assert.equal(await runReceiptOCRPasses({primary:async()=>slip,alternate:async()=>{count++;return ''},now:()=>0}),slip);assert.equal(count,0);
});

test('liquor slip with split values and returned-container footer can register one payable without duplicate cost',()=>{
 const suppliers=[{id:'drinks',name:'가상주류',type:'매입처'}],ctx={...context,suppliers,parties:suppliers};
 const t='주류판매계산서\n공 급 자 : (주)가상주류\n매출 일자 : 2026-12-12\n공급받는자 할라정육식당\n매출 소계 : 100,000원\n용기보증금 5,000원\n공병보증금 7,000원\n보증금소계 12,000원\n매출 총계 :\n112,000원\n회수합계 5 0 0\n12,000 8,000 20,000\n전일 채권 : 40,000원\n매출 총계 : 112,000원\n용공회수액 : 20,000원\n판매 합계 : 92,000원\n금일 외상 : 92,000원\n채권 잔액 : 132,000원';
 const d=parseEvidence(t,ctx);assert.equal(d.supplierId,'drinks');assert.equal(d.type,'statement');assert.equal(d.total,92000);assert.equal(d.receiptSettlement,'unpaid');assert.deepEqual(evidenceTotals(d.rows),{total:92000,purchase:92000,expense:0,unclassified:0});
 const additions=planEvidenceSave({...d,confirmed:true},ctx).additions;assert.equal(additions.length,1);assert.equal(additions[0].payment,0);assert.equal(additions[0].amount,92000);assert.equal(additions[0].itemGroup,'주류');assert.match(additions[0].memo,/매출총계 112,000원.*회수액 20,000원/);
 assert.throws(()=>planEvidenceSave({...d,confirmed:true},{...ctx,records:additions}),/이미 등록|같은 업체/);
 // A missing net label can only be calculated when the separately printed
 // current credit agrees; a missing return is safe if printed net/credit match.
 assert.equal(parseReceipt(t.replace('판매 합계 : 92,000원\n','')).total,92000);
 assert.equal(parseReceipt(t.replace('용공회수액 : 20,000원\n','')).total,92000);
 assert.equal(parseReceipt(t.replace('매출 총계 : 112,000원','매출 총계 : 122,000원')).total,null);
 assert.equal(parseReceipt(t.replace('용공회수액 : 20,000원','용공회수액 : 25,000원')).total,null);
 assert.equal(parseReceipt(t.replace('판매 합계 : 92,000원','판매 합계 : 91,000원')).total,null);
 const missing=t.replace('판매 합계 : 92,000원\n','').replace('금일 외상 : 92,000원\n','');
 assert.equal(parseReceipt(missing).total,null);
 assert.equal(parseEvidence(missing,ctx).rows.length,0);
 const alt=t.replace('주류판매계산서','수류판매계산서').replace('공 급 자 : (주)가상주류','공 급 자 : (주)오인주류')+'\n[주)가상주류\ntel: 02-000-0000';
 const footer=parseEvidence(alt,ctx);assert.equal(footer.supplierId,'drinks');assert.equal(footer.total,92000);
 assert.ok(footer.warnings.some(w=>w.includes('하단')));
});
test('long slips preserve all scan regions without splitting ink-heavy rows; standard receipts remain one image',()=>{
 const {receiptTileBounds}=require('../js/restaurant-purchase-ocr.js');
 const w=400,h=2400,data=new Uint8ClampedArray(w*h*4).fill(255);
 for(let y=780;y<815;y++)for(let x=0;x<w;x++)data[(y*w+x)*4]=0;
 const bounds=receiptTileBounds({width:w,height:h,data});
 assert.equal(bounds.length,3);assert.equal(bounds[0][0],0);assert.equal(bounds.at(-1)[1],h);
 assert.ok(bounds[0][1]<780||bounds[0][1]>814);
 for(let i=1;i<bounds.length;i++)assert.equal(bounds[i][0],bounds[i-1][1]);
 assert.deepEqual(receiptTileBounds({width:800,height:1300,data:null}),[[0,1300]]);
});
test('complete liquor net amount prevents a slow unnecessary OCR fallback',async()=>{
 const {runReceiptOCRPasses}=require('../js/restaurant-purchase-ocr.js');
 const t='주류판매계산서\n공급자 (주)가상주류\n매출일자 2026-12-12\n매출총계 112,000\n용공회수액 20,000\n판매합계 92,000\n금일외상 92,000';
 let fallback=0;const result=await runReceiptOCRPasses({primary:async()=>t,alternate:async()=>{fallback++;return ''},now:()=>0});
 assert.equal(result,t);assert.equal(fallback,0);
});

test('mobile recognition uses same parser, allows slower primary to finish, and avoids unnecessary fallback',async()=>{
 const {isMobileReceiptDevice,runReceiptOCRPasses}=require('../js/restaurant-purchase-ocr.js');
 assert.equal(isMobileReceiptDevice({userAgent:'iPhone'}),true);
 assert.equal(isMobileReceiptDevice({userAgent:'Android'}),true);
 assert.equal(isMobileReceiptDevice({platform:'MacIntel',maxTouchPoints:5}),true);
 assert.equal(isMobileReceiptDevice({userAgent:'Windows',maxTouchPoints:0}),false);
 const good='주류판매계산서\n공급자 (주)가상주류\n매출일자 2026-12-12\n매출총계 112,000\n용공회수액 20,000\n판매합계 92,000\n금일외상 92,000';
 let clock=0,called=0;
 const primary=async ms=>{assert.ok(ms>=65000);clock+=65000;return good;};
 const alternate=async()=>{called++;return '';};
 assert.equal(await runReceiptOCRPasses({mobile:true,primary,alternate,now:()=>clock}),good);
 assert.equal(called,0);
 clock=0;
 assert.equal(await runReceiptOCRPasses({mobile:true,precise:true,initialText:'주류판매계산서\n공급자 (주)가상주류',primary,alternate,now:()=>clock}),good);
 assert.equal(called,0);
});
test('mobile scan caps pixel budget, divides long slips into smaller consecutive tiles',()=>{
 const {receiptImageSize,receiptTileBounds}=require('../js/restaurant-purchase-ocr.js');
 const [w,h]=receiptImageSize(6000,8000,true);
 assert.ok(w*h<=4810000);assert.ok(Math.abs(w/h-.75)<.001);
 assert.deepEqual(receiptImageSize(583,2048,false),[1139,4000]);
 const width=1100,height=3800,data=new Uint8ClampedArray(width*height*4).fill(255);
 const mobile=receiptTileBounds({width,height,data},true),pc=receiptTileBounds({width,height,data});
 assert.equal(pc.length,2);assert.equal(mobile.length,3);
 assert.equal(mobile[0][0],0);assert.equal(mobile.at(-1)[1],height);
 for(let i=1;i<mobile.length;i++)assert.equal(mobile[i][0],mobile[i-1][1]);
 assert.ok(mobile.every(([a,b])=>b-a<=1450));
});
test('mobile image decoding falls back to normal image element when bitmap API rejects',async()=>{
 const {decodeReceiptImage}=require('../js/restaurant-purchase-ocr.js');
 const before={bitmap:globalThis.createImageBitmap,image:globalThis.Image};
 const originalRevoke=URL.revokeObjectURL;let revoked=0;
 try{
  globalThis.createImageBitmap=async()=>{throw Error('not supported')};
  globalThis.Image=class {
   naturalWidth=583;naturalHeight=2048;
   set src(value){queueMicrotask(()=>this.onload?.());}
   removeAttribute(){this.removed=true;}
  };
  URL.revokeObjectURL=(url)=>{revoked++;originalRevoke(url);};
  const decoded=await decodeReceiptImage(new Blob(['test'],{type:'image/jpeg'}));
  assert.equal(decoded.width,583);assert.equal(decoded.height,2048);decoded.close();
  assert.equal(revoked,1);assert.equal(decoded.source.removed,true);
 }finally{
  if(before.bitmap===undefined)delete globalThis.createImageBitmap;else globalThis.createImageBitmap=before.bitmap;
  if(before.image===undefined)delete globalThis.Image;else globalThis.Image=before.image;
  URL.revokeObjectURL=originalRevoke;
 }
});
