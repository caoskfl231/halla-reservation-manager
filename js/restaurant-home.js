import {summarizeRestaurant,salesRatio} from './restaurant-statistics-calc.js?v=statistics-01';
const $=id=>document.getElementById(id);
const from=$('from'),to=$('to');const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());from.value=today.slice(0,7)+'-01';to.value=today;
let rows=null;
function render(){
 if(!rows||!from.value||!to.value||from.value>to.value)return;
 const s=summarizeRestaurant(rows,[],[],from.value,to.value);
 const money=n=>n.toLocaleString('ko-KR')+'원';
 for(const k of ['gross','purchase','expense'])$('home-'+k).textContent=money(s[k]);
 const ratio=salesRatio(s.remaining,s.gross);
 $('home-remaining').textContent=money(s.remaining)+' · '+(ratio===null?'—':ratio.toLocaleString('ko-KR',{maximumFractionDigits:1})+'%');
 $('home-remaining').classList.toggle('negative',s.remaining<0);
 $('home-status').textContent='';$('home-status').hidden=true;
}
$('filters').onsubmit=e=>{e.preventDefault();render()};$('refresh').onclick=()=>{if(!rows)return;const dates=rows.map(r=>r.date).filter(Boolean).sort();from.value=dates[0]||today;to.value=dates.at(-1)||today;render()};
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
   evidenceResult.textContent=message;evidenceResult.hidden=false;
  }});
 }catch(e){evidenceResult.textContent='증빙 인식 화면을 열지 못했습니다. '+e.message;evidenceResult.hidden=false}
 finally{evidenceButton.disabled=false}
};
