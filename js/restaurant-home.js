import {ledgerRange,ledgerHref,monthHeading} from './restaurant-home-range.js?v=home-clean-01';
import {summarizeRestaurant,salesRatio} from './restaurant-statistics-calc.js?v=statistics-01';
import {capitalSummary,operatingSummary} from './restaurant-capital-calc.js?v=capital-01-personal-01';
import {rpc,friendlyError} from './cloud-session.js?v=app-20261018-working-mobile-02';
const $=id=>document.getElementById(id);
const from=$('from'),to=$('to');const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());[from.value,to.value]=ledgerRange(location.search,today);
let rows=null,funds=null,capital=null,financeBusy=false,capitalBusy=false;
const money=n=>n==null?'—':(n===0?0:n).toLocaleString('ko-KR')+'원';
const signed=n=>n==null?'—':(n>0?'+':'')+money(n);
function display(id,n,{change=false,ratio=null}={}){
 const el=$(id);el.textContent=(change?signed(n):money(n))+(n!==null&&ratio!==null?' · '+ratio.toLocaleString('ko-KR',{maximumFractionDigits:1})+'%':'');
 el.classList.toggle('negative',n!==null&&n<0);
}
function renderFinance(){
 const x=capitalSummary(funds,capital,rows,today);
 $('home-personal-row').hidden=!x.personalCount;display('home-personal-balance',x.personalBalance);
 display('home-cash',x.cash);display('home-card-debt',x.cardDebt===null?null:-x.cardDebt);
 const knownDebt=[x.cardDebt,x.purchaseDue,x.expenseDue];
 display('home-total-due',knownDebt.every(n=>n!==null)?-knownDebt.reduce((a,b)=>a+b,0):null);
 display('home-deposit-total',funds?funds.deposits.reduce((n,d)=>n+Number(d.total||0),0):null);
 display('home-cash-after-card',x.cashAfterCard);display('home-purchase-due',x.purchaseDue===null?null:-x.purchaseDue);
 display('home-expense-due',x.expenseDue===null?null:-x.expenseDue);
 display('home-capital-total',capital?.total==null?null:Number(capital.total));
 display('home-capital-initial-deposit',capital?.initial_deposit==null?null:Number(capital.initial_deposit));
 display('home-initial-operating',x.initialOperating);display('home-deposit-paid',x.depositPaid);
 display('home-deposit-due',x.depositDue===null?null:-x.depositDue);
 display('home-cash-change',x.cashChange,{change:true});display('home-after-card-change',x.afterCardChange,{change:true});
 $('home-capital-edit').hidden=!capital?.can_edit;$('home-capital-edit').disabled=financeBusy||capitalBusy;
 const fundsStatus=$('home-funds-status');
 fundsStatus.textContent=financeBusy?'자금장부를 불러오는 중입니다.':!funds?'자금장부 조회 실패 · 손익·투자금 상세에서 새로고침해 주세요.':!rows?'매입·지출 결제정보 조회 중':x.expensePending?'결제 확인 필요 지출 '+x.expensePending+'건은 미지급금에서 제외됩니다.':'';
 fundsStatus.hidden=!fundsStatus.textContent;
 $('home-capital-status').textContent=!capital?(financeBusy?'투자금 기준을 불러오는 중입니다.':'투자금 기준 조회 실패 · 새로고침해 주세요.'):capital.total==null?'기준금액을 등록해 주세요. 실제 잔액에는 반영하지 않습니다.':'초기 운영자금과 현재 장부 잔액의 차이입니다. 추가 입출금·보증금 지급도 영향을 주며, 영업손익은 아닙니다.';
}
async function refreshFinance(){
 if(financeBusy||capitalBusy)return;
 financeBusy=true;funds=null;capital=null;
 $('home-funds-refresh').disabled=true;renderFinance();
 try{
  // Read-only RPC: do not replay a pending fund write from the home page.
  const [f,c]=await Promise.allSettled([rpc('halla_restaurant_funds'),rpc('halla_restaurant_capital')]);
  if(f.status==='fulfilled'&&Array.isArray(f.value?.accounts)&&Array.isArray(f.value?.deposits))funds=f.value;
  if(c.status==='fulfilled'&&c.value&&typeof c.value.revision==='number')capital=c.value;
 }finally{financeBusy=false;$('home-funds-refresh').disabled=false;renderFinance()}
}
$('home-funds-refresh').onclick=()=>location.reload();
$('home-capital-edit').onclick=()=>{
 if(!capital?.can_edit||capitalBusy||financeBusy)return;
 $('home-capital-input').value=capital.total??'';$('home-capital-deposit-input').value=capital.initial_deposit??'';
 $('home-capital-error').textContent='';$('home-capital-dialog').showModal();
};
$('home-capital-cancel').onclick=()=>{if(!capitalBusy)$('home-capital-dialog').close()};
$('home-capital-dialog').addEventListener('cancel',e=>{if(capitalBusy)e.preventDefault()});
$('home-capital-form').onsubmit=async e=>{
 e.preventDefault();if(capitalBusy||financeBusy||!capital?.can_edit)return;
 const total=$('home-capital-input').valueAsNumber,initial_deposit=$('home-capital-deposit-input').valueAsNumber;
 if(!Number.isSafeInteger(total)||!Number.isSafeInteger(initial_deposit)||initial_deposit<0||total<initial_deposit||total>999999999999){
  $('home-capital-error').textContent='총투자금과 초기 보증금 지급액을 확인해 주세요.';return;
 }
 capitalBusy=true;$('home-capital-save').disabled=true;$('home-capital-cancel').disabled=true;
 try{
  capital=await rpc('halla_restaurant_capital',{p_action:'set',p_data:{total,initial_deposit,revision:capital.revision}});
  $('home-capital-dialog').close();
 }catch(error){$('home-capital-error').textContent=friendlyError(error)}
 finally{capitalBusy=false;$('home-capital-save').disabled=false;$('home-capital-cancel').disabled=false;renderFinance()}
};
function syncLedgerLinks(){
 if(!from.value||!to.value||from.value>to.value)return;
 for(const link of document.querySelectorAll('[data-home-ledger]'))link.href=ledgerHref(link.dataset.homeLedger,from.value,to.value);
 $('home-period-title').textContent=monthHeading(from.value,to.value,today);
 $('home-settlement-link').href='restaurant-settlement.html?'+new URLSearchParams({business:'restaurant',year:to.value.slice(0,4)}).toString();
 const url=new URL(location.href);url.searchParams.set('from',from.value);url.searchParams.set('to',to.value);history.replaceState(null,'',url);
}
syncLedgerLinks();
function render(){
 syncLedgerLinks();
 if(!rows||!from.value||!to.value||from.value>to.value)return;
 const s=summarizeRestaurant(rows,[],[],from.value,to.value);

 for(const k of ['gross','purchase','expense'])$('home-'+k).textContent=money(s[k]);
 const operating=operatingSummary(s,rows,from.value,to.value);
 display('home-startup',operating.startup);
 display('home-operating-expense',operating.operatingExpense);
 display('home-operating-result',operating.operatingResult,{ratio:operating.operatingRatio});
 display('home-remaining',s.remaining,{ratio:salesRatio(s.remaining,s.gross)});
 renderFinance();
 $('home-status').textContent='';$('home-status').hidden=true;
}
$('filters').onsubmit=e=>{e.preventDefault();render()};$('refresh').onclick=()=>{if(!rows)return;const dates=rows.map(r=>r.date).filter(Boolean).sort();from.value=dates[0]||today;to.value=dates.at(-1)||today;render()};
void refreshFinance();
try{const db=await import('./db.js?v=app-20261018-working-mobile-02');rows=await db.getTransactions();$('refresh').disabled=false;render();}
catch(error){$('home-status').textContent='자료를 불러오지 못했습니다. 전체메뉴에서 최신 자료를 불러와 주세요.';}

