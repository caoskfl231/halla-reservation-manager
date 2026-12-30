// Suggestions only: a file is never posted without the review and user save.
// Card/interest/fee entries are ordinary fund flows, not new sales or expenses.
export const bankScanTypes={
 sales:'매출처 수금',purchase:'매입처 지불',expense:'지출처 · 지출 등록',
 transfer:'계좌이체·카드 납부',cardReceipt:'카드매출 입금',interest:'이자 입금',fee:'수수료 출금',
 contribution:'공제·적립금',in:'기타 입금',out:'기타 출금'
};
export const bankScanCategories={sales:'매출처',purchase:'매입처',expense:'지출처'};
export function codesForKind(kind){
 return kind==='in'?['cardReceipt','sales','interest','transfer','in']:kind==='out'?['purchase','expense','fee','contribution','transfer','out']:[];
}
export const normalizedParty=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const splitDetail=value=>String(value??'').split(/\s+·\s+/).map(v=>v.trim()).filter(Boolean);
const uniqueDetails=values=>[...new Set(values.flatMap(splitDetail))];
// Only original bank text; do not invent an invoice or purpose.
export function bankScanDescription(row){
 return uniqueDetails([row.name,row.memo]).join(' · ').slice(0,300);
}
const compact=value=>normalizedParty(value).replace(/[·._-]/g,'');
// Exact known Yellow Umbrella bank labels only; avoid guessing other insurance or transfers.
const isYellowUmbrella=name=>/^(?:노란001|노란우산|노란우산공제|노란우산공제부금)$/.test(normalizedParty(name));
export const isContributionMemo=memo=>/^공제·적립금(?: · |$)/.test(String(memo??''));
export function stripContributionMemo(memo){
 return String(memo??'').replace(/^공제·적립금(?: · |$)/,'');
}
export function contributionMemo(memo){
 const detail=stripContributionMemo(memo).trim();
 return [bankScanTypes.contribution,detail].filter(Boolean).join(' · ').slice(0,1000);
}
export function manualFundKind(mode){
 return mode==='card'||mode==='contribution'?'out':mode==='payment'?'transfer':mode;
}

// Only named marketplaces qualify; a generic payment processor is not a shop.
const onlineMarketplaces=new Map([
 ['네이버파이낸셜','네이버쇼핑'],['네이버페이','네이버쇼핑'],['네이버','네이버쇼핑'],['네이버쇼핑','네이버쇼핑'],['네이버스마트스토어','네이버쇼핑'],['스마트스토어','네이버쇼핑'],
 ['쿠팡','쿠팡'],['쿠팡페이','쿠팡'],['당근','당근마켓'],['당근마켓','당근마켓'],['당근페이','당근마켓'],
 ['11번가','11번가'],['g마켓','G마켓'],['지마켓','G마켓'],['gmarket','G마켓'],['옥션','옥션'],['auction','옥션']
]);
export function onlineShoppingItem(row){
 if(row.kind&&row.kind!=='out')return '';
 const details=compact([row.sourceItem,row.sourceCategory,row.memo].filter(Boolean).join(' '));
 if(/카드대금|카드납부|정산|충전|환불|취소|수수료|광고|송금|배달앱|쿠팡이츠/.test(details))return '';
 const name=normalizedParty(row.name).replace(/\(주\)|주식회사/g,'').replace(/[^a-z0-9가-힣]/g,'');
 return onlineMarketplaces.get(name)||'';
}

