const {test}=require('node:test'),assert=require('node:assert/strict');
const {parseEvidence,classifyEvidenceItem,buildEvidenceDocument,evidenceTotals,purchaseSuppliers}=require('../js/restaurant-evidence-recognition.js');
const {defaultExpenseGroups}=require('../js/bank-scan-categories.js');
const suppliers=[{id:'mart',name:'수협바다마트 강서점',type:'매입처'}];
const context=(records=[])=>({suppliers,parties:suppliers,records,items:[],expenseGroups:defaultExpenseGroups.map(name=>({name,label:name})),today:'2026-12-25'});
const receipt='거래명세서\n공급자: 수협바다마트 강서점\n거래일자 2026-12-23\n품명 수량 단위 단가 금액\n콜라 2 박스 30,000 60,000\n세제 2 통 5,000 10,000\n합계금액 70,000\n문서번호: A123456';
const draft=(c=context())=>({...parseEvidence(receipt,c),confirmed:true,memo:''});
test('mixed receipt automatically routes inventory and operating expense, same key and conserved total',()=>{
 const d=draft();assert.equal(d.supplierId,'mart');assert.deepEqual(evidenceTotals(d.rows),{purchase:60000,expense:10000,unclassified:0,total:70000});
 const r=buildEvidenceDocument(d,context());assert.equal(r.length,2);assert.equal(r[0].category,'purchase');assert.equal(r[0].payment,0);assert.equal(r[0].itemGroup,'음료');assert.equal(r[1].category,'expense');assert.equal(r[1].expenseGroup,'소모품');assert.equal(r[1].paymentMethod,'미결제');assert.deepEqual(r[1].expensePayments,[]);assert.equal(r[0].receiptDocumentKey,r[1].receiptDocumentKey);assert.deepEqual(r.map(v=>v.receiptLine),[1,2]);
});
test('same receipt rejected before saving and previous purchase-only record also blocked',()=>{
 const d=draft(),r=buildEvidenceDocument(d,context());assert.throws(()=>buildEvidenceDocument(d,context(r)),/이미 등록/);assert.throws(()=>buildEvidenceDocument(d,context([r[0]])),/이미 등록/);
});
test('unrecognized item requires selection and a matched supplier for purchase',()=>{
 const d=draft();d.rows[0].kind='';assert.throws(()=>buildEvidenceDocument(d,context()),/분류/);
 d.rows[0].kind='purchase';d.supplierId='';assert.throws(()=>buildEvidenceDocument(d,context()),/매입처/);
});
test('manual expense-only merchant needs no registered purchase supplier',()=>{
 const d={...draft(),supplierId:'',merchant:'신규 세탁업체',total:10000,rows:[{name:'청소용품',kind:'expense',group:'소모품',unit:'건',quantity:1,unitPrice:10000,amount:10000}]};
 const r=buildEvidenceDocument(d,context());assert.equal(r[0].supplierName,'신규 세탁업체');assert.equal(r[0].category,'expense');
});
test('saved history uses exact merchant and item group; conflicting histories require review',()=>{
 const r={category:'expense',supplierName:'우리마트',itemName:'콜라',expenseGroup:'음료비'};
 assert.equal(classifyEvidenceItem('콜라','우리마트',[r]).kind,'expense');
 assert.equal(classifyEvidenceItem('콜라','다른마트',[r]).kind,'purchase');
 assert.equal(classifyEvidenceItem('콜라','우리마트',[r,{...r,category:'purchase',itemGroup:'음료'}]).kind,'');
});
test('unreconciled tax or incorrect amount not saved; invalid date not saved',()=>{
 const d=draft();d.total+=1000;assert.throws(()=>buildEvidenceDocument(d,context()),/일치/);d.total-=1000;d.date='2026-02-30';assert.throws(()=>buildEvidenceDocument(d,context()),/거래일/);
});
test('reserved internal supplier is excluded; operating expense classifications are active',()=>{
 assert.deepEqual(purchaseSuppliers([...suppliers,{id:'halla-butcher',name:'할라축산',type:'매입처'}]),suppliers);
 assert.equal(classifyEvidenceItem('전기요금','한국전력').group,'공과금');
 assert.equal(classifyEvidenceItem('세제','마트').kind,'expense');
});

