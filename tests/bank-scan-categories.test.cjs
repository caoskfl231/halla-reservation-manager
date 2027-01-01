const {test}=require('node:test');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {classifyBankRow,codesForKind,summarizeBankRows,bankScanTypes,normalizedParty}=require('../js/bank-scan-categories.js');
const personalFunds=require('../js/restaurant-capital-calc.js');
const XLSX=require('../js/vendor/xlsx.full.min.js');
const {readBankSpreadsheet}=require('../js/bank-spreadsheet-parser.js');
const code=(row,parties)=>classifyBankRow(row,parties).code;

test('bank settlement, interest and fee suggestions preserve fund direction without creating revenue',()=>{
 const inRow=(name,memo='')=>({kind:'in',name,memo});
 assert.equal(code(inRow('코페이','전자금융')),'cardReceipt');
 assert.equal(code(inRow('신한12345','전자금융')),'cardReceipt');
 assert.equal(code(inRow('BC-12345','전자금융')),'cardReceipt');
 assert.equal(code(inRow('롯데카드12345','전자금융')),'cardReceipt');
 assert.equal(code(inRow('상대방','가맹입금')),'cardReceipt');
 assert.equal(code(inRow('신한12345','스마트입금')),'in');
 assert.equal(code(inRow('은행','결산이자')),'interest');
 assert.equal(code({kind:'out',name:'은행',memo:'수수료'}),'fee');
 assert.equal(code({kind:'out',name:'삼성12345',memo:'스마트출금'}),'out');
 assert.equal(code({kind:'',name:'코페이',memo:'가맹입금'}),'');
 assert.equal(bankScanTypes.cardReceipt,'카드매출 입금');
 assert.ok(!codesForKind('out').includes('cardReceipt'));
 assert.ok(!codesForKind('in').includes('expense'));
});

test('use exact registered party names, never guess purchase/expense or internal transfer from generic bank labels',()=>{
 const parties=[{name:'드림 FRC',category:'purchase'},{name:'관리 회사',category:'expense'},{name:'단체 고객',category:'sales'}];
 assert.equal(code({kind:'out',name:'드림FRC',memo:'스마트출금'},parties),'purchase');
 assert.equal(code({kind:'out',name:'관리회사',memo:'전자금융'},parties),'expense');
 assert.equal(code({kind:'in',name:'단체고객',memo:'스마트입금'},parties),'sales');
 assert.equal(code({kind:'out',name:'단체고객',memo:'스마트출금'},parties),'out');
 assert.equal(code({kind:'out',name:'할라축산',memo:'스마트출금'},parties),'purchase');
 assert.equal(code({kind:'out',name:'알 수 없는 거래처',memo:'스마트출금'},parties),'out');
 assert.equal(code({kind:'in',name:'알 수 없는 입금처',memo:'전자금융'},parties),'in');
 assert.equal(code({kind:'out',name:'드림FRC',memo:'스마트출금'},[...parties,{name:'드림FRC',category:'expense'}]),'out');
});

test('recognition matches a synthetic legacy bank export with the same column layout',()=>{
 const table=[
  ['은행 거래내역'],[],[],[],[],[],
  ['No','거래일시','보낸분/받는분','출금액(원)','입금액(원)','잔액(원)','내 통장 표시','메모','적요','처리점','구분'],
  [1,'2026.12.20 09:20:30','코페이',0,41000,100000,'','','전자금융','은행',''],
  [2,'2026.12.20 10:20:30','신한12345',0,42000,142000,'','','전자금융','은행',''],
  [3,'2026.12.20 11:20:30','은행',0,40,142040,'','','결산이자','은행',''],
  [4,'2026.12.20 12:20:30','거래처 A',10000,0,132040,'','','스마트출금','은행',''],
  [5,'2026.12.20 13:20:30','은행',500,0,131540,'','','수수료','은행',''],
  [6,'2026.12.20 14:20:30','잔액',0,0,131540,'','','','은행',''],
  [7,'2026.12.20 15:20:30','임의 입금',0,7000,138540,'','','전자금융','은행','']
 ];
 const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(table),'거래내역');
 const rows=readBankSpreadsheet(XLSX,XLSX.write(book,{bookType:'biff8',type:'array'}),'bank.xls').rows;
 assert.deepEqual(rows.map(r=>code(r)),['cardReceipt','cardReceipt','interest','out','fee','in']);
 assert.equal(rows.length,6);
 const data=rows.map(r=>({...r,ready:true,selected:false,confirmCategory:['in','out'].includes(code(r))}));
 assert.deepEqual(summarizeBankRows(data),{total:6,in:4,out:2,review:2,inAmount:90040,outAmount:10500,selected:0});
});

test('summary includes selections from other tabs; saved rows are not selected again or counted as awaiting review',()=>{
 const sample=[
  {kind:'in',amount:2000,ready:true,selected:true},
  {kind:'out',amount:3000,ready:false,selected:false},
  {kind:'out',amount:200,ready:false,selected:false,saved:true},
  {kind:'in',amount:100,ready:true,selected:true,confirmCategory:true},
  {kind:'',amount:900,ready:false,selected:false}
 ];
 assert.deepEqual(summarizeBankRows(sample),{total:5,in:2,out:2,review:3,inAmount:2100,outAmount:3200,selected:2});
});

