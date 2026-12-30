// Cash position and operating performance are deliberately independent.
const amount=value=>{const n=Number(value);return Number.isFinite(n)?n:0};
const sum=(rows,fn)=>rows.reduce((n,row)=>n+fn(row),0);
const startupGroups=new Set(['가게투자비','시설인수비']);

export function capitalSummary(funds,capital,transactions,today){
 const accounts=Array.isArray(funds?.accounts)?funds.accounts:null;
 const deposits=Array.isArray(funds?.deposits)?funds.deposits:null;
 const hasCapital=capital?.total!=null&&capital?.initial_deposit!=null;
 const cash=accounts&&sum(accounts.filter(a=>a.kind!=='card'),a=>amount(a.balance));
 const cardDebt=accounts&&sum(accounts.filter(a=>a.kind==='card'),a=>Math.max(0,-amount(a.balance)));
 const cashAfterCard=cash===null?null:cash-cardDebt;
 const depositPaid=deposits&&sum(deposits,d=>amount(d.paid));
 const depositDue=deposits&&sum(deposits,d=>Math.max(0,amount(d.total)-amount(d.paid)));
 const initialOperating=hasCapital?amount(capital.total)-amount(capital.initial_deposit):null;
 const cashChange=cash===null||initialOperating===null?null:cash-initialOperating;
 const afterCardChange=cashAfterCard===null||initialOperating===null?null:cashAfterCard-initialOperating;
 let purchaseDue=null,expenseDue=null,expensePending=null;
 if(accounts&&Array.isArray(transactions)){
  // Same payment/discount and allocation rules as the purchase ledger.
  const alloc=new Map();
  for(const a of funds.allocations||[])alloc.set(String(a.purchase_id),(alloc.get(String(a.purchase_id))||0)+amount(a.amount));
  purchaseDue=sum(transactions.filter(r=>r.category==='purchase'&&r.date<=today&&r.source!=='butcher-sales'),r=>Math.max(0,amount(r.amount)-amount(r.payment)-amount(r.paymentDiscount)-(alloc.get(String(r.id))||0)))+Math.max(0,amount(funds.butcher_receivable));
  expenseDue=0;expensePending=0;
  for(const r of transactions.filter(r=>r.category==='expense'&&r.date<=today)){
   if(!Array.isArray(r.expensePayments)){expensePending++;continue}
   expenseDue+=Math.max(0,amount(r.amount)-amount(r.priorPaid)-sum(r.expensePayments,p=>amount(p.amount)));
  }
 }
 return {cash,cardDebt,cashAfterCard,depositPaid,depositDue,initialOperating,cashChange,afterCardChange,purchaseDue,expenseDue,expensePending};
}
export function operatingSummary(summary,transactions,from,to){
 const startup=sum(transactions.filter(r=>r.category==='expense'&&r.date>=from&&r.date<=to&&startupGroups.has(r.expenseGroup)),r=>amount(r.amount));
 const operatingExpense=summary.expense-startup;
 const operatingResult=summary.gross-summary.purchase-operatingExpense;
 return {startup,operatingExpense,operatingResult,operatingRatio:summary.gross>0?operatingResult/summary.gross*100:null};
}