test('fuel card slip recognizes an unlabelled station, short transaction date, total and fuel without a line total',()=>{
 const d={...parseEvidence('신용매출전표 (IC 신용)\n가상석유(주)직영한빛주유소   김대표\n거래 일시 : 26/12/21 07:48:13\n부가세물품가액: 45,455원\n부 가 가 치 세: 4,545원\n합 계 금 액:\n50,000원\n04 초저유황경유 25.0L 2,000원',context()),confirmed:true,memo:''};
 assert.equal(d.type,'card');assert.equal(d.merchant,'가상석유(주)직영한빛주유소');assert.equal(d.date,'2026-12-21');assert.equal(d.total,50000);assert.equal(d.supply,45455);assert.equal(d.vat,4545);
 assert.equal(d.rows.length,1);assert.equal(d.rows[0].kind,'expense');assert.equal(d.rows[0].group,'차량유지비');assert.equal(d.rows[0].quantity,25);assert.equal(d.rows[0].unitPrice,2000);
 const [r]=buildEvidenceDocument(d,context());assert.equal(r.amount,50000);assert.equal(r.category,'expense');assert.match(r.memo,/25L/);assert.equal(r.paymentMethod,'카드');assert.equal(r.priorPaid,50000);
});
test('rounded fuel volume uses the actual receipt total once without inventing VAT or a quantity',()=>{
 const d={...parseEvidence('신용매출전표\n한빛주유소\n거래일시 26/12/21\n합계금액: 50,000원\n01 경유 27.37L 1,827원',context()),confirmed:true,memo:''};
 assert.equal(d.rows[0].unit,'건');assert.equal(d.rows[0].amount,50000);assert.equal(d.rows[0].quantity,1);
 assert.match(buildEvidenceDocument(d,context())[0].memo,/27.37L/);
});
test('station slip with fuel name but unreadable quantity can be reviewed as an aggregate; no assumption from station alone',()=>{
 const prefix='신용매출전표\n한빛주유소\n거래일시 26/12/21\n합계금액 50,000원\n';
 const p=parseEvidence(prefix+'04 경유',context());assert.equal(p.rows[0].kind,'expense');assert.match(p.rows[0].fuelDetail,/미확인/);
 assert.equal(parseEvidence(prefix,context()).rows.length,0);
 assert.equal(parseEvidence(prefix+'04 경유 3L 1,000원',context()).rows.length,0);
});
test('fuel classification does not replace existing mixed item amounts or infer expenses from station alone',()=>{
 const p=parseEvidence('신용매출전표\n한빛주유소\n거래일시 26/12/21\n품명 수량 단위 단가 금액\n콜라 2 병 1000 2000\n합계금액 2000\n04 경유 3L 1,000원',context());
 assert.equal(p.rows.length,1);assert.equal(p.rows[0].kind,'purchase');assert.equal(p.rows[0].amount,2000);
});
test('illumination flattening brightens shadows while keeping dark characters distinct',()=>{
 const {flattenReceiptLighting}=require('../js/restaurant-purchase-ocr.js'),width=96,height=64,data=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4,base=x<48?145:222,v=(y>=28&&y<=32)?base-90:base;data[i]=data[i+1]=data[i+2]=v;data[i+3]=255}
 flattenReceiptLighting({width,height,data});assert.ok(data[(10*width+12)*4]>240);assert.ok(data[(30*width+12)*4]<120);assert.ok(data[(10*width+80)*4]>240);assert.ok(data[(30*width+80)*4]<120);
});
test('paid card receipt clears merchant payable and does not create a fund payment until linked',()=>{
 const d={...parseEvidence('신용매출전표\n한빛주유소\n거래일시 26/12/21\n카드종류 KB국민체크/IC신용승인\n합계금액 50,000원\n04 경유 25 L 2,000원',context()),confirmed:true};
 const [r]=buildEvidenceDocument(d,context());
 assert.equal(r.category,'expense');assert.equal(r.amount,50000);assert.equal(r.priorPaid,50000);assert.equal(r.paymentMethod,'카드');assert.equal(r.receiptCardKind,'debit');assert.deepEqual(r.expensePayments,[]);
 const {linkPaidReceipt,receiptLinkable}=require('../js/restaurant-receipt-payment.js');
 assert.equal(receiptLinkable(r,50000,'2026-12-21','bank'),true);assert.equal(receiptLinkable(r,50000,'2026-12-22','bank'),false);
 const linked=linkPaidReceipt(r,{id:'a',amount:50000,date:'2026-12-21',kind:'bank',account:'bank-id'});
 assert.equal(linked.priorPaid,0);assert.equal(linked.expensePayments[0].receiptLink,true);assert.equal(linked.priorPaid+linked.expensePayments[0].amount,linked.amount);assert.equal(linked.paymentMethod,'카드');
 assert.throws(()=>linkPaidReceipt(linked,{id:'b',amount:50000,date:'2026-12-21',kind:'bank'}),/확인/);
});
test('credit card cannot be matched to a later bank bill as a direct expense, and unconfirmed receipts remain unpaid',()=>{
 const {receiptLinkable,receiptSettlement}=require('../js/restaurant-receipt-payment.js');
 const r={...buildEvidenceDocument({...draft(),receiptSettlement:'card',receiptCardKind:'credit'},context())[1]};
 assert.equal(receiptLinkable(r,r.amount,r.date,'bank'),false);assert.equal(receiptLinkable(r,r.amount,r.date,'card'),true);
 assert.equal(receiptSettlement({type:'statement',text:'거래명세서 카드번호'}).method,'unpaid');assert.equal(receiptSettlement({type:'card',text:'승인취소'}).method,'unpaid');
 const unpaid=buildEvidenceDocument({...draft(),receiptSettlement:'unpaid'},context());assert.equal(unpaid[0].payment,0);assert.equal(unpaid[1].priorPaid,0);
 const paid=buildEvidenceDocument({...draft(),receiptSettlement:'cash'},context());assert.equal(paid[0].payment,60000);assert.equal(paid[1].priorPaid,10000);
});
test('specific foods, cleaning supplies and equipment are separated without substring errors',()=>{
 const samples=[
 ['고추장 14kg','purchase','식자재'],['고춧가루 1kg','purchase','식자재'],['소고기다시다','purchase','식자재'],['감자전분','purchase','식자재'],
 ['닭가슴살','purchase','정육'],['양배추','purchase','야채'],['맥주 500ml','purchase','주류'],['카스 500ml','purchase','주류'],['제로콜라','purchase','음료'],
 ['냉면용기','expense','소모품'],['맥주잔','expense','장비비'],['냉장고 수리','expense','수리비'],['고무장갑','expense','소모품'],['테이블오더','expense','장비비'],
 ['초저유황경유','expense','차량유지비'],['도시가스 요금','expense','공과금']
 ];
 for(const [name,kind,group] of samples){const r=classifyEvidenceItem(name,'가상마트',[]);assert.equal(r.kind,kind,name);assert.equal(r.group,group,name)}
 assert.equal(classifyEvidenceItem('직원용 콜라','가상마트').group,'복리후생비');
 assert.equal(classifyEvidenceItem('직원용 콜라','가상마트',[],['소모품','기타']).kind,'');
 assert.equal(classifyEvidenceItem('미확인 상품','코카콜라음료').kind,'');
 assert.equal(classifyEvidenceItem('부가세','가상마트').kind,'');
});
test('amount-only item rows reconcile exactly and classify both ledgers',()=>{
 const text='신용매출전표\n가맹점명: 수협바다마트 강서점\n거래일시 26/12/21\n품명 금액\n콜라 10,000원\n세제 5,000원\n결제총액 15,000원';
 const d=parseEvidence(text,context());assert.equal(d.rows.length,2);assert.deepEqual(d.rows.map(r=>[r.kind,r.group,r.amount]),[['purchase','음료',10000],['expense','소모품',5000]]);
 assert.equal(d.rows.every(r=>r.amountOnly),true);
 assert.equal(parseEvidence(text.replace('15,000원','16,000원'),context()).rows.length,0);
});
test('known service amount-only receipt suggests expense only with explicit evidence, no guessing from merchant alone',()=>{
 const text='현금영수증\n가맹점명: 한국전력\n거래일시 26/12/21\n전기요금\n결제총액 150,000원';
 const d=parseEvidence(text,context());assert.equal(d.rows.length,1);assert.equal(d.rows[0].group,'공과금');assert.equal(d.rows[0].amount,150000);assert.equal(d.rows[0].kind,'expense');
 assert.equal(parseEvidence(text.replace('전기요금\n',''),context()).rows.length,0);
});
test('archived expense group is not silently reclassified as purchase',()=>{
 assert.equal(classifyEvidenceItem('냉면용기','가상마트',[],['기타']).kind,'');
});

