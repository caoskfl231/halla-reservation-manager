// Pure receipt / statement classification and reviewed production purchase records.
// Financial writes are deliberately not included in this module.
export const groups=['식자재','정육','야채','주류','음료','소모품','기타','부가세'];
export const won=n=>Number(n||0).toLocaleString('ko-KR')+'원';
const normalize=s=>String(s??'').normalize('NFKC').replace(/[\u200b\u200c\u200d]/g,'').replace(/\u2212/g,'-').trim();
const compact=s=>normalize(s).replace(/[\s()（）·._-]/g,'').toLowerCase();
// Legal company suffixes differ between receipts and registered supplier names.
const supplierKey=s=>compact(String(s??'').replace(/주식회사|㈜|[(（]주[)）]/g,''));
const digits=s=>Number(String(s??'').replace(/[,\s원₩]/g,''));
const validMoney=n=>Number.isSafeInteger(n)&&n>=0&&n<=999999999999;
const unitPattern='kg|KG|g|G|㎏|ℓ|L|ml|ML|개|팩|박스|봉|병|통|캔|포|묶음|상자|EA|ea|식|판|단|망|세트';
const validDate=(y,m,d)=>{const dt=new Date(Date.UTC(y,m-1,d));return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?dt.toISOString().slice(0,10):''};
export function inferGroup(name){
 const s=compact(name);
 if(/부가세|vat/.test(s))return '부가세';
 if(/소주|맥주|막걸리|와인|하이볼|청하|참이슬|처음처럼|진로|카스|테라|켈리/.test(s))return '주류';
 if(/콜라|사이다|탄산|음료|생수|주스|커피/.test(s))return '음료';
 if(/돼지|한우|한돈|소고기|쇠고기|삼겹|목살|갈비|등심|육회|닭고기|오리|정육/.test(s))return '정육';
 if(/상추|깻잎|미나리|양파|대파|고추|배추|양배추|감자(?!전분)|마늘|버섯|오이|봄동|당근|무우|부추|청경채|콩나물/.test(s))return '야채';
 if(/세제|장갑|수세미|휴지|비닐|봉투|용기|종이컵|랩|소독|키친타월|행주|물티슈/.test(s))return '소모품';
 if(/쌀|계란|달걀|두부|면|전분|고추장|된장|간장|소금|설탕|식초|식용유|양념|후추|참기름|소스|다시다|미림|물엿|와사비|겨자|김치|절임|밀가루|어묵|오뎅|두부|냉동식품|떡|햄|소시지/.test(s))return '식자재';
 return '기타';
}
const findDate=lines=>{
 for(const line of [...lines.filter(v=>/거\s*래\s*(?:일\s*시|일\s*자|일)|승\s*인\s*일|결\s*제\s*일/.test(v)),...lines]){
  const m=line.match(/(?:^|[^\d])(20\d{2}|\d{2})\s*[.\/년-]\s*(\d{1,2})\s*[.\/월-]\s*(\d{1,2})(?:\s*일|\b)/);
  if(m){const y=Number(m[1])+(m[1].length===2?2000:0);const date=validDate(y,Number(m[2]),Number(m[3]));if(date)return date;}
 }
 return '';
};
// OCR sometimes separates a printed total label from the right-hand amount.
function amounts(lines,patterns){
 const candidates=tail=>{
  const normalized=tail.replace(/(\d)\s*,\s*(?=\d{3}(?:\D|$))/g,'$1,')
   .replace(/\b(\d{1,3})\s+(?=\d{3}(?:\s+\d{3})*(?:\s*원)?\s*$)/g,'$1,');
  return [...normalized.matchAll(/(?:^|\s|[:：₩])([\d,]+)\s*원?(?=\s|$|[)])/g)].map(m=>digits(m[1])).filter(validMoney);
 };
 for(const pattern of patterns){
  for(let i=lines.length-1;i>=0;i--){
   const line=lines[i],match=line.match(pattern);
   if(!match)continue;
   const tail=line.slice(match.index+match[0].length),matches=candidates(tail);
   if(matches.length===1)return matches[0];
   if(matches.length>1)return matches.at(-1);
   // A bare amount on the immediately following line is safe to propose.
   // Never consume a card, approval, quantity, or another labelled amount.
   if(!tail.replace(/[:：\s]/g,'')&&/^\s*₩?\s*\d[\d, ]*\s*(?:원)?\s*$/.test(lines[i+1]||'')){
    const next=candidates(lines[i+1]);if(next.length===1)return next[0];
   }
  }
 }
 return null;
}
function labelValue(lines,re){for(const l of lines){const m=l.match(re);if(m){const s=normalize(m[1]).replace(/\s+(?:사업자|사업장|대표자|전화|TEL|주소)\s*[:：]?.*$/i,'').trim();if(s)return s.slice(0,100);}}return ''}
function supplierFrom(lines,suppliers,statement){
 let explicit=labelValue(lines,/^\s*(?:상\s*호(?:명)?|가\s*맹\s*점(?:명)?|공\s*급\s*자(?:명)?|매\s*입\s*처|거\s*래\s*처(?:명)?)\s*[:：]\s*(.+)$/);
 // Retail receipts commonly print a logo followed by a clearer shop/branch line.
 // A branch is a more useful candidate than an incomplete logo, but never create a supplier automatically.
 if(!explicit&&!statement){
  // Unlabelled merchant header on card slips: keep the corporate part before
  // the station name but omit the representative printed in the right column.
  const station=lines.slice(0,15).map(l=>l.match(/^\s*([^\d:：]{2,80}?(?:주\s*유\s*소|충\s*전\s*소))(?=\s|$|[()])/)).find(Boolean);
  if(station)explicit=station[1].trim().replace(/주\s*유\s*소/g,'주유소').replace(/충\s*전\s*소/g,'충전소');
  const branch=lines.slice(0,12).map(l=>l.match(/([가-힣A-Za-z0-9]{2,30}(?:마트|슈퍼|식품|식자재|유통|상사|백화점|편의점|축산|정육|주류|스토어))\s+([가-힣A-Za-z0-9]{2,16}(?:지점|점))(?=\s|[(（]|$)/)).find(Boolean);
  if(!explicit&&branch)explicit=(branch[1].replace(/^[a-z](?=[가-힣]{2,})/,'')+' '+branch[2]).slice(0,100);
  if(!explicit){
   const heads=lines.slice(0,10).filter(l=>!/(영수증|매출전표|사업자|사업장|주소|전화|TEL|등록번호|대표|홈페이지|https?|www\.|카드|승인)/i.test(l));
   explicit=heads.find(l=>/[가-힣]/.test(l)&&/(마트|슈퍼|시장|상회|식품|식자재|유통|상사|백화점|편의점|농협|축산|정육|주류|매장|스토어)/.test(l))||'';
   if(explicit)explicit=explicit.replace(/^[^가-힣A-Za-z0-9]+/,'').replace(/\s*\(.*$/,'').trim().slice(0,100);
  }
 }
 const aliases=suppliers.flatMap(s=>[s.name,...(s.aliases||[])].map(a=>({s,a:supplierKey(a)}))).filter(x=>x.a.length>=2);
 const labels=['상호','상호명','가맹점','가맹점명','공급자','공급자명','매입처','거래처','거래처명'];
 const score=aliases.filter(x=>x.a===supplierKey(explicit)||lines.some(l=>{const v=supplierKey(l).replace(/[:：]/g,'');return v===x.a||labels.some(label=>v===label+x.a)}));
 const matches=[...new Set(score.map(x=>x.s.id))];
 if(matches.length===1){const s=suppliers.find(s=>s.id===matches[0]);return {supplierId:s.id,supplierName:s.name,matched:true};}
 return {supplierId:'',supplierName:explicit,matched:false};
}
function readRows(lines){
 let rows=[],reading=false,priceFirst=false,pendingName="";
 const ignored=/합\s*계|총\s*(?:액|합계)|결\s*제\s*(?:금\s*액|총\s*액)|승\s*인|공\s*급\s*가|부\s*가\s*(?:세|가치세)|과\s*세|면\s*세|세\s*액|미\s*수|미\s*지\s*급|잔\s*액|할\s*인|받\s*은\s*금|거\s*스\s*름|사업자|대표자|전\s*화|카드|단\s*말\s*번\s*호|가\s*맹\s*점\s*번\s*호|전\s*표\s*번\s*호|거\s*래\s*일|^\s*\d{4}[-./년]/;
 const money='(?:\\d{1,3}(?:,\\d{3})+|\\d+)';
 const qty='(?:\\d+(?:\\.\\d+)?)';
 const u='(?:'+unitPattern+')';
 const patterns=[
  [new RegExp('^(.+?)\\s+('+qty+')\\s*('+u+')\\s+('+money+')\\s+('+money+')\\s*원?$','i'),'qtyUnit'],
  [new RegExp('^(.+?)\\s+('+u+')\\s+('+qty+')\\s+('+money+')\\s+('+money+')\\s*원?$','i'),'unitQty'],
  [new RegExp('^(.+?)\\s+('+qty+')\\s+('+money+')\\s+('+money+')\\s*원?$','i'),'three'],
  [new RegExp('^(.+?)\\s+('+money+')\\s+('+qty+')\\s+('+money+')\\s*원?$','i'),'priceFirst']
 ];
 for(const line of lines){
  const l=normalize(line).replace(/[|│]/g,' ').replace(/\t/g,' ');
  if(/품\s*(?:명|목)|상품명|품목명|적요/.test(l)&&/수\s*량/.test(l)&&/금\s*액|단\s*가/.test(l)){reading=true;priceFirst=l.search(/단\s*가/)>=0&&l.search(/단\s*가/)<l.search(/수\s*량/);continue;}
  if(ignored.test(l)){if(reading&&/합\s*계|총\s*액|공\s*급\s*가|부\s*가\s*세|결\s*제\s*(?:금\s*액|총\s*액)|과\s*세/.test(l)){reading=false;pendingName='';}continue;}
  // Two-line POS rows: numbered product name, then EAN barcode and price/quantity/total.
  if(pendingName){
   const n=l.replace(/^\D{1,3}\s+(?=\d)/,'').match(new RegExp('^(?:[0-9][0-9\\s]{7,15}\\s+)?('+money+')\\s+('+qty+')\\s+('+money+')\\s*원?$'));
   if(n){const unitPrice=digits(n[1]),quantity=Number(n[2]),amount=digits(n[3]);
    if(validMoney(unitPrice)&&unitPrice>0&&quantity>0&&validMoney(amount)&&amount>0&&Math.round(unitPrice*quantity)===amount){rows.push({name:pendingName,group:inferGroup(pendingName),unit:'개',quantity,unitPrice,amount,review:false});pendingName='';continue;}
   }
   if(reading&&priceFirst){
    const m=l.match(new RegExp('^\\d{8,14}\\s+('+money+')\\s+('+money+')\\s*원?$'));
    if(m){const unitPrice=digits(m[1]),amount=digits(m[2]),quantity=amount/unitPrice;
     if(validMoney(unitPrice)&&unitPrice>0&&validMoney(amount)&&Number.isInteger(quantity)&&quantity>0&&quantity<=10000){rows.push({name:pendingName,group:inferGroup(pendingName),unit:'개',quantity,unitPrice,amount,review:false,inferredQuantity:true});pendingName='';continue;}
    }
   }
  }
  if(!reading&&!/[가-힣A-Za-z]/.test(l))continue;
  let found=false;
  for(const [re,kind] of patterns){
   if(kind==='three'&&priceFirst||kind==='priceFirst'&&!priceFirst)continue;
   const m=l.match(re);if(!m)continue;
   let name=m[1].trim().replace(/^\d{1,3}[.)]?\s+(?=[가-힣A-Za-z])/,'').trim(),quantity,unit='개',unitPrice,amount;
   if(kind==='qtyUnit'){quantity=Number(m[2]);unit=m[3];unitPrice=digits(m[4]);amount=digits(m[5]);}
   else if(kind==='unitQty'){unit=m[2];quantity=Number(m[3]);unitPrice=digits(m[4]);amount=digits(m[5]);}
   else{quantity=Number(kind==='priceFirst'?m[3]:m[2]);unitPrice=digits(kind==='priceFirst'?m[2]:m[3]);amount=digits(m[4]);}
   if(!name||name.length>100||!Number.isFinite(quantity)||quantity<=0||!validMoney(unitPrice)||unitPrice===0||!validMoney(amount)||amount===0)continue;
   if(/^\d+\s*$/.test(name))continue;
   // If no column header exists, only accept lines with a clear quantity/unit or exact arithmetic.
   if(!reading&&(kind==='three'||kind==='priceFirst')&&Math.abs(quantity*unitPrice-amount)>1)continue;
   found=true;pendingName='';
   rows.push({name,group:inferGroup(name),unit:unit.toLowerCase()==='kg'||unit==='㎏'?'kg':unit,quantity,unitPrice,amount,review:Math.abs(quantity*unitPrice-amount)>1});
   break;
  }
  if(!found&&(reading&&priceFirst||/^\d{1,3}[.)]?\s*[가-힣]/.test(l))){
   const name=l.replace(/^\d{1,3}[.)]?\s*(?=[가-힣A-Za-z])/,'').trim();
   if(/[가-힣]/.test(name)&&!/^[-=_. ]+$/.test(name)&&!/바\s*코\s*드|상품명|단\s*가|수\s*량|금\s*액/.test(name)&&name.length<=100)pendingName=name;
  }
 }
 return rows;
}
// Card slips from fuel stations show litres and price/litre rather than a
// separate item total. Preserve the paid total (including VAT) without
// inventing a line amount when additional merchandise may be present.
function fuelRows(lines,rows,total,type,supplier){
 if(!['card','cash'].includes(type)||!validMoney(total)||total<=0||rows.length)return rows;
 const hits=[];
 for(const l of lines){
  const line=l.replace(/(\d)\s*,\s*(?=\d{3}(?:\D|$))/g,'$1,');
  const m=line.match(/^\s*(?:\d{1,3}[.)]?\s+)?((?:초\s*저\s*유\s*황\s*)?(?:고\s*급\s*)?(?:경\s*유|휘\s*발\s*유|등\s*유|디\s*젤|가\s*솔\s*린|LPG))\s+(\d+(?:[.,]\d{1,4})?)\s*(?:[lLℓ]|리터)\s+(\d{1,3}(?:,\d{3})+|\d+)\s*(?:원)?\s*$/i);
  if(m)hits.push({product:m[1].replace(/\s/g,''),quantity:Number(m[2].replace(',','.')),price:digits(m[3])});
 }
 if(hits.length!==1){
  // A single explicitly identified fuel product on a station slip may be proposed
  // even when the litres or unit price are unreadable. Do not infer it from the
  // station name alone, and keep the amount as the printed document total.
  if(!hits.length&&/주유소|충전소/.test(compact(supplier.supplierName))){
   const partial=lines.map(l=>l.match(/^\s*(?:\d{1,3}[.)]?\s+)?((?:초\s*저\s*유\s*황\s*)?(?:고\s*급\s*)?(?:경\s*유|휘\s*발\s*유|등\s*유|디\s*젤|가\s*솔\s*린|LPG))(?=\s|$)/i)).filter(Boolean);
   if(partial.length===1){const product=partial[0][1].replace(/\s/g,'');return [{name:'주유비 · '+product,group:'기타',unit:'건',quantity:1,unitPrice:total,amount:total,review:false,fuelDetail:'주유량·단가 미확인: 결제합계 기준, 원본 확인 필요'}];}
  }
  return rows;
 }
 const {product,quantity,price}=hits[0];
 if(!(quantity>0&&quantity<=10000&&price>=100&&price<=100000))return rows;
 const computed=Math.round(quantity*price);
 // The fuel amount and receipt total must reconcile within rounding tolerance.
 // If a larger discrepancy occurs, a manual review is necessary.
 if(Math.abs(computed-total)>Math.max(3,Math.ceil(price*.005)))return rows;
 const detail=product+' '+quantity+'L · 리터당 '+won(price);
 return [{name:'주유비 · '+product,group:'기타',unit:computed===total?'L':'건',quantity:computed===total?quantity:1,unitPrice:computed===total?price:total,amount:total,review:false,fuelDetail:detail}];
}
export function parseReceipt(text,suppliers=[]){
 const lines=normalize(text).split(/\r?\n/).map(v=>v.trim().replace(/(\d)\s*,\s*(?=\d{3}(?:\D|$))/g,'$1,')).filter(Boolean).slice(0,500);
 const joined=lines.join('\n'),flat=compact(joined);
 const statement=/거래명세서|거래명세표|납품서|공급받는자|거래명세/.test(flat);
 const card=/카드매출전표|신용매출전표|신용승인|IC신용|신용카드|체크카드|카드승인|승인번호|승인금액|국민카드|신한카드|삼성카드|현대카드|롯데카드|하나카드|우리카드|비씨카드|cardapproval/.test(flat);
 const cash=/현금영수증|현금결제/.test(flat);
 const type=statement?'statement':card?'card':cash?'cash':'unknown';
 const paymentMethod=card?'card':cash?'cash':'unpaid';
 const supply=amounts(lines,[/공\s*급\s*가\s*액\s*[:：]?/,/부\s*가\s*세\s*물\s*품\s*가\s*액\s*[:：]?/,/과\s*세\s*(?:금\s*액|합\s*계)\s*[:：]?/]);
 const vat=amounts(lines,[/부\s*가\s*(?:가\s*치\s*)?세\s*[:：]?/,/세\s*액\s*[:：]?/]);
 const cardPatterns=[/결\s*제\s*총\s*액\s*[:：]?/,/청\s*구\s*금\s*액\s*[:：]?/,/승\s*인\s*금\s*액\s*[:：]?/,/카\s*드\s*결\s*제\s*금\s*액\s*[:：]?/,/결\s*제\s*금\s*액\s*[:：]?/];
 const totalPatterns=[/합\s*계\s*금\s*액\s*[:：]?/,/총\s*(?:합\s*계|금\s*액|액)\s*[:：]?/,/^\s*합\s*계\s*[:：]?/,/청\s*구\s*금\s*액\s*[:：]?/];
 let total=amounts(lines,statement?[...totalPatterns,...cardPatterns]:[...cardPatterns,...totalPatterns]);
 if(total===null&&supply!==null&&vat!==null)total=supply+vat;
 const supplier=supplierFrom(lines,suppliers,statement),date=findDate(lines);
 let rawApproval=labelValue(lines,/^\s*(?:승\s*인\s*번\s*호|전\s*표\s*번\s*호|문\s*서\s*번\s*호|명\s*세\s*서\s*번\s*호)\s*[:：]?\s*([A-Za-z0-9-]{3,40})/);
 if(!rawApproval){
  const adjacent=lines.flatMap((l,i)=>/^승\s*인\s*번\s*호\s*[:：]?$/.test(l)?[lines[i-1],lines[i+1]].filter(Boolean).map(v=>v.match(/^[:：]?\s*([0-9]{6,12})$/)?.[1]).filter(Boolean):[]);
  if(new Set(adjacent).size===1)rawApproval=adjacent[0];
 }
 let rows=fuelRows(lines,readRows(lines),total,type,supplier);
 const rowSum=rows.reduce((s,r)=>s+r.amount,0),warnings=[];
 if(!supplier.matched)warnings.push(supplier.supplierName?'등록된 매입처와 직접 연결해 주세요.':'매입처명을 확인해 주세요.');
 if(!date)warnings.push('거래일자가 인식되지 않았습니다.');
 if(total===null)warnings.push('합계 또는 승인금액을 직접 확인해 주세요.');
 if(!rows.length)warnings.push('품목 상세가 없습니다. 직접 입력하거나 합계만 등록할 수 있습니다.');
 if(rows.some(r=>r.fuelDetail))warnings.push('주유비로 분류했습니다. 주유량·단가와 결제총액을 원본에서 확인해 주세요.');
 if(rows.some(r=>r.inferredQuantity))warnings.push('수량이 흐릿한 품목은 금액 ÷ 단가로 계산했습니다. 영수증 원본과 수량을 확인해 주세요.');
 if(rows.some(r=>r.review))warnings.push('수량 × 단가와 금액이 다른 품목이 있습니다.');
 if(type==='unknown')warnings.push('문서 종류를 직접 선택해 주세요.');
 if(rows.length&&vat>0&&supply!==null&&rowSum===supply&&total===supply+vat){
  warnings.push('품목 금액이 공급가액 기준입니다. 부가세 '+won(vat)+'을 별도 항목으로 추가할 수 있습니다.');
 }else if(rows.length&&total!==null&&rowSum!==total)warnings.push('품목 합계와 문서 합계가 다릅니다. 직접 확인해 주세요.');
 if(statement&&card)warnings.push('명세서와 카드 결제 표시가 함께 있습니다. 실제 결제 여부를 확인하세요.');
 return {type,paymentMethod,date,total,supply,vat,approval:rawApproval,rows,...supplier,warnings,text:joined};
}

