const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {isPersonalFundAccount,fundAccountTotals}=require('../js/restaurant-capital-calc.js');
const read=path=>fs.readFileSync(require('node:path').join(__dirname,'..',path),'utf8');
const won=n=>Number(n||0).toLocaleString('ko-KR')+'원';
function el(tag,text='',cls=''){
 const classes=new Set(cls.split(/\s+/).filter(Boolean));
 return {tag,textContent:text,children:[],classList:{contains:cls=>classes.has(cls),toggle:(cls,on)=>on?classes.add(cls):classes.delete(cls)},append(...nodes){this.children.push(...nodes)}};
}
function snippet(file,from,to){
 const src=read(file),start=src.indexOf(from),end=src.indexOf(to,start);
 assert.ok(start>=0&&end>start);return src.slice(start,end);
}
function run(code,context){return vm.runInNewContext(code,context)}
test('card list and total display actual signed balances without changing source balances',()=>{
 const accounts=[{kind:'bank',balance:1533351},{kind:'card',balance:-1654920},{kind:'card',balance:0},{kind:'card',balance:12345}];
 const render=snippet('js/restaurant-funds.js',"const amount=el('span','','fund-account-amount');","  front.append(icon,name,amount);");
 const expected=[['1,533,351원',false,undefined],['-1,654,920원',true,'미결제금'],['0원',false,'미결제금'],['12,345원',false,'선납금']];
 for(let i=0;i<accounts.length;i++){
  const a=accounts[i];const amount=run(render+'\namount',{a,won,el,Number,isPersonalFundAccount});
  assert.equal(amount.children[0].textContent,expected[i][0]);
  assert.equal(amount.children[0].classList.contains('negative'),expected[i][1]);
  assert.equal(amount.children[1]?.textContent,expected[i][2]);
 }
 const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,el('strong'));return nodes.get(id)};
 run(snippet('js/restaurant-funds.js','const {cash:available,cardDebt:debt}=fundAccountTotals',' const pending=state.pending_cards'),{state:{accounts},won,$,fundAccountTotals});
 assert.equal($('fund-available').textContent,'1,533,351원');
 assert.equal($('fund-debt').textContent,'-1,654,920원');
 assert.equal($('fund-debt').classList.contains('negative'),true);
 assert.deepEqual(accounts.map(a=>a.balance),[1533351,-1654920,0,12345]);
});
test('supplier balances display liability, zero, credit, and unavailable distinctly',()=>{
 const f=snippet('js/restaurant-purchases.js','function displayAmount(n)','function renderOverview()');
 for(const [n,text] of [[24800,'-24,800원'],[0,'0원'],[-10000,'10,000원'],[null,'—']])
  assert.equal(run(f+'\ndisplayAmount(n)',{money:won,n}),text);
});
test('expense outstanding balances and overpayments are distinguished while paid amount remains positive',()=>{
 const f=snippet('js/restaurant-expenses.js','function amountCell(row)','function readPayments()');
 for(const [paid,label,red] of [[0,'미지급 -90,000원',true],[90000,'미지급 0원',false],[100000,'초과 10,000원',false]]){
  const row={amount:90000,expensePayments:[{amount:paid}]};
  const cell=run(f+'\namountCell(row)',{row,element:el,money:won,paidAmount:()=>paid,paidUnlinked:()=>0});
  assert.equal(cell.textContent,'90,000원');
  assert.equal(cell.children[0].textContent,'결제 '+won(paid));
  assert.equal(cell.children[1].textContent,label);
  assert.equal(cell.children[1].classList.contains('negative'),red);
 }
});
test('deposit outstanding display keeps the committed and paid amounts unchanged',()=>{
 const node=el('strong'),nodes=new Map([['deposit-remaining',node],['deposit-amount',{value:15000000}],['deposit-total',{value:30000000}],['deposit-mode',{value:'opening'}],['deposit-account',{closest:()=>({})}]]);
 const f=snippet('js/restaurant-funds.js','function updateDeposit(){','function openDeposit(');
 run(f+'\nupdateDeposit()',{won,$:id=>nodes.get(id),deposit:null});
 assert.equal(node.textContent,'-15,000,000원');
 assert.equal(node.classList.contains('negative'),true);
 assert.equal(nodes.get('deposit-amount').max,30000000);
 assert.equal(nodes.get('deposit-amount').value,15000000);
});

test('purchase overview shows period purchase and dated payment history while retaining supplier balance detail',()=>{
 const html=read('restaurant-purchases.html'),js=read('js/restaurant-purchases.js');
 const overview=html.slice(html.indexOf('<div id="purchase-overview">'),html.indexOf('<section id="supplier-detail"'));
 assert.match(overview,/조회기간 매입 합계/);assert.match(overview,/id="period-payment-total"/);assert.match(overview,/id="purchase-month-breakdown"/);assert.match(overview,/id="inactive-suppliers"/);assert.match(overview,/조회기간 거래처/);assert.doesNotMatch(overview,/전체 거래기간 기준 · 매입처별 미지급금/);
 assert.doesNotMatch(overview,/overview-paid|overview-due|지불·할인 합계/);
 assert.doesNotMatch(js,/overview-paid|overview-due/);
 assert.match(html,/id="detail-paid"/);assert.match(html,/id="detail-due"/);
 assert.match(js,/period.due>0\?' negative':''/);
 const code=snippet('js/restaurant-purchases.js',' const periodDue=funds?',' const openDates=');
 for(const [funds,amount,expected,red] of [[{},24800,'-24,800원',true],[{},0,'0원',false],[null,0,'—',false]]){
  const node=el('strong');run(code,{funds,shown:[],sum:()=>amount,due:()=>0,displayAmount:n=>n===null?'—':won(-n),$:()=>node});
  assert.equal(node.textContent,expected);assert.equal(node.classList.contains('negative'),red);
 }
});

test('expense overview shows only spending when paid and red negative outstanding when owed',()=>{
 const html=read('restaurant-expenses.html'),js=read('js/restaurant-expenses.js');
 assert.doesNotMatch(html,/id="paid-total"/);assert.doesNotMatch(js,/\$\('paid-total'\)/);
 assert.match(html,/id="expense-due-row" hidden/);assert.match(html,/#expense-due-row\[hidden\]\{display:none!important\}/);
 const code=snippet('js/restaurant-expenses.js','function paidAmount(row)','function amountCell(row)');
 const paid={amount:100000,expensePayments:[{amount:100000}]};
 const unpaid={amount:50000,expensePayments:[]},priorPaid={amount:50000,priorPaid:50000,expensePayments:[]};
 const excess={amount:1000,expensePayments:[{amount:51000}]},unknown={amount:5000};
 for(const [rows,amount,visible,pending] of [[[paid,priorPaid],'0원',false,false],[[paid,unpaid],'-50,000원',true,false],[[unpaid,excess],'-50,000원',true,false],[[paid,unknown],'0원',false,true]]){
  const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,el('strong'));return nodes.get(id)};
  run(code+'\nrenderPaymentSummary(rows)',{rows,$,money:won});
  assert.equal($('expense-due-row').hidden,!visible);
  assert.equal($('due-total').textContent,amount);assert.equal($('due-total').classList.contains('negative'),visible);
  assert.equal($('unconfirmed').hidden,!pending);
 }
});