test('review UI has direction filters, safe bulk selection and final confirmation; card receipt posts a normal deposit',()=>{
 const html=fs.readFileSync('restaurant-funds.html','utf8'),src=fs.readFileSync('js/bank-scan.js','utf8');
 for(const flow of ['all','in','out','review'])assert.match(html,new RegExp('data-flow="'+flow+'"'));
 assert.match(src,/eligible=reviewRows\(\).filter\(r=>matchesFilter\(r\)&&r.ready&&!r.saved\)/);
 assert.match(src,/ready:valid&&!same/);
 assert.match(src,/confirm\(message\)/);
 assert.match(src,/kind:move\?'transfer':r.kind/);
 assert.match(src,/r.code==='expense'\?await expense\(r,a,data\):r.code==='purchase'\?await fundWrite\('bank_purchase',purchasePayload\(r,data\)\):await fundWrite\('post',data\)/);
 assert.match(src,/용도를 확인하지 않은 기타 입출금/);
});

test('direct item and detailed memo are retained in fund memo for other withdrawal and other ordinary categories',()=>{
 const {bankScanItem,bankScanMemo}=require('../js/bank-scan-categories.js');
 assert.equal(bankScanMemo({code:'out',detailItem:'  인건비  ',name:'테스트거래처',detailMemo:'12월분',memo:'스마트출금'}),'기타 출금 · 항목: 인건비 · 테스트거래처 · 12월분 · 스마트출금');
 assert.equal(bankScanMemo({code:'in',detailItem:'운영자금',name:'테스트',memo:'전자금융'}),'기타 입금 · 항목: 운영자금 · 테스트 · 전자금융');
 assert.equal(bankScanMemo({code:'out',detailItem:'  ',name:'테스트',memo:'스마트출금'}),'기타 출금 · 테스트 · 스마트출금');
 assert.equal(bankScanItem({code:'expense',detailItem:'이전 선택의 항목'}),'');
 assert.equal(bankScanMemo({code:'expense',detailItem:'이전 항목',expenseGroup:'보험료',expenseItem:'화재보험',name:'보험사',detailMemo:'12월분'}),'지출처 · 지출 등록 · 지출 구분: 보험료 · 항목: 화재보험 · 보험사 · 12월분');
 assert.equal(bankScanItem({code:'out',detailItem:'가'.repeat(150)}).length,120);
});

test('expense group choices reflect restaurant group master, renamed groups, archived groups, legacy items and history',()=>{
 const {expenseGroupChoices,expenseItemSuggestions}=require('../js/bank-scan-categories.js');
 const saved=[
  {source:'restaurant-expense-groups',name:'보험료',displayName:'보험·세금'},
  {source:'restaurant-expense-groups',name:'소모품',archived:true},
  {source:'other',name:'다른 사업장'}
 ];
 const items=[{group:'수선비',name:'설비 수리'},{group:'소모품',name:'세제'},{group:'삭제항목',name:'삭제',archived:true}];
 const records=[{category:'expense',expenseGroup:'광고비',expenseItemName:'전단지'},{category:'expense',expenseGroup:'수선비',expenseItemName:'냉장고 수리'},{category:'sales',expenseGroup:'매출 전용'}];
 const options=expenseGroupChoices(saved,items,records);
 assert.ok(options.some(v=>v.name==='보험료'&&v.label==='보험·세금'));
 for(const name of ['수수료','기타','수선비','광고비'])assert.ok(options.some(v=>v.name===name),name);
 for(const name of ['소모품','삭제항목','다른 사업장','매출 전용'])assert.ok(!options.some(v=>v.name===name),name);
 assert.deepEqual(expenseItemSuggestions('수선비',items,records),['냉장고 수리','설비 수리']);
});

test('new expense persists custom group, detail, counterparty, memo and linked payment; preserves known code when matching',()=>{
 const {newScannedExpense}=require('../js/bank-scan-categories.js');
 const row={date:'2026-12-21',name:'보험사',expenseGroup:'보험료',expenseItem:'12월 화재보험',detailMemo:'월 보험료',memo:'12:00:00 · 자동이체',amount:38900};
 const payment={id:'test',amount:38900,account:'bank',kind:'bank'};
 const result=newScannedExpense(row,{kind:'bank'},payment,[],[]);
 assert.equal(result.expenseGroup,'보험료');
 assert.equal(result.expenseItemName,'12월 화재보험');
 assert.equal(result.itemName,'12월 화재보험');
 assert.equal(result.supplierName,'보험사');
 assert.equal(result.memo,'보험사 · 월 보험료 · 12:00:00 · 자동이체');
 assert.equal(result.amount,38900);
 assert.equal(result.category,'expense');
 assert.deepEqual(result.expensePayments,[payment]);
 assert.equal(result.paymentMethod,'계좌이체');
 const known=newScannedExpense(row,{kind:'cash'},payment,[],[{group:'보험료',name:'12월 화재보험',code:'legacy-01'}]);
 assert.equal(known.expenseItemCode,'legacy-01');
 assert.equal(known.paymentMethod,'현금');
 assert.throws(()=>newScannedExpense({...row,expenseGroup:''},{kind:'bank'},payment),/지출 구분/);
 const groupOnly=newScannedExpense({...row,expenseItem:''},{kind:'bank'},payment,[{name:'보험료',label:'보험·세금'}]);
 assert.equal(groupOnly.itemName,'보험·세금');
});

test('bank scan separates direct details, new expense categories and existing unpaid expense selection',()=>{
 const src=fs.readFileSync('js/bank-scan.js','utf8');
 assert.match(src,/class="wide scan-entry-item" hidden>항목/);
 assert.match(src,/class="wide scan-detail" hidden>거래명세/);
 assert.match(src,/class="wide scan-expense-name" hidden>지출처명/);
 assert.match(src,/class="wide scan-expense-group" hidden>지출 구분/);
 assert.match(src,/class="wide scan-expense-item" hidden>세부 항목/);
 assert.match(src,/setField\(entryItem,!!code&&code!=='expense'&&code!=='purchase'\)/);
 assert.match(src,/setField\(expenseGroup,isNew,true\)/);
 assert.match(src,/setField\(item,active&&!isNew,true\)/);
 assert.match(src,/db.getCashflowGroups\(\)/);
 assert.match(src,/memo:bankMemoWithClock\(r\)/);
 assert.match(src,/db.addTransaction\(newScannedExpense\(r,a,pay,expenseGroups,items\)\)/);
 assert.match(src,/기존 지출의 미결제액을 초과합니다/);
 assert.match(src,/db.updateTransaction\(updated\)/);
});