export const documentTypes={statement:'거래명세서',card:'카드영수증',cash:'현금영수증',other:'기타 영수증'};
const positiveMoney=n=>validMoney(n)&&n>0;
const eligible=s=>s&&s.status!=='inactive'&&!s.archived&&String(s.id)!=='halla-butcher'&&!/^할라(?:축산|정육)/.test(supplierKey(s.name));
const sumRows=rows=>rows.reduce((n,r)=>n+Number(r.amount||0),0);
export function purchaseDocumentKey(d){
 return JSON.stringify([String(d.supplierId),d.date,d.total,compact(d.approval||'')]);
}
export function purchaseDuplicate(d,records=[]){
 const same=records.filter(r=>r.category==='purchase'&&String(r.supplierId)===String(d.supplierId)&&r.date===d.date);
 const key=purchaseDocumentKey(d),ref=compact(d.approval||'');
 if(same.some(r=>r.receiptDocumentKey===key||(r.receiptReference&&ref&&compact(r.receiptReference)===ref)))return '같은 영수증이 이미 등록되었습니다.';
 if(same.some(r=>Number(r.receiptDocumentTotal)===d.total&&(!r.receiptReference||!ref)))return '같은 날짜·합계의 인식 매입이 이미 있습니다.';
 const legacy=same.filter(r=>!r.receiptDocumentKey);
 if(legacy.some(r=>Number(r.amount)===d.total))return '같은 날짜·합계의 기존 매입이 있습니다. 매입내역을 먼저 확인하세요.';
 const unused=[...legacy];
 if(d.rows.length&&d.rows.every(row=>{const at=unused.findIndex(r=>compact(r.itemName)===compact(row.name)&&Number(r.amount)===row.amount);if(at<0)return false;unused.splice(at,1);return true;}))return '같은 날짜의 동일 품목·금액 매입이 이미 있습니다.';
 return '';
}
export function validatePurchaseDocument(d,{suppliers=[],records=[],today}={}){
 const errors=[],supplier=suppliers.find(s=>String(s.id)===String(d.supplierId)&&eligible(s));
 if(!supplier)errors.push('등록된 외부 매입처를 선택해 주세요.');
 const dt=String(d.date||'');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(dt)||!validDate(...dt.split('-').map(Number))||today&&dt>today)errors.push('매입일을 확인해 주세요.');
 if(!Object.hasOwn(documentTypes,d.type))errors.push('문서 종류를 선택해 주세요.');
 if(!positiveMoney(d.total))errors.push('문서 합계를 확인해 주세요.');
 if(!Array.isArray(d.rows)||!d.rows.length||d.rows.length>100||d.rows.some(r=>!String(r.name||'').trim()||r.name.length>100||!String(r.group||'').trim()||r.group.length>60||!String(r.unit||'').trim()||r.unit.length>20||!Number.isFinite(r.quantity)||r.quantity<=0||!positiveMoney(r.unitPrice)||!positiveMoney(r.amount)||Math.round(r.quantity*r.unitPrice)!==r.amount))errors.push('품목명·구분·수량·단가·금액을 확인해 주세요. (최대 100개)');
 if(Array.isArray(d.rows)&&positiveMoney(d.total)&&sumRows(d.rows)!==d.total)errors.push('품목 합계와 문서 합계가 일치해야 합니다.');
 if(String(d.approval||'').length>40||String(d.memo||'').length>300)errors.push('문서번호 또는 메모가 너무 깁니다.');
 if(!errors.length){const duplicate=purchaseDuplicate(d,records);if(duplicate)errors.push(duplicate);}
 if(!d.confirmed)errors.push('원본과 매입처·금액을 확인해 주세요.');
 return errors;
}
export function buildPurchaseDocument(d,context){
 const errors=validatePurchaseDocument(d,context);if(errors.length)throw Error(errors.join('\n'));
 const supplier=context.suppliers.find(s=>String(s.id)===String(d.supplierId));
 const key=purchaseDocumentKey(d);
 // Receipt OCR proves purchase evidence, not a matched bank entry. Payment stays zero.
 return d.rows.map((r,i)=>({date:d.date,type:'expense',category:'purchase',source:'restaurant-manual-purchase',supplierId:supplier.id,supplierName:supplier.name,
  itemGroup:r.group.trim(),itemName:r.name.trim(),unit:r.unit.trim(),quantity:r.quantity,unitPrice:r.unitPrice,amount:r.amount,payment:0,paymentDiscount:0,
  memo:[documentTypes[d.type]+' 인식',String(d.memo||'').trim()].filter(Boolean).join(' · ').slice(0,300),
  receiptDocumentKey:key,receiptLine:i+1,receiptDocumentTotal:d.total,receiptDocumentType:d.type,receiptReference:String(d.approval||'').trim()}));
}
export function canAddReceiptVat(rows,parsed,total){
 return parsed?.vat>0&&parsed?.supply>0&&parsed.supply+parsed.vat===total&&sumRows(rows)===parsed.supply;
}