const explicitIssuer=/^(?:(?:kb)?국민카드|kb카드|신한카드|삼성카드|현대카드|롯데카드|하나카드|비씨카드|bc카드|농협카드|nh카드|우리카드)(?:\d+)?$/i;
const settlementPG=/^(?:코페이|copay|이오스페이먼츠|미로스페이먼츠|kg이니시스|케이지이니시스|토스페이먼츠|나이스페이먼츠|한국정보통신|kicc|ksnet|케이에스넷|스마트로|다날|카카오페이|네이버페이|페이코)(?:\d+)?$/i;
const issuerReference=/^(?:kb(?:국민)?|국민|신한|삼성|현대|롯데|하나|bc|비씨|nh(?:농협)?|농협|우리)\d{3,}$/i;
export function classifyBankRow(row,parties=[]){
 const kind=row.kind,name=normalizedParty(row.name),label=compact(name),memo=compact(row.memo);
 if(!codesForKind(kind).length)return {code:'',reason:'입출금 정보 확인 필요'};
 if(kind==='in'){
  if(/결산이자|예금이자|이자입금/.test(label+memo))return {code:'interest',reason:'은행 적요에서 이자 입금 인식'};
  if(/가맹입금|가맹점대금|카드매출|카드정산|카드대금/.test(label+memo)||explicitIssuer.test(label)||settlementPG.test(label)||(/전자금융/.test(memo)&&issuerReference.test(label))){
   return {code:'cardReceipt',reason:'은행 적요·카드사/PG명으로 정산금 제안'};
  }
 }
 if(kind==='out'&&isYellowUmbrella(row.name))return {code:'contribution',reason:'노란우산 공제부금 제안 · 영업 지출 제외'};
 if(kind==='out'&&/^(?:주식회사|\(주\))?할라(?:축산|정육점|정육)(?:발산점)?$/.test(name))return {code:'purchase',reason:'할라축산 매입처 지불 제안'};
 const allowed=kind==='in'?['sales']:['purchase','expense'];
 const exact=parties.filter(p=>p.name&&normalizedParty(p.name)===name&&allowed.includes(p.category));
 if(exact.length===1)return {code:exact[0].category,reason:'등록된 거래처와 이름 일치'};
 if(kind==='out'&&/수수료/.test(label+memo))return {code:'fee',reason:'은행 적요에서 수수료 출금 제안'};
 return {code:kind,reason:'용도 미확정 · 기타 '+(kind==='in'?'입금':'출금')+'으로 제안'};
}
export function summarizeBankRows(rows){
 const sum=kind=>rows.filter(row=>row.kind===kind).reduce((value,row)=>value+(Number(row.amount)>0?Number(row.amount):0),0);
 return {total:rows.length,in:rows.filter(r=>r.kind==='in').length,out:rows.filter(r=>r.kind==='out').length,
  review:rows.filter(r=>!r.saved&&(!r.ready||r.confirmCategory)).length,
  inAmount:sum('in'),outAmount:sum('out'),selected:rows.filter(r=>r.selected&&!r.saved).length};
}