test('new supplier registration is a pure save plan with all purchase rows assigned to the same new customer',()=>{
 const {supplierProposal,planEvidenceSave,NEW_SUPPLIER}=require('../js/restaurant-evidence-recognition.js');
 const c=context();c.customers=[...c.suppliers];
 const d={...draft(c),merchant:'(주)가상유통',supplierId:NEW_SUPPLIER};
 const p=supplierProposal(d.merchant,c);assert.equal(p.id,NEW_SUPPLIER);
 const result=planEvidenceSave(d,c);assert.equal(result.customer.name,'(주)가상유통');assert.equal(result.customer.type,'매입처');
 assert.equal(result.additions[0].supplierId,result.customer.id);assert.equal(result.additions[1].category,'expense');
 assert.equal(c.customers.length,1);assert.equal(c.records.length,0);
 assert.throws(()=>planEvidenceSave({...d,total:1},c),/합계/);
 const existing={...result.customer,name:'가상유통'};
 const fresh={...c,suppliers:[...c.suppliers,existing],customers:[...c.customers,existing]};
 const again=planEvidenceSave(d,fresh);assert.equal(again.customer,null);assert.equal(again.additions[0].supplierId,existing.id);
 assert.throws(()=>planEvidenceSave(d,{...fresh,records:again.additions}),/이미 등록/);
});
test('no expense-only or duplicate/archived/internal marketplace customer is automatically created',()=>{
 const {supplierProposal,planEvidenceSave,NEW_SUPPLIER}=require('../js/restaurant-evidence-recognition.js');
 const c=context();c.customers=[...c.suppliers,{name:'가상유통',id:'old',status:'inactive'}];
 assert.equal(supplierProposal('(주)가상유통',c).id,'');assert.equal(supplierProposal('할라 정육식당',c).id,'');
 const d={...draft(c),merchant:'새 지출처',supplierId:NEW_SUPPLIER,rows:[draft(c).rows[1]],total:10000};
 assert.equal(planEvidenceSave(d,c).customer,null);
});

