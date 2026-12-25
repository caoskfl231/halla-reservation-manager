// Shared restaurant ledger dialog and row composition. Existing record handlers remain bound to their nodes.
export function ledgerView({id,title,content,footer=[],onClose}){
 const d=document.createElement('dialog');d.id=id;d.className='ledger-view';d.setAttribute('aria-labelledby',id+'-title');
 const header=document.createElement('header');header.className='ledger-view-header';const back=document.createElement('button');back.type='button';back.className='ledger-back';back.setAttribute('aria-label','뒤로');back.textContent='‹';
 const h=document.createElement('h2');h.id=id+'-title';h.textContent=title;const close=document.createElement('button');close.type='button';close.className='ledger-close';close.setAttribute('aria-label','닫기');close.textContent='×';
 header.append(back,h,close);const body=document.createElement('div');body.className='ledger-view-content';body.append(...content.filter(Boolean));d.append(header,body);
 if(footer.length){const foot=document.createElement('footer');foot.className='ledger-view-actions';foot.append(...footer.filter(Boolean));d.append(foot)}
 back.onclick=close.onclick=()=>d.close();d.addEventListener('close',()=>onClose?.());document.body.append(d);return d;
}
const $=id=>document.getElementById(id);
export function installLedgerUI(page){
 if(!['restaurant-sales.html','restaurant-purchases.html','restaurant-expenses.html','restaurant-funds.html'].includes(page))return;
 document.body.classList.add('ledger-common');
 if(page==='restaurant-funds.html')return;
 const summary=document.querySelector(page==='restaurant-sales.html'?'.sales-totals':page==='restaurant-expenses.html'?'.heading-total':'.purchase-sums');
 summary?.classList.add('ledger-summary');
 document.querySelectorAll('.purchase-sums').forEach(el=>el.classList.add('ledger-summary'));
 for(const d of document.querySelectorAll('dialog:not(.app-menu):not(.restaurant-period-dialog)'))if(d.querySelector('form'))d.classList.add('ledger-editor');
 const heading=document.querySelector('main .period-heading');
 const period=heading?.querySelector('.restaurant-period-controls');
 const navigation=document.querySelector('.app-header > .period-navigation');
 function showPeriod(d){
  if(period)d.querySelector('.ledger-view-header h2').after(period);
  if(navigation)d.querySelector('.ledger-view-header').append(navigation);
 }
 function restorePeriod(){if(period)heading.append(period);if(navigation)document.querySelector('.app-header').append(navigation)}
 if(page==='restaurant-purchases.html'){
  const detail=$('supplier-detail');if(!detail)return;
  const add=$('purchase-add'),back=$('supplier-back');back.hidden=true;
  if(period)detail.querySelector('.filter-panel').hidden=true;
  const d=ledgerView({id:'supplier-view',title:'매입처 거래내역',content:[detail],footer:[$('purchase-scan'),add],onClose:()=>{if(!detail.hidden)back.click();}});
  const observer=new MutationObserver(()=>{if(!detail.hidden&&!d.open){showPeriod(d);d.querySelector('h2').textContent=$('supplier-title').textContent;d.showModal()}else if(detail.hidden){restorePeriod();if(d.open)d.close();}});
  observer.observe(detail,{attributes:true,attributeFilter:['hidden']});
  $('supplier-title').hidden=true;return;
 }
 const main=document.querySelector('main'),filter=$('filters')?.closest('.filter-panel'),meta=main?.querySelector('.list-meta'),rows=$('rows'),empty=$('empty'),add=$('add');
 if(!main||!filter||!meta||!rows||!add)return;
 const list=rows.closest('.purchase-list')||rows;
 const sales=page==='restaurant-sales.html';
 const nav=sales?document.querySelector('.app-bottom-nav'):null;
 const marker=document.createComment('ledger summary position');
 summary?.before(marker);
 const d=ledgerView({id:'transaction-view',title:sales?'매출내역':'지출내역',content:[filter,meta,list,empty],footer:[add],onClose:()=>{
  if(nav)document.body.append(nav);
  if(!sales&&summary)marker.after(summary);
  restorePeriod();
  main.dispatchEvent(new Event(sales?'sale-close':'expense-close'));
 }});
 if(period&&sales)filter.hidden=true;
 main.addEventListener(sales?'sale-open':'expense-open',event=>{
  if(sales){
   d.querySelector('h2').textContent=event.detail+'매출';
   if(nav)d.append(nav);
  }else if(summary)d.querySelector('.ledger-view-content').prepend(summary);
  showPeriod(d);
  d.showModal();
 });
}