test('description and source classification are stored, and original text is not duplicated',()=>{
 const {bankScanMetadata,bankScanMemo}=require('../js/bank-scan-categories.js');
 const row={kind:'out',name:'테스트 상점',memo:'자동이체 · 12월분',sourceCategory:'소모품',sourceItem:'세제'};
 const groups=[{name:'소모품',label:'소모품'}],items=[{name:'세제',group:'소모품'}];
 const info=bankScanMetadata(row,{groups,items});
 assert.equal(info.code,'expense');assert.equal(info.expenseGroup,'소모품');assert.equal(info.expenseItem,'세제');
 assert.equal(info.description,'테스트 상점 · 자동이체 · 12월분');
 assert.equal(bankScanMemo({...row,...info,detailMemo:info.description}), '지출처 · 지출 등록 · 지출 구분: 소모품 · 항목: 세제 · 테스트 상점 · 자동이체 · 12월분 · 원본 분류: 소모품');
});

test('historical expense details are suggested only on agreement and registered supplier takes precedence',()=>{
 const {bankScanMetadata}=require('../js/bank-scan-categories.js');
 const groups=[{name:'공과금',label:'공과금'},{name:'소모품',label:'소모품'}];
 const row={kind:'out',name:'테스트 회사',memo:'자동이체'};
 const records=[{category:'expense',supplierName:'테스트회사',expenseGroup:'공과금',itemName:'전기요금'}];
 const props={groups,records};
 assert.equal(bankScanMetadata(row,props).expenseGroup,'공과금');
 assert.equal(bankScanMetadata(row,props).expenseItem,'전기요금');
 assert.equal(bankScanMetadata(row,{...props,records:[...records,{...records[0],expenseGroup:'소모품'}]}).code,'out');
 assert.equal(bankScanMetadata(row,{...props,parties:[{name:row.name,category:'purchase'}]}).code,'purchase');
 assert.equal(bankScanMetadata({...row,kind:'in'},props).code,'in');
 assert.equal(bankScanMetadata({...row,sourceCategory:'미등록 분류'},{}).code,'out');
});

test('a classified expense retains all bank details in the expense record used by the fund ledger',()=>{
 const {newScannedExpense,bankScanMemo}=require('../js/bank-scan-categories.js');
 const row={code:'expense',name:'테스트 상점',expenseGroup:'공과금',expenseItem:'전기요금',sourceCategory:'공과금',detailMemo:'테스트 상점 · 자동이체',memo:'자동이체',date:'2026-12-24',amount:12345};
 const payment={id:'fake',memo:bankScanMemo(row)};
 const result=newScannedExpense(row,{kind:'bank'},payment);
 assert.equal(result.memo,bankScanMemo(row));assert.equal(result.expenseGroup,'공과금');assert.deepEqual(result.expensePayments,[payment]);
});


