const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const url=src=>'data:text/javascript;base64,'+Buffer.from(src).toString('base64');
const today='2027-01-01';
const records=[
 {id:'s1',date:'2026-11-26',source:'restaurant-sales',amount:1000000,paymentMethod:'카드'},
 {id:'p1',date:'2026-11-26',category:'purchase',supplierId:'dream',supplierName:'드림',itemName:'식자재',amount:384300},
 {id:'e1',date:'2026-11-27',category:'expense',expenseGroup:'인건비',amount:120000},
 {id:'initial',date:'2026-11-27',category:'expense',expenseGroup:'가게투자비',amount:800000},
 {id:'s2',date:'2026-12-05',source:'restaurant-sales',amount:2000000},
 {id:'p2',date:'2026-12-05',category:'purchase',supplierId:'dream',supplierName:'드림',amount:400000},
 {id:'p3',date:'2026-12-05',category:'purchase',source:'butcher-sales',supplierName:'정육점',amount:200000},
 {id:'expense',date:'2026-12-05',category:'expense',expenseGroup:'관리비',amount:100000},
 {id:'2027',date:'2027-01-01',source:'restaurant-sales',amount:100000},
 {id:'future',date:'2027-01-02',source:'restaurant-sales',amount:99999999},
 {id:'transfer',date:'2026-12-01',kind:'transfer',amount:10000000},
 {id:'bad-date',date:'2026-02-30',source:'restaurant-sales',amount:4000000}
];
const groups=[{source:'restaurant-expense-groups',name:'관리비',displayName:'관리·유지비'}];
const moduleOf=p=>import(url(read(p)));
const load=()=>import(url(read('js/restaurant-settlement-calc.js')
 .replace('./restaurant-statistics-calc.js?v=statistics-01',url(read('js/restaurant-statistics-calc.js')))
 .replace('./restaurant-capital-calc.js?v=capital-01-personal-01',url(read('js/restaurant-capital-calc.js')))));

test('annual totals use the same homepage calculation and exclude transfers; startup stays separate',async()=>{
 const {settlementYear,settlementYears}=await load();
 const {summarizeRestaurant}=await moduleOf('js/restaurant-statistics-calc.js');
 const {operatingSummary}=await moduleOf('js/restaurant-capital-calc.js');
 const history=records.filter(r=>r.id!=='bad-date');
 const result=settlementYear(records,[],groups,2026,today);
 const expected=summarizeRestaurant(history,[],groups,'2026-01-01','2026-12-31');
 const op=operatingSummary(expected,history,'2026-01-01','2026-12-31');
 for(const k of ['gross','purchase','expense','remaining'])assert.equal(result[k],expected[k]);
 for(const k of ['startup','operatingExpense','operatingResult','operatingRatio'])assert.equal(result[k],op[k]);
 assert.equal(result.startup,800000);assert.equal(result.purchase,984300);assert.equal(result.gross,3000000);
 assert.equal(result.expense,1020000);assert.equal(result.operatingResult,1795700);
 assert.deepEqual(settlementYears(records,today),[2027,2026]);
 for(const k of ['gross','purchase','expense','startup','operatingExpense','operatingResult','remaining','count'])assert.equal(result.months.reduce((n,m)=>n+m[k],0),result[k]);
 assert.equal(result.months.length,12);assert.equal(result.months[0].count,0);
});

test('current year only shows elapsed months and caps current month at today; leap year and invalid periods',async()=>{
 const {settlementYear,settlementMonthRange,settlementYearRange,settlementYears,settlementSelection}=await load();
 const current=settlementYear(records,[],[],2027,today);
 assert.equal(current.months.length,1);assert.equal(current.to,today);assert.equal(current.gross,100000);
 assert.deepEqual(settlementMonthRange(2024,2,today),['2024-02-01','2024-02-29']);
 assert.equal(settlementMonthRange(2027,2,today),null);
 assert.equal(settlementYearRange(2028,today),null);
 assert.deepEqual(settlementSelection('?year=2027&month=12',[2027,2026],today),{year:2027,month:null});
 assert.deepEqual(settlementSelection('?year=2026&month=11',[2027,2026],today),{year:2026,month:11});
 assert.deepEqual(settlementSelection('?year=2050',[2027,2026],today),{year:2027,month:null});
 assert.deepEqual(settlementYears([],today),[2027]);
 assert.equal(settlementYear([],[],[],2027,today).operatingRatio,null);
});

test('monthly and daily records, supplier and expense breakdowns reconcile to summaries',async()=>{
 const {settlementYear,settlementDays}=await load();
 const result=settlementYear(records,[],groups,2026,today),dec=result.months[11],nov=result.months[10];
 assert.equal(nov.gross,1000000);assert.equal(nov.purchase,384300);assert.equal(nov.expense,920000);assert.equal(nov.remaining,-304300);assert.equal(nov.operatingResult,495700);
 assert.deepEqual(dec.suppliers.map(x=>[x.name,x.amount]),[['드림',400000],['할라축산',200000]]);
 assert.deepEqual(dec.expenses,[['관리·유지비',100000]]);
 const days=settlementDays(nov,[],groups);
 assert.deepEqual(days.map(x=>x.from),['2026-11-27','2026-11-26']);
 assert.equal(days[0].operatingResult,-120000);assert.equal(days[0].remaining,-920000);
 for(const k of ['gross','purchase','expense','startup','operatingResult','remaining','count'])assert.equal(days.reduce((n,m)=>n+m[k],0),nov[k]);
 assert.equal(result.suppliers.find(x=>x.name==='드림').amount,784300);
 assert.equal(result.suppliers.reduce((sum,x)=>sum+x.amount,0),result.purchase);
});