// A direct item and detail memo are stored in the existing fund memo so they
// are visible in ledger history and remain editable in the normal fund editor.
export function bankScanItem(row){
 return row.code&&row.code!=='expense'?String(row.detailItem??'').trim().slice(0,120):'';
}
// Reuse a saved classification only when all matching records agree.
// Actual transaction descriptions, not merchant/platform names, drive these
// suggestions. Generic transfers, PG payments and mixed vendors remain reviewable.
export function bankPurposeSuggestion(row){
 if(row.kind!=='out')return null;
 const memo=compact([row.sourceItem,row.sourceCategory,row.memo].filter(Boolean).join(' '));
 const party=compact(row.name),text=party+memo;
 const matches=[
  ['인건비','직원급여',/급여|직원월급|직원급료/],
  ['운송·배송비','착불배송비',/착불/],
  ['운송·배송비','택배비',/택배비|배송비|화물운임/],
  ['임대료','월세',/월세|임대료|임차료/],
  ['임대료','상가관리비',/상가관리비|공용관리비/],
  ['공과금','전기요금',/전기요금|전기료|전력요금/],
  ['공과금','수도요금',/수도요금|상하수도요금/],
  ['공과금','도시가스요금',/도시가스요금|가스요금/],
  ['보험료','화재보험',/화재보험료|화재보험/],
  ['보험료','보험료',/보험료/],
  ['법률·세무비','변호사비',/변호사비|법률상담비|소송비/],
  ['차량유지비','주유비',/주유비|유류비/],
  ['차량유지비','주차비',/주차비|주차료/]
 ].filter(([, ,re])=>re.test(memo));
 if(/^한전(?:\(|$)|^한국전력/.test(String(row.name||'').replace(/\s/g,'')))matches.push(['공과금','전기요금']);
 if(/법률사무소|법무법인/.test(party))matches.push(['법률·세무비','변호사비']);
 if(/주유소/.test(party))matches.push(['차량유지비','주유비']);
 const groups=[...new Set(matches.map(v=>v[0]))];
 if(groups.length===0){const item=onlineShoppingItem(row);return item?{group:'인터넷구매',item}:null;}
 if(groups.length!==1)return null;
 return {group:groups[0],item:matches[0][1]};
}
export function bankScanMetadata(row,{parties=[],groups=[],items=[],records=[],entries=[]}={}){
 const base=classifyBankRow(row,parties), groupNames=new Map(groups.flatMap(g=>[[normalizedParty(g.name),g.name],[normalizedParty(g.label),g.name]]));
 const activeGroups=new Set(groups.map(g=>g.name));
 const name=normalizedParty(row.name);
 const history=records.filter(r=>r.category==='expense'&&name&&normalizedParty(r.supplierName)===name&&activeGroups.has(r.expenseGroup));
 const knownItems=items.filter(i=>!i.archived&&activeGroups.has(i.group)&&i.name);
 const sameText=(a,b)=>!!a&&!!b&&normalizedParty(a)===normalizedParty(b);
 const candidates=[row.sourceItem,row.sourceCategory,row.name,...splitDetail(row.memo)].filter(Boolean);
 const matched=knownItems.filter(i=>(i.group!=='인터넷구매'||!!onlineShoppingItem(row))&&candidates.some(v=>sameText(v,i.name)));
 const explicitType=Object.keys(bankScanTypes).find(code=>codesForKind(row.kind).includes(code)&&
  (sameText(row.sourceCategory,bankScanTypes[code])||sameText(row.sourceCategory,code)));
 const explicitGroup=groupNames.get(normalizedParty(row.sourceCategory))||groupNames.get(normalizedParty(row.sourceItem));
 const only=values=>{const set=[...new Set(values.filter(Boolean))];return set.length===1?set[0]:''};
 const partyGroup=only(parties.filter(p=>p.category==='expense'&&name&&normalizedParty(p.name)===name).map(p=>groupNames.get(normalizedParty(p.group))));
 const matchedGroup=only(matched.map(i=>i.group));
 const textGroup=only([row.name,...splitDetail(row.memo)].map(v=>groupNames.get(normalizedParty(v))).filter(g=>g!=='기타'));
 const historicalGroup=only(history.map(r=>r.expenseGroup));
 // Conflicting item and historical classifications must be reviewed.
 const purpose=bankPurposeSuggestion(row);
 const purposeGroup=purpose&&activeGroups.has(purpose.group)?purpose.group:'';
 const suggestedGroup=explicitGroup||only([matchedGroup,textGroup,partyGroup,historicalGroup,purposeGroup]);
 const matchingHistory=history.filter(r=>r.expenseGroup===suggestedGroup);
 const saved=entries.filter(e=>!e.cancelled_at&&name&&e.kind===row.kind&&splitDetail(e.memo).some(v=>normalizedParty(v)===name));
 const previous=only(saved.map(e=>Object.keys(bankScanTypes).find(code=>codesForKind(row.kind).includes(code)&&splitDetail(e.memo)[0]===bankScanTypes[code])).filter(Boolean));
 let code=base.code,reason=base.reason;
 // An explicit application category or unambiguous expense classification
 // may refine "other"; never override a registered supplier or card settlement.
 // A name registered in both purchase and expense ledgers must not
 // be turned into a new expense merely because an item matches.
 const ambiguousParty=row.kind==='out'&&parties.some(p=>p.category==='purchase'&&name&&normalizedParty(p.name)===name)&&base.code!=='purchase';
 if(['in','out'].includes(code)&&!ambiguousParty){
  if(explicitType&& !['purchase','sales','transfer'].includes(explicitType)){code=explicitType;reason='원본 분류에서 제안'}
  else if(row.kind==='out'&&suggestedGroup){code='expense';reason='등록된 지출 분류·항목에서 제안'}
  else if(previous&& !['purchase','sales','expense','transfer','in','out'].includes(previous)){code=previous;reason='동일 거래처의 기존 분류에서 제안'}
 }
 const historicalItem=only(saved.filter(e=>splitDetail(e.memo)[0]===bankScanTypes[code]).map(e=>splitDetail(e.memo).find(v=>v.startsWith('항목: '))?.slice(4)));
 const expenseItem=row.sourceItem||(suggestedGroup?only(matched.filter(i=>i.group===suggestedGroup).map(i=>i.name))||only(matchingHistory.map(r=>r.itemName||r.expenseItemName))||(purposeGroup===suggestedGroup?purpose?.item:''):'');
 return {code,reason,expenseGroup:code==='expense'?suggestedGroup||'':'',expenseItem:code==='expense'?expenseItem||'':'',
  detailItem:code!=='expense'?(row.sourceItem||historicalItem||(code==='contribution'&&isYellowUmbrella(row.name)?'노란우산 공제부금':'')):'',description:bankScanDescription(row)};
}
export function bankScanMemo(row){
 const item=bankScanItem(row);
 return [bankScanTypes[row.code],row.code==='purchase'&&row.purchaseGroup?'매입 구분: '+row.purchaseGroup:'',item?'항목: '+item:'',
  row.code==='expense'&&row.expenseGroup?'지출 구분: '+row.expenseGroup:'',
  row.code==='expense'&&row.expenseItem?'항목: '+row.expenseItem:'',
  ...uniqueDetails([row.name,row.detailMemo,row.memo]),
  row.sourceCategory?'원본 분류: '+row.sourceCategory:''].filter(Boolean).join(' · ').slice(0,1000);
}
// Shared restaurant categories: the manual expense ledger and bank scanner
// use the same defaults. Keep the existing keys and the original ten item IDs.
export const defaultExpenseGroups=['인건비','임대료','공과금','소모품','수수료','통신비','광고비','보험료','장비비','수리비','세금','차량유지비','주류비','음료비','기타','운송·배송비','법률·세무비','복리후생비','위생·방역비','가게투자비','시설인수비','포장비','이자비용','교육비','접대비','인터넷구매'];
export const defaultExpenseItems=[
 ['인건비','직원급여'],['인건비','일당'],['임대료','월세'],['임대료','관리비'],
 ['공과금','전기요금'],['공과금','수도요금'],['공과금','가스요금'],['소모품','세제'],['소모품','휴지'],['소모품','청소용품'],
 ['인건비','퇴직금'],['인건비','4대보험'],
 ['통신비','인터넷'],['통신비','전화'],['통신비','통신요금'],
 ['소모품','위생용품'],['소모품','포장용품'],
 ['수수료','카드수수료'],['수수료','배달앱수수료'],['수수료','은행수수료'],
 ['광고비','네이버 광고'],['광고비','당근 광고'],['광고비','전단지'],
 ['보험료','화재보험'],['보험료','영업배상보험'],
 ['장비비','포스기'],['장비비','테이블오더'],['장비비','장비렌탈'],
 ['수리비','냉장고 수리'],['수리비','에어컨 수리'],['수리비','주방기기 수리'],
 ['세금','부가세'],['세금','지방세'],['세금','원천세'],
 ['차량유지비','주유비'],['차량유지비','주차비'],
 ['주류비','소주'],['주류비','맥주'],['주류비','막걸리'],['주류비','와인'],['주류비','기타 주류'],
 ['음료비','탄산음료'],['음료비','생수'],['음료비','주스'],['음료비','커피'],['음료비','기타 음료'],
 // Append only: stable item IDs are already referenced by saved expenses.
 ['인건비','알바급여'],['인건비','일용직 인건비'],['인건비','상여금'],
 ['임대료','임대료'],['임대료','상가관리비'],['임대료','공용관리비'],
 ['공과금','도시가스요금'],['공과금','상하수도요금'],
 ['보험료','재산보험'],['보험료','자동차보험'],['보험료','사업장보험'],
 ['운송·배송비','착불'],['운송·배송비','착불배송비'],['운송·배송비','택배비착불'],['운송·배송비','택배비'],['운송·배송비','퀵서비스'],['운송·배송비','화물운임'],['운송·배송비','배달대행료'],
 ['법률·세무비','변호사비'],['법률·세무비','법률상담비'],['법률·세무비','소송비'],['법률·세무비','세무기장료'],['법률·세무비','회계비'],
 ['소모품','부탄가스'],['소모품','폭발방지 부탄가스'],['소모품','가스통'],['소모품','잡화'],['소모품','주방소모품'],['소모품','수세미'],['소모품','고무장갑'],['소모품','행주'],['소모품','물티슈'],['소모품','쓰레기봉투'],['소모품','키친타월'],['소모품','감열지'],
 ['포장비','포장용기'],['포장비','비닐봉투'],['포장비','일회용수저'],['포장비','종이컵'],['포장비','배달포장재'],
 ['장비비','주방기구'],['장비비','식기·그릇'],['장비비','냄비·팬'],['장비비','주방칼·가위'],['장비비','조명·전기기구'],['장비비','정수기'],['장비비','음식물 처리기'],['장비비','냉장고·냉동고'],['장비비','제빙기'],['장비비','식기세척기'],['장비비','테이블·의자'],['장비비','중고장비'],
 ['수리비','전기수리'],['수리비','조명수리'],['수리비','배관수리'],['수리비','가스기기 수리'],
 ['가게투자비','간판비'],['가게투자비','인테리어비'],['가게투자비','시설공사비'],['가게투자비','전기공사비'],['가게투자비','조명설치비'],['시설인수비','시설인수비'],
 ['차량유지비','세차비'],['차량유지비','통행료'],['차량유지비','차량수리비'],['차량유지비','자동차검사비'],
 ['복리후생비','직원식대'],['복리후생비','직원간식'],['복리후생비','직원회식'],['복리후생비','직원용 음료'],
 ['위생·방역비','구급약품'],['위생·방역비','위생용품'],['위생·방역비','소독제'],['위생·방역비','방역비'],['위생·방역비','음식물쓰레기 처리비'],
 ['수수료','결제대행 수수료'],['수수료','전자금융수수료'],['수수료','중개수수료'],
 ['광고비','온라인광고'],['광고비','홍보물'],['광고비','명함제작'],
 ['세금','자동차세'],['세금','종합소득세'],['세금','법인세'],
 ['이자비용','대출이자'],['교육비','위생교육비'],['접대비','업무상 식사'],
 ['기타','기타 운영비'],
 ['인터넷구매','네이버쇼핑'],['인터넷구매','쿠팡'],['인터넷구매','당근마켓'],['인터넷구매','11번가'],['인터넷구매','G마켓'],['인터넷구매','옥션'],['인터넷구매','기타 인터넷구매']
].map(([group,name],i)=>({code:'restaurant-expense-default-'+i,group,name,source:'restaurant-expense-items'}));
export function expenseGroupChoices(saved=[],items=[],records=[]){
 const groups=saved.filter(row=>row.source==='restaurant-expense-groups');
 const hidden=new Set(groups.filter(row=>row.archived).map(row=>row.name));
 const names=[...defaultExpenseGroups,...groups.map(row=>row.name),
  ...items.filter(row=>!row.archived).map(row=>row.group),
  ...records.filter(row=>row.category==='expense').map(row=>row.expenseGroup||'기타')];
 return [...new Set(names.filter(name=>name&&!hidden.has(name)))].sort((a,b)=>a.localeCompare(b,'ko'))
  .map(name=>({name,label:groups.find(row=>row.name===name)?.displayName||name}));
}
export function expenseItemSuggestions(group,items=[],records=[]){
 if(!group)return [];
 const known=items.filter(v=>v.group===group&&!v.archived).map(v=>v.name);
 const recorded=records.filter(r=>r.category==='expense'&&(r.expenseGroup||'기타')===group)
  .map(r=>r.itemName||r.expenseItemName);
 return [...new Set([...known,...recorded].filter(name=>name&&name.length<=120))].sort((a,b)=>a.localeCompare(b,'ko'));
}
export function newScannedExpense(row,account,payment,groups=[],items=[]){
 const group=String(row.expenseGroup??'').trim();
 if(!group)throw Error('지출 구분을 선택해 주세요.');
 const label=groups.find(v=>v.name===group)?.label||group;
 const detail=String(row.expenseItem??'').trim();
 const known=items.find(v=>!v.archived&&v.group===group&&v.name===detail);
 return {date:row.date,type:'expense',category:'expense',expenseGroup:group,
  expenseItemCode:known?.code||'',expenseItemName:detail||label,
  itemName:detail||label,supplierName:row.name,amount:row.amount,
  paymentMethod:account.kind==='cash'?'현금':'계좌이체',expensePayments:[payment],
  memo:row.code==='expense'?bankScanMemo(row):uniqueDetails([row.name,row.detailMemo,row.memo]).join(' · '),source:'restaurant-expenses'};
}