const evidenceButton=$('evidence-scan-open'),evidenceResult=$('evidence-scan-result');
async function evidenceContext(db){
 const [{purchaseSuppliers},{defaultExpenseItems,expenseGroupChoices},{purchaseGroupChoices},records,customers,saved,groups]=await Promise.all([
  import('./restaurant-evidence-recognition.js?v=receipt-layout-recovery-02'),import('./bank-scan-categories.js?v=online-purchase-01'),import('./restaurant-bank-purchase.js?v=category-catalog-01'),db.getTransactions(),db.getCustomers(),db.getCashflowItems(),db.getCashflowGroups()
 ]);
 const suppliers=purchaseSuppliers(customers);
 const parties=[...suppliers,...customers.filter(s=>s.status!=='inactive'&&!s.archived&&/지출/.test(s.type||'')&&!suppliers.some(p=>String(p.id)===String(s.id)))];
 const known=new Map(defaultExpenseItems.map(v=>[v.code,v]));for(const v of saved)if(v.source==='restaurant-expense-items')known.set(v.code,v);
 const items=[...known.values()].filter(v=>!v.archived);
 return {suppliers,parties,customers,records,items,expenseGroups:expenseGroupChoices(groups,items,records),purchaseGroups:purchaseGroupChoices(records),today};
}
evidenceButton.disabled=!rows;
evidenceButton.onclick=async()=>{
 evidenceButton.disabled=true;
 try{
  const [db,{startEvidenceScan},{planEvidenceSave,evidenceTotals}]=await Promise.all([import('./db.js?v=app-20261018-working-mobile-02'),import('./restaurant-evidence-scan.js?v=receipt-layout-recovery-02'),import('./restaurant-evidence-recognition.js?v=receipt-layout-recovery-02')]);
  const context=await evidenceContext(db);evidenceResult.hidden=true;
  startEvidenceScan({...context,save:async d=>{
   const fresh=await evidenceContext(db);const {additions,customer}=planEvidenceSave(d,fresh);
   await db.saveTransactionBatch({add:additions,customers:customer?[customer]:[]});
   const t=evidenceTotals(d.rows);
   let message='증빙 등록 완료 · 매입 '+t.purchase.toLocaleString('ko-KR')+'원 · 지출 '+t.expense.toLocaleString('ko-KR')+'원'+(customer?' · 신규 매입처 '+customer.name+' 등록':'');
   try{
    rows=await db.getTransactions();render();
    if(d.receiptSettlement==='card'&&d.receiptCardKind!=='debit'&&/^\d{4,20}$/.test(String(d.approval||'').trim())){
     try{
      const [{loadFunds,fundWrite},{pendingReceiptLink}]=await Promise.all([import('./restaurant-fund-api.js?v=card-mapping-01'),import('./restaurant-card-import.js?v=pending-02')]);
      const funds=await loadFunds(),link=pendingReceiptLink({...d,documentKey:additions[0]?.receiptDocumentKey},funds,rows);
      if(link){await fundWrite('card_approval_mapped',link);message+=' · 기존 미분류 카드 거래 연결 완료'}
     }catch{message+=' · 카드 자동 연결을 확인하지 못했습니다. 자금관리 미분류 카드에서 확인해 주세요.'}
    }
   }catch{message+=' · 최신 자료를 다시 불러와 합계를 확인해 주세요.'}
   evidenceResult.textContent=message;evidenceResult.hidden=false;void refreshFinance();
  }});
 }catch(e){evidenceResult.textContent='증빙 인식 화면을 열지 못했습니다. '+e.message;evidenceResult.hidden=false}
 finally{evidenceButton.disabled=false}
};