test('grid statement routes only current ingredient purchases and leaves them payable',()=>{
 const vendor={id:'vendor',name:'가상(FRC)',type:'매입처'},c={...context(),suppliers:[vendor],parties:[vendor],today:'2026-12-26'};
 const p=parseEvidence('거래명세표\n상호 가상FRC\n거래일자 2026-12-26\n순번 품목명 규격 BOX EA 총수량 단가 금액\n1 겨자분 300g*1 2 2 3,300 6,600\n2 3k큐원황설탕 3kg*8 1 1 6,000 6,000\n3 3k큐원백설탕 3kg*8 1 1 5,000 5,000\n4 옛날물엿 2.45k 1 1 7,200 7,200\n30 [합계] 4건 5 5 24,800\n전 미 수 73,500 금 일 입 금\n금 일 합 계 24,800 총 미 수\n총 합 계 98,300',c);
 assert.equal(p.supplierId,'vendor');assert.equal(p.total,24800);assert.deepEqual(evidenceTotals(p.rows),{purchase:24800,expense:0,unclassified:0,total:24800});
 const records=buildEvidenceDocument({...p,confirmed:true},c);assert.equal(records.length,4);assert.ok(records.every(r=>r.payment===0&&r.receiptDocumentTotal===24800));
});

test('an improved cropped statement classifies all identified food rows but requires an independent reviewed total before saving',()=>{
 const {combineStatementReads}=require('../js/restaurant-purchase-recognition.js');
 const c=context();
 const primary='거래명세표\n상호 수협바다마트 강서점\n거래일자 2026-12-23\n품명 수량 단가 금액\n300g*1 2 2 3300 6600';
 const cells='1 겨자분 300g*1 2 2 3300 6600\n2 황설탕 3kg*8 1 1 6000 6000\n3 백설탕 3kg*8 1 1 5000 5000\n4 옛날물엿 2.45k 1 1 7200 7200';
 const p=parseEvidence(combineStatementReads(primary,cells,c.parties),c);
 assert.equal(p.total,null);assert.equal(p.supplierId,'mart');assert.deepEqual(evidenceTotals(p.rows),{purchase:24800,expense:0,unclassified:0,total:24800});
 assert.throws(()=>buildEvidenceDocument({...p,confirmed:true},c),/문서 합계/);
 const unknown=parseEvidence(primary,c);assert.equal(unknown.rows[0].name,'');assert.equal(unknown.rows[0].kind,'');
 assert.throws(()=>buildEvidenceDocument({...unknown,total:6600,confirmed:true},c),/품목|분류/);
});

