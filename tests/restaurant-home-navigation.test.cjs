const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const load=()=>import('data:text/javascript;base64,'+Buffer.from(read('js/restaurant-home-range.js')).toString('base64'));
test('the home period link preserves the exact range on each ledger page',async()=>{
 const {ledgerRange,ledgerHref,monthHeading}=await load(),today='2026-12-30';
 for(const f of ['sales','purchases','expenses']){
  const href=ledgerHref('restaurant-'+f+'.html','2026-11-01','2026-11-30');
  assert.deepEqual(ledgerRange(href.split('?')[1],today),['2026-11-01','2026-11-30']);
  assert.match(read('js/restaurant-'+f+'.js'),/ledgerRange\(location.search,/);
  assert.match(read('restaurant-'+f+'.html'),/\.js\?v=home-clean-01/);
 }
 assert.deepEqual(ledgerRange('?from=2026-02-30&to=2026-12-01',today),['2026-12-01',today]);
 assert.deepEqual(ledgerRange('?from=2026-12-27&to=2026-12-01',today),['2026-12-01',today]);
 assert.deepEqual(ledgerRange('?from=2024-02-29&to=2024-02-29',today),['2024-02-29','2024-02-29']);
 assert.equal(monthHeading('2026-11-01','2026-11-30',today),'월별 영업현황');
 assert.equal(monthHeading('2026-12-01',today,today),'월별 영업현황');
 assert.equal(monthHeading('2026-12-27',today,today),'기간별 영업현황');
});
test('home keeps the cash, three ledger totals, and separate debt and deposit disclosure headings visible',()=>{
 const html=read('restaurant-home.html'),js=read('js/restaurant-home.js');
 assert.match(html,/<a class="home-hero home-cash-hero"[^>]+restaurant-funds\.html/);
 assert.match(html,/<summary>[^\n]*미지급금[^\n]*id="home-total-due"/);
 assert.match(html,/<summary>[^\n]*임대보증금[^\n]*id="home-deposit-total"[^\n]*id="home-deposit-due"/);
 for(const [name,id] of [['sales','gross'],['purchases','purchase'],['expenses','expense']])
  assert.match(html,new RegExp('<a data-home-ledger="restaurant-'+name+'\\.html"[^>]*>[^\\n]*id="home-'+id+'"'));
 assert.match(js,/knownDebt=\[x.cardDebt,x.purchaseDue,x.expenseDue\]/);
 assert.match(js,/ledgerHref\(link.dataset.homeLedger,from.value,to.value\)/);
 assert.match(html,/<details[^>]+home-more-fold[^>]*>/);
 assert.match(html,/id="evidence-scan-open"/);
});
