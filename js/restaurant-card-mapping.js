// A statement supplies only the masked suffix, never a complete card number.
// A suffix is explicitly assigned once; unresolved and debit groups never post
// to a credit-card ledger. Account IDs, not display names, drive routing.
export function mappedAccount(last4,mappings=[],accounts=[]){
 if(!/^\d{4}$/.test(last4||''))return null;
 const m=mappings.find(x=>x.last4===last4);
 const a=m&&accounts.find(x=>String(x.id)===String(m.account_id)&&!x.archived&&x.kind===m.kind&&['bank','card'].includes(x.kind));
 return a||null;
}
export function routeCardRows(rows,mappings,accounts,skipped=new Set()){
 const ready=[],debit=[],unmapped=[],invalid=[],excluded=[];
 for(const r of rows){
  if(!/^\d{4}$/.test(r.cardLast4||'')){invalid.push(r);continue}
  if(skipped.has(r.cardLast4)){excluded.push(r);continue}
  const account=mappedAccount(r.cardLast4,mappings,accounts);
  if(!account){unmapped.push(r);continue}
  if(account.kind==='bank'){debit.push(r);continue}
  ready.push({...r,cardAccountId:String(account.id)});
 }
 return {ready,debit,unmapped,invalid,excluded};
}