test('interleaved statement format classifies purchased goods and excludes previous arrears',()=>{
 const c=context();
 const text='거래명세표\n상호 수협바다마트 강서점\n거래일자 2026-12-23 단가 금액\nBOx EA총수량 4,000\n목 명 규격 2 2,000\n순번 품 3,000\n200g*1 3,000\n1 겨자분 1\n2백설탕 1kg\n3\n4\n3 3\n30[합계] 2건\n금일합계 7,000\n전미수 20,000\n총합계 27,000';
 const p=parseEvidence(text,c);
 assert.equal(p.total,7000);assert.equal(p.supplierId,'mart');assert.deepEqual(evidenceTotals(p.rows),{purchase:7000,expense:0,unclassified:0,total:7000});
 assert.equal(p.rows[0].quantity,2);assert.equal(p.rows[1].quantity,1);
 assert.ok(p.rows.every(r=>r.kind==='purchase'&&r.group==='식자재'));
 const saved=buildEvidenceDocument({...p,confirmed:true},c);
 assert.deepEqual(saved.map(r=>r.amount),[4000,3000]);assert.ok(saved.every(r=>r.payment===0));
});

test('Chinese food spice names and bottled tea are classified without vendor-specific assumptions',()=>{
 const c=context(),gs=c.expenseGroups.map(g=>g.name);
 for(const name of ['즈란()*1K*10','쯔란 가루','촬료*차이나푸드*매운맛','찰료'])assert.equal(classifyEvidenceItem(name,'가상유통',[],gs).group,'식자재');
 assert.equal(classifyEvidenceItem('음료*빙홍차(와하하)*490ml*15','가상유통',[],gs).group,'음료');
});

test('POS return policy mentioning debit cards does not override the actual credit-card payment or duplicate VAT',()=>{
 const c={...context(),today:'2026-12-27'};
 const text='(주)가상생활_가상역점  매장:가상 주소\n체크카드취소시 최대7일소요\n[POS 0000000] 2026.12.26 10:38:15\n부탄가스 4개입 5,000 3 15,000\n[1000001]\n폭발방지부탄가스 4개입 5,000 1 5,000\n[1000002]\n과세합계 18,180\n부가세 1,820\n판매 합계 20,000\n카드/간편결제 20,000\nKB국민카드(신용카드)\n승인번호 00000001(0) 승인금액20,000 8';
 const p=parseEvidence(text,c);
 assert.equal(p.receiptSettlement,'card');assert.equal(p.receiptCardKind,'credit');
 assert.deepEqual(evidenceTotals(p.rows),{purchase:0,expense:20000,unclassified:0,total:20000});
 const rows=buildEvidenceDocument({...p,confirmed:true},c);
 assert.deepEqual(rows.map(x=>[x.expenseGroup,x.amount,x.priorPaid,x.receiptCardKind]),[['소모품',15000,15000,'credit'],['소모품',5000,5000,'credit']]);
 assert.ok(rows.every(x=>x.expensePayments.length===0));
 const {receiptSettlement}=require('../js/restaurant-receipt-payment.js');
 assert.equal(receiptSettlement({...p,text:'신용카드 승인취소\n'+text}).method,'unpaid');
 assert.equal(receiptSettlement({...p,text:text.replace('(신용카드)','(체크카드)')}).cardKind,'debit');
 const uncertain=parseEvidence(text.replace('승인금액20,000','승인금액19,000'),c);
 assert.throws(()=>buildEvidenceDocument({...uncertain,confirmed:true},c),/합계|품목/);
});