test('settlement route is restaurant-only and opens from the shared menu, not the home dashboard',()=>{
 const html=read('restaurant-settlement.html'),home=read('restaurant-home.html'),shell=read('js/restaurant-shell.js');
 const src=read('js/restaurant-settlement.js');
 assert.match(html,/id="settlement-year"/);assert.match(html,/id="settlement-months"/);assert.match(html,/id="settlement-days"/);
 assert.doesNotMatch(home,/home-settlement-link|restaurant-settlement\.html/);
 assert.doesNotMatch(read('js/restaurant-home.js'),/home-settlement-link|restaurant-settlement\.html/);
 assert.match(home,/restaurant-shell\.js\?v=settlement-01/);
 assert.match(shell,/월별·연도별 결산','restaurant-settlement\.html/);
 assert.match(src,/db\.getTransactions\(\)/);
 assert.doesNotMatch(src,/db\.(?:add|update|delete|save)\w*\(/);
 const context={URL,location:{href:'https://example.com/halla-reservation-manager/restaurant-settlement.html?year=2026',pathname:'/halla-reservation-manager/restaurant-settlement.html',replace(){throw Error('settlement redirected')}},localStorage:{getItem(){return 'butcher'},setItem(){}},history:{replaceState(){}}};
 vm.runInNewContext(read('js/business-context.js').replace(/\bexport /g,'')+'\nif(business!=="restaurant")throw Error("wrong business");',context);
});

test('select a historic year, drill into its month and daily entries, and open exact date-range ledger links',async()=>{
 const helpers=await load(),range=await moduleOf('js/restaurant-home-range.js'),nodes=new Map();
 function node(tag='',text='',cls=''){
  return {tag,textContent:text,className:cls,children:[],attrs:{},value:'',hidden:false,disabled:false,
   append(...children){this.children.push(...children)},replaceChildren(...children){this.children=children},setAttribute(k,v){this.attrs[k]=String(v)}};
 }
 const document={getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)},createElement:node};
 const $=id=>document.getElementById(id);
 const location={href:'https://example.com/restaurant-settlement.html?business=restaurant&year=2026',get search(){return new URL(this.href).search}};
 const history={pushState(_a,_b,href){location.href=String(href)},replaceState(_a,_b,href){location.href=String(href)}};
 const context=vm.createContext({...helpers,ledgerHref:range.ledgerHref,business:'restaurant',document,Option:function(text,value){return {...node('option',text),value}},
  Intl:{DateTimeFormat:function(){return {format:()=>today}}},URL,URLSearchParams,location,history,window:{addEventListener(){},scrollTo(){}},
  stubDb:{getTransactions:async()=>records,getItems:async()=>[],getCashflowGroups:async()=>groups}, console});
 const source=read('js/restaurant-settlement.js').replace(/^import .*;$/gm,'').replace("const db=await import('./db.js?v=app-20261018-working-mobile-02');","const db=stubDb;");
 await vm.runInContext('(async()=>{'+source+'})()',context);
 assert.equal($('settlement-status').hidden,true);
 assert.equal($('settlement-year').value,'2026');assert.equal($('settlement-months').children.length,12);
 $('settlement-months').children[10].onclick();
 assert.equal($('settlement-year-view').hidden,true);assert.equal($('settlement-month-view').hidden,false);
 assert.equal($('settlement-month-title').textContent,'2026년 11월');
 const cards=$('settlement-month-summary').children;
 assert.match(cards[0].href,/restaurant-sales\.html.*from=2026-11-01&to=2026-11-30/);
 assert.match(cards[1].href,/restaurant-purchases\.html.*from=2026-11-01&to=2026-11-30/);
 const days=$('settlement-days').children;assert.equal(days.length,2);
 assert.match(days[0].children[1].children.at(-1).href,/restaurant-expenses\.html.*from=2026-11-27&to=2026-11-27/);
 $('settlement-back').onclick();assert.equal($('settlement-year-view').hidden,false);
 $('settlement-year').onchange({target:{value:'2027'}});assert.equal($('settlement-months').children.length,1);
 assert.match($('settlement-year-range').textContent,/2027\.01\.01 ~ 2027\.01\.01/);
 assert.equal($('settlement-year-summary').children[0].children[1].textContent,'100,000원');
});

test('monthly overview is a closed native disclosure, preserving the existing month list and drill-down',()=>{
 const html=read('restaurant-settlement.html');
 const fold=html.match(/<details id="settlement-month-fold" class="settlement-fold">([\s\S]*?)<\/details>/);
 assert.ok(fold);
 assert.match(fold[1],/^<summary>월별 상세 내역<\/summary>/);
 assert.match(fold[1],/id="settlement-months"/);
 assert.match(html,/<details class="settlement-fold"><summary>연도별 합계 비교<\/summary>/);
 assert.match(html,/<details class="settlement-fold"><summary>연간 매입처·지출구분 상세<\/summary>/);
});
