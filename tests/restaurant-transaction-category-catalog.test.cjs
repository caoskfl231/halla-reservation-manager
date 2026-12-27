const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {defaultExpenseGroups,defaultExpenseItems,expenseGroupChoices,expenseItemSuggestions,bankScanMetadata}=require('../js/bank-scan-categories.js');
const {purchaseGroupChoices,purchaseItemSuggestions}=require('../js/restaurant-bank-purchase.js');
const {cardCategory,merchantKey,pendingCardRows,cardPossibleGenericReceipt}=require('../js/restaurant-card-import.js');
const choices=expenseGroupChoices([],defaultExpenseItems,[]);
const props={groups:choices,items:defaultExpenseItems};
test('bank and card operating expense categories and detailed items are available',()=>{
 for(const [group,item] of [['운송·배송비','택배비착불'],['법률·세무비','변호사비'],['소모품','부탄가스'],['장비비','조명·전기기구'],['장비비','주방기구'],['장비비','음식물 처리기'],['장비비','정수기'],['가게투자비','간판비'],['시설인수비','시설인수비'],['위생·방역비','구급약품'],['복리후생비','직원식대'],['차량유지비','주유비'],['보험료','화재보험'],['임대료','임대료']]){
  assert.ok(defaultExpenseGroups.includes(group),group);assert.ok(expenseItemSuggestions(group,defaultExpenseItems,[]).includes(item),item);
 }
 assert.equal(defaultExpenseItems[0].code,'restaurant-expense-default-0');
 assert.equal(defaultExpenseItems[9].name,'청소용품');
 assert.equal(new Set(defaultExpenseItems.map(i=>i.code)).size,defaultExpenseItems.length);
});
test('explicit bank descriptions match categories and uncertain counterparties remain unclassified',()=>{
 for(const [r,group,item] of [
  [{name:'테스트직원',memo:'테스트직원급여 · 스마트출금'},'인건비','직원급여'],
  [{name:'테스트운송',memo:'테스트운송착불 · 스마트출금'},'운송·배송비','착불배송비'],
  [{name:'테스트법률사무소',memo:'스마트출금'},'법률·세무비','변호사비'],
  [{name:'한전(테스트)',memo:'스마트출금'},'공과금','전기요금'],
  [{name:'테스트임대',memo:'테스트임대월세 · 스마트출금'},'임대료','월세']
 ]){const v=bankScanMetadata({...r,kind:'out'},props);assert.equal(v.code,'expense',r.name);assert.equal(v.expenseGroup,group);assert.equal(v.expenseItem,item)}
 for(const name of ['테스트송금인','KICC(서울시현장)','전자상거래PG'])assert.equal(bankScanMetadata({name,kind:'out',memo:'스마트출금'},props).code,'out');
 assert.equal(bankScanMetadata({kind:'in',name:'테스트직원',memo:'급여'},props).code,'in');
});
test('all mixed card industries have safe review choices and no invented purpose',()=>{
 for(const [sourceCategory,group] of [['주유소','차량유지비'],['주방기구점','장비비'],['조명 전기기구점','장비비'],['일반잡화판매점','소모품'],['농.수.축협직판장','식자재']]){
  assert.equal(cardCategory({sourceCategory,name:'테스트업체'}).group,group);
 }
 for(const sourceCategory of ['전자상거래PG','전자상거래오픈마켓','편의점','약국','휴게음식점','슈퍼마켓']){
  const v=cardCategory({sourceCategory,name:'테스트업체'});assert.equal(v.type,'');assert.ok(v.reason);
 }
});
test('purchase catalog includes actual food types and existing history',()=>{
 for(const [g,item] of [['면·육수','냉면육수'],['조미료·소스','겨자분'],['가공·냉동식품','부산어묵'],['음료','스프라이트'],['음료','옥수수차'],['주류','맥주']]){
  assert.ok(purchaseGroupChoices().includes(g),g);assert.ok(purchaseItemSuggestions(g).includes(item),item);
 }
 const rows=[{category:'purchase',itemGroup:'직접구분',itemName:'직접품목',supplierId:'one'}];
 assert.ok(purchaseGroupChoices(rows).includes('직접구분'));
 assert.ok(purchaseItemSuggestions('직접구분',rows,[],'one').includes('직접품목'));
});
test('card review has explicit group choice, direct group and detail picker; shared catalogs in receipts and bank',()=>{
 const s=fs.readFileSync('js/bank-scan.js','utf8'),c=s.slice(s.indexOf('function addCardRow('),s.indexOf('function remaining('));
 for(const k of ['매입 세부 구분','지출 세부 구분','직접 입력·새 구분','세부 항목 선택','purchaseItemSuggestions','expenseItemSuggestions','groupIsValid','chosenGroup()'])assert.ok(c.includes(k),k);
 assert.match(c,/group:matched\?'':chosenGroup\(\)/);
 assert.match(fs.readFileSync('js/restaurant-home.js','utf8'),/purchaseGroups:purchaseGroupChoices\(records\)/);
});
test('online card form defaults to expense, allows changes to purchase and saves real group/detail',()=>{
 const vm=require('node:vm'),{cardApprovalKey,cardReceiptCandidates,cardDuplicate}=require('../js/restaurant-card-import.js'),{normalizedParty}=require('../js/bank-scan-categories.js');
 const nodes=new Map();
 function node(tag='',text=''){
  return {tag,textContent:text,value:'',children:[],dataset:{},checked:false,hidden:false,disabled:false,classList:{add(){},toggle(){}},
   append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c;this.value=c[0]?.value||''},add(o){this.children.push(o)},get options(){return this.children},get selectedOptions(){return this.children.filter(o=>o.value===this.value)},get firstChild(){return this.children[0]},setAttribute(){},addEventListener(){}};
 }
 const document={getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)},createTextNode:s=>({textContent:s})};
 const ctx=vm.createContext({document,el:node,Option:function(text,value){this.text=text;this.value=value},crypto:{randomUUID:()=> 'fake-id'},
  cardApprovalKey,cardReceiptCandidates,cardDuplicate,cardCategory,merchantKey,pendingCardRows,cardPossibleGenericReceipt,normalizedParty,purchaseGroupChoices,purchaseItemSuggestions,expenseItemSuggestions,hallaSupplier:'halla-butcher',won:n=>String(n),today:()=> '2026-12-27',choices,defaultExpenseItems});
 const s=fs.readFileSync('js/bank-scan.js','utf8').replace(/^import .*;$/gm,'').replace(/\bexport (async )?function/g,'$1function').replace(/import\.meta\.url/g,'"file:///bank-scan.js"');
 vm.runInContext(s,ctx);
 vm.runInContext("updateCount=()=>{};db={};books=[{id:'credit',kind:'card',opening_date:'2026-12-01',name:'테스트카드'}];expenseGroups=choices;items=defaultExpenseItems;addCardRow({name:'네이버파이낸셜(주)',sourceCategory:'전자상거래오픈마켓',cardAccountId:'credit',cardLast4:'0001',cardReference:'12345678',date:'2026-12-26',kind:'out',amount:1000})",ctx);
 const row=document.getElementById('scan-list').children[0],field=label=>row.children.find(x=>x.tag==='label'&&x.firstChild?.textContent===label).children[1];
 const mode=field('등록 방식'),check=row.children[0].children[0];
 assert.equal(mode.value,'expense');assert.equal(check.checked,false);
 assert.equal(field('지출 세부 구분').value,'인터넷구매');
 assert.equal(field('거래명세 / 세부 항목 직접 수정').value,'네이버쇼핑');
 const g=field('지출 세부 구분');g.value='운송·배송비';g.onchange();
 const itemChoice=field('세부 항목 선택 (선택사항)');assert.ok(itemChoice.options.some(o=>o.value==='택배비착불'));
 itemChoice.value='택배비착불';itemChoice.onchange();check.checked=true;assert.equal(row.read().group,'운송·배송비');assert.equal(row.read().item,'택배비착불');
 mode.value='purchase';mode.onchange();const pg=field('매입 세부 구분');assert.equal(pg.value,'');
 pg.value='__direct_group__';pg.onchange();field('세부 구분 직접 입력').value='새 매입 구분';field('세부 구분 직접 입력').oninput();field('매입처').value='new';field('매입처').onchange();
 field('거래명세 / 세부 항목 직접 수정').value='새 품목';check.checked=true;assert.equal(row.read().group,'새 매입 구분');assert.equal(row.read().item,'새 품목');
 vm.runInContext("list.replaceChildren();fundState={pending_cards:[]};addCardRow({name:'테스트PG',sourceCategory:'전자상거래PG',cardAccountId:'credit',cardLast4:'0001',cardReference:'12345679',date:'2026-12-26',kind:'out',amount:1000})",ctx);
 const pending=document.getElementById('scan-list').children[0],pfield=label=>pending.children.find(x=>x.tag==='label'&&x.firstChild?.textContent===label).children[1];
 assert.equal(pfield('등록 방식').value,'pending');pending.children[0].children[0].checked=true;assert.equal(pending.read().mode,'pending');
 vm.runInContext("list.replaceChildren();fundState={pending_cards:[{id:'existing-pending',account_id:'credit',approval:{name:'테스트PG',industry:'전자상거래PG',last4:'0001',reference:'12345679',date:'2026-12-26',amount:1000}}]};scanEntries=[{id:'existing-pending',account_id:'credit',date:'2026-12-26',kind:'out',amount:1000,memo:'[카드승인:0001:2026-12-26:12345679:1000]'}];pendingCardRows(fundState).forEach(addCardRow)",ctx);
 const reviewed=document.getElementById('scan-list').children[0],rfield=label=>reviewed.children.find(x=>x.tag==='label'&&x.firstChild?.textContent===label).children[1];
 const rm=rfield('등록 방식');assert.ok(!rm.options.some(o=>o.value==='pending'));rm.value='expense';rm.onchange();
 const rg=rfield('지출 세부 구분');rg.value='소모품';rg.onchange();reviewed.children[0].children[0].checked=true;
 assert.equal(reviewed.read().id,'existing-pending');assert.equal(reviewed.read().mode,'expense');assert.equal(reviewed.read().group,'소모품');
});

