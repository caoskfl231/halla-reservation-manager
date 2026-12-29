const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('js/restaurant-funds.js','utf8');
const page=fs.readFileSync('restaurant-funds.html','utf8');
const css=fs.readFileSync('css/restaurant-funds-tabs.css','utf8');
test('external supplier payment has a dedicated editable form and linked sales remain protected',()=>{
 assert.match(source,/edit\.disabled=busy\|\|\(e\.kind==='purchase'&&e\.linked_source!=='supplier-payment'\)/);
 assert.match(source,/if\(e\.linked_source==='supplier-payment'&&!deleting\)\{openSupplierPayment\(e\);return;\}/);
 assert.match(page,/id="supplier-payment-editor"/);
 assert.match(source,/fundWrite\('supplier_payment_edit',data\)/);
});
test('daily and history details use centered scrollable dialogs instead of bottom sheets',()=>{
 assert.match(css,/:is\(#ledger-day,#history-panel\)\{margin:auto;position:fixed;inset:0;/);
 assert.match(css,/:is\(#ledger-day,#history-panel\)>\.view-content\{flex:1 1 auto;min-height:0;overflow-y:auto/);
 assert.doesNotMatch(css,/margin:auto auto 0;position:fixed;inset:auto 0 0/);
});
test('allocated purchase keeps original payment fields and rejects lowering below paid',()=>{
 const js=fs.readFileSync('js/restaurant-purchases.js','utf8');
 assert.match(js,/linked\?'매입 수정':'수정·지불'/);
 assert.match(js,/purchase-paid'\)\.readOnly=linked/);
 assert.match(js,/if\(amount<paid\(editing\)\)/);
 assert.match(js,/row=\{\.\.\.editing,date:row\.date,itemGroup:row\.itemGroup,itemName:row\.itemName,unit:row\.unit,quantity:row\.quantity,unitPrice:row\.unitPrice,amount:row\.amount,memo:row\.memo\}/);
});
