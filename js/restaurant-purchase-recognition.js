// Pure receipt / statement classification and reviewed production purchase records.
// Financial writes are deliberately not included in this module.
export const groups=['식자재','정육','야채','주류','음료','소모품','기타','부가세'];
export const won=n=>Number(n||0).toLocaleString('ko-KR')+'원';
const normalize=s=>String(s??'').normalize('NFKC').replace(/[\u200b\u200c\u200d]/g,'').replace(/\u2212/g,'-').trim();
const compact=s=>normalize(s).replace(/[\s()（）·._-]/g,'').toLowerCase();
// Legal company suffixes differ between receipts and registered supplier names.
const supplierKey=s=>compact(String(s??'').replace(/주식회사|㈜|[(（]주[)）]/g,''));
const digits=s=>{const v=String(s??'').replace(/[,\s원₩]/g,'');return Number(/^\d{1,3}(?:\.\d{3})+$/.test(v)?v.replace(/\./g,''):v)};
const validMoney=n=>Number.isSafeInteger(n)&&n>=0&&n<=999999999999;
const unitPattern='kg|KG|g|G|㎏|ℓ|L|ml|ML|개|팩|박스|BOX|봉|병|통|캔|포|묶음|상자|EA|ea|식|판|단|망|세트';
// A detached specification (e.g. "300g*1 2") is not a product name.
// Retain the observed numeric cells for review, but never classify or save
// the specification as if it were the name.
export function isProductName(value){
 const stripped=normalize(value).replace(/\d+(?:[.,]\d+)?\s*(?:kg|ml|ea|box|g|k|l|개|병|통|봉|팩|박스)(?=\W|$|[가-힣])/gi,'').replace(/\b(?:kg|ml|ea|box|g|k|l)\b/gi,'').replace(/\b(?:개|병|통|봉|팩|박스)\b/g,'');
 return /[가-힣A-Za-z]/.test(stripped);
}
const reliableRow=r=>isProductName(r.name)&&r.amount>0&&Math.round(r.quantity*r.unitPrice)===r.amount;
const validDate=(y,m,d)=>{const dt=new Date(Date.UTC(y,m-1,d));return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?dt.toISOString().slice(0,10):''};
export function inferGroup(name){
 const s=compact(name);
 if(/부가세|vat/.test(s))return '부가세';
 if(/소주|맥주|막걸리|와인|하이볼|청하|참이슬|처음처럼|진로|카스|테라|켈리/.test(s))return '주류';
 if(/콜라|사이다|탄산|음료|생수|주스|커피/.test(s))return '음료';
 if(/돼지|한우|한돈|소고기|쇠고기|삼겹|목살|갈비|등심|육회|닭고기|오리|정육/.test(s))return '정육';
 if(/상추|깻잎|미나리|양파|대파|고추|배추|양배추|감자(?!전분)|마늘|버섯|오이|봄동|당근|무우|부추|청경채|콩나물/.test(s))return '야채';
 if(/부탄가스|부탄캔|세제|장갑|수세미|휴지|비닐|봉투|용기|종이컵|랩|소독|키친타월|행주|물티슈/.test(s))return '소모품';
 if(/쌀|계란|달걀|두부|면|전분|고추장|된장|간장|소금|설탕|식초|식용유|양념|후추|참기름|소스|다시다|미림|물엿|와사비|겨자|즈란|쯔란|촬료|찰료|김치|절임|밀가루|어묵|오뎅|두부|냉동식품|떡|햄|소시지/.test(s))return '식자재';
 return '기타';
}
const findDate=lines=>{
 for(const line of [...lines.filter(v=>/거\s*래\s*(?:일\s*시|일\s*자|일)|승\s*인\s*일|결\s*제\s*일|매\s*출\s*일\s*자/.test(v)),...lines]){
  const spaced=line.replace(/\b(2\s*0\s*\d\s*\d)\s*년\s*(\d(?:\s*\d)?)\s*월\s*(\d(?:\s*\d)?)\s*일/g,(_,y,m,d)=>y.replace(/\s/g,'')+'년 '+m.replace(/\s/g,'')+'월 '+d.replace(/\s/g,'')+'일');
  const m=spaced.match(/(?:^|[^\d])(20\d{2}|\d{2})\s*[.\/년-]\s*(\d{1,2})\s*[.\/월-]\s*(\d{1,2})(?:\s*일|\b)/);
  if(m){const y=Number(m[1])+(m[1].length===2?2000:0);const date=validDate(y,Number(m[2]),Number(m[3]));if(date)return date;}
 }
 return '';
};
// OCR sometimes separates a printed total label from the right-hand amount.
function amounts(lines,patterns){
 const candidates=tail=>{
  const normalized=tail.replace(/(\d)\s*,\s*(?=\d{3}(?:\D|$))/g,'$1,')
   .replace(/\b(\d{1,3})\s+(?=\d{3}(?:\s+\d{3})*(?:\s*원)?\s*$)/g,'$1,');
  return [...normalized.matchAll(/(?:^|\s|[:：])(?:[W₩￦]\s*)?(\d{1,3}(?:\.\d{3})+|[\d,]+)\s*원?(?=\s|$|[)])/gi)].map(m=>digits(m[1])).filter(validMoney);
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
   if(!tail.replace(/[:：\s]/g,'')&&/^\s*[W₩￦]?\s*\d[\d, ]*\s*(?:원)?\s*$/i.test(lines[i+1]||'')){
    const next=candidates(lines[i+1]);if(next.length===1)return next[0];
   }
  }
 }
 return null;
}
function labelValue(lines,re){for(const l of lines){const m=l.match(re);if(m){const s=normalize(m[1]).replace(/\s+(?:사업자|사업장|대표자|전화|TEL|주소)\s*[:：]?.*$/i,'').trim();if(s)return s.slice(0,100);}}return ''}
// Statement tables often put the supplier and recipient on the same row.
// Only inspect the header's supplier name, not a shop name found anywhere.
const ownCompany=name=>/^(?:할라$|할라(?:정육|축산))/.test(supplierKey(name));
function statementMerchant(lines){
 const header=lines.slice(0,45).filter(l=>!/(품\s*목\s*\(?규\s*격|품\s*명.*수\s*량)/.test(l));
 const end=lines.findIndex(l=>/품\s*(?:목|명).*수\s*량/.test(l));
 const head=end>=0?lines.slice(0,end):header;
 const valid=name=>name&&name.length<=100&&/[가-힣A-Za-z]/.test(name)&&!ownCompany(name)&&!/(?:공급받는|공급자|거래명세|사업자|등록번호|거래일|일자|주소|전화|예금주|은행|성명|대표|상호)/.test(compact(name));
 const clean=raw=>normalize(raw.replace(/[|│]/g,' ')).replace(/^(?:[:：]|명\s*[:：]?)\s*/,'').split(/\s+(?:성\s*명|대\s*표(?:자)?|상\s*호(?:명)?|공\s*급\s*받\s*는\s*자|등록\s*번호|사업자|주소|전화|TEL|업태|종목|할라\s*정육식당)|\s{3,}/i)[0].trim();
 const candidates=[];
 for(let i=0;i<head.length;i++){
  const l=head[i].replace(/[|│]/g,' ');
  const m=l.match(/(?:^|\s)상\s*호(?:명)?\s*[:：]?\s*(.*)$/)||l.match(/(?:^|\s)(?:공\s*급\s*자(?:명)?|매\s*입\s*처|거\s*래\s*처(?:명)?)\s*[:：]?\s*(.*)$/);
  if(!m||/공\s*급\s*받\s*는\s*자\s*[:：]?\s*$/.test(l.slice(0,m.index)))continue;
  let value=clean(m[1]);if(!value&&/^\s*\S/.test(head[i+1]||''))value=clean(head[i+1]);
  // The supplier name and a Latin-script representative can be merged by
  // page OCR. Only trim that person field when the corporate name is
  // independently repeated as an account-holder label on the same document.
  const corporate=value.match(/^((?:\(주\)|주식회사)\s*[가-힣][가-힣0-9·& -]*?)\s+[A-Z]+(?:\s+[A-Z]+)*$/);
  if(corporate&&lines.some(l=>{const h=l.split(/\s+[W₩￦]\s*\d/i)[0].match(/예\s*금\s*주\s*[:：]?\s*((?:\(주\)|주식회사)\s*[가-힣][가-힣0-9·& -]*)\s*$/);return h&&supplierKey(h[1])===supplierKey(corporate[1]);}))value=corporate[1];
  if(valid(value))candidates.push(value);
 }
 const unique=[...new Map(candidates.map(n=>[supplierKey(n),n])).values()];
 if(unique.length===1)return {name:unique[0],source:'supplier'};
 if(unique.length>1)return {name:'',source:'ambiguous'};
 // A detached bold corporate-name cell may survive without its label.
 const standalone=head.map(l=>clean(l)).filter(n=>/^(?:\(주\)|주식회사)\s*[가-힣A-Za-z]/.test(n)&&!/[0-9]{3,}|[/:]/.test(n)&&valid(n));
 if(standalone.length&&new Set(standalone.map(supplierKey)).size===1)return {name:standalone[0],source:'supplier-cell'};
 // Two identical printed account-holder labels can suggest a corporate name
 // if the supplier header was missed. It is a suggestion for review only.
 const holders=lines.flatMap(l=>{
  const m=l.match(/예\s*금\s*주\s*[:：]?\s*((?:\(주\)|주식회사)\s*[가-힣A-Za-z0-9 ]{2,35})/);
  const n=m?clean(m[1]):'';return valid(n)?[n]:[];
 });
 if(holders.length>=2&&new Set(holders.map(supplierKey)).size===1)return {name:holders[0],source:'account-holder'};
 return {name:'',source:''};
}
// In a receivables statement the running balance is not today's purchase.
const currentLabel=/(?:금\s*일|당\s*일)\s*(?:합\s*계(?:\s*금\s*액)?|매\s*입\s*(?:금\s*액|합\s*계)|거\s*래\s*금\s*액)/;
const balanceLabel=/전\s*미\s*수|전\s*잔\s*액|이\s*월\s*(?:금|잔\s*액|미\s*수)|총\s*미\s*수|누\s*적\s*미\s*수/;
const otherTotalLabel=/전\s*미\s*수|미\s*수(?:\s*금)?|총\s*미\s*수|잔\s*액|전\s*잔\s*액|미\s*지\s*급|세\s*액|공\s*급\s*가\s*액|(?:금\s*일|당\s*일)\s*입\s*금|인\s*수\s*자/;
const gridHeader=lines=>{
 for(let i=0;i<lines.length;i++)for(let n=1;n<=3&&i+n<=lines.length;n++){
  const h=compact(lines.slice(i,i+n).join(' '));
  if(/품목명|품목|품명/.test(h)&&/규격/.test(h)&&(/총수량/.test(h)||/box/.test(h)&&/ea/.test(h))&&/box|ea/.test(h)&&/단가|금액/.test(h))return i+n;
 }
 return -1;
};
function statementAmount(lines,rows){
 const normalized=lines.map(l=>l.replace(/[|│]/g,' '));
 const read=(line,match,next)=>{
  const tail=line.slice(match.index+match[0].length).split(otherTotalLabel)[0].trim().replace(/^[:：]\s*/,'');
  const value=tail.match(/^\s*[₩￦W]?\s*(\d{1,3}(?:\s*,\s*\d{3})+|\d+)\s*원?\s*$/i);
  if(value&&validMoney(digits(value[1])))return digits(value[1]);
  if(!tail&&!otherTotalLabel.test(line.slice(match.index+match[0].length))){
   const adjacent=next?.match(/^\s*[₩￦W]?\s*(\d[\d,]*)\s*원?\s*$/i);
   if(adjacent&&validMoney(digits(adjacent[1])))return digits(adjacent[1]);
  }
  return null;
 };
 const daily=normalized.flatMap((l,i)=>{const m=l.match(currentLabel);return m?[read(l,m,normalized[i+1])]:[]});
 if(daily.length){const values=[...new Set(daily.filter(n=>n!==null))];return values.length===1?values[0]:null;}
 const hasBalance=normalized.some(l=>balanceLabel.test(l)),isGrid=gridHeader(lines)>=0;
 // A numbered item summary is safe only when the count and printed total agree.
 if(isGrid){
  const sums=normalized.flatMap(l=>{const m=l.match(/^(?:\d{1,3}\s+)?\[?\s*합\s*계\s*\]?\s+(\d+)\s*건\s+(?:\d+\s+){0,3}(\d{1,3}(?:,\d{3})+|\d+)\s*원?\s*$/);return m&&Number(m[1])===rows.length&&rows.length&&digits(m[2])===rows.reduce((a,r)=>a+r.amount,0)?[digits(m[2])]:[]});
  if(new Set(sums).size===1)return sums[0];
 }
 for(let i=normalized.length-1;i>=0;i--){
  const line=normalized[i];
  if((hasBalance||isGrid)&&/총\s*(?:합\s*계|금\s*액|액)|누\s*적/.test(line))continue;
  const m=line.match(/(?:^|\s)(?:합\s*계(?:\s*금\s*액)?|총\s*(?:합\s*계|금\s*액|액))\s*[:：]?/);
  if(!m)continue;
  const value=read(line,m,normalized[i+1]);if(value!==null&&(!isGrid||rows.length&&rows.reduce((n,r)=>n+r.amount,0)===value))return value;
 }
 return null;
}
function supplierFrom(lines,suppliers,statement){
 let explicit=labelValue(lines,/^\s*(?:상\s*호(?:명)?|가\s*맹\s*점(?:명)?|공\s*급\s*자(?:명)?|매\s*입\s*처|거\s*래\s*처(?:명)?)\s*[:：]\s*(.+)$/);
 let supplierSource='';
 if(statement){const result=statementMerchant(lines);explicit=result.name;supplierSource=result.source;}
 // Retail receipts commonly print a logo followed by a clearer shop/branch line.
 // A branch is a more useful candidate than an incomplete logo, but never create a supplier automatically.
 if(!explicit&&!statement){
  // A POS merchant line is often combined with the printed store address.
  // Take the actual title, never the adjoining address or representative.
  const posAt=lines.findIndex(l=>/\[\s*POS\s+\d+\s*\]/i.test(l));
  if(posAt>=0){
   const head=lines.slice(0,posAt);
   const names=head.flatMap((l,i)=>{
    const inline=l.match(/^(.{2,80}?)\s+매\s*장\s*[:：]/);
    const standalone=/^매\s*장\s*[:：]/.test(head[i+1]||'')?l:null;
    const name=(inline?.[1]||standalone||'').trim().replace(/_/g,' ');
    return name&&/[가-힣]{2,}/.test(name)&&!/[\d:：]/.test(name)&&!/(영수증|환불|결제|주소|사업자)/.test(name)?[name]:[];
   });
   if(new Set(names.map(supplierKey)).size===1)explicit=names[0];
  }
  // Unlabelled merchant header on card slips: keep the corporate part before
  // the station name but omit the representative printed in the right column.
  const station=lines.slice(0,15).map(l=>l.match(/^\s*([^\d:：]{2,80}?(?:주\s*유\s*소|충\s*전\s*소))(?=\s|$|[()])/)).find(Boolean);
  if(!explicit&&station)explicit=station[1].trim().replace(/주\s*유\s*소/g,'주유소').replace(/충\s*전\s*소/g,'충전소');
  const branch=lines.slice(0,12).map(l=>l.match(/([가-힣A-Za-z0-9]{2,30}(?:마트|슈퍼|식품|식자재|유통|상사|백화점|편의점|축산|정육|주류|스토어))\s+([가-힣A-Za-z0-9]{2,16}(?:지점|점))(?=\s|[(（]|$)/)).find(Boolean);
  if(!explicit&&branch)explicit=(branch[1].replace(/^[a-z](?=[가-힣]{2,})/,'')+' '+branch[2]).slice(0,100);
  if(!explicit){
   const specialty=lines.slice(0,16).map(l=>l.match(/^\s*([가-힣A-Za-z0-9 ]{2,50}?(?:약국|의원|병원))(?=\s*(?:\/|\(|$))/)||l.match(/^\s*((?:CU|GS25|세븐일레븐|이마트24|미니스톱)\s+[가-힣A-Za-z0-9 ]{2,40}점)(?=\s|$)/i)).find(Boolean);
   if(specialty)explicit=specialty[1].trim();
  }
  if(!explicit){
   const title=lines.findIndex(l=>/신\s*용\s*(?:매\s*출|매\s*입|구\s*매)\s*전\s*표|카\s*드\s*매\s*출\s*전\s*표/.test(l));
   if(title>=0){
    // A terminal often prints the merchant immediately after the title,
    // followed by the proprietor, registration number and address.
    const near=lines.slice(title+1,title+5);
    const candidate=near[0]?.match(/^([가-힣A-Za-z][가-힣A-Za-z0-9 .()·&_-]{1,65})$/)?.[1];
    if(candidate&&/[가-힣]/.test(candidate)&&!/(고객용|가맹점|사업자|등록번호|거래|승인|카드|주소|전화|대표|입력|매출|단말|전표)/.test(candidate)&&near.slice(1).some(l=>/\b\d{3}\s*-\s*\d{2}\s*-\s*\d{5}\b/.test(l)))explicit=candidate;
   }
  }
  if(!explicit){
   const heads=lines.slice(0,10).filter(l=>!/(영수증|매출전표|사업자|사업장|주소|전화|TEL|등록번호|대표|홈페이지|https?|www\.|카드|승인)/i.test(l));
   explicit=heads.find(l=>/[가-힣]/.test(l)&&/(마트|슈퍼|시장|상회|식품|식자재|유통|상사|백화점|편의점|농협|축산|정육|주류|매장|스토어)/.test(l))||'';
   if(explicit)explicit=explicit.replace(/^[^가-힣A-Za-z0-9]+/,'').replace(/\s*\(.*$/,'').trim().slice(0,100);
  }
 }
 const aliases=suppliers.flatMap(s=>[s.name,...(s.aliases||[])].map(a=>({s,a:supplierKey(a)}))).filter(x=>x.a.length>=2);
 if(statement&&!explicit&&!supplierSource){
  const end=gridHeader(lines),firstItem=lines.findIndex(l=>/^\d{1,3}[.)]?\s*[^\d\s].*\d[.,]\d{3}/.test(l)),head=lines.slice(0,Math.min(end>=0?end:20,firstItem>=0?firstItem:20));
  const exact=aliases.filter(x=>!ownCompany(x.s.name)&&head.some(l=>{
   const cleaned=l.replace(/[|│┃¦]/g,' ').replace(/^상\s*호(?:명)?\s*[:：]?\s*/,'');
   if(supplierKey(cleaned)===x.a)return true;
   // A fragmented two-column statement can separate 상 and 호. Accept only
   // an exact registered name between the detached 상 and 성명 labels.
   const detached=cleaned.match(/^상\s+(.+?)\s+성\s*명(?:\s|$)/);
   if(detached&&/사업자번호|거래명세/.test(compact(head.join(' ')))&&supplierKey(detached[1])===x.a)return true;
   // In a two-column header the supplier cell may be followed by the
   // recipient or neighboring labels. Match a unique registered full name.
   if(x.a.length<4||!/상\s*호|공\s*급\s*자|할라\s*정육식당/.test(l))return false;
   const parts=cleaned.split(/\s+(?:상\s*호|성\s*명|공\s*급\s*받\s*는\s*자|할라\s*정육식당|대표자)/);
   return parts.some(part=>supplierKey(part.trim())===x.a)||
     cleaned.split(/\s{2,}/).some(part=>supplierKey(part.trim())===x.a);
  }));
  if(new Set(exact.map(x=>x.s.id)).size===1){explicit=exact[0].s.name;supplierSource='supplier-cell';}
 }
 const labels=['상호','상호명','가맹점','가맹점명','공급자','공급자명','매입처','거래처','거래처명'];
 const score=aliases.filter(x=>(!statement||!ownCompany(x.s.name))&&(x.a===supplierKey(explicit)||!statement&&lines.some(l=>{const v=supplierKey(l).replace(/[:：]/g,'');return v===x.a||labels.some(label=>v===label+x.a)})));
 const matches=[...new Set(score.map(x=>x.s.id))];
 if(matches.length===1){const s=suppliers.find(s=>s.id===matches[0]);return {supplierId:s.id,supplierName:s.name,matched:true,supplierSource};}
 return {supplierId:'',supplierName:explicit,matched:false,supplierSource};
}
// Table layouts with separate BOX/EA/total quantity columns must not treat
// the specification or the repeated EA count as part of the product name.
function readGridRows(lines,start,consecutive=false,recoverMissingPrice=false){
 const rows=[],seen=new Set();
 const money='(?:\\d{1,3}(?:,\\d{3})+|\\d+)';
 const re=new RegExp('^(\\d{1,3}?)[.)]?(?:\\s+|(?=[가-힣A-Za-z(]|\\d+[kK]))(.+?)\\s+(\\d+(?:[.]\\d+)?\\s*(?:kg|g|k|ml|l|개|병|통|봉|팩|ea)(?:\\s*[*x×]\\s*\\d+)?)\\s+((?:\\d+(?:[.]\\d+)?\\s+){1,3})('+money+')\\s+('+money+')\\s*(?:원)?$','i');
 for(let i=start;i<lines.length;i++){
  let l=normalize(lines[i]).replace(/[|│┃¦]/g,' ').replace(/(\d)\s*,\s*(?=\d{3}(?:\D|$))/g,'$1,').replace(/\s+/g,' ').trim();
  if(/합\s*계|전\s*미\s*수|금\s*일\s*입\s*금|총\s*미\s*수/.test(l))break;
  let m=l.match(re);
  if(!m&&/^\d{1,3}[.)]?\s+.*[가-힣]/.test(l)&&/^\s*\d+(?:[.]\d+)?\s+(?:\d|\s)/.test(lines[i+1]||'')){
   m=(l+' '+lines[i+1].replace(/[|│]/g,' ').replace(/\s+/g,' ').trim()).match(re);if(m)i++;
  }
  if(!m){
   // Cell OCR can insert faint ruling marks between numeric tokens. Strip
   // only standalone non-alphanumeric marks, never change a printed digit.
   const stripped=l.replace(/(?:^|\s)[|¦_~:;\\]+(?=\s|$)/g,' ').replace(/\s+/g,' ').trim();
   m=stripped.match(re);
  }
  if(m&&recoverMissingPrice&&digits(m[5])<100&&Math.round(Number(m[4].trim().split(/\s+/).at(-1))*digits(m[5]))!==digits(m[6]))m=null;
  if(!m&&recoverMissingPrice){
   // A single printed monetary cell may survive while the unit price does
   // not. Propose a unit price only from the observed quantity and amount;
   // the caller must reconcile EVERY numbered item to the independent total.
   const missing=l.match(/^(\d{1,3})[.)]?\s*(.+?)\s+(\d+(?:[.]\d+)?\s*(?:kg|g|k|ml|l|개|병|통|봉|팩|ea)(?:\s*[*x×]\s*\d+)?)\s+((?:\d+(?:[.]\d+)?\s+){1,3})(\d{1,3}(?:,\d{3})+|\d{3,})\s*(?:원)?\s*$/i);
   if(missing){
    const [,serial,product,spec,qtys,value]=missing,quantity=Number(qtys.trim().split(/\s+/).at(-1)),amount=digits(value),unitPrice=amount/quantity;
    if(seen.has(serial)||Number(serial)!==rows.length+1||!isProductName(product)||quantity<=0||!validMoney(amount)||amount<=0||!validMoney(unitPrice)||unitPrice<=0)continue;
    const name=product.trim()+' ('+spec.replace(/\s+/g,'')+')';if(name.length>100)continue;
    seen.add(serial);rows.push({name,group:inferGroup(product),unit:'개',quantity,unitPrice,amount,review:false,inferredUnitPrice:true});continue;
   }
  }
  if(!m)continue;
  const [,serial,product,spec,qtys,price,amountText]=m,quantity=Number(qtys.trim().split(/\s+/).at(-1)),unitPrice=digits(price),amount=digits(amountText);
  const name=product.trim()+' ('+spec.replace(/\s+/g,'')+')';
  if(seen.has(serial)||name.length>100||!isProductName(product)||quantity<=0||!validMoney(unitPrice)||unitPrice<=0||!validMoney(amount)||amount<=0||Math.round(quantity*unitPrice)!==amount)continue;
  if(consecutive&&Number(serial)!==rows.length+1)continue;
  seen.add(serial);rows.push({name,group:inferGroup(product),unit:'개',quantity,unitPrice,amount,review:false});
 }
 return rows;
}
// OCR read-order can interleave the money columns several lines before
// their product names. Recover only a narrowly identified numbered table
// with independent printed item count, current total and quantity totals.
// Do not use merchant-specific names or hardcoded prices.
function readFragmentedStatementRows(lines,total){
 if(!validMoney(total)||total<=0||!lines.some(l=>currentLabel.test(l)))return [];
 const anchor=lines.findIndex(l=>/box/i.test(l)&&/ea/i.test(l));
 if(anchor<0)return [];
 const header=compact(lines.slice(Math.max(0,anchor-3),anchor+4).join(' '));
 if(!/순번/.test(header)||!/규격/.test(header)||!/품/.test(header)||!/총수량/.test(header)||!/단가/.test(header))return [];
 const summaries=lines.flatMap((l,i)=>{
  const m=l.match(/^\s*(?:\d{1,3}\s*)?\[?\s*합\s*계\s*\]?\s*(\d+)\s*건(?=\s|$)(.*)$/);
  return m&&i>anchor?[{i,count:Number(m[1]),tail:m[2].trim()}]:[];
 });
 if(summaries.length!==1)return [];
 const {i:summary,count,tail}=summaries[0];if(count<2||count>60)return [];
 const section=lines.slice(anchor,summary);
 const specRe=/(?:^|\s)(\d+(?:[.]\d+)?\s*(?:kg|ml|g|k|l|개|병|통|봉|팩|ea)(?:\s*[*x×]\s*\d+)?)$/i;
 const products=[];let detached=null,numbered=0;
 for(let i=0;i<section.length;i++){
  let l=section[i].replace(/[|│┃¦]/g,' ').replace(/\s+/g,' ').trim();
  if(/box|총\s*수\s*량|순\s*번|규\s*격|단\s*가|사업자|금\s*액|품\s*목\s*명/i.test(l))continue;
  // Remove ONLY trailing standalone numeric cells. Content inside a product
  // name or its specification is kept intact.
  l=l.replace(/(?:\s+\d+(?:,\d{3})*(?:[.]\d+)?\s*원?)+$/,'').trim();
  const exp=products.length+1;
  // A detached ruling OCR mark before a serial is not part of the product.
  l=l.replace(/^[가-힣]\s+(?=\d)/,'');
  const re=new RegExp('^'+exp+'(?:[.)]?\\s+|(?=[가-힣(]|\\d+(?:kg|k|g|ml|l)[가-힣]))','i');
  const serial=re.test(l);if(serial)l=l.replace(re,'').trim();
  const spec=l.match(specRe);
  const name=(spec?l.slice(0,spec.index):l).trim();
  if(spec&&!name){detached={value:spec[1],i};continue;}
  if((name.match(/[가-힣]/g)||[]).length<2||!isProductName(name))continue;
  const specification=spec?.[1]|| (serial&&detached&&i-detached.i<=2?detached.value:'');
  if(!specification)continue;
  if(name.length>80||/^(?:상호|성명|주소|사업자|거래일|합계|미수|금일)/.test(compact(name)))return [];
  if(!serial&&/^\d{1,3}[.)]?\s+[가-힣]/.test(name))return [];
  if(serial)numbered++;
  products.push({name:name+' ('+specification.replace(/\s/g,'')+')',product:name,i});
  detached=null;
 }
 if(products.length!==count||numbered<Math.ceil(count/2))return [];
 // Blank numbered rows identify where the actual rows end, even when the
 // total was read on the last empty row just before the footer.
 const blank=n=>new RegExp('^(?:[가-힣]\\s+)?'+n+'$');
 let end=section.length;
 for(let i=products.at(-1).i+1;i<section.length-1;i++){
  if(blank(count+1).test(section[i])&&blank(count+2).test(section[i+1])){end=i;break;}
 }
 const money=[];
 for(let i=0;i<end;i++){
  for(const m of section[i].matchAll(/(?:^|\s|[₩￦])([0-9]{1,3}(?:,[0-9]{3})+)\s*원?(?=\s|$)/g)){
   money.push({value:digits(m[1]),i});
  }
 }
 if(money.length!==count*2)return [];
 const rows=[];
 for(let i=0;i<count;i++){
  const a=money[i*2],b=money[i*2+1],p=products[i];
  // Adjacent monetary cells may appear in either order. Keep the smaller
  // as unit price only when the ratio is a plausible integral piece count.
  if([a,b].some(x=>!validMoney(x.value)||x.value<=0||Math.abs(x.i-p.i)>6))return [];
  const amount=Math.max(a.value,b.value),unitPrice=Math.min(a.value,b.value),quantity=amount/unitPrice;
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>10000)return [];
  rows.push({name:p.name,group:inferGroup(p.product),unit:'개',quantity,unitPrice,amount,review:false,inferredQuantity:true,fragmentedRecovery:true});
 }
 if(rows.reduce((n,r)=>n+r.amount,0)!==total)return [];
 const quantity=rows.reduce((n,r)=>n+r.quantity,0);
 // The independently printed duplicate EA/total quantity summary must
 // corroborate the calculated counts; a cumulative balance is insufficient.
 const qtySummary=lines[summary-1]?.match(/^(\d+)\s+(\d+)$/)||tail.match(/^(\d+)\s+(\d+)(?:\s+[\d,]+)?$/);
 if(!qtySummary||Number(qtySummary[1])!==quantity||Number(qtySummary[2])!==quantity)return [];
 return rows;
}
// A common compact statement has one unit column instead of separate
// BOX/EA columns. Its footer may lose the word "합계", but the currency
// amount BEFORE the preceding receivable and final receivable remains.
function compactStatementFooter(lines){
 // Currency-marked footer cells are sometimes read across multiple lines,
 // interleaved with bank/account-holder text. Require the first amount
 // before both debt labels, exactly three currency cells, and arithmetic
 // reconciliation. Account numbers are not currency cells.
 const moneyRe=/(?:^|\s)(?:[W₩￦])\s*(\d{1,3}(?:,\d{3})+|\d+)(?=\s|$|원)/gi;
 const found=[];
 for(let i=0;i<lines.length;i++){
  if(!/^\s*(?:합\s*계\s*)?[W₩￦]\s*\d/i.test(lines[i]))continue;
  // A compact footer stays within a few physical lines; no document-wide
  // number searching and no use of a running balance as the current total.
  for(let j=i;j<Math.min(i+4,lines.length);j++){
   const block=lines.slice(i,j+1).join(' ');
   const prior=block.match(/전\s*미\s*수/),balance=prior?block.slice(prior.index+prior[0].length).match(/미\s*수\s*금/):null;
   if(balance)balance.index+=prior.index+prior[0].length;
   if(!prior||!balance||prior.index>=balance.index||/(?:금\s*일|당\s*일)\s*입\s*금|결\s*제\s*금\s*액|입\s*금\s*액/.test(block))continue;
   const cells=[...block.matchAll(moneyRe)];
   if(cells.length!==3||cells[0].index>=prior.index||cells[1].index<=prior.index||cells[2].index<=balance.index)continue;
   const [total,previous,outstanding]=cells.map(m=>digits(m[1]));
   if(total<=0||![total,previous,outstanding].every(validMoney)||total+previous!==outstanding)break;
   found.push({i,total});break;
  }
 }
 return found.length===1?found[0]:null;
}
function readCompactStatementRows(lines,total,footer){
 if(!validMoney(total)||total<=0||!footer)return [];
 // Accept split/reordered header lines, but require all five column labels.
 let start=-1;
 for(let i=0;i<footer.i&&start<0;i++)for(let n=1;n<=3&&i+n<=footer.i;n++){
  const h=compact(lines.slice(i,i+n).join(' '));
  if(/품목|품명|상품명/.test(h)&&/단위/.test(h)&&/수량/.test(h)&&/단가/.test(h)&&/금액/.test(h)){start=i+n;break;}
  if(n===3)break;
 }
 if(start<0)return [];
 const end=lines.findIndex((l,i)=>i>=start&&i<footer.i&&/이\s*하\s*여\s*백/.test(l));
 if(end<0)return [];
 const marker=lines[end].replace(/^[=\s]*이\s*하\s*여\s*백[=\s]*/,'').trim();
 // A trailing pair on the blank-row marker is still part of the item
 // table, but only if the remaining text is exclusively monetary cells.
 const trailing=marker&&/^\d{1,3}(?:,\d{3})+(?:\s+\d{1,3}(?:,\d{3})+)*\s*원?$/.test(marker)?[marker]:[];
 const section=[...lines.slice(start,end),...trailing],products=[],money=[],quantityCells=[];
 const cells=/\s+(\d{1,3}(?:,\d{3})+)\s*원?(?=\s|$)/g;
 for(let i=0;i<section.length;i++){
  const line=section[i].trim(),currency=[...(' '+line).matchAll(cells)];
  for(const m of currency)money.push({i,value:digits(m[1])});
  const item=line.match(/^(\d{1,2})[.)]?\s*(?=[가-힣A-Za-z(])(.+)$/);
  // Pull only explicit standalone integer cells, never package sizes,
  // row numbers or currency values. They corroborate inferred quantities.
  const firstMoney=currency[0]?.index;
  let numericTail=item?(firstMoney!==undefined?line.slice(firstMoney):''):line;
  if(item&&firstMoney!==undefined){
   const before=line.slice(0,firstMoney);
   const q=before.match(/(?:^|\s)(\d+)\s*$/);
   if(q)numericTail=q[1]+' '+numericTail;
  }else if(item){
   const q=item[2].match(/(?:^|\s)(\d+)\s*$/);if(q)numericTail=q[1];
  }
  for(const q of numericTail.replace(/\d{1,3}(?:,\d{3})+/g,' ').matchAll(/(?:^|\s)(\d{1,4})(?=\s|$)/g))quantityCells.push({i,value:Number(q[1])});
  if(!item)continue;
  if(Number(item[1])!==products.length+1)return [];
  // The first separated currency cell ends the product columns.
  // Strip obvious ruling noise only after a detached numeric value.
  let name=(firstMoney!==undefined?line.slice(0,firstMoney).replace(/^\d{1,2}[.)]?\s*/,''):item[2]).trim()
   .replace(/(?:\s+\d+(?:[.]\d+)?)+$/,'').trim().replace(/\s+[\[\]|│]+$/,'').trim();
  let unit='';const u=name.match(/\s+(BOX|EA|개|봉|병|통|팩|박스|kg|g|L|ml)$/i);
  if(u){unit=/^BOX$/i.test(u[1])?'박스':/^EA$/i.test(u[1])?'개':u[1];name=name.slice(0,u.index).trim();}
  name=name.replace(/(\d+)m[|I](?=\*|\s|$)/g,'$1ml');
  if(!isProductName(name)||(name.match(/[가-힣]/g)||[]).length<2||name.length>100)return [];
  products.push({i,name,unit});
 }
 if(products.length<1||products.length>60||money.length!==products.length*2)return [];
 const rows=[];
 for(let i=0;i<products.length;i++){
  const p=products[i],a=money[i*2],b=money[i*2+1];
  if([a,b].some(v=>!validMoney(v.value)||v.value<=0||Math.abs(v.i-p.i)>4))return [];
  const amount=Math.max(a.value,b.value),unitPrice=Math.min(a.value,b.value),quantity=amount/unitPrice;
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>10000)return [];
  // If the quantity column disappeared entirely, the price/amount ratio
  // can still be proposed because every row and the footer must reconcile.
  // If quantity cells survived, require evidence for any non-unit ratio.
  if(quantity!==1&&quantityCells.length&&!quantityCells.some(q=>q.value===quantity&&q.i>=Math.max(0,Math.min(a.i,b.i)-1)&&q.i<=Math.max(a.i,b.i,p.i)+1))return [];
  rows.push({name:p.name,group:inferGroup(p.name),unit:p.unit||'개',quantity,unitPrice,amount,review:false,inferredQuantity:true,fragmentedRecovery:true,unitUnrecognized:!p.unit});
 }
 return rows.reduce((n,r)=>n+r.amount,0)===total?rows:[];
}
// Retail POS receipts may omit a column header and print each product's
// SKU on the next line. Read price, quantity, total in that order only
// inside the dated POS section and require independent paid-total agreement.
function readRetailPOS(lines){
 const start=lines.findIndex(l=>/\[\s*POS\s+\d+\s*\]/i.test(l));
 if(start<0)return null;
 const portion=lines.slice(start+1);
 const sale=/판\s*매\s*['"‘’]?\s*합\s*계/;
 const payment=/카\s*드\s*\/\s*간\s*편\s*결\s*제/;
 const approval=/승\s*인\s*금\s*액/;
 const tax=/(?:과|관)\s*세\s*합\s*계/;
 const vat=/부\s*["']?\s*가\s*세/;
 const cut=portion.findIndex(l=>[sale,payment,approval,tax,vat].some(re=>re.test(l)));
 if(cut<0)return null;
 const body=portion.slice(0,cut),footer=portion.slice(cut);
 // Ignore trailing OCR garbage after an actual printed amount instead of
 // reading its final stray digit as the approval amount.
 const amountAfter=(line,re)=>{
  const m=line.match(re);if(!m)return null;
  const t=line.slice(m.index+m[0].length).match(/^\s*[:：]?\s*[₩￦W]?\s*(\d{1,3}(?:,\s*\d{3})+|\d+)(?=\s|원|$)/i);
  return t&&validMoney(digits(t[1]))?digits(t[1]):null;
 };
 const labelled=re=>[...new Set(footer.map(l=>amountAfter(l,re)).filter(x=>x!==null))];
 const saleValues=labelled(sale),payValues=labelled(payment),approvalValues=labelled(approval);
 const values=[...new Set([...saleValues,...payValues,...approvalValues])];
 const labelCount=[saleValues,payValues,approvalValues].filter(a=>a.length).length;
 if(!labelCount)return null;
 const conflict=values.length!==1||values[0]<=0;
 // Even when totals disagree, return a conflict state rather than silently
 // falling back to loyalty points, a card number or a trailing OCR digit.
 const total=conflict?null:values[0];
 const money='(?:\\d{1,3}(?:,\\d{3})+|\\d+)';
 const rowRe=new RegExp('^(.+?)\\s+('+money+')\\s+(\\d+(?:\\.\\d+)?)\\s+('+money+')\\s*원?$');
 const sku=/^\[\s*\d{4,14}\s*\]$/;
 const rows=[],seen=new Set();
 let bad=false;
 for(let i=0;i<body.length;i++){
  const line=body[i];
  if(!sku.test(line))continue;
  const m=body[i-1]?.match(rowRe);
  if(!m||seen.has(i)){bad=true;continue;}
  const name=m[1].trim(),unitPrice=digits(m[2]),quantity=Number(m[3]),amount=digits(m[4]);
  if(!isProductName(name)||name.length>100||!/[가-힣A-Za-z]/.test(name)||!validMoney(unitPrice)||unitPrice<=0||!Number.isFinite(quantity)||quantity<=0||!validMoney(amount)||amount<=0||Math.round(unitPrice*quantity)!==amount){bad=true;continue;}
  seen.add(i);
  rows.push({name,group:inferGroup(name),unit:/\d+\s*개\s*입(?:\s|$)/.test(name)?'팩':'개',quantity,unitPrice,amount,review:false});
 }
 // A price row without its barcode must not disappear and make a partial
 // set look complete just because the remaining amounts happen to match.
 for(let i=0;i<body.length;i++)if(rowRe.test(body[i])&&!sku.test(body[i+1]||''))bad=true;
 const valid=total!==null&&!bad&&rows.length>0&&rows.reduce((n,r)=>n+r.amount,0)===total;
 const supplyValues=labelled(tax),vatValues=labelled(vat);
 const taxes=total!==null&&supplyValues.length===1&&vatValues.length===1&&supplyValues[0]+vatValues[0]===total;
 return {total,conflict,rows:valid?rows:[],supply:taxes?supplyValues[0]:null,vat:taxes?vatValues[0]:null,valid};
}
function readRows(lines){
 const start=gridHeader(lines);if(start>=0)return readGridRows(lines,start);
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
   let name=m[1].trim().replace(/^\d{1,3}[.)]?\s+(?=[가-힣A-Za-z(])/,'').trim(),quantity,unit='개',unitPrice,amount;
   if(kind==='qtyUnit'){quantity=Number(m[2]);unit=m[3];unitPrice=digits(m[4]);amount=digits(m[5]);}
   else if(kind==='unitQty'){unit=m[2];quantity=Number(m[3]);unitPrice=digits(m[4]);amount=digits(m[5]);}
   else{quantity=Number(kind==='priceFirst'?m[3]:m[2]);unitPrice=digits(kind==='priceFirst'?m[2]:m[3]);amount=digits(m[4]);}
   if(!name||name.length>100||!Number.isFinite(quantity)||quantity<=0||!validMoney(unitPrice)||unitPrice===0||!validMoney(amount)||amount===0)continue;
   if(/^\d+\s*$/.test(name))continue;
   // If no column header exists, only accept lines with a clear quantity/unit or exact arithmetic.
   if(!reading&&(kind==='three'||kind==='priceFirst')&&Math.abs(quantity*unitPrice-amount)>1)continue;
   found=true;pendingName='';
   rows.push({name:isProductName(name)?name:'',missingItemName:!isProductName(name),group:isProductName(name)?inferGroup(name):'',unit:unit.toLowerCase()==='kg'||unit==='㎏'?'kg':unit.toLowerCase()==='box'?'박스':unit,quantity,unitPrice,amount,review:Math.abs(quantity*unitPrice-amount)>1});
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
  const pos=line.match(/^\s*((?:초\s*저\s*유\s*황\s*)?(?:고\s*급\s*)?(?:경\s*유|휘\s*발\s*유|등\s*유|디\s*젤|가\s*솔\s*린|LPG))(?:\s*\(\d{1,3}\))?\s+(\d{1,3}(?:,\d{3})+|\d+)\s*[xX×*]\s*(\d+(?:[.,]\d{1,4})?)\s*(?:L|ℓ|리터)?\s+(\d{1,3}(?:,\d{3})+|\d+)\s*원?\s*$/i);
  if(pos&&digits(pos[4])===total)hits.push({product:pos[1].replace(/\s/g,''),quantity:Number(pos[3].replace(',','.')),price:digits(pos[2])});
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
function readQuantityRetailRows(lines,total){
 if(!validMoney(total)||total<=0)return [];
 const end=lines.findIndex(l=>/총\s*구\s*매\s*액/.test(l));
 if(end<0)return [];
 const summary=lines[end].match(/총\s*구\s*매\s*액\s*[:：]?\s*(\d+)\s+(\d{1,3}(?:,\d{3})+|\d+)\s*원?\s*$/);
 if(!summary||digits(summary[2])!==total)return [];
 const dateAt=lines.findLastIndex((l,i)=>i<end&&/(?:20\d{2}|\d{2})[.\/-]\s*\d{1,2}[.\/-]\s*\d{1,2}/.test(l));
 if(dateAt<0)return [];
 const rows=[];
 for(const l of lines.slice(dateAt+1,end)){
  if(/^[-=_.\s]+$/.test(l))continue;
  const m=l.match(/^\s*[* ]*([^\d][^\n]{1,95}?)\s+(\d+)\s+(\d{1,3}(?:,\d{3})+|\d+)\s*원?\s*$/);
  if(!m||!isProductName(m[1]))return [];
  const quantity=Number(m[2]),amount=digits(m[3]),unitPrice=amount/quantity;
  if(quantity<=0||!validMoney(amount)||amount<=0||!validMoney(unitPrice)||unitPrice<=0)return [];
  rows.push({name:m[1].trim(),group:inferGroup(m[1]),unit:'개',quantity,unitPrice,amount,review:false,inferredUnitPrice:true});
 }
 return rows.length&&rows.reduce((n,r)=>n+r.amount,0)===total&&rows.reduce((n,r)=>n+r.quantity,0)===Number(summary[1])?rows:[];
}
// Beverage wholesalers print previous receivables, sales including container
// deposits, returned containers and today's net sale. Never use cumulative debt.
function liquorStatementSummary(lines){
 const joined=compact(lines.join(' '));
 const title=/주류판매계산서|주류판매계산표/.test(joined);
 const deposits=/용기보증금|공병보증금|보증금소계/.test(joined);
 const settlement=/용공회수액|용기공병회수액|용기회수액|금일외상/.test(joined);
 if(!title&&!(deposits&&settlement)&&!(/매출총계/.test(joined)&&/판매합계/.test(joined)&&settlement))return null;
 // Read only labelled, standalone money cells. Repeated printed values must
 // agree; an OCR-conflicting duplicate is not resolved by choosing the last.
 const money='(?:\\d{1,3}(?:[, .]\\d{3})+|\\d+)';
 const standalone=new RegExp('^\\s*[₩￦Ww]?\\s*('+money+')\\s*원?\\s*$');
 const value=raw=>{const m=String(raw||'').trim().match(standalone);if(!m)return null;const n=Number(m[1].replace(/[, .]/g,''));return validMoney(n)?n:null;};
 const read=patterns=>{
  const found=[];
  for(let i=0;i<lines.length;i++){
   for(const pattern of patterns){
    const m=lines[i].match(pattern);if(!m)continue;
    const tail=lines[i].slice(m[0].length).trim();
    const v=value(tail||lines[i+1]);if(v!==null)found.push(v);break;
   }
  }
  const values=[...new Set(found)];
  return {value:values.length===1?values[0]:null,conflict:values.length>1};
 };
 const gross=read([/^매\s*출\s*총\s*계\s*[:：]?/]);
 const returned=read([/^용\s*공\s*회\s*수\s*(?:금\s*)?액\s*[:：]?/,/^용\s*기\s*(?:[·ㆍ/]?\s*공\s*병\s*)?회\s*수\s*액\s*[:：]?/]);
 // On some slips the footer label is lost but the returned-container subtotal
 // is still printed under the return table. Require both component amounts.
 const returnTotals=[];
 for(let i=0;i<lines.length;i++){
  if(!/^회\s*수\s*합\s*계/.test(lines[i]))continue;
  const l=lines[i+1]||'',m=l.match(new RegExp('^\\s*('+money+')\\s+('+money+')\\s+('+money+')\\s*원?\\s*$'));
  if(m){const nums=m.slice(1).map(value);if(nums.every(n=>n!==null)&&nums[0]+nums[1]===nums[2])returnTotals.push(nums[2]);}
 }
 const returns=[...new Set([returned.value,...returnTotals].filter(v=>v!==null))];
 const net=read([/^판\s*매\s*(?:합|함)\s*계\s*[:：]?/]);
 const credit=read([/^금\s*일\s*외\s*상\s*[:：]?/]);
 const productSubtotal=read([/^매\s*출\s*소\s*계\s*[:：]?/]);
 const depositSubtotal=read([/^보\s*증\s*금\s*소\s*계\s*[:：]?/]);
 const containerDeposit=read([/^용\s*기\s*보\s*증\s*금\s*[:：]?/]);
 const bottleDeposit=read([/^공\s*병\s*보\s*증\s*금\s*[:：]?/]);
 const componentDeposit=!containerDeposit.conflict&&!bottleDeposit.conflict&&containerDeposit.value!==null&&bottleDeposit.value!==null?containerDeposit.value+bottleDeposit.value:null;
 if(depositSubtotal.value===null&&componentDeposit!==null&&productSubtotal.value!==null&&gross.value===componentDeposit+productSubtotal.value)depositSubtotal.value=componentDeposit;
 const returnAmount=returns.length===1?returns[0]:null;
 const computed=gross.value!==null&&returnAmount!==null?gross.value-returnAmount:null;
 const subtotalConflict=productSubtotal.conflict||depositSubtotal.conflict||(componentDeposit!==null&&depositSubtotal.value!==null&&componentDeposit!==depositSubtotal.value)||(gross.value!==null&&productSubtotal.value!==null&&depositSubtotal.value!==null&&productSubtotal.value+depositSubtotal.value!==gross.value);
 const conflict=[gross,returned,net,credit].some(r=>r.conflict)||returns.length>1||
  (gross.value!==null&&net.value!==null&&net.value>gross.value)||
  (computed!==null&&net.value!==null&&computed!==net.value);
 // Two independently labelled matching net values can be used if gross or
 // returns is unreadable; never use a previous or cumulative receivable.
 const independentlyMatched=net.value!==null&&net.value===credit.value;
 const confirmedTotal=net.value!==null&&(computed===net.value||independentlyMatched)?net.value:
  net.value===null&&computed!==null&&computed===credit.value?computed:null;
 const valid=!conflict&&confirmedTotal>0&&(credit.value===null||credit.value<=confirmedTotal);
 const total=valid?confirmedTotal:null;
 const detail=valid?[
  !subtotalConflict&&productSubtotal.value!==null?'주류 판매소계 '+won(productSubtotal.value):'',
  !subtotalConflict&&depositSubtotal.value!==null?'용기·공병 보증금 '+won(depositSubtotal.value):'',
  gross.value!==null?'매출총계 '+won(gross.value):'',
  returnAmount!==null?'회수액 '+won(returnAmount):'',
  '금일 판매합계 '+won(total),
  credit.value!==null?'금일 외상 '+won(credit.value):''
 ].filter(Boolean).join(' · '):'';
 return {total,gross:gross.value,returned:returnAmount,net:net.value,credit:credit.value,productSubtotal:subtotalConflict?null:productSubtotal.value,depositSubtotal:subtotalConflict?null:depositSubtotal.value,detail,valid,complete:valid&&computed===total,netInferred:valid&&net.value===null,subtotalConflict};
}
export function parseReceipt(text,suppliers=[]){
 const lines=normalize(text).split(/\r?\n/).map(v=>v.trim().replace(/(\d)\s*,\s*(?=\d{3}(?:\D|$))/g,'$1,')).filter(Boolean).slice(0,500);
 const joined=lines.join('\n'),flat=compact(joined);
 const liquor=liquorStatementSummary(lines);
 const statement=!!liquor||/거래명세서|거래명세표|납품서|공급받는자|거래명세|주류판매계산서/.test(flat)||gridHeader(lines)>=0;
 const card=/카드매출전표|신용매출전표|신용매입전표|신용구매|신용승인|IC신용|신용카드|체크카드|카드승인|승인번호|승인금액|국민카드|신한카드|삼성카드|현대카드|롯데카드|하나카드|우리카드|비씨카드|cardapproval/.test(flat);
 const cash=/현금영수증|현금결제/.test(flat);
 const type=statement?'statement':card?'card':cash?'cash':'unknown';
 const paymentMethod=card?'card':cash?'cash':'unpaid';
 let supply=amounts(lines,[/공\s*급\s*가\s*액\s*[:：]?/,/부\s*가\s*세\s*물\s*품\s*가\s*액\s*[:：]?/,/과\s*세\s*(?:금\s*액|합\s*계)\s*[:：]?/]);
 let vat=amounts(lines,[/부\s*가\s*(?:가\s*치\s*)?세\s*[:：]?/,/세\s*액\s*[:：]?/]);
 const cardPatterns=[/실\s*결\s*제\s*금\s*액\s*[:：]?/,/결\s*제\s*총\s*액\s*[:：]?/,/청\s*구\s*금\s*액\s*[:：]?/,/승\s*인\s*금\s*액\s*[:：]?/,/카\s*드\s*결\s*제\s*금\s*액\s*[:：]?/,/결\s*제\s*금\s*액\s*[:：]?/];
 const totalPatterns=[/판\s*매\s*합\s*계\s*[:：]?/,/총\s*구\s*매\s*액\s*[:：]?/,/합\s*계\s*금\s*액\s*[:：]?/,/총\s*(?:합\s*계|금\s*액|액)\s*[:：]?/,/^\s*합\s*계\s*[:：]?/,/청\s*구\s*금\s*액\s*[:：]?/];
 let readItems=readRows(lines);
 let total=statement?(liquor?liquor.total:statementAmount(lines,readItems)):amounts(lines,[...cardPatterns,...totalPatterns]);
 const pos=!statement?readRetailPOS(lines):null;
 if(pos){
  // Use only matching independent payment labels for this POS layout.
  if(pos.conflict){total=null;readItems=[];supply=null;vat=null;}
  else if(pos.total!==null){
   total=pos.total;
   if(pos.valid)readItems=pos.rows;
   else if(readItems.reduce((n,r)=>n+r.amount,0)!==total||!readItems.every(reliableRow))readItems=[];
   if(pos.supply!==null&&pos.vat!==null){supply=pos.supply;vat=pos.vat;}
  }
 }
 if(!statement&&total>0&&(!readItems.length||!readItems.every(reliableRow)||readItems.reduce((n,r)=>n+r.amount,0)!==total)){const compactRows=readQuantityRetailRows(lines,total);if(compactRows.length)readItems=compactRows;}
 if(statement&&!liquor){
  const footer=compactStatementFooter(lines);
  if(footer&&(total===footer.total||total===null&&!lines.some(l=>currentLabel.test(l)))){
   const recovered=readCompactStatementRows(lines,footer.total,footer);
   if(recovered.length&&(!readItems.length||!readItems.every(reliableRow)||readItems.reduce((n,r)=>n+r.amount,0)!==footer.total)){readItems=recovered;total=footer.total;}
   else if(readItems.length&&readItems.every(reliableRow)&&readItems.reduce((n,r)=>n+r.amount,0)===footer.total)total=footer.total;
  }
  if(total>0&&(!readItems.length||!readItems.every(reliableRow)||readItems.reduce((n,r)=>n+r.amount,0)!==total)){
   const recovered=readFragmentedStatementRows(lines,total);if(recovered.length)readItems=recovered;
  }
 }
 if(total===null&&!statement&&!pos?.conflict&&supply!==null&&vat!==null)total=supply+vat;
 let supplier=supplierFrom(lines,suppliers,statement);
 const date=findDate(lines);
 if(liquor&&!supplier.matched){
  const footer=lines.flatMap((l,i)=>i>lines.length*.45&&/^(?:tel|전화)\s*[:：]?/i.test(lines[i+1]||'')?[l.replace(/^\s*[[(|]?\s*주\s*[)\]]\s*/,'')]:[]);
  const matches=suppliers.filter(v=>!ownCompany(v.name)&&[v.name,...(v.aliases||[])].some(n=>footer.some(f=>supplierKey(f)===supplierKey(n))));
  if(matches.length===1)supplier={supplierId:matches[0].id,supplierName:matches[0].name,matched:true,supplierSource:'liquor-footer'};
 }
 const cardApprovals=lines.flatMap(l=>[...l.matchAll(/승\s*인\s*(?:번\s*호|N\s*O\.?)\s*[:：]?\s*(\d{4}\s+\d{4}|\d{6,12})(?!\d)/gi)].map(m=>m[1].replace(/\s/g,'')));
 const distinctApprovals=[...new Set(cardApprovals)];
 let rawApproval=type==='card'?(distinctApprovals.length===1?distinctApprovals[0]:''):labelValue(lines,/^\s*(?:승\s*인\s*번\s*호|전\s*표\s*번\s*호|문\s*서\s*번\s*호|명\s*세\s*서\s*번\s*호)\s*[:：]?\s*([A-Za-z0-9-]{3,40})/);
 if(!rawApproval&&distinctApprovals.length<=1){
  const adjacent=lines.flatMap((l,i)=>/^승\s*인\s*번\s*호\s*[:：]?$/.test(l)?[lines[i-1],lines[i+1]].filter(Boolean).map(v=>v.match(/^[:：]?\s*([0-9]{6,12})$/)?.[1]).filter(Boolean):[]);
  if(new Set(adjacent).size===1)rawApproval=adjacent[0];
 }
 // Current positive-line ledger cannot represent a separate return credit.
 // Keep a single reviewed net purchase row and disclose the components;
 // do not invent unit prices or overstate the supplier's payable.
 let rows=liquor?(liquor.valid?[{name:'주류 매입 정산',group:'주류',unit:'건',quantity:1,unitPrice:total,amount:total,review:false,amountOnly:true,liquorDetail:liquor.detail}]:[]):fuelRows(lines,readItems,total,type,supplier);
 const rowSum=rows.reduce((s,r)=>s+r.amount,0),warnings=[];
 if(supplier.supplierSource==='supplier-cell')warnings.push('분리된 상호 칸에서 업체명을 추정했습니다. 원본 공급자 상호와 비교해 주세요.');
 if(supplier.supplierSource==='liquor-footer')warnings.push('주류 계산서 하단의 등록 업체명을 연결했습니다. 원본 공급자 상호를 확인해 주세요.');
 if(supplier.supplierSource==='account-holder')warnings.push('공급자 상호 대신 반복된 예금주명을 후보로 사용했습니다. 원본 공급자 상호와 반드시 비교해 주세요.');
 if(!supplier.matched)warnings.push(supplier.supplierName?'등록된 매입처와 직접 연결해 주세요.':'매입처명을 확인해 주세요.');
 if(!date)warnings.push('거래일자가 인식되지 않았습니다.');
 if(total===null)warnings.push(statement&&lines.some(l=>balanceLabel.test(l))?'금일 매입합계를 확인해 주세요. 이전 미수금이나 누적 합계는 매입금액이 아닙니다.':'합계 또는 승인금액을 직접 확인해 주세요.');
 if(liquor){
  warnings.push(liquor.valid?'주류명세서: '+liquor.detail+' · 회수액 반영 후 금일 합계 1건으로 등록합니다. 품목별 및 보증금 별도 장부 등록은 하지 않습니다.':'주류명세서의 매출총계·회수액·판매합계를 대조해 주세요. 누적 채권은 등록하지 않습니다.');
  if(liquor.valid&&!liquor.complete)warnings.push('매출총계 또는 회수액 일부가 읽히지 않아 금일 판매합계와 외상금액이 일치하는 것을 기준으로 표시했습니다. 원본을 확인하세요.');
  if(liquor.subtotalConflict)warnings.push('주류 판매소계와 보증금 소계가 맞지 않아 세부 소계는 표시하지 않았습니다. 원본을 확인하세요.');
  if(liquor.netInferred)warnings.push('금일 판매합계는 매출총계 − 회수액으로 계산하고 금일 외상과 대조했습니다.');
  if(liquor.valid&&liquor.credit!==null&&liquor.credit!==total)warnings.push('금일 외상과 판매합계가 다릅니다. 부분결제 여부는 실제 결제내역으로 확인해 주세요.');
 }
 if(distinctApprovals.length>1)warnings.push('서로 다른 승인번호가 인식되었습니다. 직접 확인해 주세요.');
 if(pos?.conflict)warnings.push('판매합계와 카드 승인금액이 서로 다릅니다. 실제 결제금액을 확인해 주세요.');
 if(!rows.length)warnings.push('품목 상세가 없습니다. 직접 입력하거나 합계만 등록할 수 있습니다.');
 if(rows.some(r=>r.fuelDetail))warnings.push('주유비로 분류했습니다. 주유량·단가와 결제총액을 원본에서 확인해 주세요.');
 if(rows.some(r=>r.fragmentedRecovery)||/인식 확인: 표의 분리된 행을 재구성/.test(joined))warnings.push('표의 줄 순서가 섞여 품명과 금액을 재구성했습니다. 품목별 수량·단가·금액을 원본과 비교해 주세요.');
 if(rows.some(r=>r.unitUnrecognized)||/인식 확인: 단위 미인식/.test(joined))warnings.push('단위가 읽히지 않은 품목은 개로 임시 표시했습니다. 박스·봉·개 등 원본 단위를 확인해 주세요.');
 if(rows.some(r=>r.inferredQuantity)||/인식 확인: 일부 수량을 금액 ÷ 단가로 계산/.test(joined))warnings.push('수량이 흐릿한 품목은 금액 ÷ 단가로 계산했습니다. 영수증 원본과 수량을 확인해 주세요.');
 if(rows.some(r=>r.inferredUnitPrice)||/인식 확인: 일부 단가를 금액 ÷ 수량으로 계산/.test(joined))warnings.push('일부 단가를 금액 ÷ 수량으로 계산했습니다. 원본의 단가와 비교해 주세요.');
 if(rows.some(r=>r.missingItemName))warnings.push('일부 품목에서 규격만 읽혀 품명이 비어 있습니다. 원본의 품명을 입력해 주세요.');
 if(rows.length&&statement&&total===null)warnings.push('문서 합계를 인식하지 못했습니다. 표시된 품목만으로 전체 합계를 확정하지 마세요.');
 if(rows.some(r=>r.review))warnings.push('수량 × 단가와 금액이 다른 품목이 있습니다.');
 if(type==='unknown')warnings.push('문서 종류를 직접 선택해 주세요.');
 if(rows.length&&vat>0&&supply!==null&&rowSum===supply&&total===supply+vat){
  warnings.push('품목 금액이 공급가액 기준입니다. 부가세 '+won(vat)+'을 별도 항목으로 추가할 수 있습니다.');
 }else if(rows.length&&total!==null&&rowSum!==total)warnings.push('품목 합계와 문서 합계가 다릅니다. 직접 확인해 주세요.');
 if(statement&&card)warnings.push('명세서와 카드 결제 표시가 함께 있습니다. 실제 결제 여부를 확인하세요.');
 return {type,paymentMethod,date,total,supply,vat,approval:rawApproval,rows,...supplier,warnings,text:joined,liquor};
}

// Multiple OCR passes can recognize complementary sections. Never replace a
// printed current-day total with the receivables balance, and never manufacture
// missing items from the amount. Only adopt rows whose printed values reconcile.
export function combineStatementReads(primary,secondary,suppliers=[]){
 const a=parseReceipt(primary,suppliers);
 if(a.type!=='statement'||!a.date||!String(secondary||'').trim())return primary;
 const lines=normalize(secondary).split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(0,500);
 const b=parseReceipt('거래명세표\n'+lines.join('\n'),suppliers);
 if(a.liquor||b.liquor){
  if(a.liquor?.valid&&a.supplierName&&a.date)return primary;
  if(a.date&&b.date&&a.date!==b.date||a.supplierName&&b.supplierName&&supplierKey(a.supplierName)!==supplierKey(b.supplierName))return primary;
  const combined=primary+'\n'+lines.join('\n'),c=parseReceipt(combined,suppliers);
  return c.liquor?.valid&&c.date&&c.supplierName?combined:primary;
 }
 if(b.date&&b.date!==a.date||a.total!==null&&b.total!==null&&b.total!==a.total||a.matched&&b.matched&&a.supplierId!==b.supplierId||a.supplierName&&b.supplierName&&supplierKey(a.supplierName)!==supplierKey(b.supplierName))return primary;
 const merchant=a.supplierName||b.supplierName;
 const secondaryFooter=compactStatementFooter(lines);
 const total=a.total!==null?a.total:(b.total>0&&(lines.some(l=>currentLabel.test(l))||secondaryFooter?.total===b.total&&b.rows.length&&b.rows.every(reliableRow)&&b.rows.reduce((n,r)=>n+r.amount,0)===b.total)?b.total:null);
 const start=gridHeader(lines),grid=readGridRows(lines,start>=0?start:0,true);
 // Missing prices can only be derived against an independently observed total.
 // With no printed total, keep exact numbered rows as a partial preview.
 const derived=total>0?readGridRows(lines,start>=0?start:0,true,true):[];
 const valid=rows=>rows.length&&rows.every(reliableRow);
 const reconciles=rows=>valid(rows)&&rows.reduce((n,r)=>n+r.amount,0)===total;
 const oldComplete=total>0&&reconciles(a.rows);
 if(oldComplete&&a.supplierName&&a.total===total)return primary;
 // The two OCR passes can independently contain the printed total and a
 // complete numbered compact table. Reconcile that table against the
 // amount from the other pass even when its own footer was not read.
 const compactFromSecondary=total>0?readCompactStatementRows(lines,total,{i:lines.length}):[];
 const candidates=total>0?[grid,derived,b.rows,compactFromSecondary].filter(reconciles)
 :[grid,...(start<0&&lines.some(l=>/품\s*(?:목|명).*수\s*량.*금\s*액/.test(l))?[b.rows]:[])].filter(valid).sort((x,y)=>y.length-x.length);
 const rows=oldComplete?a.rows:candidates[0];
 if(!rows||total===null&&rows.length<=a.rows.filter(reliableRow).length){
  if(!a.supplierName&&b.matched)return '상호 '+b.supplierName+'\n'+primary;
  return primary;
 }
 // Retain observed data only. A cropped statement can contain fewer rows
 // than the original document, so never synthesize a total from its rows.
 const reference=a.approval||b.approval;
 return ['거래명세표',merchant?'상호 '+merchant:'','거래일자 '+a.date,reference?'문서번호 '+reference:'','품명 단위 수량 단가 금액',...rows.map(r=>r.name+' '+r.unit+' '+r.quantity+' '+r.unitPrice+' '+r.amount),total!==null?'금일합계 '+total:'',rows.some(r=>r.inferredQuantity)?'인식 확인: 일부 수량을 금액 ÷ 단가로 계산':'',rows.some(r=>r.inferredUnitPrice)?'인식 확인: 일부 단가를 금액 ÷ 수량으로 계산':'',rows.some(r=>r.fragmentedRecovery)?'인식 확인: 표의 분리된 행을 재구성':'',rows.some(r=>r.unitUnrecognized)?'인식 확인: 단위 미인식':''].filter(Boolean).join('\n');
}

// Prefer a read that improves actual product recognition, without losing
// an already observed merchant/date/printed total to a more complete-looking
// but contradictory statement read.
export function receiptReadQuality(text,suppliers=[]){
 const r=parseReceipt(text,suppliers),sum=r.rows.reduce((n,x)=>n+x.amount,0),good=r.rows.filter(reliableRow).length;
 return (r.type!=='unknown'?3:0)+(r.date?3:0)+(r.supplierName?2:0)+(r.total>0?2:0)+(r.rows.length?2:0)+Math.min(8,good)*2+(good&&good===r.rows.length&&sum===r.total?5:0)+(good&&!r.rows.some(x=>x.fragmentedRecovery)&&!r.warnings.some(w=>w.includes('줄 순서가 섞여'))?2:0)+(r.supply!==null&&r.vat!==null&&r.supply+r.vat===r.total?3:0);
}
export function receiptReadComplete(text,suppliers=[]){
 const r=parseReceipt(text,suppliers);
 return !!(r.supplierName&&r.date&&r.total>0&&r.rows.length&&r.rows.every(reliableRow)&&r.rows.reduce((n,x)=>n+x.amount,0)===r.total);
}
export function preferReceiptRead(first,other,suppliers=[]){
 if(!String(first||'').trim())return other;
 const merged=combineStatementReads(first,other,suppliers);
 if(merged!==first&&receiptReadQuality(merged,suppliers)>=receiptReadQuality(first,suppliers))first=merged;
 const a=parseReceipt(first,suppliers),b=parseReceipt(other,suppliers);
 if(a.type==='statement'&&(b.type!==a.type||a.date&&a.date!==b.date||a.total!==null&&b.total!==a.total||a.supplierName&&supplierKey(a.supplierName)!==supplierKey(b.supplierName)))return first;
 const ca=receiptReadComplete(first,suppliers),cb=receiptReadComplete(other,suppliers);
 return cb&&!ca||cb===ca&&receiptReadQuality(other,suppliers)>receiptReadQuality(first,suppliers)?other:first;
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
 if(d.type==='card'&&ref&&records.some(r=>r.receiptFundEntryId&&r.date===d.date&&compact(r.receiptReference||'')===ref&&Number(r.receiptDocumentTotal)===d.total))return '같은 카드 승인내역이 이미 등록되었습니다.';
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
  memo:[documentTypes[d.type]+' 인식',r.liquorDetail,String(d.memo||'').trim()].filter(Boolean).join(' · ').slice(0,300),
  receiptDocumentKey:key,receiptLine:i+1,receiptDocumentTotal:d.total,receiptDocumentType:d.type,receiptReference:String(d.approval||'').trim()}));
}
export function canAddReceiptVat(rows,parsed,total){
 return parsed?.vat>0&&parsed?.supply>0&&parsed.supply+parsed.vat===total&&sumRows(rows)===parsed.supply;
}
