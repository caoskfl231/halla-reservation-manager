import {summarizeRestaurant} from './restaurant-statistics-calc.js?v=statistics-01';
import {operatingSummary} from './restaurant-capital-calc.js?v=capital-01-personal-01';

// Settlement is based on the same restaurant transactions and date-of-entry
// rules as the existing home dashboard, never on the fund ledger's transfers.
export function isSettlementRecord(r){
 return !!r&&(r.source==='restaurant-sales'||r.category==='purchase'||r.category==='expense');
}
export function validSettlementDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const d=new Date(value+'T00:00:00Z');
 return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===value;
}
const pad=n=>String(n).padStart(2,'0');
export function settlementYears(records,today){
 const now=Number(today.slice(0,4));
 const known=(records||[]).filter(r=>isSettlementRecord(r)&&validSettlementDate(r.date)&&r.date<=today).map(r=>Number(r.date.slice(0,4))).filter(y=>y>=1900);
 const first=known.reduce((min,y)=>Math.min(min,y),now);
 return Array.from({length:now-first+1},(_,i)=>now-i);
}
export function settlementYearRange(year,today){
 const current=Number(today.slice(0,4));
 if(!Number.isInteger(year)||year<1900||year>current||!validSettlementDate(today))return null;
 return [year+'-01-01',year===current?today:year+'-12-31'];
}
export function settlementMonthRange(year,month,today){
 const range=settlementYearRange(year,today);
 if(!range||!Number.isInteger(month)||month<1||month>12)return null;
 const from=year+'-'+pad(month)+'-01';
 if(from>range[1])return null;
 const last=new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
 return [from,last>range[1]?range[1]:last];
}
export function settlementSlice(records,items,groups,from,to){
 const selected=(records||[]).filter(r=>isSettlementRecord(r)&&validSettlementDate(r.date)&&r.date>=from&&r.date<=to);
 const totals=summarizeRestaurant(selected,items||[],groups||[],from,to);
 const operating=operatingSummary(totals,selected,from,to);
 const bySupplier=new Map();
 for(const r of selected){
  // Match purchase ledger identity; the automatically linked butcher account
  // is one supplier, regardless of the historic label in the transaction.
  if(r.source==='restaurant-sales'||r.category!=='purchase')continue;
  const name=r.source==='butcher-sales'?'할라축산':String(r.supplierName||'미등록 매입처').trim()||'미등록 매입처';
  const id=r.source==='butcher-sales'?'halla-butcher':String(r.supplierId||'legacy:'+name);
  const item=bySupplier.get(id)||{name,amount:0,count:0};
  const amount=Number(r.amount);
  item.amount+=Number.isFinite(amount)?amount:0;item.count++;
  bySupplier.set(id,item);
 }
 return {...totals,...operating,from,to,count:totals.salesCount+totals.purchaseCount+totals.expenseCount,
  suppliers:[...bySupplier.values()].sort((a,b)=>b.amount-a.amount||a.name.localeCompare(b.name,'ko')),
  records:selected};
}
export function settlementYear(records,items,groups,year,today){
 const range=settlementYearRange(year,today);if(!range)return null;
 const summary=settlementSlice(records,items,groups,...range);
 const months=[];
 for(let month=1;month<=12;month++){
  const m=settlementMonthRange(year,month,today);if(!m)break;
  months.push({month,...settlementSlice(summary.records,items,groups,...m)});
 }
 return {year,...summary,months};
}
export function settlementDays(summary,items,groups){
 const dates=[...new Set(summary.records.map(r=>r.date))].sort().reverse();
 return dates.map(date=>settlementSlice(summary.records,items,groups,date,date));
}
export function settlementSelection(search,years,today){
 const params=new URLSearchParams(search);
 const y=Number(params.get('year')),year=years.includes(y)?y:years[0];
 const m=Number(params.get('month'));
 const month=settlementMonthRange(year,m,today)?m:null;
 return {year,month};
}
