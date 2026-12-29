const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('js/restaurant-funds.js','utf8');
const html=fs.readFileSync('restaurant-funds.html','utf8');
const section=source.slice(source.indexOf('let deposit=null,depositRequest=null;')>=0?source.indexOf('let deposit=null,depositRequest=null;'):source.indexOf('let deposit=null,depositRequest=null,'),source.indexOf('async function deleteAccount(a)'));
function setup(){
 const nodes=new Map(),writes=[],dialogs=[];
 function node(tag,text='',cls=''){
  return {tag,textContent:text,className:cls,children:[],classList:{toggle(){}},value:'',append(...items){this.children.push(...items)},replaceChildren(){this.children=[]},showModal(){dialogs.push(this)},addEventListener(){},reset(){}};
 }
 const $=id=>{if(!nodes.has(id))nodes.set(id,node('id'));return nodes.get(id)};
 const zero={id:'zero',name:'TEST zero',contract_date:'2026-12-12',total:30000,paid:0};
 const paid={id:'paid',name:'TEST paid',contract_date:'2026-12-12',total:30000,paid:15000};
 const ctx={$,el:node,state:{deposits:[zero,paid]},busy:false,won:n=>String(n)+'원',today:()=> '2026-12-29',crypto:{randomUUID:()=> 'request-id'},confirm:()=>true,fillAccountSelect(){},fundWrite:async(action,data)=>{writes.push({action,data});return {deposits:[paid]}},save(form,error,action,data,dialog){writes.push({action,data});},draw(){ctx.drawDeposits()}};
 vm.createContext(ctx);vm.runInContext(section,ctx);
 return {ctx,$,zero,paid,writes,dialogs};
}
test('deposit cards expose edit and delete; paid deletion disabled',()=>{
 const {ctx,$}=setup();ctx.drawDeposits();
 const buttons=row=>row.children.find(n=>n.className==='deposit-card-actions').children;
 const rows=$('deposits').children;
 assert.deepEqual(buttons(rows[0]).map(n=>n.textContent),['추가 지급','수정','삭제']);
 assert.equal(buttons(rows[0])[2].disabled,false);
 assert.equal(buttons(rows[1])[2].disabled,true);
 assert.match(html,/id="deposit-edit-editor"/);
});
test('edit pre-fills contract and preserves expected payment',()=>{
 const {ctx,$,paid,writes}=setup();ctx.openDepositEdit(paid);
 assert.equal($('deposit-edit-total').min,15000);
 assert.equal($('deposit-edit-name').value,paid.name);
 $('deposit-edit-total').value=40000;
 $('deposit-edit-form').onsubmit({preventDefault(){}});
 assert.equal(writes[0].action,'deposit_edit');
 assert.equal(writes[0].data.expected.paid,15000);
 assert.equal(writes[0].data.total,40000);
 assert.equal(writes[0].data.deposit_id,'paid');
});
test('delete refuses paid, sends expected snapshot for unpaid and updates list',async()=>{
 const {ctx,$,zero,paid,writes}=setup();
 await ctx.deleteDeposit(paid);assert.equal(writes.length,0);
 await ctx.deleteDeposit(zero);assert.equal(writes[0].action,'deposit_delete');assert.equal(writes[0].data.expected.paid,0);
 assert.equal($('deposits').children.length,1);
});