test('specific online marketplaces are proposed for bank and card without inventing actual products',()=>{
 const cases=[['네이버파이낸셜(주)','네이버쇼핑'],['㈜쿠팡','쿠팡'],['당근페이','당근마켓'],['11번가(주)','11번가'],['G마켓','G마켓'],['옥션','옥션']];
 for(const [name,item] of cases){
  const row={kind:'out',name,sourceCategory:'전자상거래PG'};
  const card=cardCategory(row),bank=bankScanMetadata(row,props);
  assert.equal(card.type,'expense',name);assert.equal(card.group,'인터넷구매');assert.equal(card.item,item);
  assert.equal(bank.code,'expense');assert.equal(bank.expenseGroup,'인터넷구매');assert.equal(bank.expenseItem,item);
  assert.ok(expenseItemSuggestions('인터넷구매',defaultExpenseItems).includes(item));
 }
 assert.ok(expenseItemSuggestions('인터넷구매',defaultExpenseItems).includes('기타 인터넷구매'));
});
test('unidentified processors, ads, food delivery, fees and nonpurchase flows do not get online shopping defaults',()=>{
 for(const name of ['KICC(서울시현장)','KG이니시스','전자상거래PG','네이버광고','쿠팡이츠','당근 광고']){
  const row={kind:'out',name,sourceCategory:'전자상거래PG'};
  assert.notEqual(cardCategory(row).group,'인터넷구매');
  assert.notEqual(bankScanMetadata(row,props).expenseGroup,'인터넷구매');
 }
 for(const memo of ['카드대금 납부','정산','충전','수수료','환불','광고비']){
  const row={kind:'out',name:'쿠팡',memo};
  assert.notEqual(cardCategory(row).group,'인터넷구매');
  assert.notEqual(bankScanMetadata(row,props).expenseGroup,'인터넷구매');
 }
 assert.notEqual(bankScanMetadata({kind:'in',name:'쿠팡'},props).expenseGroup,'인터넷구매');
 assert.notEqual(cardCategory({kind:'in',name:'쿠팡'}).group,'인터넷구매');
});
