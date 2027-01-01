import {business} from './business-context.js';
import {ledgerHref} from './restaurant-home-range.js?v=home-clean-01';
import {settlementYears,settlementYear,settlementDays,settlementSelection,isSettlementRecord} from './restaurant-settlement-calc.js?v=settlement-01';

const $=id=>document.getElementById(id);
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const won=n=>Number(n||0).toLocaleString('ko-KR')+'원';
const signed=n=>(n>0?'+':'')+won(n);
const pct=n=>n==null?'—':n.toLocaleString('ko-KR',{maximumFractionDigits:1,minimumFractionDigits:1})+'%';
const color=n=>n<0?'loss':n>0?'profit':'';
const el=(tag,content,cls)=>{const e=document.createElement(tag);if(content!=null)e.textContent=content;if(cls)e.className=cls;return e};
const fields=[['매출','gross','restaurant-sales.html'],['매입','purchase','restaurant-purchases.html'],['지출','expense','restaurant-expenses.html'],['영업손익','operatingResult',null]];
let records=[],items=[],groups=[],years=[],year,month=null,ready=false;
const cache=new Map(),byYear=new Map();
function model(y){
 if(!cache.has(y))cache.set(y,settlementYear(byYear.get(y)||[],items,groups,y,today));
 return cache.get(y);
}
function summaryCards(container,summary,annual){
 container.replaceChildren();
 const prefix=annual?'연간 ':'월간 ';
 for(const [label,key,file] of fields){
  const stat=el(file?'a':'div',null,'settlement-stat'+(key==='gross'?' gross':''));
  if(file){stat.href=ledgerHref(file,summary.from,summary.to);stat.setAttribute('aria-label',prefix+label+' '+won(summary[key])+' · 장부 보기')}
  stat.append(el('span',prefix+label),el('strong',key==='operatingResult'?signed(summary[key]):won(summary[key]),key==='operatingResult'?color(summary[key]):''));
  container.append(stat);
 }
 const ratio=el('div',null,'settlement-stat');
 ratio.append(el('span','영업손익률'),el('strong',pct(summary.operatingRatio),summary.operatingRatio==null?'':color(summary.operatingRatio)));
 container.append(ratio);
}
function adjustment(container,summary){
 container.replaceChildren();
 for(const [title,value] of [['초기투자·시설비 (분류된 금액)',won(summary.startup)],['운영 지출',won(summary.operatingExpense)],['전체 지출 포함 단순손익',signed(summary.remaining)]]){
  const line=el('div');line.append(el('span',title),el('strong',value));container.append(line);
 }
}
function displayRange(target,summary){
 target.textContent=summary.from.replaceAll('-','.')+' ~ '+summary.to.replaceAll('-','.')+' · '+(summary.count?summary.count.toLocaleString('ko-KR')+'건':'등록 내역 없음');
}
function fillRow(row,label,summary,caption){
 row.className='settlement-row';
 const title=el('span',label,'settlement-row-label');
 if(caption)title.append(el('small',caption));
 row.append(title);
 for(const [name,key] of fields){
  const metric=el('span',null,'settlement-metric');
  metric.append(el('small',name),el('strong',key==='operatingResult'?signed(summary[key]):won(summary[key]),'settlement-number'+(key==='operatingResult'?' '+color(summary[key]):'')));
  row.append(metric);
 }
 const arrow=el('span',null,'settlement-arrow');arrow.setAttribute('aria-hidden','true');row.append(arrow);
 row.setAttribute('aria-label',label+' '+fields.map(([name,key])=>name+' '+(key==='operatingResult'?signed(summary[key]):won(summary[key]))).join(' · '));
 return row;
}
function ledgerLink(file,summary,label){
 const link=el('a',label+' ›','settlement-ledger-link');link.href=ledgerHref(file,summary.from,summary.to);return link;
}
function breakdown(target,summary){
 target.replaceChildren();
 function list(heading,rows,file){
  target.append(el('h3',heading));
  if(!rows.length){target.append(el('p','등록 내역 없음','settlement-empty'));return}
  for(const [name,amount] of rows){const row=el('div',null,'settlement-breakdown-row');row.append(el('span',name),el('strong',won(amount)));target.append(row)}
  target.append(ledgerLink(file,summary,heading+' 장부 보기'));
 }
 list('매입처별 매입',summary.suppliers.map(s=>[s.name,s.amount]),'restaurant-purchases.html');
 list('지출 구분별 합계',summary.expenses,'restaurant-expenses.html');
}
function category(r){return r.source==='restaurant-sales'?'gross':r.category==='purchase'?'purchase':r.category==='expense'?'expense':''}
function recordCaption(r,key){
 if(key==='gross')return [r.itemName||'식당 매출',r.paymentMethod||''].filter(Boolean);
 if(key==='purchase')return [r.itemName||r.itemGroup||'매입',r.source==='butcher-sales'?'할라축산':r.supplierName||'미등록 매입처'];
 return [r.itemName||r.expenseItemName||r.expenseGroup||'지출',[r.expenseGroup,r.supplierName].filter(Boolean).join(' · ')];
}
function dailyDetail(summary){
 const detail=el('details',null,'settlement-day');
 detail.append(fillRow(el('summary'),summary.from.replaceAll('-','.'),summary,summary.count+'건'));
 const content=el('div',null,'settlement-day-items');
 for(const [label,key,file] of fields.filter(f=>f[2])){
  const matching=summary.records.filter(r=>category(r)===key);
  if(!matching.length)continue;
  content.append(el('h3',label+' '+won(summary[key])));
  for(const r of matching){
   const row=el('div',null,'settlement-record'),[name,sub]=recordCaption(r,key);
   const text=el('span',name);if(sub&&sub!==name)text.append(el('small',sub));
   row.append(text,el('strong',won(Number.isFinite(Number(r.amount))?Number(r.amount):0)));content.append(row);
  }
  content.append(ledgerLink(file,summary,'해당 일자 '+label+' 장부 보기'));
 }
 detail.append(content);return detail;
}
function remember(replace=false){
 const url=new URL(location.href);url.searchParams.set('business','restaurant');url.searchParams.set('year',String(year));
 if(month)url.searchParams.set('month',String(month));else url.searchParams.delete('month');
 if(url.href!==location.href)history[replace?'replaceState':'pushState'](null,'',url);
}
function select(y,m=null,{write=true,scroll=true}={}){
 if(!ready||!years.includes(y))return;
 year=y;const current=model(y);
 month=current.months.some(x=>x.month===m)?m:null;
 $('settlement-year').value=String(year);
 if(write)remember();
 render(current);
 if(scroll)window.scrollTo({top:0,behavior:'auto'});
}
function render(current){
 $('settlement-year-view').hidden=month!==null;$('settlement-month-view').hidden=month===null;
 if(month===null){
  displayRange($('settlement-year-range'),current);
  summaryCards($('settlement-year-summary'),current,true);adjustment($('settlement-year-adjustment'),current);
  const list=$('settlement-months');list.replaceChildren();
  for(const m of current.months){
   const row=fillRow(el('button'),m.month+'월',m,m.count?m.count+'건':'내역 없음');row.type='button';row.onclick=()=>select(year,m.month);list.append(row);
  }
  const comparison=$('settlement-years');comparison.replaceChildren();
  for(const y of years){
   const result=model(y),row=fillRow(el('button'),y+'년',result,result.count?result.count+'건':'내역 없음');
   row.type='button';row.setAttribute('aria-pressed',String(y===year));row.onclick=()=>select(y);comparison.append(row);
  }
  breakdown($('settlement-year-breakdown'),current);
 }else{
  const currentMonth=current.months.find(m=>m.month===month);
  $('settlement-month-title').textContent=year+'년 '+month+'월';
  $('settlement-month-prev').disabled=month<=1;
  $('settlement-month-next').disabled=month>=current.months.length;
  displayRange($('settlement-month-range'),currentMonth);
  summaryCards($('settlement-month-summary'),currentMonth,false);adjustment($('settlement-month-adjustment'),currentMonth);
  breakdown($('settlement-month-breakdown'),currentMonth);
  const days=$('settlement-days');days.replaceChildren();
  for(const day of settlementDays(currentMonth,items,groups))days.append(dailyDetail(day));
  if(!days.children.length)days.append(el('p','이 달에 등록된 매출·매입·지출 내역이 없습니다.','settlement-empty'));
 }
}
$('settlement-year').onchange=e=>select(Number(e.target.value));
$('settlement-back').onclick=()=>select(year);
$('settlement-month-prev').onclick=()=>select(year,month-1);
$('settlement-month-next').onclick=()=>select(year,month+1);
window.addEventListener('popstate',()=>{if(ready){const next=settlementSelection(location.search,years,today);select(next.year,next.month,{write:false,scroll:false})}});
try{
 if(business!=='restaurant')throw Error('식당 사업장을 선택해 주세요.');
 const db=await import('./db.js?v=app-20261018-working-mobile-02');
 [records,items,groups]=await Promise.all([db.getTransactions(),db.getItems(),db.getCashflowGroups()]);
 for(const r of records.filter(isSettlementRecord)){
  const y=Number(String(r.date||'').slice(0,4));
  if(!byYear.has(y))byYear.set(y,[]);
  byYear.get(y).push(r);
 }
 years=settlementYears(records,today);$('settlement-year').replaceChildren(...years.map(y=>new Option(y+'년',String(y))));
 ready=true;$('settlement-year').disabled=false;
 const next=settlementSelection(location.search,years,today);
 select(next.year,next.month,{write:false,scroll:false});remember(true);
 $('settlement-status').hidden=true;
}catch(e){
 $('settlement-status').setAttribute('role','alert');
 $('settlement-status').textContent='결산 자료를 불러오지 못했습니다. '+(e.message||'새로고침하여 다시 시도해 주세요.');
}
