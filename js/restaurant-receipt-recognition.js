// Pure receipt / statement classification; used by the isolated restaurant purchase preview.
// Financial writes are deliberately not included in this module.
export const groups=['식자재','정육','야채','주류','음료','소모품','기타','부가세'];
export const won=n=>Number(n||0).toLocaleString('ko-KR')+'원';
const normalize=s=>String(s??'').normalize('NFKC').replace(/[\u200b\u200c\u200d]/g,'').replace(/\u2212/g,'-').trim();
const compact=s=>normalize(s).replace(/[\s()（）·._-]/g,'').toLowerCase();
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
 if(/쌀|계란|달걀|두부|면|전분|고추장|된장|간장|소금|설탕|식초|식용유|양념|후추|참기름|소스|다시다|미림|물엿|와사비|겨자|김치|절임|밀가루/.test(s))return '식자재';
 return '기타';
}
const findDate=lines=>{
 for(const line of lines){
  const m=line.match(/(?:^|[^\d])(20\d{2}|\d{2})\s*[.\/년-]\s*(\d{1,2})\s*[.\/월-]\s*(\d{1,2})(?:\s*일|\b)/);
  if(m){const y=Number(m[1])+(m[1].length===2?2000:0);const date=validDate(y,Number(m[2]),Number(m[3]));if(date)return date;}
 }
 return '';
};
function amounts(lines,patterns){
 for(const pattern of patterns){
  for(const line of [...lines].reverse()){
   const match=line.match(pattern);
   if(!match)continue;
   const tail=line.slice(match.index+match[0].length);
   const matches=[...tail.matchAll(/(?:^|\s|[:：₩])([\d,]+)\s*원?(?=\s|$|[)])/g)].map(m=>digits(m[1])).filter(validMoney);
   if(matches.length===1)return matches[0];
   if(matches.length>1)return matches.at(-1);
  }
 }
 return null;
}
function labelValue(lines,re){for(const l of lines){const m=l.match(re);if(m){const s=normalize(m[1]).replace(/\s+(?:사업자|사업장|대표자|전화|TEL|주소)\s*[:：]?.*$/i,'').trim();if(s)return s.slice(0,100);}}return ''}
function supplierFrom(lines,suppliers,statement){
 const explicit=labelValue(lines,/^\s*(?:상\s*호(?:명)?|가\s*맹\s*점(?:명)?|공\s*급\s*자(?:명)?|매\s*입\s*처|거\s*래\s*처(?:명)?)\s*[:：]\s*(.+)$/);
 const aliases=suppliers.flatMap(s=>[s.name,...(s.aliases||[])].map(a=>({s,a:compact(a)}))).filter(x=>x.a.length>=2);
 const labels=['상호','상호명','가맹점','가맹점명','공급자','공급자명','매입처','거래처','거래처명'];
 const score=aliases.filter(x=>x.a===compact(explicit)||lines.some(l=>{const v=compact(l).replace(/[:：]/g,'');return v===x.a||labels.some(label=>v===label+x.a)}));
 const matches=[...new Set(score.map(x=>x.s.id))];
 if(matches.length===1){const s=suppliers.find(s=>s.id===matches[0]);return {supplierId:s.id,supplierName:s.name,matched:true};}
 return {supplierId:'',supplierName:explicit,matched:false};
}
function readRows(lines){
 let rows=[],reading=false,priceFirst=false;
 const ignored=/합\s*계|총\s*(?:액|합계)|결\s*제\s*금\s*액|승\s*인|공\s*급\s*가|부\s*가\s*(?:세|가치세)|과\s*세|면\s*세|세\s*액|미\s*수|미\s*지\s*급|잔\s*액|할\s*인|받\s*은\s*금|거\s*스\s*름|사업자|대표자|전\s*화|카드|거\s*래\s*일|^\s*\d{4}[-./년]/;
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
  if(ignored.test(l)){if(reading&&rows.length&&/합\s*계|총\s*액|공\s*급\s*가|부\s*가\s*세|결\s*제\s*금\s*액/.test(l))reading=false;continue;}
  if(!reading&&!/[가-힣A-Za-z]/.test(l))continue;
  for(const [re,kind] of patterns){
   if(kind==='three'&&priceFirst||kind==='priceFirst'&&!priceFirst)continue;
   const m=l.match(re);if(!m)continue;
   let name=m[1].trim(),quantity,unit='개',unitPrice,amount;
   if(kind==='qtyUnit'){quantity=Number(m[2]);unit=m[3];unitPrice=digits(m[4]);amount=digits(m[5]);}
   else if(kind==='unitQty'){unit=m[2];quantity=Number(m[3]);unitPrice=digits(m[4]);amount=digits(m[5]);}
   else{quantity=Number(kind==='priceFirst'?m[3]:m[2]);unitPrice=digits(kind==='priceFirst'?m[2]:m[3]);amount=digits(m[4]);}
   if(!name||name.length>100||!Number.isFinite(quantity)||quantity<=0||!validMoney(unitPrice)||unitPrice===0||!validMoney(amount)||amount===0)continue;
   if(/^\d+\s*$/.test(name))continue;
   // If no column header exists, only accept lines with a clear quantity/unit or exact arithmetic.
   if(!reading&&(kind==='three'||kind==='priceFirst')&&Math.abs(quantity*unitPrice-amount)>1)continue;
   rows.push({name,group:inferGroup(name),unit:unit.toLowerCase()==='kg'||unit==='㎏'?'kg':unit,quantity,unitPrice,amount,review:Math.abs(quantity*unitPrice-amount)>1});
   break;
  }
 }
 return rows;
}
export function parseReceipt(text,suppliers=[]){
 const lines=normalize(text).split(/\r?\n/).map(v=>v.trim()).filter(Boolean).slice(0,500);
 const joined=lines.join('\n'),flat=compact(joined);
 const statement=/거래명세서|거래명세표|납품서|공급받는자|거래명세/.test(flat);
 const card=/카드매출전표|신용카드|체크카드|카드승인|승인번호|승인금액|cardapproval/.test(flat);
 const cash=/현금영수증|현금결제/.test(flat);
 const type=statement?'statement':card?'card':cash?'cash':'unknown';
 const paymentMethod=card?'card':cash?'cash':'unpaid';
 const supply=amounts(lines,[/공\s*급\s*가\s*액\s*[:：]?/,/과\s*세\s*금\s*액\s*[:：]?/]);
 const vat=amounts(lines,[/부\s*가\s*(?:가\s*치\s*)?세\s*[:：]?/,/세\s*액\s*[:：]?/]);
 const cardPatterns=[/승\s*인\s*금\s*액\s*[:：]?/,/카\s*드\s*결\s*제\s*금\s*액\s*[:：]?/,/결\s*제\s*금\s*액\s*[:：]?/];
 const totalPatterns=[/합\s*계\s*금\s*액\s*[:：]?/,/총\s*(?:합\s*계|금\s*액|액)\s*[:：]?/,/합\s*계\s*[:：]?/,/청\s*구\s*금\s*액\s*[:：]?/];
 let total=amounts(lines,statement?[...totalPatterns,...cardPatterns]:[...cardPatterns,...totalPatterns]);
 if(total===null&&supply!==null&&vat!==null)total=supply+vat;
 const supplier=supplierFrom(lines,suppliers,statement),date=findDate(lines);
 const rawApproval=labelValue(lines,/^\s*(?:승\s*인\s*번\s*호|전\s*표\s*번\s*호|문\s*서\s*번\s*호|명\s*세\s*서\s*번\s*호)\s*[:：]?\s*([A-Za-z0-9-]{3,40})/);
 let rows=readRows(lines);
 const rowSum=rows.reduce((s,r)=>s+r.amount,0),warnings=[];
 if(!supplier.matched)warnings.push(supplier.supplierName?'등록된 매입처와 직접 연결해 주세요.':'매입처명을 확인해 주세요.');
 if(!date)warnings.push('거래일자가 인식되지 않았습니다.');
 if(total===null)warnings.push('합계 또는 승인금액을 직접 확인해 주세요.');
 if(!rows.length)warnings.push('품목 상세가 없습니다. 기존 매입 지불을 연결하거나 품목을 직접 추가하세요.');
 if(rows.some(r=>r.review))warnings.push('수량 × 단가와 금액이 다른 품목이 있습니다.');
 if(type==='unknown')warnings.push('문서 종류를 직접 선택해 주세요.');
 if(rows.length&&vat>0&&supply!==null&&rowSum===supply&&total===supply+vat){
  warnings.push('품목 금액이 공급가액 기준입니다. 부가세 '+won(vat)+'을 별도 항목으로 추가할 수 있습니다.');
 }else if(rows.length&&total!==null&&rowSum!==total)warnings.push('품목 합계와 문서 합계가 다릅니다. 직접 확인해 주세요.');
 if(statement&&card)warnings.push('명세서와 카드 결제 표시가 함께 있습니다. 실제 결제 여부를 확인하세요.');
 return {type,paymentMethod,date,total,supply,vat,approval:rawApproval,rows,...supplier,warnings,text:joined};
}
export function possibleMatches(records,supplierId,date,total){
 if(!supplierId||!date||!validMoney(total)||total<=0)return [];
 return records.filter(r=>r.supplierId===supplierId&&r.date<=date&&r.due>0)
  .sort((a,b)=>Number(b.due===total)-Number(a.due===total)||a.date.localeCompare(b.date));
}
export function validateDraft(d,ledger){
 const errors=[];
 if(!d.supplierId||!ledger.suppliers.some(s=>s.id===d.supplierId))errors.push('매입처를 선택해 주세요.');
 if(d.supplierId==='halla-butcher'&&d.mode!=='payment')errors.push('할라축산 매입은 정육장부 자동연동 전용입니다.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date||'')||!validDate(...String(d.date).split('-').map(Number)))errors.push('거래일을 확인해 주세요.');
 if(!['statement','card','cash','unknown'].includes(d.type)||d.type==='unknown')errors.push('문서 종류를 확인해 주세요.');
 if(!validMoney(d.total)||d.total<=0)errors.push('문서 합계금액을 확인해 주세요.');
 if(d.mode==='payment'){
  if(!d.targetId)errors.push('지불을 연결할 기존 매입내역을 선택해 주세요.');
  const t=ledger.purchases.find(p=>p.id===d.targetId);
  if(!t||t.supplierId!==d.supplierId||t.date>d.date||t.due<d.total)errors.push('기존 매입내역 또는 미지급금을 확인해 주세요.');
 }else{
  if(!d.rows.length||d.rows.some(r=>!r.name.trim()||!r.group||!r.unit.trim()||!Number.isFinite(r.quantity)||r.quantity<=0||!validMoney(r.unitPrice)||r.unitPrice<=0||!validMoney(r.amount)||r.amount<=0||Math.round(r.quantity*r.unitPrice)!==r.amount))errors.push('품명·수량·단가·금액이 올바른지 확인해 주세요.');
  if(d.rows.reduce((s,r)=>s+r.amount,0)!==d.total)errors.push('품목 합계와 문서 합계가 일치해야 합니다.');
  if(ledger.purchases.some(p=>p.supplierId===d.supplierId&&p.date===d.date&&p.amount===d.total))errors.push('같은 날짜·금액의 매입이 있습니다. 기존 매입 지불을 선택하거나 기존 거래를 확인해 주세요.');
 }
 if(d.supply!==null&&d.vat!==null&&(!validMoney(d.supply)||!validMoney(d.vat)||d.supply+d.vat!==d.total))errors.push('공급가액과 부가세의 합계가 문서 합계와 다릅니다.');
 if(d.mode!=='purchase'){
  const a=ledger.accounts.find(a=>a.id===d.accountId);
  if(!a||a.kind==='card'&&d.paymentMethod!=='card'||a.kind!=='card'&&a.kind!==d.paymentMethod)errors.push('실제 결제 장부를 선택해 주세요.');
  if(d.supplierId==='halla-butcher')errors.push('할라축산 지불은 정육점 수금 확인이 필요한 별도 연동입니다. 이 테스트에서는 실제 등록하지 않습니다.');
 }
 if(ledger.documents.some(x=>x.supplierId===d.supplierId&&x.date===d.date&&x.total===d.total&&((d.approval&&x.approval===d.approval)||(!d.approval&&!x.approval&&x.type===d.type)||x.mode!=='purchase'&&d.mode!=='purchase')))errors.push('같은 영수증 또는 지불내역이 이미 테스트 등록되었습니다.');
 return [...new Set(errors)];
}
export function registerDemo(d,ledger){
 const errors=validateDraft(d,ledger);if(errors.length)throw Error(errors.join('\n'));
 const next=structuredClone(ledger);
 if(d.mode==='payment'){
  const old=next.purchases.find(p=>p.id===d.targetId);old.paid+=d.total;old.due-=d.total;
 }else{
  next.purchases.push({id:'demo-'+next.nextId++,supplierId:d.supplierId,date:d.date,amount:d.total,paid:d.mode==='purchase-paid'?d.total:0,due:d.mode==='purchase-paid'?0:d.total,rows:structuredClone(d.rows),supply:d.supply,vat:d.vat});
 }
 if(d.mode!=='purchase'){
  const a=next.accounts.find(a=>a.id===d.accountId);a.balance+=a.kind==='card'?d.total:-d.total;
  next.payments.push({supplierId:d.supplierId,accountId:d.accountId,date:d.date,amount:d.total,approval:d.approval});
 }
 next.documents.push({supplierId:d.supplierId,date:d.date,total:d.total,type:d.type,approval:d.approval,mode:d.mode});
 return next;
}