test('bank recognition confines scrolling to the middle region and keeps header and save footer outside it',()=>{
 const html=fs.readFileSync('restaurant-funds.html','utf8');
 const css=fs.readFileSync('css/bank-scan.css','utf8');
 const scan=fs.readFileSync('js/bank-scan.js','utf8');
 assert.match(html,/<div id="scan-scroll"[^>]*><fieldset id="scan-fields">/);
 assert.match(html,/<\/fieldset><\/div>\s*<footer><div id="scan-status"/);
 assert.match(css,/#bank-scan\{[^}]*overflow:hidden/);
 assert.match(css,/#bank-scan\[open\]\{display:flex;flex-direction:column/);
 assert.match(css,/#scan-scroll\{[^}]*min-height:0[^}]*overflow-y:auto/);
 assert.match(scan,/\$\('scan-scroll'\)\.scrollTop=0/);
 assert.match(scan,/\['scan-fields','scan-save','scan-run','scan-close'\]/);
});


test('bank selection buttons work without a native select popup; card account available and archived accounts excluded',async()=>{
 const vm=require('node:vm');
 const nodes=new Map();
 function node(tag='',text=''){
  return {tag,textContent:text,value:'',children:[],attrs:{},classList:{toggle(){}},
   addEventListener(){},replaceChildren(...children){this.children=children},
   append(...children){this.children.push(...children)},
   setAttribute(key,value){this.attrs[key]=value},
   focus(){this.focused=true},querySelector(tag){return this.children.find(child=>child.tag===tag)}};
 }
 const document={getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)}};
 const src=fs.readFileSync('js/bank-scan.js','utf8')
  .replace(/^import .*;$/gm,'').replace(/\bexport (async )?function/g,'$1function')
  .replace(/import\.meta\.url/g,'"file:///bank-scan.js"');
 const context=vm.createContext({document,el:node,...personalFunds});
 vm.runInContext(src,context);
 vm.runInContext(`books=[{id:'bank1',name:'테스트국민통장',kind:'bank'},{id:'bank2',name:'테스트신한통장',kind:'bank'},{id:'cash1',name:'테스트현금',kind:'cash'},{id:'card1',name:'카드',kind:'card'},{id:'personal1',name:'개인통장(개인)',kind:'bank'},{id:'archived1',name:'삭제 통장',kind:'bank',archived:true}];mountScanAccounts(books)`,context);
 const choices=document.getElementById('scan-account-choices'),selected=document.getElementById('scan-account'),status=document.getElementById('scan-status');
 assert.deepEqual(choices.children.map(b=>b.textContent),['테스트국민통장','테스트신한통장','테스트현금','카드 · 카드','개인통장(개인) · 보유자금 제외']);
 assert.equal(selected.value,'');
 await document.getElementById('scan-run').onclick();
 assert.match(status.textContent,/장부를 선택하세요/);
 choices.children[1].onclick();
 assert.equal(selected.value,'bank2');
 assert.equal(choices.children[1].attrs['aria-pressed'],'true');
 assert.equal(choices.children[0].attrs['aria-pressed'],'false');
 assert.equal(status.textContent,'');
 choices.children[4].onclick();assert.equal(selected.value,'personal1');assert.match(status.textContent,/식당 보유자금 제외/);
 await document.getElementById('scan-run').onclick();
 assert.match(status.textContent,/엑셀 또는 CSV 파일을 선택해 주세요/);
 choices.children[0].onclick();
 assert.equal(selected.value,'bank1');
 assert.equal(choices.children[1].attrs['aria-pressed'],'false');
 vm.runInContext('busy=true',context);
 choices.children[2].onclick();
 assert.equal(selected.value,'bank1');
 assert.match(fs.readFileSync('restaurant-funds.html','utf8'),/<div id="scan-account-choices" role="group"[^>]*><\/div><input type="hidden" id="scan-account">/);
});


test('shared default expense classifications include liquor and beverages without changing legacy item IDs',()=>{
 const {defaultExpenseGroups,defaultExpenseItems,expenseGroupChoices,expenseItemSuggestions,bankScanMetadata}=require('../js/bank-scan-categories.js');
 for(const group of ['주류비','음료비','통신비','광고비','보험료','장비비','수리비','세금','차량유지비'])assert.ok(defaultExpenseGroups.includes(group),group);
 assert.equal(defaultExpenseItems[0].code,'restaurant-expense-default-0');
 assert.equal(defaultExpenseItems[9].name,'청소용품');
 const groups=expenseGroupChoices([],defaultExpenseItems,[]);
 assert.ok(expenseItemSuggestions('주류비',defaultExpenseItems).includes('소주'));
 assert.ok(expenseItemSuggestions('음료비',defaultExpenseItems).includes('탄산음료'));
 const props={groups,items:defaultExpenseItems};
 assert.equal(bankScanMetadata({kind:'out',name:'테스트 상점',memo:'맥주'},props).expenseGroup,'주류비');
 assert.equal(bankScanMetadata({kind:'out',name:'테스트 상점',memo:'생수'},props).expenseGroup,'음료비');
 assert.equal(bankScanMetadata({kind:'out',name:'테스트 상점',memo:'음료비'},props).expenseGroup,'음료비');
 const purchase={name:'테스트 주류 거래처',category:'purchase'};
 const row={kind:'out',name:purchase.name,memo:'맥주'};
 assert.equal(bankScanMetadata(row,{...props,parties:[purchase]}).code,'purchase');
 assert.equal(bankScanMetadata(row,{...props,parties:[purchase,{...purchase,category:'expense'}]}).code,'out');
 assert.equal(bankScanMetadata({...row,kind:'in'},props).code,'in');
 const archived=expenseGroupChoices([{name:'주류비',source:'restaurant-expense-groups',archived:true}],defaultExpenseItems,[]);
 assert.ok(!archived.some(g=>g.name==='주류비'));
 assert.match(fs.readFileSync('js/restaurant-expenses.js','utf8'),/const names=\[\.\.\.defaultExpenseGroups/);
});


test('purchase payment shows separate classification and editable detail and retains both in linked payment metadata',()=>{
 const {bankScanMemo}=require('../js/bank-scan-categories.js');
 const {purchasePayload}=require('../js/restaurant-bank-purchase.js');
 const row={code:'purchase',name:'테스트 거래처',partyId:'supplier',purchaseGroup:'음료',detailItem:'생수',memo:'스마트출금'};
 const memo=bankScanMemo(row);
 assert.equal(memo,'매입처 지불 · 매입 구분: 음료 · 항목: 생수 · 테스트 거래처 · 스마트출금');
 const data=purchasePayload(row,{memo,bankParty:{category:'purchase',id:'supplier',purchaseGroup:row.purchaseGroup,item:row.detailItem}});
 assert.equal(data.kind,'purchase');assert.equal(data.supplier_id,'supplier');
 assert.equal(data.memo,memo);assert.equal(data.bankParty.purchaseGroup,'음료');assert.equal(data.bankParty.item,'생수');
 const src=fs.readFileSync('js/bank-scan.js','utf8');
 assert.match(src,/class="wide scan-purchase-group" hidden>매입 구분/);
 assert.match(src,/class="wide scan-purchase-item" hidden>세부 항목/);
 assert.match(src,/purchaseGroup:type.value==='purchase'\?chosenPurchaseGroup\(\):''/);
 assert.match(src,/purchaseItemEdited=true/);
 assert.match(src,/purchaseGroup:r.purchaseGroup/);
 assert.match(src,/purchaseDue\(fundState,transactions,String\(p.id\),date.value\)/);
});


test('new purchase mode is an explicit choice with separate registration confirmation',()=>{
 const src=fs.readFileSync('js/bank-scan.js','utf8');
 assert.match(src,/매입 등록 방식<select class="scan-purchase-registration-select"/);
 assert.match(src,/<option value="existing">기존 매입 미지급금 지불<\/option><option value="new">신규 매입·지불 동시 등록/);
 assert.match(src,/setField\(purchaseGroup,active,purchaseRegistration.value==='new'\)/);
 assert.match(src,/if\(receiving\)purchaseRegistration.value='existing'/);
 assert.match(src,/구입|신규 매입 .*실제 매입과 지불로 동시에 등록합니다/);
});

function scanTestHarness(entries=[],failAt=0,accounts=[{id:'bank1',name:'테스트 통장',kind:'bank'}]){
 const vm=require('node:vm'),nodes=new Map(),writes=[],actions=[],confirmations=[],completed=[];
 let live={accounts,entries:[...entries]};
 let fail=failAt;
 function node(tag='',text=''){
  return {tag,textContent:text,value:'',children:[],attrs:{},classList:{toggle(){}},open:false,
   addEventListener(){},replaceChildren(...children){this.children=children},append(...children){this.children.push(...children)},
   setAttribute(key,value){this.attrs[key]=value},focus(){},showModal(){this.open=true},close(){this.open=false;this.onclose?.()},
   querySelectorAll(){return []},querySelector(){return this.children[0]}};
 }
 const document={getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)}};
 const src=fs.readFileSync('js/bank-scan.js','utf8').replace(/^import .*;$/gm,'').replace(/\bexport (async )?function/g,'$1function').replace(/import\.meta\.url/g,'"file:///bank-scan.js"');
 const c=vm.createContext({document,el:node,...personalFunds,normalizedParty,summarizeBankRows,won:n=>n+'원',confirm:m=>{confirmations.push(m);return true},
  loadFunds:async()=>live,validatePurchaseBatch:()=>{},bankScanMemo:r=>r.name,bankScanItem:()=>'',isHallaSupplier:()=>false,hallaSupplier:'halla-butcher',
  fundWrite:async(action,data)=>{if(fail&&writes.length+1===fail)throw Error('테스트 저장 실패');writes.push(data);actions.push(action);live={...live,entries:[...live.entries,data]};return live;}});
 vm.runInContext(src,c);
 const $=id=>document.getElementById(id);
 const makeRow=(id,amount,kind='out',selected=true,date='2026-12-24')=>{
  const info={id,date,amount,kind,name:'테스트 거래',selected,saved:false,excluded:false,ready:true,confirmCategory:false,code:kind,partyId:null};
  const row={info,review(){return {...info,duplicate:vm.runInContext('duplicate',c)(live.entries,info,'bank1')}},setDuplicate(reason){this.reason=reason;if(reason)info.selected=false},exclude(value){info.excluded=value;info.selected=false},select(value){info.selected=value},
   read(){return info.selected?{...info,row}:undefined},done(){info.saved=true;info.selected=false},querySelector(){return {}},scrollIntoView(){}};
  return row;
 };
 return {c,$,makeRow,writes,actions,completed,confirmations,setLive:e=>{live={...live,entries:e}},allowWrites:()=>{fail=0},
  async startManual(code,amount=100000){c.snapshot=live;c.commit=()=>{};c.complete=n=>completed.push(n);c.today=()=>'2027-01-01';c.draft={accountId:'bank1',code,date:'2027-01-01',amount,memo:'테스트'};c.seed=null;vm.runInContext('loadChoices=async()=>{db={};return ""};addRow=r=>{seed=r}',c);await vm.runInContext('startManualCostEntry(snapshot,commit,complete,draft)',c);},
  async start(){c.snapshot=live;c.commit=()=>{};c.complete=n=>completed.push(n);await vm.runInContext('startScan(snapshot,commit,complete)',c);$('scan-account').value='bank1';}};
}

