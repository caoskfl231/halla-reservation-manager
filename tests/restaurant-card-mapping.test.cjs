const {test}=require('node:test'),assert=require('node:assert/strict');
const {mappedAccount,routeCardRows}=require('../js/restaurant-card-mapping.js');
const accounts=[{id:'card-a',kind:'card',name:'신용1'},{id:'card-b',kind:'card',name:'신용2'},{id:'bank',kind:'bank'},{id:'old',kind:'card',archived:true}];
const maps=[{last4:'9889',account_id:'card-a',kind:'card'},{last4:'3818',account_id:'card-a',kind:'card'},{last4:'1234',account_id:'card-b',kind:'card'},{last4:'5678',account_id:'bank',kind:'bank'},{last4:'3333',account_id:'old',kind:'card'}];
const make=(last4)=>({cardLast4:last4,amount:1000,kind:'out'});
test('two numbers can use same ledger, third uses another ledger in one file',()=>{
 const r=routeCardRows(['9889','3818','1234','9889'].map(make),maps,accounts);
 assert.deepEqual(r.ready.map(x=>x.cardAccountId),['card-a','card-a','card-b','card-a']);
 assert.equal(r.ready.reduce((s,x)=>s+x.amount,0),4000);
});
test('unknown, archived, invalid and debit cards are never routed as credit',()=>{
 const r=routeCardRows(['0000','3333','','5678','9889'].map(make),maps,accounts,new Set(['9889']));
 assert.equal(r.ready.length,0);assert.equal(r.unmapped.length,2);assert.equal(r.invalid.length,1);assert.equal(r.debit.length,1);assert.equal(r.excluded.length,1);
 assert.equal(mappedAccount('9889',maps,[{id:'card-a',kind:'bank'}]),null);
});
test('no inferred mapping from chosen account or only one card account',()=>{
 assert.equal(routeCardRows([make('9889')],[],[accounts[0]]).unmapped.length,1);
});
test('first import asks for missing mapping, second import routes both without selection',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const {cardGroups}=require('../js/restaurant-card-import.js');
 const personalFunds=require('../js/restaurant-capital-calc.js');
 const nodes=new Map(),routed=[],writes=[],state={accounts,entries:[],card_mappings:[]};
 function node(tag='',text=''){
  return {tag,textContent:text,value:'',children:[],hidden:false,attrs:{},classList:{toggle(){}},
   addEventListener(){},replaceChildren(...c){this.children=c},append(...c){this.children.push(...c)},add(o){this.children.push(o)},setAttribute(k,v){this.attrs[k]=v},focus(){}};
 }
 const document={getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)},createTextNode:s=>s};
 const rows=['9889','3818'].map((last4)=>({...make(last4),source:'cardApproval',date:'2026-12-26',name:'테스트',cardReference:'12345678'}));
 const context=vm.createContext({document,el:node,...personalFunds,Option:function(text,value){this.text=text;this.value=value},cardGroups,mappedAccount,routeCardRows,
  won:n=>String(n),today:()=> '2026-12-27',confirm:()=>true,loadFunds:async()=>state,
  fundWrite:async(action,data)=>{writes.push({action,data});for(const m of data.mappings)state.card_mappings.push({last4:m.last4,account_id:m.account_id,kind:'card'});return state},routed,rows,state});
 const src=fs.readFileSync('js/bank-scan.js','utf8').replace(/^import .*;$/gm,'').replace(/\bexport (async )?function/g,'$1function').replace(/import\.meta\.url/g,'"file:///bank-scan.js"');
 vm.runInContext(src,context);
 vm.runInContext("books=state.accounts;fundState=state;files=[{name:'approval.xls'}];readSpreadsheet=async()=>({rows});loadChoices=async()=>'';addRow=r=>routed.push(r);reviewRows=()=>[];updateCount=()=>{};stage=()=>{};",context);
 await document.getElementById('scan-run').onclick();
 assert.equal(writes.length,0);assert.equal(routed.length,0);
 assert.match(document.getElementById('scan-status').textContent,/새 카드 끝번호/);
 vm.runInContext("cardMapControls[0].select.value='card-a';cardMapControls[1].select.value='card-b';",context);
 await document.getElementById('scan-run').onclick();
 assert.equal(writes.length,1);assert.equal(writes[0].action,'card_map');
 assert.deepEqual(routed.map(r=>r.cardAccountId),['card-a','card-b']);
 routed.length=0;
 vm.runInContext("cardSheet=null;cardMapControls=[];$('scan-card-mappings').hidden=true;$('scan-account').value='';",context);
 await document.getElementById('scan-run').onclick();
 assert.equal(writes.length,1);assert.deepEqual(routed.map(r=>r.cardAccountId),['card-a','card-b']);
});
