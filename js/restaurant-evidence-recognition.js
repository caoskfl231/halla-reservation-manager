import {receiptSettlement,receiptPaymentFields} from './restaurant-receipt-payment.js?v=2';
import {parseReceipt, documentTypes, purchaseDocumentKey} from './restaurant-purchase-recognition.js?v=receipt-layout-recovery-02';
import {defaultExpenseGroups} from './bank-scan-categories.js?v=online-purchase-01';
const key=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/주식회사|㈜|\(주\)|[\s()·._-]/g,'');
const active=s=>s.status!=='inactive'&&!s.archived;
export const purchaseSuppliers=customers=>customers.filter(s=>active(s)&&String(s.id)!=='halla-butcher'&&!/^할라(?:축산|정육)/.test(key(s.name))&&(s.source==='restaurant-purchase-supplier'||/매입/.test(s.type||'')));
// Specific operating supplies and services take precedence over incidental food words
// (e.g. "맥주잔", "냉면용기", "냉장고 수리" are not inventory).
const expenseRules=[
 ['인건비',/직원급여|인건비|퇴직금|아르바이트|일용직|일당|4대보험/],
 ['임대료',/임대료|월세|관리비|임차료/],
 ['공과금',/전기요금|전기료|전력요금|수도요금|수도료|상하수도|가스요금|가스비|도시가스/],
 ['수수료',/수수료|결제대행료|배달대행료|중개료|송금수수료/],
 ['통신비',/인터넷요금|통신요금|통신비|전화요금|휴대폰요금|유선전화/],
 ['광고비',/광고비|전단지|광고료|현수막|배너제작|홍보물|명함제작/],
 ['보험료',/보험료|화재보험|배상보험/],
 ['차량유지비',/주유비|휘발유|경유|디젤|가솔린|주차비|주차료|세차비|세차요금|자동차정비|차량정비|엔진오일|타이어교체|하이패스|통행료/],
 ['수리비',/수리비|수리|수선|정비비|출장비|설치비|AS비용/i],
 ['세금',/원천세|지방세|재산세|납부세액/],
 ['소모품',/부탄가스|부탄캔|세제|주방세정제|락스|장갑|수세미|휴지|비닐|봉투|용기|종이컵|일회용|테이크아웃컵|빨대|키친타월|키친타올|행주|물티슈|소독제|종이타월|냅킨|위생모|마스크|고무장갑|알루미늄호일|쿠킹호일|포장재|포장지|지퍼백|랩필름|영수증용지|감열지|청소용품|쓰레기봉투|종량(?:제|\)|일반)|다시백|국물팩|딱풀|분무기|핸드워시|주걱|휴지통|손수건|세면타월|세면타올|피죤|탈취제|신축봉|스탠드거울|자석풍경/],
 ['장비비',/장비렌탈|포스기|테이블오더|냉장고|냉동고|쇼케이스|제빙기|식기세척기|밥솥|전기밥솥|가스레인지|인덕션|주방기기|전자레인지|에어컨|환풍기|후드|식탁|테이블|의자|냄비|프라이팬|후라이팬|도마|주방칼|가위|집게|수저세트|스텐그릇|도자기그릇|맥주잔|소주잔|와인잔|커피잔|머그컵|맥주컵/]
];
// Food modifiers must be interpreted before raw produce or beverage substrings.
const purchaseRules=[
 ['식자재',/고추장|고춧가루|고추가루|된장|쌈장|간장|양념장|양념소스|드레싱|소스|참기름|들기름|식용유|올리브유|물엿|올리고당|설탕|소금|후추|전분|튀김가루|부침가루|밀가루|다시다|육수|사골곰국|사골육수|참치액|액젓|김치|절임|피클|어묵|오뎅|햄|스팸|소시지|맛살|두부|계란|달걀|메추리알|쌀|잡곡|당면|냉면|라면|우동|국수|떡|만두|부침|튀김|빵가루|치즈|버터|우유|생크림|연유|마요네즈|케첩|식초|미림|미향|와사비|겨자|즈란|쯔란|촬료|찰료|카레|흑설탕|백설탕|조미료|멸치|건새우|다시마|김가루|김밥김|미역|황태|진미채|새우|오징어|낙지|문어|쭈꾸미|주꾸미|조개|굴비|고등어|연어|수산물|해산물|냉동식품/],
 ['정육',/한우|한돈|육우|소고기|쇠고기|돼지고기|돼지|소갈비|닭고기|닭가슴살|닭다리|오리훈제|오리고기|생오리|삼겹|목살|갈비|등심|안심|부채살|살치살|갈매기살|치마살|차돌박이|우삼겹|양지|사태|앞다리|뒷다리|항정살|육회|육사시미|정육|수입육/],
 ['야채',/상추|깻잎|미나리|양파|대파|쪽파|고추|배추|양배추|감자|고구마|마늘|버섯|오이|봄동|당근|무우|무순|부추|청경채|콩나물|숙주|시금치|파프리카|애호박|단호박|호박|가지|샐러리|셀러리|브로콜리|양상추|로메인|새송이|팽이버섯|표고|느타리|사과|배나무|레몬|귤|바나나|토마토|야채|채소/],
 ['주류',/소주|맥주|막걸리|와인|하이볼|청하|참이슬|처음처럼|진로|카스(?:맥주|라이트|프레시|제로|병|캔|\d|$)|테라(?:맥주|병|캔|\d|$)|켈리(?:맥주|병|캔|\d|$)|새로소주|위스키|청주|복분자주/],
 ['음료',/콜라|사이다|탄산|음료|생수|주스|커피|제로콜라|환타|스프라이트|포카리|파워에이드|토닉워터|아이스티|미네랄워터|보리차|녹차|홍차|밀키스/]
];
const unresolved=reason=>({kind:'',group:'',reason});
const aggregateName=name=>/품목미확인|증빙합계|일괄매입|품목미상|합계등록/.test(key(name));
export function classifyEvidenceItem(name,merchant,records=[],expenseGroups=defaultExpenseGroups){
 const item=key(name),party=key(merchant);
 if(item==='주류매입정산')return {kind:'purchase',group:'주류',reason:'금일 주류 판매합계 · 공병 회수 정산'};
 if(!item||aggregateName(name)||/^(?:부가세|부가가치세|vat|할인|배송비|운송비|택배비)$/.test(item))return unresolved('직접 분류 필요');
 // A previously stored generic aggregate is never treated as a learned product.
 const history=records.filter(r=>party&&key(r.supplierName)===party&&key(r.itemName||r.expenseItemName)===item&&['purchase','expense'].includes(r.category))
 .map(r=>[r.category,r.category==='purchase'?r.itemGroup:r.expenseGroup]).filter(([c,g])=>g&&(c==='purchase'||expenseGroups.includes(g)));
 const known=[...new Set(history.map(x=>JSON.stringify(x)))];
 if(known.length===1){const [kind,group]=JSON.parse(known[0]);return {kind,group,reason:'기존 동일 업체·품목 분류'};}
 if(known.length>1)return unresolved('기존 분류가 서로 다릅니다');
 if(/직원용|직원식사|직원간식|직원복지|직원회식/.test(item))return expenseGroups.includes('복리후생비')?{kind:'expense',group:'복리후생비',reason:'직원 복리후생용'}:unresolved('직원용 지출인지 확인해 주세요');
 const expense=expenseRules.find(([,re])=>re.test(item))?.[0];
 if(expense)return expenseGroups.includes(expense)?{kind:'expense',group:expense,reason:'운영비 품목'}:unresolved('해당 지출 구분이 비활성 상태입니다');
 const purchase=purchaseRules.find(([,re])=>re.test(item))?.[0];
 if(purchase)return {kind:'purchase',group:purchase,reason:'판매·조리용 매입품목'};
 // Do not guess from an incidental substring or the vendor's previous purchases.
 return unresolved('직접 분류 필요');
}
// Some POS slips provide only item name + line amount. Use those rows only if
// every proposed line reconciles exactly to the printed document total. Do not
// use card metadata, tax amounts or totals as items.
function simpleAmountRows(parsed,context){
 if(parsed.rows.length||!Number.isSafeInteger(parsed.total)||parsed.total<=0)return [];
 const rows=[],lines=parsed.text.split('\n');
 const hasHeader=lines.some(l=>/^(?:품목명?|품명|상품명|적요)\s+(?:금액|합계)\s*$/.test(l.replace(/\s+/g,' ').trim()));
 for(const l of lines){
  if(/합\s*계|총\s*액|결\s*제|승\s*인|부\s*가\s*세|공\s*급\s*가|과\s*세|할\s*인|잔\s*액|카\s*드|사\s*업\s*자|단\s*말|가\s*맹\s*점|전\s*표|거\s*래\s*일|전화|대표|등록번호|거스름|받은금액/.test(l))continue;
  const m=l.match(/^\s*(?:\d{1,3}[.)]?\s+)?([가-힣A-Za-z][가-힣A-Za-z0-9\s()·/.,%+\-]{0,95}?)\s+(\d{1,3}(?:,\d{3})+|\d+)\s*원?\s*$/);
  if(!m||!/[가-힣]/.test(m[1])||key(m[1])===key(parsed.supplierName))continue;
  const name=m[1].trim(),amount=Number(m[2].replace(/,/g,''));
  if(!Number.isSafeInteger(amount)||amount<=0)continue;
  const classification=classifyEvidenceItem(name,parsed.supplierName,context.records,context.expenseGroups.map(g=>g.name));
  if(!hasHeader&&!classification.kind)continue;
  rows.push({name,unit:'건',quantity:1,unitPrice:amount,amount,review:false,amountOnly:true,...classification,reason:classification.kind?classification.reason+' · 금액만 인식':classification.reason});
 }
 return rows.length&&rows.length<=100&&rows.reduce((n,r)=>n+r.amount,0)===parsed.total?rows:[];
}
// Amount-only documents for a clearly identified operating service can propose
// a category, never invent detailed items from a merchant name alone.
const serviceRules=[
 ['공과금','전기요금',/한국전력|한전/,/전기요금|전력요금|전기료/],
 ['공과금','수도요금',/상하수도|수도사업소|아리수/,/수도요금|상하수도요금/],
 ['공과금','도시가스 요금',/도시가스|가스공사/,/도시가스요금|가스요금|가스비/],
 ['통신비','통신요금',/케이티|에스케이텔레콤|에스케이브로드밴드|엘지유플러스|kt|skt|lg유플러스/i,/통신요금|인터넷요금|전화요금|통신비/],
 ['차량유지비','주차비',/주차장|주차관리/,/주차비|주차료|주차요금/],
 ['차량유지비','세차비',/세차장|카워시/,/세차비|세차요금/]
];
export function aggregateEvidenceSuggestion(parsed,context){
 if(!parsed||parsed.rows.length||!Number.isSafeInteger(parsed.total)||parsed.total<=0)return null;
 const text=key(parsed.text),merchant=key(parsed.supplierName),allowed=context.expenseGroups.map(g=>g.name);
 const matches=serviceRules.filter(([g,n,p,t])=>allowed.includes(g)&&merchant&&p.test(merchant)&&t.test(text));
 if(matches.length!==1)return null;
 const [group,name]=matches[0];
 return {name,kind:'expense',group,unit:'건',quantity:1,unitPrice:parsed.total,amount:parsed.total,reason:'서비스 증빙 합계 · 원본 확인',amountOnly:true};
}
export function parseEvidence(text,context){
 const parsed=parseReceipt(text,context.parties||context.suppliers);
 const merchant=parsed.supplierName;
 const supplier=matchedSupplier(merchant,context);
 const settlement=receiptSettlement(parsed);
 let rows=parsed.rows.map(r=>({...r,...classifyEvidenceItem(r.name,merchant,context.records,context.expenseGroups.map(g=>g.name))}));
 if(!rows.length&&!parsed.liquor)rows=simpleAmountRows(parsed,context);
 if(!rows.length){const suggested=aggregateEvidenceSuggestion(parsed,context);if(suggested)rows=[suggested]}
 // Card-terminal slips often contain no item breakdown at all. Prepare a
 // review-only total, not a fabricated item or an automatic expense category.
 if(!rows.length&&parsed.type==='card'&&settlement.method==='card'&&merchant&&parsed.date&&parsed.approval&&parsed.total>0&&
  !/상품명|품목명|품명|\[\s*POS\s+\d+\s*\]|총\s*구\s*매\s*액/.test(parsed.text)&&!/주\s*유\s*소|충\s*전\s*소/.test(merchant)){
  const name=/일\s*반\s*의\s*약\s*품/.test(parsed.text)?'일반의약품 (세부 품목 미확인)':'증빙 합계 (품목 미확인)';
  rows=[{name,kind:'',group:'',unit:'건',quantity:1,unitPrice:parsed.total,amount:parsed.total,review:true,amountOnly:true,reason:'품목 없는 카드전표 · 사업용 여부 및 매입·지출 구분 직접 확인'}];
 }
 const warnings=rows.length&&parsed.rows.length===0?parsed.warnings.filter(w=>!w.startsWith('품목 상세가 없습니다.')).concat('일부 품목은 금액 또는 서비스 합계만 인식했습니다. 원본과 구분을 확인해 주세요.'):parsed.warnings;
 return {...parsed,warnings,receiptSettlement:settlement.method,receiptCardKind:settlement.cardKind,merchant,supplierId:supplier?String(supplier.id):'',rows};
}
export const NEW_SUPPLIER='__new_purchase_supplier__';
const reservedMerchant=name=>/^(?:할라$|할라(?:정육|축산))/.test(key(name));
const sameMerchant=(s,name)=>!!key(name)&&[s.name,...(s.aliases||[])].some(v=>key(v)===key(name));
function matchedSupplier(name,context){
 const matches=context.suppliers.filter(s=>sameMerchant(s,name));
 return matches.length===1?matches[0]:undefined;
}
export function supplierProposal(name,context){
 name=String(name||'').trim();
 if(!name||name.length>100||!/[가-힣A-Za-z]/.test(name)||!key(name)||reservedMerchant(name))return {id:'',note:'공급 업체명을 확인해 주세요.'};
 const matches=context.suppliers.filter(s=>sameMerchant(s,name));
 if(matches.length===1)return {id:String(matches[0].id),note:'기존 매입처 연결: '+matches[0].name};
 if(matches.length>1)return {id:'',note:'같은 이름의 매입처가 여러 개입니다. 직접 선택해 주세요.'};
 const all=context.customers||context.parties||context.suppliers;
 const id='restaurant-supplier:'+encodeURIComponent(key(name));
 if(all.some(s=>sameMerchant(s,name)||String(s.id)===id))return {id:'',note:'같은 이름의 거래처가 이미 있습니다. 기존 거래처의 구분을 확인해 주세요.'};
 return {id:NEW_SUPPLIER,note:'저장 시 신규 매입처 등록: '+name,customer:{id,name,type:'매입처',group:'기타',status:'active',source:'restaurant-purchase-supplier',openingBalance:0}};
}
// The plan is pure; it creates no customer until the reviewed document and all
// rows can be committed together. Reevaluate against fresh masters on save.
export function planEvidenceSave(d,context){
 if(!d.rows.some(r=>r.kind==='purchase'))return {additions:buildEvidenceDocument({...d,supplierId:''},context),customer:null};
 if(d.supplierId!==NEW_SUPPLIER){
  const selected=context.suppliers.find(s=>String(s.id)===String(d.supplierId));
  return {additions:buildEvidenceDocument(selected&&sameMerchant(selected,d.merchant)?{...d,merchant:selected.name}:d,context),customer:null};
 }
 const p=supplierProposal(d.merchant,context);
 if(!p.id)throw Error(p.note);
 const supplier=p.customer||context.suppliers.find(s=>String(s.id)===p.id);
 const next={...d,supplierId:String(supplier.id),merchant:supplier.name};
 return {additions:buildEvidenceDocument(next,p.customer?{...context,suppliers:[...context.suppliers,p.customer]}:context),customer:p.customer||null};
}
export function evidenceTotals(rows){return rows.reduce((a,r)=>{const n=Number(r.amount)||0;a.total+=n;if(r.kind==='purchase')a.purchase+=n;else if(r.kind==='expense')a.expense+=n;else a.unclassified+=n;return a;},{total:0,purchase:0,expense:0,unclassified:0});}
function merchantSupplier(d,context){return context.suppliers.find(s=>String(s.id)===String(d.supplierId)||(!d.supplierId&&key(s.name)===key(d.merchant)));}
export function evidenceKey(d,context){
 const s=merchantSupplier(d,context);
 return purchaseDocumentKey({...d,supplierId:s?String(s.id):'merchant:'+key(d.merchant)});
}
export function evidenceDuplicate(d,context){
 const s=merchantSupplier(d,context),p=key(s?.name||d.merchant),ref=key(d.approval),doc=evidenceKey(d,context);
 // A card approval imported before the photo may carry the provider's merchant label
 // rather than the branch name. The approval/date/total is a stronger duplicate signal.
 if(d.type==='card'&&ref&&context.records.some(r=>r.date===d.date&&r.receiptFundEntryId&&key(r.receiptReference)===ref&&Number(r.receiptDocumentTotal)===d.total))return '같은 카드 승인내역이 이미 등록되었습니다. 자금관리에서 연결된 내역을 확인하세요.';
 const same=context.records.filter(r=>['purchase','expense'].includes(r.category)&&r.date===d.date&&((s&&String(r.supplierId)===String(s.id))||key(r.supplierName)===p));
 if(same.some(r=>r.receiptDocumentKey===doc||(ref&&key(r.receiptReference)===ref)))return '동일 증빙이 이미 등록되어 있습니다.';
 if(context.records.some(r=>r.receiptDocumentKey===doc))return '동일 증빙이 이미 등록되어 있습니다.';
 if(same.some(r=>Number(r.receiptDocumentTotal)===d.total&&(!ref||!r.receiptReference)))return '같은 업체·날짜·합계의 증빙이 있습니다. 기존 내역을 확인하세요.';
 const legacy=same.filter(r=>!r.receiptDocumentKey);
 if(legacy.some(r=>Number(r.amount)===d.total))return '같은 업체·날짜·금액의 기존 거래가 있습니다. 기존 내역을 확인하세요.';
 const unused=[...legacy];
 if(d.rows.length&&d.rows.every(row=>{const i=unused.findIndex(r=>r.category===row.kind&&Number(r.amount)===row.amount&&key(r.itemName)===key(row.name));if(i<0)return false;unused.splice(i,1);return true;}))return '동일 품목·금액의 기존 거래가 있습니다.';
 return '';
}
export function buildEvidenceDocument(d,context){
 const errors=[],supplier=merchantSupplier(d,context),purchase=d.rows.filter(r=>r.kind==='purchase');
 const date=new Date(d.date+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==d.date||d.date>context.today)errors.push('거래일을 확인해 주세요.');
 if(!Object.hasOwn(documentTypes,d.type))errors.push('문서 종류를 선택해 주세요.');
 if(!String(d.merchant||'').trim()||d.merchant.length>100)errors.push('거래 업체명을 확인해 주세요.');
 if(!Number.isSafeInteger(d.total)||d.total<=0||d.total>999999999999)errors.push('문서 합계를 확인해 주세요.');
 if(!d.rows.length||d.rows.length>100)errors.push('1~100개 품목을 입력해 주세요.');
 const totals=evidenceTotals(d.rows),allowed=context.expenseGroups.map(g=>g.name);
 if(totals.total!==d.total)errors.push('문서 합계와 품목 합계가 일치해야 합니다.');
 for(const [i,r] of d.rows.entries()){
  if(!r.name?.trim()||r.name.length>100||!r.unit?.trim()||r.unit.length>20||!Number.isFinite(r.quantity)||r.quantity<=0||!Number.isSafeInteger(r.unitPrice)||r.unitPrice<=0||!Number.isSafeInteger(r.amount)||r.amount<=0||Math.round(r.quantity*r.unitPrice)!==r.amount||!['purchase','expense'].includes(r.kind)||!r.group?.trim()||r.group.length>60||(r.kind==='expense'&&!allowed.includes(r.group)))errors.push((i+1)+'번째 품목: 분류·품명·금액·수량·단가를 확인해 주세요.');
 }
 if(purchase.length&&(!supplier||String(supplier.id)!==String(d.supplierId)))errors.push('매입 품목은 등록된 매입처를 선택해 주세요.');
 if(purchase.length&&supplier&&key(d.merchant)!==key(supplier.name))errors.push('업체명과 선택한 매입처명이 일치하는지 확인해 주세요.');
 if(String(d.approval||'').length>40||String(d.memo||'').length>300)errors.push('문서번호 또는 메모가 너무 깁니다.');
 if(!d.confirmed)errors.push('원본과 분류·금액을 확인해 주세요.');
 if(errors.length)throw Error([...new Set(errors)].join('\n'));
 const duplicate=evidenceDuplicate(d,context);if(duplicate)throw Error(duplicate);
 const receiptDocumentKey=evidenceKey(d,context);
 const method=d.receiptSettlement??receiptSettlement(d).method;
 if(method!=='unpaid'&&/승인취소|매출취소|거래취소|취소전표|취소금액|환불금액/.test(String(d.text||'').replace(/\s+/g,'')))throw Error('취소·환불 증빙은 일반 결제로 등록하지 마세요.');
 const merchant=supplier?.name||d.merchant.trim();
 const memo=[documentTypes[d.type]+' 증빙 인식',String(d.memo||'').trim()].filter(Boolean).join(' · ').slice(0,300);
 return d.rows.map((r,i)=>{
  const common={date:d.date,type:'expense',supplierName:merchant,itemName:r.name.trim(),unit:r.unit.trim(),quantity:r.quantity,unitPrice:r.unitPrice,amount:r.amount,memo:[memo,r.fuelDetail,r.liquorDetail].filter(Boolean).join(' · ').slice(0,300),receiptDocumentKey,receiptLine:i+1,receiptDocumentTotal:d.total,receiptDocumentType:d.type,receiptReference:String(d.approval||'').trim()};
  const settlement=receiptPaymentFields(method,r.amount,d.receiptCardKind);
  if(r.kind==='purchase')return {...common,category:'purchase',source:'restaurant-manual-purchase',supplierId:supplier.id,itemGroup:r.group.trim(),payment:settlement.priorPaid,paymentDiscount:0,paymentMethod:settlement.paymentMethod,receiptPaidMethod:settlement.receiptPaidMethod,receiptCardKind:settlement.receiptCardKind};
  const item=context.items?.find(v=>!v.archived&&v.group===r.group&&key(v.name)===key(r.name));
  return {...common,category:'expense',source:'restaurant-expenses',expenseGroup:r.group,expenseItemCode:item?.code||'',expenseItemName:r.name.trim(),...settlement,expensePayments:[]};
 });
}