test('duplicate exclusion removes only candidates from this review, supports restoring, and never writes a deletion',async()=>{
 const h=scanTestHarness([{id:'old',account_id:'bank1',date:'2026-12-24',kind:'out',amount:100},
  {id:'cancelled',account_id:'bank1',date:'2026-12-24',kind:'out',amount:400,cancelled_at:'2026-12-24'}]);
 await h.start();
 const a=h.makeRow('a',100),b=h.makeRow('b',200),c=h.makeRow('c',200),d=h.makeRow('d',200,'in'),e=h.makeRow('e',400);
 h.$('scan-list').children=[a,b,c,d,e];
 vm.runInContext('updateCount()',h.c);
 assert.equal(a.reason,'existing');assert.equal(c.reason,'file');assert.equal(d.reason,'');assert.equal(e.reason,'');
 assert.equal(a.info.selected,false);assert.equal(c.info.selected,false);assert.equal(b.info.selected,true);
 assert.equal(h.$('scan-exclude-duplicates').textContent,'중복 의심 2건 제외');
 h.$('scan-exclude-duplicates').onclick();
 assert.equal(a.info.excluded,true);assert.equal(c.info.excluded,true);assert.equal(b.info.excluded,false);
 assert.equal(h.$('scan-in-total').textContent,'200원');assert.equal(h.$('scan-out-total').textContent,'600원');
 assert.equal(h.writes.length,0);
 h.$('scan-restore-duplicates').onclick();
 assert.equal(a.info.excluded,false);assert.equal(c.info.excluded,false);assert.equal(a.info.selected,false);assert.equal(c.info.selected,false);
 assert.equal(h.writes.length,0);
});

test('selected valid transactions save once and the dialog closes even if some unselected rows remain',async()=>{
 const h=scanTestHarness();await h.start();
 const a=h.makeRow('a',100),b=h.makeRow('b',200),c=h.makeRow('c',300,'out',false);
 h.$('scan-list').children=[a,b,c];
 await h.$('scan-save').onclick();
 assert.deepEqual(h.writes.map(r=>r.id),['a','b']);
 assert.deepEqual(h.completed,[2]);assert.equal(h.$('bank-scan').open,false);
 assert.match(h.confirmations.at(-1),/선택하지 않거나 제외한 거래는 저장하지 않습니다/);
});

