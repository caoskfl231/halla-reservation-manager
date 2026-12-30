// Cash position and operating performance are deliberately independent.
const amount=value=>{const n=Number(value);return Number.isFinite(n)?n:0};
const sum=(rows,fn)=>rows.reduce((n,row)=>n+fn(row),0);
const startupGroups=new Set(['가게투자비','시설인수비']);

// Persist the personal-ledger designation in an explicit account-name suffix.
// Existing bank RPCs still use kind=bank; no balance or transaction migration.
const personalSuffix=/\s*[（(]\s*개인\s*[）)]\s*$/;
export function isPersonalFundAccount(account){
 return account?.kind==='bank'&&!account.receipt_method&&personalSuffix.test(String(account.name??''));
}
export function fundAccountName(name,personal){
 const base=String(name??'').trim().replace(personalSuffix,'').trim();
 return base?(personal?base+'(개인)':base):'';
}
export function fundAccountTotals(accounts){
 const personal=accounts.filter(isPersonalFundAccount);
 return {cash:sum(accounts.filter(a=>a.kind!=='card'&&!isPersonalFundAccount(a)),a=>amount(a.balance)),
  cardDebt:sum(accounts.filter(a=>a.kind==='card'),a=>Math.max(0,-amount(a.balance))),
  personalBalance:sum(personal,a=>amount(a.balance)),personalCount:personal.length};
}
export function personalFundingSuggestion(account,row){
 return isPersonalFundAccount(account)&&row.kind==='out'&&/(?:^|\()할라정육식당\)?$/.test(String(row.name??'').normalize('NFKC').replace(/\s+/g,''));
}
export function personalTransferLabel(source,destination){
 if(!source||!destination||source.kind==='card'||destination.kind==='card')return '';
 const from=isPersonalFundAccount(source),to=isPersonalFundAccount(destination);
 return from&&to?'개인장부 간 이체':from?'개인자금 투입':to?'개인자금 반환':'';
}
// Do not automatically link or delete a separate counterpart on equal amounts.
// Ask the user to compare when a cross-boundary transfer may double-post.
export function personalTransferCounterpart(entries,accounts,move,selectedAccount,ignoreId=null){
 if(move.kind!=='transfer')return [];
 const source=accounts.find(a=>String(a.id)===String(move.account_id));
 const destination=accounts.find(a=>String(a.id)===String(move.to_account_id));
 if(!['개인자금 투입','개인자금 반환'].includes(personalTransferLabel(source,destination)))return [];
 const selected=String(selectedAccount),out=String(move.account_id)===selected;
 if(!out&&String(move.to_account_id)!==selected)return [];
 const other=String(out?move.to_account_id:move.account_id);
 return entries.filter(e=>!e.cancelled_at&&String(e.id)!==String(ignoreId)&&e.date===move.date&&amount(e.amount)===amount(move.amount)&&
  (out?(String(e.to_account_id)===other||(e.kind==='in'&&String(e.account_id)===other)):
   (e.kind!=='in'&&String(e.account_id)===other)));
}


export function capitalSummary(funds,capital,transactions,today){
 const accounts=Array.isArray(funds?.accounts)?funds.accounts:null;
 const deposits=Array.isArray(funds?.deposits)?funds.deposits:null;
 const hasCapital=capital?.total!=null&&capital?.initial_deposit!=null;
 const totals=accounts?fundAccountTotals(accounts):null;
 const cash=totals?.cash??null,cardDebt=totals?.cardDebt??null;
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
 return {cash,cardDebt,personalBalance:totals?.personalBalance??null,personalCount:totals?.personalCount??0,cashAfterCard,depositPaid,depositDue,initialOperating,cashChange,afterCardChange,purchaseDue,expenseDue,expensePending};
}
export function operatingSummary(summary,transactions,from,to){
 const startup=sum(transactions.filter(r=>r.category==='expense'&&r.date>=from&&r.date<=to&&startupGroups.has(r.expenseGroup)),r=>amount(r.amount));
 const operatingExpense=summary.expense-startup;
 const operatingResult=summary.gross-summary.purchase-operatingExpense;
 return {startup,operatingExpense,operatingResult,operatingRatio:summary.gross>0?operatingResult/summary.gross*100:null};
}
