const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const moduleOf=p=>import('data:text/javascript;base64,'+Buffer.from(read(p)).toString('base64'));
const today='2026-12-29';
test('cash, card, deposit and initial operating capital are separate',async()=>{
 const {capitalSummary}=await moduleOf('js/restaurant-capital-calc.js');
 const capital={total:20_000_000,initial_deposit:10_000_000};
 const funds={accounts:[{kind:'bank',balance:1_200_000},{kind:'bank',balance:2_300_000},{kind:'cash',balance:1_500_000},{kind:'card',balance:-1_000_000}],deposits:[{paid:10_000_000,total:20_000_000}]};
 const x=capitalSummary(funds,capital,[],today);
 assert.equal(x.cash,5_000_000);
 assert.equal(x.cardDebt,1_000_000);
 assert.equal(x.cashAfterCard,4_000_000);
 assert.equal(x.depositPaid,10_000_000);
 assert.equal(x.depositDue,10_000_000);
 assert.equal(x.initialOperating,10_000_000);
 assert.equal(x.cashChange,-5_000_000);
 assert.equal(x.afterCardChange,-6_000_000);
 // An internal transfer does not change total cash; a card settlement reduces both cash and debt.
 const transferred={...funds,accounts:funds.accounts.map((a,i)=>({...a,balance:a.balance+(i===0?-100_000:i===1?100_000:0)}))};
 assert.equal(capitalSummary(transferred,capital,[],today).cash,x.cash);
 const paid={...funds,accounts:funds.accounts.map((a,i)=>({...a,balance:a.balance+(i===0?-500_000:i===3?500_000:0)}))};
 assert.equal(capitalSummary(paid,capital,[],today).cashAfterCard,x.cashAfterCard);
 const deposit={...funds,deposits:[{paid:12_000_000,total:20_000_000}]};
 assert.equal(capitalSummary(deposit,capital,[],today).initialOperating,x.initialOperating);
 assert.equal(capitalSummary(null,capital,[],today).cash,null);
 assert.equal(capitalSummary(funds,null,[],today).cashChange,null);
 assert.equal(capitalSummary(funds,capital,null,today).purchaseDue,null);
});
test('known unpaid expenses and supplier balances are shown independently',async()=>{
 const {capitalSummary}=await moduleOf('js/restaurant-capital-calc.js');
 const rows=[{category:'purchase',id:1,date:today,amount:10000,payment:1000,paymentDiscount:1000},{category:'purchase',id:2,date:today,source:'butcher-sales',amount:99999},{category:'expense',date:today,amount:5000,priorPaid:1000,expensePayments:[{amount:2000}]},{category:'expense',date:today,amount:10000}];
 const funds={accounts:[],deposits:[],butcher_receivable:7000,allocations:[{purchase_id:1,amount:3000}]};
 const x=capitalSummary(funds,null,rows,today);assert.equal(x.purchaseDue,12000);assert.equal(x.expenseDue,2000);assert.equal(x.expensePending,1);
});
test('explicit startup expense categories are excluded only from provisional operating result',async()=>{
 const {operatingSummary}=await moduleOf('js/restaurant-capital-calc.js');
 const {summarizeRestaurant}=await moduleOf('js/restaurant-statistics-calc.js');
 const transactions=[{date:today,source:'restaurant-sales',amount:10000},{date:today,category:'purchase',amount:4000},{date:today,category:'expense',expenseGroup:'인건비',amount:2000},{date:today,category:'expense',expenseGroup:'가게투자비',amount:5000},{date:today,category:'expense',expenseGroup:'장비비',amount:500},{date:'2026-11-29',category:'expense',expenseGroup:'시설인수비',amount:90000}];
 const s=summarizeRestaurant(transactions,[],[],today,today);
 const x=operatingSummary(s,transactions,today,today);
 assert.equal(s.remaining,-1500);assert.equal(x.startup,5000);assert.equal(x.operatingExpense,2500);assert.equal(x.operatingResult,3500);assert.equal(x.operatingRatio,35);
});
test('all new dashboard element IDs exist, no balance-changing API used for baseline',()=>{
 const html=read('restaurant-home.html'),js=read('js/restaurant-home.js'),sql=read('docs/restaurant-capital-dashboard.sql');
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size);
 for(const [,id] of js.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),id);
 for(const [,id] of js.matchAll(/display\('([^']+)'/g))assert.ok(ids.includes(id),id);
 assert.ok(sql.includes('OWNER_REQUIRED'));assert.ok(sql.includes('enable row level security'));assert.ok(sql.includes('where id and revision=expected'));
 assert.doesNotMatch(sql,/(insert into|update|delete from)\s+halla_restaurant_private\.(fund_entries|fund_accounts|records)\b/i);
});