test('partial failure preserves the review and retry does not re-save the already saved row',async()=>{
 const h=scanTestHarness([],2);await h.start();
 const a=h.makeRow('a',100),b=h.makeRow('b',200);
 h.$('scan-list').children=[a,b];
 await h.$('scan-save').onclick();
 assert.equal(h.$('bank-scan').open,true);assert.equal(a.info.saved,true);assert.equal(b.info.saved,false);
 assert.match(h.$('scan-status').textContent,/1건 저장 후 중단/);
 h.allowWrites();await h.$('scan-save').onclick();
 assert.deepEqual(h.writes.map(r=>r.id),['a','b']);assert.equal(h.$('bank-scan').open,false);
});

test('duplicate found in the latest server snapshot blocks writes and is removable without touching stored records',async()=>{
 const h=scanTestHarness();await h.start();
 const a=h.makeRow('a',100),b=h.makeRow('b',200);h.$('scan-list').children=[a,b];
 h.setLive([{id:'other-session',account_id:'bank1',date:a.info.date,kind:'out',amount:100}]);
 // Model the actual row's preflight snapshot separately from the newest server response.
 a.review=()=>({...a.info,duplicate:vm.runInContext('duplicate(scanEntries, {date:"2026-12-24",kind:"out",amount:100}, "bank1")',h.c)});
 await h.$('scan-save').onclick();
 assert.equal(h.writes.length,0);assert.equal(h.$('bank-scan').open,true);
 assert.equal(a.reason,'existing');assert.equal(a.info.selected,false);
 h.$('scan-exclude-duplicates').onclick();await h.$('scan-save').onclick();
 assert.deepEqual(h.writes.map(r=>r.id),['b']);assert.equal(h.$('bank-scan').open,false);
});

test('duplicate controls stay in the fixed footer and completion appears outside the dialog',()=>{
 const html=fs.readFileSync('restaurant-funds.html','utf8'),src=fs.readFileSync('js/restaurant-funds.js','utf8');
 assert.match(html,/<footer><div id="scan-status"[^>]*><\/div><div id="scan-duplicate-actions" hidden>/);
 assert.match(html,/<p id="scan-result" role="status" hidden>/);
 assert.match(src,/count\+'건 거래 저장 완료'/);
});

test('same bank, date, direction and amount with distinct original seconds can be registered separately; the exact existing transfer is excluded',async()=>{
 const existing={id:'old',account_id:'bank1',date:'2026-11-19',kind:'in',amount:10000000,memo:'기타 입금 · 항목: 투자비 · 테스트 입금자 · 15:44:02 · 모바일'};
 const h=scanTestHarness([existing]);await h.start();
 const old=h.makeRow('repeat',10000000,'in',true,'2026-11-19'),missing=h.makeRow('missing',10000000,'in',true,'2026-11-19');
 old.info.time='15:44:02';missing.info.time='15:43:35';
 h.$('scan-list').children=[old,missing];
 vm.runInContext('updateCount()',h.c);
 assert.equal(old.reason,'existing');assert.equal(missing.reason,'');assert.equal(missing.info.selected,true);
 await h.$('scan-save').onclick();
 assert.deepEqual(h.writes.map(r=>r.id),['missing']);
 assert.equal(h.writes[0].bankParty.transactionTime,'15:43:35');
 assert.match(h.writes[0].memo,/원본 거래시간: 15:43:35/);
 await h.start();
 const again=h.makeRow('again',10000000,'in',true,'2026-11-19');again.info.time='15:43:35';
 h.$('scan-list').children=[again];vm.runInContext('updateCount()',h.c);
 assert.equal(again.reason,'existing');assert.equal(again.info.selected,false);
});

test('same-file equal amounts at different seconds save separately, while identical and imprecise overlapping times stay excluded',async()=>{
 const h=scanTestHarness();await h.start();
 const first=h.makeRow('first',10000000,'in'),second=h.makeRow('second',10000000,'in'),copy=h.makeRow('copy',10000000,'in'),minute=h.makeRow('minute',10000000,'in'),unknown=h.makeRow('unknown',10000000,'in');
 first.info.time='15:43:00';second.info.time='15:43:35';copy.info.time='15:43:35';minute.info.time='15:43:00';minute.info.timePrecision='minute';
 h.$('scan-list').children=[first,second,copy,minute,unknown];vm.runInContext('updateCount()',h.c);
 assert.deepEqual([first.reason,second.reason,copy.reason,minute.reason,unknown.reason],['','','file','file','file']);
 await h.$('scan-save').onclick();
 assert.deepEqual(h.writes.map(r=>r.id),['first','second']);
});

test('legacy minute-only or missing clocks stay conservative, different accounts and cancelled transfers are not duplicates',()=>{
 const h=scanTestHarness();const check=vm.runInContext('duplicate',h.c);
 const r={date:'2026-11-19',kind:'in',amount:10000000,time:'15:43:35'};
 const e={account_id:'bank1',date:r.date,kind:'in',amount:r.amount};
 assert.equal(check([{...e,memo:'기타 입금 · 15:43:00'}],r,'bank1'),true);
 assert.equal(check([{...e,memo:'기타 입금 · 원본 거래시간: 15:43:00'}],r,'bank1'),false);
 assert.equal(check([{...e,memo:'기타 입금 · 15:44:00'}],r,'bank1'),false);
 assert.equal(check([{...e,memo:'수기 입력'}],r,'bank1'),true);
 assert.equal(check([{...e,account_id:'bank2'}],r,'bank1'),false);
 assert.equal(check([{...e,cancelled_at:'2026-12-29'}],r,'bank1'),false);
 assert.equal(check([{...e,kind:'transfer',account_id:'bank2',to_account_id:'bank1',memo:'원본 거래시간: 15:43:35'}],r,'bank1'),true);
});

test('Yellow Umbrella contributions are ordinary fund withdrawals, not new expenses',()=>{
 const {bankScanMetadata,bankScanMemo,contributionMemo,isContributionMemo,stripContributionMemo,manualFundKind,defaultExpenseGroups}=require('../js/bank-scan-categories.js');
 for(const name of ['노란001','노란우산','노란우산공제','노란우산 공제부금']){
  const row={kind:'out',name,memo:'FBS 출금'};
  const meta=bankScanMetadata(row);
  assert.equal(meta.code,'contribution');
  assert.equal(meta.detailItem,'노란우산 공제부금');
  assert.equal(meta.expenseGroup,'');
  assert.match(bankScanMemo({...row,...meta}),/^공제·적립금 · 항목: 노란우산 공제부금/);
  assert.equal(code({...row,kind:'in'}),'in');
 }
 for(const name of ['노란002','삼성화재입금','노란색 상점'])assert.equal(code({kind:'out',name}),'out');
 assert.ok(codesForKind('out').includes('contribution'));
 assert.ok(!codesForKind('in').includes('contribution'));
 assert.ok(!defaultExpenseGroups.includes('공제·적립금'));
 assert.equal(manualFundKind('contribution'),'out');
 const memo=contributionMemo('노란우산 공제부금');
 assert.equal(contributionMemo(memo),memo);
 assert.ok(isContributionMemo(memo));
 assert.equal(stripContributionMemo(memo),'노란우산 공제부금');
 const html=fs.readFileSync('restaurant-funds.html','utf8'),src=fs.readFileSync('js/restaurant-funds.js','utf8');
 assert.match(html,/<option value="contribution">공제·적립금<\/option>/);
 assert.match(src,/const kind=manualFundKind\(mode\)/);
 assert.match(src,/mode==='contribution'\?contributionMemo/);
});

test('matching personal funding deposit uses exact payer, date, amount, full clock and unique active shop entry',async()=>{
 const accounts=[{id:'bank1',name:'개인통장(개인)',kind:'bank'},{id:'shop',name:'식당 통장',kind:'bank'},{id:'personal2',name:'다른 통장(개인)',kind:'bank'}];
 const row={date:'2026-12-24',kind:'out',name:'테스트입금자(할라정육식당',time:'12:34:56',amount:98765};
 const entry={id:'existing',account_id:'shop',date:row.date,kind:'in',amount:row.amount,memo:'기타 입금 · 테스트입금자 · 12:34:56 · 스마트입금'};
 const h=scanTestHarness([entry],0,accounts);await h.start();
 const match=vm.runInContext('exactPersonalFundingDeposit',h.c);
 assert.equal(match([entry],accounts,row,'bank1').id,'existing');
 assert.equal(match([{...entry,memo:'기타 입금 · 다른입금자 · 12:34:56'}],accounts,row,'bank1'),null);
 assert.equal(match([entry],accounts,{...row,time:'12:34',timePrecision:'minute'},'bank1'),null);
 assert.equal(match([entry],accounts,{...row,time:'12:34:57'},'bank1'),null);
 assert.equal(match([entry],accounts,{...row,amount:98766},'bank1'),null);
 assert.equal(match([entry,{...entry,id:'second'}],accounts,row,'bank1'),null);
 assert.equal(match([{...entry,kind:'transfer',to_account_id:'shop'}],accounts,row,'bank1'),null);
 assert.equal(match([{...entry,cancelled_at:row.date}],accounts,row,'bank1'),null);
 assert.equal(match([{...entry,account_id:'personal2'}],accounts,row,'bank1'),null);
 assert.equal(match([entry],accounts,row,'shop'),null);
 const src=fs.readFileSync('js/bank-scan.js','utf8');
 assert.match(src,/const code=manualCost\?r.manualCost:matchedFunding\?'out':/);
 assert.match(src,/else if\(matchedFunding\)entryItem.value=matchedFundingItem/);
 assert.match(src,/식당 잔액은 변하지 않습니다/);
});

test('already posted owner funding deposit blocks a second transfer but allows exactly one personal-side withdrawal',async()=>{
 const accounts=[{id:'bank1',name:'개인통장(개인)',kind:'bank',opening_date:'2026-12-25'},{id:'shop',name:'식당통장',kind:'bank'}];
 const amount=98765,date='2026-12-24',time='12:34:56';
 const entry={id:'existing',account_id:'shop',date,kind:'in',amount,memo:'기타 입금 · 테스트입금자 · '+time+' · 스마트입금'};
 const h=scanTestHarness([entry],0,accounts);await h.start();
 const r=h.makeRow('personal-withdrawal',amount,'out',true,date);
 Object.assign(r.info,{name:'테스트입금자(할라정육식당',time,code:'transfer',other:'shop'});
 h.$('scan-list').children=[r];
 await h.$('scan-save').onclick();
 assert.equal(h.writes.length,0);assert.match(h.$('scan-status').textContent,/동일한 식당 입금이 이미 등록/);
 r.info.code='out';r.info.detailItem='운영자금 투입 (기존 식당 입금 확인)';r.info.other='';
 await h.$('scan-save').onclick();
 assert.equal(h.writes.length,1);
 assert.equal(h.writes[0].kind,'out');assert.equal(h.writes[0].account_id,'bank1');assert.equal(h.writes[0].to_account_id,null);
 assert.ok(h.confirmations.some(m=>m.includes('현재 개인 잔액에 반영되지 않습니다')));
});

test('manual purchase or expense prepares the selected cash account without posting an independent withdrawal',async()=>{
 for(const code of ['purchase','expense']){
  const h=scanTestHarness([],0,[{id:'bank1',name:'매장현금',kind:'cash'}]);
  await h.startManual(code);
  assert.equal(h.$('scan-title').textContent,'매입·지출 등록');
  assert.equal(h.$('scan-account').value,'bank1');
  assert.equal(h.$('scan-book').textContent,'매장현금');
  assert.equal(h.$('scan-filters').hidden,true);
  assert.equal(h.c.seed.manualCost,code);
  assert.equal(h.c.seed.kind,'out');
  assert.equal(h.c.seed.date,'2027-01-01');
  assert.equal(h.c.seed.amount,100000);
  assert.equal(h.c.seed.memo,'테스트');
  assert.equal(h.writes.length,0);
 }
});

test('manual cash purchase dispatches exactly one purchase payment operation, both new purchase and existing debt',async()=>{
 for(const mode of ['new','existing']){
  const h=scanTestHarness([],0,[{id:'bank1',name:'매장현금',kind:'cash'}]);await h.startManual('purchase');
  vm.runInContext('purchasePayload=(r,data)=>({...data,purchaseRegistration:r.purchaseRegistration})',h.c);
  const row=h.makeRow('cash-purchase',100000,'out',true,'2027-01-01');
  Object.assign(row.info,{code:'purchase',purchaseRegistration:mode});
  h.$('scan-list').children=[row];await h.$('scan-save').onclick();
  assert.deepEqual(h.actions,['bank_purchase']);
  assert.equal(h.writes[0].amount,100000);assert.equal(h.writes[0].purchaseRegistration,mode);
  assert.deepEqual(h.completed,[1]);
 }
});

test('manual cash expense uses the expense payment route once and never posts a second withdrawal',async()=>{
 const h=scanTestHarness([],0,[{id:'bank1',name:'매장현금',kind:'cash'}]);await h.startManual('expense');
 h.c.expenseCalls=[];
 vm.runInContext('expense=async(r,a,data)=>{expenseCalls.push({r,a,data});return snapshot}',h.c);
 const row=h.makeRow('cash-expense',50000,'out',true,'2027-01-01');row.info.code='expense';
 h.$('scan-list').children=[row];await h.$('scan-save').onclick();
 assert.equal(h.c.expenseCalls.length,1);
 assert.equal(h.c.expenseCalls[0].a.id,'bank1');
 assert.equal(h.c.expenseCalls[0].data.amount,50000);
 assert.deepEqual(h.actions,[]);assert.deepEqual(h.completed,[1]);
});

test('manual cost registration is available in new entry, not on editing existing withdrawals',()=>{
 const html=fs.readFileSync('restaurant-funds.html','utf8'),src=fs.readFileSync('js/restaurant-funds.js','utf8');
 assert.match(html,/<option value="purchaseCost">매입·지불 등록<\/option>/);
 assert.match(html,/<option value="expenseCost">지출·결제 등록<\/option>/);
 assert.match(src,/if\(isManualCost\(option.value\)\)\{option.disabled=!!e;option.hidden=!!e;/);
 assert.match(src,/if\(isManualCost\(mode\)\)\{void openManualCostRegistration\(mode\);return\}/);
});

test('one compact recognition selector shows only the selected input and clears input on changing methods',async()=>{
 const h=scanTestHarness();await h.start();
 const method=h.$('scan-method'),paste=h.$('scan-paste-text');
 assert.equal(method.value,'file');
 assert.equal(h.$('scan-upload').hidden,false);
 assert.equal(h.$('scan-paste-panel').hidden,true);
 method.value='photo';method.onchange({target:method});
 assert.equal(h.$('scan-files').multiple,true);
 assert.match(h.$('scan-files').accept,/image\/\*/);
 method.value='paste';method.onchange({target:method});
 assert.equal(h.$('scan-upload').hidden,true);
 assert.equal(h.$('scan-paste-panel').hidden,false);
 paste.value='2026-12-30 대영주류 출금 299,200원';paste.oninput({target:paste});
 assert.equal(vm.runInContext('pasted',h.c),paste.value);
 method.value='file';method.onchange({target:method});
 assert.match(h.confirmations.at(-1),/현재 입력한 자료를 지웁니다/);
 assert.equal(paste.value,'');assert.equal(vm.runInContext('pasted',h.c),'');
 assert.equal(h.$('scan-files').multiple,false);assert.equal(h.$('scan-paste-panel').hidden,true);
 assert.equal(h.writes.length,0);
});

test('unstructured pasted lines auto-classify only labelled amounts, not trailing balances',()=>{
 const h=scanTestHarness();
 const parse=vm.runInContext('parsePastedLines',h.c);
 const rows=parse('2026-12-30 11:11:11 대영주류 출금 299,200원\n2026-12-31 12:00:00 테스트 거래 0 1,000,000');
 assert.equal(rows[0].kind,'out');assert.equal(rows[0].amount,299200);
 assert.equal(rows[1].kind,'');assert.equal(rows[1].amount,'');
 assert.match(rows[1].memo,/원본 확인 필요/);
});

test('pasted data is sent to the local sheet parser and not image OCR',async()=>{
 const h=scanTestHarness();await h.start();
 h.c.today=()=>'2027-01-01';h.c.pasteReads=[];h.c.seed=[];
 vm.runInContext('readSpreadsheet=async input=>{pasteReads.push(input);return {rows:[{date:"2026-12-30",name:"대영주류",kind:"out",amount:299200}],skipped:0}};loadChoices=async()=>"";addRow=r=>seed.push(r)',h.c);
 const method=h.$('scan-method');method.value='paste';method.onchange({target:method});
 const ta=h.$('scan-paste-text');ta.value='거래일자\t출금액\t입금액\t거래처명\n2026-12-30\t299,200\t0\t대영주류';ta.oninput({target:ta});
 await h.$('scan-run').onclick();
 assert.equal(h.c.pasteReads.length,1);assert.equal(h.c.pasteReads[0].pastedText,ta.value);
 assert.equal(h.c.seed.length,1);assert.equal(h.$('scan-review').hidden,false);
 assert.equal(h.writes.length,0);
});
